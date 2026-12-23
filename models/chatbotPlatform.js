const mongoose = require('mongoose');

// IA general de Creceidea: la usan los chatbots de todas las tiendas habilitadas.
const ChatbotPlatformSchema = new mongoose.Schema({
    key: { type: String, required: true, unique: true },
    strategy: { type: String, enum: ['random', 'rotation', 'priority'], default: 'rotation' },
    telegramTokenEncrypted: { type: String, default: null },
    telegramBot: { type: String, default: null },
    providers: [{
        _id: false,
        id: String,
        type: { type: String },
        model: String,
        enabled: { type: Boolean, default: true },
        apiKeyEncrypted: String,
        apiKeyHint: String,
    }],
}, { timestamps: true });

module.exports = mongoose.models.ChatbotPlatform || mongoose.model('ChatbotPlatform', ChatbotPlatformSchema, 'chatbot_platform');
