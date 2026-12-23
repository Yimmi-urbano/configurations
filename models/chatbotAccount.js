const mongoose = require('mongoose');

// Saldo comercial de cada tienda. Solo lo cambia la plataforma, nunca el cliente.
const ChatbotAccountSchema = new mongoose.Schema({
    domain: { type: String, required: true, unique: true },
    // La plataforma decide qué tiendas pueden usar el chatbot.
    allowed: { type: Boolean, default: false },
    dailyLimit: { type: Number, default: 500 },
    monthlyIncluded: { type: Number, default: null },
    credits: { type: Number, default: 0 },
    recharges: [{ _id: false, credits: Number, amount: Number, currency: String, reference: String, at: Date }],
}, { timestamps: true });

module.exports = mongoose.models.ChatbotAccount || mongoose.model('ChatbotAccount', ChatbotAccountSchema, 'chatbot_accounts');
