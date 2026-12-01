const mongoose = require("mongoose");
const RepaymentSchedule =
  require("../model/RepaymentScheduleModel");
const RepaymentScheduleRepository =
  require("../repositories/RepaymentScheduleRepository");
const Loan = require("../model/Loan");
const LoanProduct = require("../model/LoanProduct");

const GRACE_PERIOD_MS = 5 * 24 * 60 * 60 * 1000;

const roundMoney = (amount) =>
  Math.round((Number(amount) + Number.EPSILON) * 100) / 100;

const getLateFeeAmount = (lateFee, lateFeeType, remainingAmount) => {
  if (lateFeeType === "fixed") {
    return roundMoney(lateFee);
  }

  if (lateFeeType === "percentage") {
    return roundMoney((remainingAmount * lateFee) / 100);
  }

  throw new Error(`Unsupported late-fee type: ${lateFeeType}`);
};

const snapshotLegacyLateFee = async (schedule, loan, session) => {
  if (schedule.lateFeeConfigSnapshot) return;

  const product = await LoanProduct.findById(loan.loanProduct)
    .select("lateFee lateFeeType")
    .session(session);

  if (!product) {
    throw new Error(
      `Loan product not found while snapshotting late fee for schedule ${schedule._id}`,
    );
  }

  const lateFee = Number(product.lateFee || 0);
  const lateFeeType = product.lateFeeType || "fixed";

  if (
    !Number.isFinite(lateFee) ||
    lateFee < 0 ||
    !["fixed", "percentage"].includes(lateFeeType) ||
    (lateFeeType === "percentage" && lateFee > 100)
  ) {
    throw new Error(
      `Invalid late-fee configuration for schedule ${schedule._id}`,
    );
  }

  schedule.lateFee = lateFee;
  schedule.lateFeeType = lateFeeType;
  schedule.lateFeeConfigSnapshot = true;
};

