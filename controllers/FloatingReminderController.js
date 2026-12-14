const crypto = require("crypto");
const asyncHandler = require("express-async-handler");

const FloatingReminderCredential = require(
  "../model/FloatingReminderCredentialModel"
);
const RepaymentScheduleRepository = require(
  "../repositories/RepaymentScheduleRepository"
);

const CREDENTIAL_LIFETIME_DAYS = 180;
const DEVICE_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const issueCredential = asyncHandler(async (req, res) => {
  const deviceId =
    typeof req.body?.deviceId === "string"
      ? req.body.deviceId.trim()
      : "";

  if (!DEVICE_ID_PATTERN.test(deviceId)) {
    return res.status(400).json({
      success: false,
      message: "A valid device ID is required",
    });
  }

  const token = crypto.randomBytes(64).toString("hex");
  const expiresAt = new Date(
    Date.now() +
      CREDENTIAL_LIFETIME_DAYS * 24 * 60 * 60 * 1000
  );

  await FloatingReminderCredential.findOneAndUpdate(
    {
      user: req.user._id,
      deviceId,
    },
    {
      $set: {
        tokenHash: hashToken(token),
        expiresAt,
        revokedAt: null,
      },
    },
    {
      upsert: true,
      returnDocument: "after",
      runValidators: true,
    }
  );

  return res.status(201).json({
    success: true,
    data: {
      token,
      expiresAt,
    },
  });
});

const revokeCredential = asyncHandler(async (req, res) => {
  const deviceId =
    typeof req.body?.deviceId === "string"
      ? req.body.deviceId.trim()
      : "";

  if (!DEVICE_ID_PATTERN.test(deviceId)) {
    return res.status(400).json({
      success: false,
      message: "A valid device ID is required",
    });
  }

  await FloatingReminderCredential.updateOne(
    {
      user: req.user._id,
      deviceId,
      revokedAt: null,
    },
    {
      $set: {
        revokedAt: new Date(),
      },
    }
  );

  return res.status(200).json({
    success: true,
  });
});

const refreshRepaymentData = asyncHandler(async (req, res) => {
  const authorization = req.get("authorization") || "";
  const match = /^Bearer ([a-f0-9]{128})$/i.exec(authorization);

  if (!match) {
    return res.status(401).json({
      success: false,
      message: "A valid reminder credential is required",
    });
  }

  const credential = await FloatingReminderCredential.findOne({
    tokenHash: hashToken(match[1]),
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  }).populate("user", "accountStatus");

  if (!credential) {
    return res.status(401).json({
      success: false,
      message: "Reminder credential is expired or revoked",
    });
  }

  if (!credential.user || credential.user.accountStatus !== "active") {
    return res.status(403).json({
      success: false,
      message: "Account is not active",
    });
  }

  const schedules =
    await RepaymentScheduleRepository.findFloatingReminderDataByUser(
      credential.user._id
    );

  return res.status(200).json({
    success: true,
    userId: credential.user._id.toString(),
    count: schedules.length,
    data: schedules,
  });
});

module.exports = {
  issueCredential,
  revokeCredential,
  refreshRepaymentData,
};
