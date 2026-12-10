const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");

const ChatMessage = require("../model/ChatMessage");
const User = require("../model/UserModel");

const MESSAGE_LIMIT = 200;
const SENDER_FIELDS = "name role";

const getValidatedContent = (value) => {
  if (typeof value !== "string") {
    return null;
  }

  const content = value.trim();
  return content.length > 0 && content.length <= 2000 ? content : null;
};

const getMessages = async (filter) => {
  const messages = await ChatMessage.find(filter)
    .sort({ createdAt: -1 })
    .limit(MESSAGE_LIMIT)
    .populate("sender", SENDER_FIELDS)
    .lean();

  return messages.reverse();
};

const requireCustomer = (req, res) => {
  if (req.user.role === "customer") {
    return true;
  }

  res.status(403).json({
    success: false,
    message: "Customer access only",
  });
  return false;
};

const getCustomerMessages = asyncHandler(async (req, res) => {
  if (!requireCustomer(req, res)) return;

  const data = await getMessages({
    $or: [
      { threadUser: req.user._id, audience: "private" },
      { audience: "broadcast" },
    ],
  });

  res.json({ success: true, data });
});

const createCustomerMessage = asyncHandler(async (req, res) => {
  if (!requireCustomer(req, res)) return;

  const content = getValidatedContent(req.body?.content);
  if (!content) {
    return res.status(400).json({
      success: false,
      message: "Message must contain between 1 and 2000 characters",
    });
  }

  const message = await ChatMessage.create({
    threadUser: req.user._id,
    sender: req.user._id,
    content,
    audience: "private",
  });

  await message.populate("sender", SENDER_FIELDS);
  res.status(201).json({ success: true, data: message });
});

const getAdminConversations = asyncHandler(async (req, res) => {
  const search = String(req.query.search || "").trim().slice(0, 100);
  const userFilter = { role: "customer" };

  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const searchRegex = new RegExp(escapedSearch, "i");
    userFilter.$or = [
      { name: searchRegex },
      { email: searchRegex },
      { phone: searchRegex },
    ];
  }

  const users = await User.find(userFilter)
    .select("name email phone avatar")
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();

  const userIds = users.map((user) => user._id);
  const latestMessages = userIds.length
    ? await ChatMessage.aggregate([
        {
          $match: {
            threadUser: { $in: userIds },
            audience: "private",
          },
        },
        { $sort: { createdAt: -1 } },
        {
          $group: {
            _id: "$threadUser",
            content: { $first: "$content" },
            createdAt: { $first: "$createdAt" },
            sender: { $first: "$sender" },
          },
        },
      ])
    : [];
  const latestByUser = new Map(
    latestMessages.map((message) => [String(message._id), message]),
  );

  const data = users
    .map((customer) => ({
      ...customer,
      latestMessage: latestByUser.get(String(customer._id)) || null,
    }))
    .sort(
      (left, right) =>
        new Date(right.latestMessage?.createdAt || 0).getTime() -
        new Date(left.latestMessage?.createdAt || 0).getTime(),
    );

  res.json({ success: true, data });
});

const getAdminConversationMessages = asyncHandler(async (req, res) => {
  const { userId } = req.params;

  if (!mongoose.isValidObjectId(userId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid customer ID",
    });
  }

  const customer = await User.findById(userId).select("_id role");
  if (!customer || customer.role !== "customer") {
    return res.status(404).json({
      success: false,
      message: "Customer not found",
    });
  }

  const data = await getMessages({
    threadUser: customer._id,
    audience: "private",
  });

  res.json({ success: true, data });
});

const createAdminMessage = asyncHandler(async (req, res) => {
  const { userId } = req.params;

  if (!mongoose.isValidObjectId(userId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid customer ID",
    });
  }

  const content = getValidatedContent(req.body?.content);
  if (!content) {
    return res.status(400).json({
      success: false,
      message: "Message must contain between 1 and 2000 characters",
    });
  }

  const customer = await User.findById(userId).select("_id role");
  if (!customer || customer.role !== "customer") {
    return res.status(404).json({
      success: false,
      message: "Customer not found",
    });
  }

  const message = await ChatMessage.create({
    threadUser: customer._id,
    sender: req.user._id,
    content,
    audience: "private",
  });

  await message.populate("sender", SENDER_FIELDS);
  res.status(201).json({ success: true, data: message });
});

const createBroadcast = asyncHandler(async (req, res) => {
  const content = getValidatedContent(req.body?.content);
  if (!content) {
    return res.status(400).json({
      success: false,
      message: "Message must contain between 1 and 2000 characters",
    });
  }

  const message = await ChatMessage.create({
    sender: req.user._id,
    content,
    audience: "broadcast",
  });

  await message.populate("sender", SENDER_FIELDS);
  res.status(201).json({ success: true, data: message });
});

module.exports = {
  getCustomerMessages,
  createCustomerMessage,
  getAdminConversations,
  getAdminConversationMessages,
  createAdminMessage,
  createBroadcast,
};
