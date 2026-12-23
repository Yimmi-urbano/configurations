const mongoose = require('mongoose');

const ChatbotUsageSchema = new mongoose.Schema({
    domain: { type: String, required: true },
    month: { type: String, required: true },
    included: { type: Number, default: 0 },
    extra: { type: Number, default: 0 },
    inputTokens: { type: Number, default: 0 },
    outputTokens: { type: Number, default: 0 },
    // Ventas empujadas desde el chat.
    searches: { type: Number, default: 0 },
    cartAdds: { type: Number, default: 0 },
    checkouts: { type: Number, default: 0 },
});
ChatbotUsageSchema.index({ domain: 1, month: 1 }, { unique: true });

module.exports = mongoose.models.ChatbotUsage || mongoose.model('ChatbotUsage', ChatbotUsageSchema, 'chatbot_usage');
