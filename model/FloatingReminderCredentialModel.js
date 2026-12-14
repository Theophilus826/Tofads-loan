const mongoose = require("mongoose");

const floatingReminderCredentialSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    deviceId: {
      type: String,
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      select: false,
      unique: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

floatingReminderCredentialSchema.index(
  { user: 1, deviceId: 1 },
  { unique: true }
);

floatingReminderCredentialSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

module.exports =
  mongoose.models.FloatingReminderCredential ||
  mongoose.model(
    "FloatingReminderCredential",
    floatingReminderCredentialSchema
  );
