// Historial del chat y atención por una persona: el cliente pide un asesor y el dueño le responde.
const { priceOf, sellable, productAction } = require('./actions');
const { describeVisitor, pageOf } = require('./visitor');

// La tienda consulta cada pocos segundos: sin señales en este tiempo, el cliente ya no está.
const ONLINE_MS = 45000;

// Sin respuesta del dueño, el cliente vuelve con el asistente en vez de quedarse esperando.
const WAIT_MS = 30 * 60000;
// Tras la última respuesta del dueño la charla sigue siendo suya durante este tiempo.
const IDLE_MS = 2 * 3600000;

const JOINED = 'Ahora te atiende una persona de la tienda.';
const LEFT = 'El asistente virtual continúa la conversación. ¿En qué más te ayudo?';

const whatsappOf = (config) => config?.whatsapp_home?.number || config?.catalogo?.whatsapp?.number || '';

function createConversations({ store, telegram, now = Date.now, lookup }) {
    const time = (value) => new Date(value || 0).getTime();

    const modeOf = (item) => {
        if (item?.mode !== 'human') return 'bot';
        const answered = time(item.agentAt) >= time(item.requestedAt);
        return now() - time(answered ? item.agentAt : item.requestedAt) > (answered ? IDLE_MS : WAIT_MS) ? 'bot' : 'human';
    };

    const entry = (role, content, extra = {}) => ({ role, content, ...extra, at: new Date(now()) });

    const append = (domain, session, messages, { set = {}, unread = 0 } = {}) => store.appendMessages(domain, session, messages, { ...set, updatedAt: new Date(now()) }, unread);

    // Anota quién escribe y desde dónde.
    async function identify({ domain, session, context, ip, agent }) {
        const current = await store.getConversation(domain, session);
        const visitor = await describeVisitor({ previous: current?.visitor, context, ip, agent, now: now(), lookup });
        await store.appendMessages(domain, session, [], { visitor, updatedAt: current?.updatedAt || new Date(now()) }, 0);
    }

    async function handoff({ domain, session, settings, config, message }) {
        const current = await store.getConversation(domain, session);
        const already = modeOf(current) === 'human';
        const whatsapp = whatsappOf(config);
        const reply = `${already ? 'Ya avisé a un asesor' : 'Le avisé a un asesor'} de ${config?.title || 'la tienda'}. Escríbele aquí y te responde en este mismo chat.${whatsapp ? ` Si es urgente, WhatsApp: ${whatsapp}.` : ''}`;
        const since = new Date(now());
        await append(domain, session, [...(message ? [entry('user', message)] : []), entry('assistant', reply)], {
            set: already ? {} : { mode: 'human', requestedAt: since },
            unread: 1,
        });
        if (!already && settings?.telegramChatId) {
            const said = message || [...(current?.messages || [])].reverse().find((item) => item.role === 'user')?.content;
            await telegram.call('sendMessage', {
                chat_id: settings.telegramChatId,
                text: `💬 Un cliente pide hablar con un asesor en ${domain}${said ? `\n\n«${said.slice(0, 300)}»` : ''}\n\nRespóndele en tu panel, en Conversaciones.`,
            }).catch((error) => console.error('Asesor:', error.message));
        }
        return { reply, live: { since: since.toISOString() } };
    }

    // Lo que el cliente todavía no vio del asesor.
    async function updates({ domain, session, after, page }) {
        const item = await store.getConversation(domain, session);
        if (item?.visitor) {
            await store.updateConversation(domain, String(item._id), { 'visitor.lastSeenAt': new Date(now()), ...(pageOf(page) ? { 'visitor.page': pageOf(page) } : {}) });
        }
        const since = Date.parse(after) || 0;
        const messages = (item?.messages || []).filter((message) => (message.role === 'agent' || message.notice) && time(message.at) > since)
            .map(({ content, action, choices, at, notice }) => ({ content, notice: notice === true, action: action?.path ? action : undefined, choices: choices?.length ? choices : undefined, at: new Date(at).toISOString() }));
        return { mode: modeOf(item), messages };
    }

    const summary = (item) => {
        const last = item.messages?.[item.messages.length - 1];
        const visitor = item.visitor?.lastSeenAt ? item.visitor : null;
        const online = Boolean(visitor) && now() - time(visitor.lastSeenAt) < ONLINE_MS;
        return { id: String(item._id), code: String(item.session).replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase(), visitor, online, waiting: modeOf(item) === 'human' && !(time(item.agentAt) >= time(item.requestedAt)), mode: modeOf(item), unread: item.unread || 0, updatedAt: item.updatedAt, last: last ? { role: last.role, content: last.content.slice(0, 120) } : null };
    };

    async function list(domain) {
        const items = (await store.listConversations(domain)).map(summary);
        return items.sort((a, b) => Number(b.mode === 'human') - Number(a.mode === 'human') || time(b.updatedAt) - time(a.updatedAt));
    }

    async function read(domain, id) {
        const item = await store.findConversation(domain, id);
        if (!item) return null;
        if (item.unread) await store.updateConversation(domain, id, { unread: 0 });
        return { ...summary({ ...item, unread: 0 }), messages: item.messages };
    }

    // El dueño responde con texto, con un producto, o con ambos.
    async function reply({ domain, id, content, product, symbol = 'S/' }) {
        const item = await store.findConversation(domain, id);
        if (!item) return null;
        const extra = {};
        let message = content;
        if (product) {
            const title = product.title.trim();
            const price = priceOf(product).final;
            message = content || `Te recomiendo ${title}${price > 0 ? `: ${symbol} ${price.toFixed(2)}` : ''}.`;
            extra.action = { ...productAction(product.slug, title), collapse: false };
            if (sellable(product) && product.type_product !== 'variable') extra.choices = [`Agregar ${title}`];
        }
        const since = new Date(now());
        // Si el dueño entra sin que lo llamen, la conversación pasa a ser suya.
        const already = modeOf(item) === 'human';
        const takeOver = already ? {} : { requestedAt: since };
        await append(domain, item.session, [...(already ? [] : [entry('assistant', JOINED, { notice: true })]), entry('agent', message, extra)], { set: { mode: 'human', agentAt: since, unread: 0, ...takeOver } });
        return read(domain, id);
    }

    // El dueño toma la conversación sin escribir todavía.
    async function take(domain, id) {
        const item = await store.findConversation(domain, id);
        if (!item) return null;
        if (modeOf(item) !== 'human') {
            const since = new Date(now());
            await append(domain, item.session, [entry('assistant', JOINED, { notice: true })], { set: { mode: 'human', requestedAt: since, agentAt: since, unread: 0 } });
        }
        return read(domain, id);
    }

    async function release(domain, id) {
        const item = await store.findConversation(domain, id);
        if (!item) return null;
        if (item.mode === 'human') await append(domain, item.session, [entry('assistant', LEFT, { notice: true })], { set: { mode: 'bot' } });
        return read(domain, id);
    }

    return { modeOf, entry, append, identify, handoff, updates, list, read, reply, take, release };
}

module.exports = { createConversations };
