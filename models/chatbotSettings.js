const mongoose = require('mongoose');

const ChatbotSettingsSchema = new mongoose.Schema({
    domain: { type: String, required: true, unique: true },
    enabled: { type: Boolean, default: false },
    maxDiscount: { type: Number, default: 10 },
    telegramChatId: { type: String, default: null },
    telegramLinkCode: { type: String, default: null },
    botName: { type: String, default: 'Asistente' },
    welcomeMessage: { type: String, default: '¡Hola! ¿En qué puedo ayudarte?' },
    color: { type: String, default: '#FF5B23' },
    businessInfo: { type: String, default: '' },
    hours: { type: String, default: '' },
    faqs: { type: String, default: '' },
}, { timestamps: true });

module.exports = mongoose.models.ChatbotSettings || mongoose.model('ChatbotSettings', ChatbotSettingsSchema, 'chatbot_settings');
