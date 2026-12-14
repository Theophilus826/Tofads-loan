
const express = require("express");

const {
  protect,
} = require(
  "../middleware/AuthMiddleware"
);

const {
  getRepaymentSchedule,
  getRepaymentSchedules,
  getRepayment,
  makeRepayment,
  initiateRepayment,
  repayFromAccount,
  getRepaymentHistory,
} = require(
  "../controllers/RepaymentController"
);

const {
  issueCredential,
  revokeCredential,
  refreshRepaymentData,
} = require(
  "../controllers/FloatingReminderController"
);

const {
  activeUser,
} = require(
  "../middleware/AuthMiddleware"
);

const { rateLimit } = require("express-rate-limit");

const router = express.Router();

const reminderRefreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post(
  "/reminder-refresh/credential",
  protect,
  activeUser,
  issueCredential
);

router.delete(
  "/reminder-refresh/credential",
  protect,
  activeUser,
  revokeCredential
);

router.get(
  "/reminder-refresh",
  reminderRefreshLimiter,
  refreshRepaymentData
);

// =========================================================
// REPAYMENT SCHEDULE
// =========================================================

router.get(
  "/schedule",
  protect,
  getRepaymentSchedules,
);

router.get(
  "/schedule/:repaymentScheduleId",
  protect,
  getRepaymentSchedule
);



// =========================================================
// REPAYMENT HISTORY
// =========================================================

router.get(
  "/history",
  protect,
  getRepaymentHistory
);

// =========================================================
// SINGLE REPAYMENT
// =========================================================

router.get(
  "/:id",
  protect,
  getRepayment
);

// =========================================================
// INITIATE REPAYMENT
// =========================================================

router.post(
  "/initiate",
  protect,
  initiateRepayment
);

router.post(
  "/account",
  protect,
  repayFromAccount,
);

// =========================================================
// MAKE / COMPLETE REPAYMENT
// =========================================================

router.post(
  "/",
  protect,
  makeRepayment
);

module.exports = router;