const processSchedule = async (scheduleId, now) => {
  const session = await mongoose.startSession();
  let schedulesProcessed = 0;
  let installmentsMarkedOverdue = 0;
  let lateFeesApplied = 0;
  let lateFeeTotal = 0;

  try {
    session.startTransaction();

    const schedule = await RepaymentSchedule.findById(scheduleId).session(session);

    if (!schedule) {
      throw new Error(`Repayment schedule not found: ${scheduleId}`);
    }

    let scheduleLinkChanged = false;
    let loan = schedule.loan
      ? await Loan.findById(schedule.loan).session(session)
      : null;

    if (!loan && schedule.loanApplication) {
      loan = await Loan.findOne({
        loanApplication: schedule.loanApplication,
      }).session(session);

      if (loan) {
        schedule.loan = loan._id;
        scheduleLinkChanged = true;
      }
    }

    if (!loan) {
      throw new Error(
        `Schedule has no linked loan: ${String(schedule._id)}`,
      );
    }

    const needsLateFeeSnapshot = !schedule.lateFeeConfigSnapshot;
    await snapshotLegacyLateFee(schedule, loan, session);

    const lateFee = Number(schedule.lateFee);

    if (
      !Number.isFinite(lateFee) ||
      lateFee < 0 ||
      !["fixed", "percentage"].includes(schedule.lateFeeType) ||
      (schedule.lateFeeType === "percentage" && lateFee > 100)
    ) {
      throw new Error(
        `Invalid late-fee snapshot for schedule ${schedule._id}`,
      );
    }

    let scheduleChanged =
      needsLateFeeSnapshot || scheduleLinkChanged;
    let loanChanged = false;

    for (const installment of schedule.installments) {
      if (["paid", "waived"].includes(installment.status)) {
        continue;
      }

      const dueDate = new Date(installment.dueDate);

      if (dueDate > now) {
        continue;
      }

      const totalAmount = Number(installment.totalAmount || 0);
      const paidAmount = Number(installment.paidAmount || 0);
      const remainingAmount = roundMoney(
        Math.max(totalAmount - paidAmount, 0),
      );

      if (remainingAmount <= 0) {
        installment.remainingAmount = 0;
        installment.status = "paid";
        installment.paidAt = installment.paidAt || now;
        scheduleChanged = true;
        continue;
      }

      if (installment.status !== "overdue") {
        installment.status = "overdue";
        installment.overdueAt = installment.overdueAt || now;
        installmentsMarkedOverdue++;
        scheduleChanged = true;
      }

      if (Number(installment.remainingAmount) !== remainingAmount) {
        installment.remainingAmount = remainingAmount;
        scheduleChanged = true;
      }

      const gracePeriodElapsed =
        now.getTime() - dueDate.getTime() >= GRACE_PERIOD_MS;

      if (
        gracePeriodElapsed &&
        !installment.lateFeeAppliedAt
      ) {
        const appliedLateFee = getLateFeeAmount(
          lateFee,
          schedule.lateFeeType,
          remainingAmount,
        );

        installment.lateFeeAppliedAt = now;
        installment.lateFeeAmount = appliedLateFee;
        lateFeesApplied++;
        scheduleChanged = true;

        if (appliedLateFee > 0) {
          installment.feeAmount = roundMoney(
            Number(installment.feeAmount || 0) + appliedLateFee,
          );
          installment.totalAmount = roundMoney(
            totalAmount + appliedLateFee,
          );
          installment.remainingAmount = roundMoney(
            remainingAmount + appliedLateFee,
          );

          schedule.totalFees = roundMoney(
            Number(schedule.totalFees || 0) + appliedLateFee,
          );
          schedule.totalRepaymentAmount = roundMoney(
            Number(schedule.totalRepaymentAmount || 0) + appliedLateFee,
          );

          loan.feeAmount = roundMoney(
            Number(loan.feeAmount || 0) + appliedLateFee,
          );
          loan.totalRepayment = roundMoney(
            Number(loan.totalRepayment || 0) + appliedLateFee,
          );
          loan.outstandingAmount = roundMoney(
            Number(loan.outstandingAmount || 0) + appliedLateFee,
          );

          lateFeeTotal = roundMoney(lateFeeTotal + appliedLateFee);
          loanChanged = true;
        }
      }
    }

    if (scheduleChanged) {
      const hasOverdue = schedule.installments.some(
        (installment) =>
          installment.status === "overdue" &&
          Number(installment.remainingAmount || 0) > 0,
      );
      const hasPartial = schedule.installments.some(
        (installment) => installment.status === "partially_paid",
      );

      schedule.amountOutstanding = roundMoney(
        Math.max(
          Number(schedule.totalRepaymentAmount || 0) -
            Number(schedule.amountPaid || 0),
          0,
        ),
      );

      if (schedule.amountOutstanding <= 0) {
        schedule.amountOutstanding = 0;
        schedule.status = "paid";
      } else if (hasOverdue) {
        schedule.status = "overdue";
      } else if (hasPartial) {
        schedule.status = "partially_paid";
      } else {
        schedule.status = "active";
      }

      await schedule.save({ session });
      schedulesProcessed++;
    }

    if (loanChanged) {
      await loan.save({ session });
    }

    await session.commitTransaction();

    return {
      schedulesProcessed,
      installmentsMarkedOverdue,
      lateFeesApplied,
      lateFeeTotal,
    };
  } catch (error) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }

    throw error;
  } finally {
    await session.endSession();
  }
};

const processOverdueInstallments = async () => {
  const now = new Date();
  const schedules =
    await RepaymentScheduleRepository.findDueInstallments(now);

  let schedulesProcessed = 0;
  let installmentsMarkedOverdue = 0;
  let lateFeesApplied = 0;
  let lateFeeTotal = 0;
  let invalidSchedulesSkipped = 0;

  for (const schedule of schedules) {
    try {
      const result = await processSchedule(schedule._id, now);
      schedulesProcessed += result.schedulesProcessed;
      installmentsMarkedOverdue += result.installmentsMarkedOverdue;
      lateFeesApplied += result.lateFeesApplied;
      lateFeeTotal = roundMoney(lateFeeTotal + result.lateFeeTotal);
    } catch (error) {
      invalidSchedulesSkipped++;
      console.error("Failed to process overdue schedule:", {
        scheduleId: String(schedule._id),
        error: error.message,
      });
    }
  }

  return {
    schedulesFound: schedules.length,
    schedulesProcessed,
    installmentsMarkedOverdue,
    lateFeesApplied,
    lateFeeTotal,
    invalidSchedulesSkipped,
  };
};

module.exports = {
  processOverdueInstallments,
};
