const express = require("express");

const {
  protect,
  admin,
  staff,
} = require("../middleware/AuthMiddleware");
const ChatController = require("../controllers/ChatController");

const router = express.Router();

router.get("/messages", protect, ChatController.getCustomerMessages);
router.post("/messages", protect, ChatController.createCustomerMessage);

router.get(
  "/admin/conversations",
  protect,
  staff,
  ChatController.getAdminConversations,
);
router.get(
  "/admin/conversations/:userId",
  protect,
  staff,
  ChatController.getAdminConversationMessages,
);
router.post(
  "/admin/conversations/:userId",
  protect,
  staff,
  ChatController.createAdminMessage,
);
router.post(
  "/admin/broadcast",
  protect,
  admin,
  ChatController.createBroadcast,
);

module.exports = router;
