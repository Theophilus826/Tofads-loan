const mongoose = require("mongoose");

const chatMessageSchema = new mongoose.Schema(
  {
    threadUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    audience: {
      type: String,
      enum: ["private", "broadcast"],
      default: "private",
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);

chatMessageSchema.index({ threadUser: 1, audience: 1, createdAt: -1 });
chatMessageSchema.index({ audience: 1, createdAt: -1 });

module.exports =
  mongoose.models.ChatMessage ||
  mongoose.model("ChatMessage", chatMessageSchema);
