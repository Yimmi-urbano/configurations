const mongoose = require('mongoose');

// Conversación de un visitante con la tienda. Se borra sola 90 días después del último mensaje.
const KEEP_SECONDS = 90 * 86400;

const ChatbotConversationSchema = new mongoose.Schema({
    domain: { type: String, required: true },
    session: { type: String, required: true },
    // bot: responde la IA; human: responde el dueño.
    mode: { type: String, enum: ['bot', 'human'], default: 'bot' },
    requestedAt: Date,
    agentAt: Date,
    unread: { type: Number, default: 0 },
    // Desde dónde se conecta: equipo, lugar aproximado, página y visitas.
    visitor: {
        device: String, os: String, browser: String, ip: String, city: String, region: String, country: String,
        language: String, page: String, referrer: String, visits: Number, firstSeenAt: Date, lastSeenAt: Date,
    },
    messages: [{
        _id: false,
        role: { type: String, enum: ['user', 'assistant', 'agent'] },
        content: String,
        action: { type: { type: String }, path: String, label: String },
        choices: { type: [String], default: undefined },
        // Aviso al cliente de que cambió quién atiende.
        notice: Boolean,
        at: Date,
    }],
    updatedAt: { type: Date, required: true },
});
ChatbotConversationSchema.index({ domain: 1, session: 1 }, { unique: true });
ChatbotConversationSchema.index({ domain: 1, updatedAt: -1 });
ChatbotConversationSchema.index({ updatedAt: 1 }, { expireAfterSeconds: KEEP_SECONDS });

module.exports = mongoose.models.ChatbotConversation || mongoose.model('ChatbotConversation', ChatbotConversationSchema, 'chatbot_conversations');
