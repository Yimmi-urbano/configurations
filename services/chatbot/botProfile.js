// Datos del bot que puede editar el cliente (y la plataforma). La IA y los cupos no van aquí.
const text = (value, max) => String(value ?? '').trim().slice(0, max);

const DEFAULT_PROFILE = {
    enabled: false,
    botName: 'SAM',
    welcomeMessage: '¿En qué puedo ayudarte?',
    color: '#FF5B23',
    maxDiscount: 10,
    businessInfo: '',
    hours: '',
    faqs: '',
};

function profileOf(settings) {
    return Object.fromEntries(Object.entries(DEFAULT_PROFILE).map(([key, fallback]) => [key, settings?.[key] ?? fallback]));
}

function readProfile(body = {}) {
    const color = text(body.color, 7);
    return {
        enabled: body.enabled === true,
        botName: text(body.botName, 40) || DEFAULT_PROFILE.botName,
        welcomeMessage: text(body.welcomeMessage, 300) || DEFAULT_PROFILE.welcomeMessage,
        color: /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_PROFILE.color,
        maxDiscount: Number.isFinite(Number(body.maxDiscount)) && body.maxDiscount !== undefined ? Math.min(50, Math.max(0, Math.round(Number(body.maxDiscount)))) : DEFAULT_PROFILE.maxDiscount,
        businessInfo: text(body.businessInfo, 4000),
        hours: text(body.hours, 500),
        faqs: text(body.faqs, 4000),
    };
}

module.exports = { text, profileOf, readProfile };
