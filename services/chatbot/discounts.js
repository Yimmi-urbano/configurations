// El cliente pide, el dueño decide por Telegram y el chat le lleva la respuesta. La IA nunca concede nada.
const crypto = require('crypto');
const { priceOf } = require('./actions');

const PENDING_MS = 30 * 60 * 1000;
const VALID_MS = 24 * 60 * 60 * 1000;
const STEPS = [5, 10, 15, 20, 30, 40, 50];

const money = (symbol, value) => `${symbol} ${Number(value).toFixed(2)}`;
const codeOf = () => `D${[...crypto.randomBytes(5)].map((byte) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[byte % 32]).join('')}`;
const whatsappOf = (config) => config?.whatsapp_home?.number || config?.catalogo?.whatsapp?.number || null;

function createDiscounts({ store, telegram, now = Date.now }) {
    const statusOf = (item) => (item.status === 'pending' && now() - new Date(item.createdAt).getTime() > PENDING_MS ? 'expired' : item.status);
    const publicView = (item, whatsapp) => ({
        id: item._id, status: statusOf(item), title: item.title, qty: item.qty, symbol: item.symbol, unitPrice: item.unitPrice,
        percent: item.percent, finalPrice: item.finalPrice, code: item.code, expiresAt: item.expiresAt, whatsapp,
    });

    const byWhatsapp = (config) => {
        const whatsapp = whatsappOf(config);
        return { reply: `Los descuentos los vemos directamente${whatsapp ? ` por WhatsApp al ${whatsapp}` : ' antes de cerrar tu pedido'}. ¿Te lo agrego al carrito mientras tanto?` };
    };

    /** Registra el pedido del cliente y avisa al dueño. */
    async function request({ domain, session, product, quantity, settings, config, waiting }) {
        const max = settings.maxDiscount ?? 10;
        const unitPrice = priceOf(product).final;
        if (!(await telegram.isEnabled()) || !settings.telegramChatId || !max || !session || !(unitPrice > 0)) return byWhatsapp(config);
        const productId = String(product._id || product.id);
        const title = product.title.trim();
        const previous = await store.findDiscount({ domain, session, productId });
        if (previous) {
            const status = statusOf(previous);
            if (status === 'pending') return { reply: `Ya lo consulté por ${title}; apenas me respondan te aviso aquí.`, discount: { id: previous._id, title } };
            if (status === 'approved' && new Date(previous.expiresAt).getTime() > now()) {
                return { reply: `Ya tienes autorizado ${previous.percent}% en ${title}: ${money(previous.symbol, previous.finalPrice)} c/u con el código ${previous.code}.` };
            }
            if (status === 'rejected' && now() - new Date(previous.decidedAt).getTime() < VALID_MS) return { reply: `Ya lo consultamos y en ${title} se mantiene el precio. ¿Te lo agrego al carrito?` };
        }

        const item = {
            _id: crypto.randomUUID(), domain, session, productId, title, qty: quantity, unitPrice,
            symbol: config?.catalogo?.currency?.symbol || 'S/', status: 'pending', chatId: settings.telegramChatId, createdAt: new Date(now()),
        };
        await store.createDiscount(item);
        const percents = [...new Set([...STEPS.filter((step) => step <= max), max])].slice(-4);
        try {
            const sent = await telegram.call('sendMessage', {
                chat_id: item.chatId,
                text: `🔔 Un cliente pide descuento en ${domain}\n\n${title}\nCantidad: ${quantity}\nPrecio: ${money(item.symbol, unitPrice)} c/u\n\nElige el descuento o responde a este mensaje con un número (máximo ${max}).`,
                reply_markup: { inline_keyboard: [percents.map((percent) => ({ text: `${percent}%`, callback_data: `d:${item._id}:${percent}` })), [{ text: 'No dar descuento', callback_data: `d:${item._id}:0` }]] },
            });
            await store.updateDiscount(item._id, { messageId: sent.message_id });
        } catch (error) {
            console.error('Descuentos:', error.message);
            await store.removeDiscount(item._id);
            return byWhatsapp(config);
        }
        return { reply: waiting || `Déjame consultarlo para ${title}. Te respondo aquí mismo en unos minutos.`, discount: { id: item._id, title } };
    }

    /** Aplica la decisión del dueño. Devuelve el texto que se le muestra en Telegram. */
    async function decide(item, percent, chatId) {
        const settings = await store.getSettings(item.domain);
        // Solo decide el Telegram vinculado a esa tienda.
        if (String(settings?.telegramChatId) !== String(chatId) || String(item.chatId) !== String(chatId)) return 'No autorizado.';
        if (statusOf(item) !== 'pending') return item.status === 'pending' ? 'La solicitud ya venció.' : 'Ya fue respondida.';
        const max = settings.maxDiscount ?? 10;
        if (!Number.isInteger(percent) || percent < 0 || percent > max) return `Indica un número de 0 a ${max}.`;
        const patch = percent === 0
            ? { status: 'rejected', decidedAt: new Date(now()) }
            : { status: 'approved', percent, finalPrice: Math.round(item.unitPrice * (100 - percent)) / 100, code: codeOf(), decidedAt: new Date(now()), expiresAt: new Date(now() + VALID_MS) };
        if (!(await store.decideDiscount(item._id, patch))) return 'Ya fue respondida.';
        const summary = percent === 0
            ? `❌ Sin descuento · ${item.title}`
            : `✅ ${percent}% autorizado · ${item.title}\n${money(item.symbol, patch.finalPrice)} c/u (antes ${money(item.symbol, item.unitPrice)})\nCódigo ${patch.code}, válido 24 horas.`;
        if (item.messageId) await telegram.call('editMessageText', { chat_id: chatId, message_id: item.messageId, text: `${summary}\n${item.domain}` }).catch(() => undefined);
        return percent === 0 ? 'Respondido: sin descuento.' : `Autorizado ${percent}%.`;
    }

    const say = (chatId, message) => telegram.call('sendMessage', { chat_id: chatId, text: message });

    async function handleUpdate(update) {
        const callback = update.callback_query;
        if (callback) {
            const [, id, percent] = String(callback.data || '').match(/^d:([\w-]+):(\d{1,2})$/) || [];
            const item = id && await store.getDiscount(id);
            const message = item ? await decide(item, Number(percent), callback.message?.chat?.id) : 'Solicitud no encontrada.';
            return telegram.call('answerCallbackQuery', { callback_query_id: callback.id, text: message });
        }
        const message = update.message;
        // Solo chats privados: en un grupo cualquiera podría aprobar.
        if (message?.chat?.type !== 'private') return null;
        const chatId = String(message.chat.id);
        const [, code] = String(message.text || '').match(/^\/start ([a-f0-9]{16})$/) || [];
        if (code) {
            const settings = await store.findSettingsByLinkCode(code);
            if (!settings) return say(chatId, 'El enlace ya no es válido. Genera uno nuevo desde "Chatbot web".');
            await store.saveSettings(settings.domain, { telegramChatId: chatId, telegramLinkCode: null });
            return say(chatId, `Listo. Aquí te avisaré cuando un cliente pida descuento en ${settings.domain}.`);
        }
        const replied = message.reply_to_message?.message_id;
        const number = String(message.text || '').match(/^\s*(\d{1,2})\s*%?\s*$/)?.[1];
        const item = replied && number !== undefined && await store.findDiscountByMessage(chatId, replied);
        return item ? say(chatId, await decide(item, Number(number), chatId)) : null;
    }

    async function read({ domain, session, id }) {
        const item = await store.getDiscount(id);
        if (!item || item.domain !== domain || item.session !== session) return null;
        return publicView(item, whatsappOf(await store.getConfig(domain)));
    }

    return { request, handleUpdate, read };
}

module.exports = { createDiscounts };
