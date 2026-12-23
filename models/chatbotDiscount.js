const mongoose = require('mongoose');

// Descuentos que pide un cliente en el chat y autoriza el dueño de la tienda por Telegram.
const ChatbotDiscountSchema = new mongoose.Schema({
    _id: { type: String },
    domain: { type: String, required: true },
    session: { type: String, required: true },
    productId: { type: String, required: true },
    title: String,
    qty: Number,
    unitPrice: Number,
    symbol: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    percent: Number,
    finalPrice: Number,
    code: String,
    chatId: String,
    messageId: Number,
    createdAt: Date,
    decidedAt: Date,
    expiresAt: Date,
});
ChatbotDiscountSchema.index({ domain: 1, session: 1, productId: 1 });
ChatbotDiscountSchema.index({ chatId: 1, messageId: 1 });

module.exports = mongoose.models.ChatbotDiscount || mongoose.model('ChatbotDiscount', ChatbotDiscountSchema, 'chatbot_discounts');
