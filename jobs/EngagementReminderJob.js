const User = require("../model/UserModel");
const admin = require("../config/firebase");

const ONE_HOUR_MS = 60 * 60 * 1000;
const CLAIM_COOLDOWN_MS = ONE_HOUR_MS - 60 * 1000;
const BATCH_SIZE = 50;

const TITLE = "Your MenuMoney update";
const MESSAGE = "Open MenuMoney to check your latest account updates.";

async function claimReminder(userId, inactiveBefore, claimBefore, now) {
  return User.findOneAndUpdate(
    {
      _id: userId,
      role: { $in: ["customer", "user"] },
      accountStatus: "active",
      lastActive: { $lt: inactiveBefore },
      $or: [
        { lastEngagementReminderAt: null },
        { lastEngagementReminderAt: { $lt: claimBefore } },
      ],
    },
    {
      $set: { lastEngagementReminderAt: now },
    },
    { returnDocument: "after" },
  )
    .select("+fcmToken")
    .lean();
}

async function sendReminder(user) {
  try {
    await admin.messaging().send({
      token: user.fcmToken,
      notification: {
        title: TITLE,
        body: MESSAGE,
      },
      data: {
        type: "engagement_reminder",
      },
    });

    return "sent";
  } catch (error) {
    const invalidTokenCodes = [
      "messaging/registration-token-not-registered",
      "messaging/invalid-registration-token",
    ];

    if (invalidTokenCodes.includes(error.code)) {
      try {
        await User.updateOne(
          { _id: user._id, fcmToken: user.fcmToken },
          { $unset: { fcmToken: "" } },
        );
      } catch (cleanupError) {
        console.error(
          `Could not remove invalid push token for user ${user._id}:`,
          cleanupError.message,
        );
      }
    }

    console.error(
      `Engagement reminder push failed for user ${user._id}:`,
      error.message,
    );

    return "failed";
  }
}

async function deliverBatch(users) {
  const results = await Promise.all(users.map(sendReminder));
  return results.reduce(
    (counts, result) => {
      counts[result]++;
      return counts;
    },
    { sent: 0, failed: 0 },
  );
}

async function runEngagementReminderJob(now = new Date()) {
  const inactiveBefore = new Date(now.getTime() - ONE_HOUR_MS);
  const claimBefore = new Date(now.getTime() - CLAIM_COOLDOWN_MS);
  const cursor = User.find({
    role: { $in: ["customer", "user"] },
    accountStatus: "active",
    lastActive: { $lt: inactiveBefore },
    fcmToken: { $type: "string", $ne: "" },
  })
    .select("_id")
    .lean()
    .cursor();

  let candidates = 0;
  let claimedCount = 0;
  let sentCount = 0;
  let failedCount = 0;
  let batch = [];

  const flushBatch = async () => {
    if (batch.length === 0) return;

    const counts = await deliverBatch(batch);
    sentCount += counts.sent;
    failedCount += counts.failed;
    batch = [];
  };

  for await (const user of cursor) {
    candidates++;

    const claimedUser = await claimReminder(
      user._id,
      inactiveBefore,
      claimBefore,
      now,
    );

    if (!claimedUser?.fcmToken) continue;

    claimedCount++;
    batch.push(claimedUser);

    if (batch.length >= BATCH_SIZE) {
      await flushBatch();
    }
  }

  await flushBatch();

  console.log(
    `Engagement reminders complete: ${sentCount} sent, ${failedCount} failed, ` +
      `${claimedCount} claimed from ${candidates} inactive users.`,
  );
}

module.exports = {
  runEngagementReminderJob,
};
