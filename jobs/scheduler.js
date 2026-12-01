const cron = require("node-cron");

const {
  runRepaymentJob,
} = require("./repayment.job");
const {
  runEngagementReminderJob,
} = require("./EngagementReminderJob");

// =========================================================
// REPAYMENT JOB
// =========================================================
//
// Runs every hour.
//
// ┌──────── minute
// │ ┌────── hour
// │ │ ┌──── day
// │ │ │ ┌── month
// │ │ │ │ ┌ day of week
// │ │ │ │ │
// 0 * * * *
// =========================================================

const startScheduler = () => {
  cron.schedule(
    "0 * * * *",
    async () => {
      try {
        await runRepaymentJob();
      } catch (error) {
        console.error("REPAYMENT SCHEDULER ERROR:", error);
      }

      try {
        await runEngagementReminderJob();
      } catch (error) {
        console.error("ENGAGEMENT REMINDER SCHEDULER ERROR:", error);
      }
    },
    {
      timezone:
        process.env.APP_TIMEZONE ||
        "Africa/Lagos",
    }
  );

  console.log(
    "⏰ Repayment scheduler started"
  );
};

module.exports = {
  startScheduler,
};