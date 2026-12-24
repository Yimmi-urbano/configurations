const express = require('express');
const crypto = require('crypto');
const path = require('path');
const providersApi = require('../services/chatbot/providers');
const { encrypt, decrypt } = require('../services/chatbot/secrets');
const { createOrchestrator, STRATEGIES } = require('../services/chatbot/orchestrator');
const { cannedReply, createCatalog } = require('../services/chatbot/knowledge');
const { createQuota, readPackages } = require('../services/chatbot/credits');
const { platformStats } = require('../services/chatbot/stats');
const { createRateLimiter } = require('../services/chatbot/rateLimit');
const { createPlatformAuth } = require('../middlewares/platformAuthMiddleware');
const { createStoreOwnerMiddleware } = require('../middlewares/storeOwnerMiddleware');
const { createTelegram } = require('../services/chatbot/telegram');
const { createDiscounts } = require('../services/chatbot/discounts');
const { createConversations } = require('../services/chatbot/conversations');
const { searchProducts } = require('../services/chatbot/knowledge');
const { priceOf, findAction, actionFromReply, findShopAction, offerFor, detailsFor, fixTypos, applyStockRules } = require('../services/chatbot/actions');
const { shortlist, buildAgentPrompt, parseDecision, runDecision } = require('../services/chatbot/agent');
const { text, profileOf, readProfile } = require('../services/chatbot/botProfile');

const { PROVIDERS, MAX_PROVIDERS_PER_STORE } = providersApi;
const DOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9.-]{1,98})[a-z0-9]$/i;

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

// Las rotaciones y pausas son de las claves generales, comunes a todas las tiendas.
const PLATFORM = 'platform';

function createChatbotRouter(options = {}) {
    const store = options.store || require('../services/chatbot/store');
    const fetcher = options.fetcher || fetch;
    const secret = () => options.secret ?? process.env.CHATBOT_SECRET;
    const orchestrator = options.orchestrator || createOrchestrator({
        complete: (params) => providersApi.complete({ ...params, fetcher }),
    });
    const catalog = createCatalog({
        productsUrl: options.productsUrl || process.env.CHATBOT_PRODUCTS_URL || 'https://api-products.creceidea.pe/api/products',
        fetcher,
    });
    const requireOwner = createStoreOwnerMiddleware({
        domainsUrl: options.domainsUrl || process.env.CHATBOT_AUTH_DOMAINS_URL || 'https://api-domain.creceidea.pe/domains/my/domain',
        fetcher,
    });
    const allow = createRateLimiter();
    const telegramToken = async () => {
        const platform = await store.getPlatform();
        if (!platform?.telegramTokenEncrypted) return '';
        try {
            return decrypt(platform.telegramTokenEncrypted, secret());
        } catch {
            return '';
        }
    };
    const telegram = options.telegram || createTelegram({ getToken: telegramToken, fetcher });
    const discounts = createDiscounts({ store, telegram, now: options.now });
    const quota = createQuota({ store, now: options.now });
    const conversations = createConversations({ store, telegram, now: options.now, lookup: options.lookup });
    const packages = readPackages(options.packages ?? process.env.CHATBOT_CREDIT_PACKAGES);
    const salesWhatsapp = String(options.salesWhatsapp ?? process.env.CHATBOT_SALES_WHATSAPP ?? '').replace(/\D/g, '') || null;
    const router = express.Router();

    const handle = (action) => async (req, res) => {
        try {
            await action(req, res);
        } catch (error) {
            const status = error.statusCode || (error instanceof providersApi.ProviderError ? 502 : 500);
            if (status === 500) console.error('Chatbot:', error.message);
            res.status(status).json({ status: false, message: status === 500 && !error.statusCode ? 'Ocurrió un error en el chatbot.' : error.message });
        }
    };

    const withDomain = (req, res, next) => {
        const domain = String(req.headers.domain || req.query.domain || '').toLowerCase();
        if (!DOMAIN_PATTERN.test(domain)) return res.status(400).json({ status: false, message: 'Dominio no válido.' });
        req.domain = domain;
        return next();
    };

    const sessionOf = (value) => {
        const session = text(value, 64);
        return session.length >= 16 ? session : '';
    };

    const identify = (req, session) => conversations.identify({ domain: req.domain, session, context: req.body?.context, ip: req.ip, agent: req.headers['user-agent'] })
        .catch((error) => console.error('Visitante:', error.message));

    const activeBot = async (domain) => {
        const [settings, account] = await Promise.all([store.getSettings(domain), store.getAccount(domain)]);
        if (!account?.allowed || !settings?.enabled) throw fail('El chat no está disponible en esta tienda.', 404);
        return { settings, account };
    };

    const usageOf = async (domain) => {
        const config = await store.getConfig(domain);
        return quota.summary(domain, config?.timeZone);
    };

    // Lo que ve el cliente: sus datos y su consumo. Nada de la IA.
    const clientSettings = async (domain) => {
        const [settings, account, usage] = await Promise.all([store.getSettings(domain), store.getAccount(domain), usageOf(domain)]);
        return { allowed: account?.allowed === true, ...profileOf(settings), usage, packages, salesWhatsapp, telegram: await telegramOf(domain, settings) };
    };

    // El dueño vincula su Telegram abriendo un enlace con un código de un solo uso.
    const telegramOf = async (domain, settings) => {
        const state = { available: await telegram.isEnabled(), linked: Boolean(settings?.telegramChatId), link: null };
        if (!state.available || state.linked || !settings) return state;
        try {
            const code = settings.telegramLinkCode || crypto.randomBytes(8).toString('hex');
            if (!settings.telegramLinkCode) await store.saveSettings(domain, { telegramLinkCode: code });
            return { ...state, link: `https://t.me/${await telegram.botName()}?start=${code}` };
        } catch (error) {
            console.error('Telegram:', error.message);
            return state;
        }
    };

    router.get('/settings', withDomain, requireOwner, handle(async (req, res) => {
        res.json({ status: true, data: await clientSettings(req.domain) });
    }));

    router.put('/settings', withDomain, requireOwner, handle(async (req, res) => {
        const account = await store.getAccount(req.domain);
        if (!account?.allowed) throw fail('El chatbot no está habilitado para tu tienda. Solicítalo a Creceidea.', 403);
        await store.saveSettings(req.domain, readProfile(req.body));
        res.json({ status: true, data: await clientSettings(req.domain) });
    }));

    router.put('/settings/telegram/unlink', withDomain, requireOwner, handle(async (req, res) => {
        await store.saveSettings(req.domain, { telegramChatId: null, telegramLinkCode: null });
        res.json({ status: true, data: await clientSettings(req.domain) });
    }));

    const platformAi = (settings) => ({
        strategy: settings?.strategy || 'rotation',
        providers: (settings?.providers || []).map((provider) => ({
            id: provider.id,
            type: provider.type,
            model: provider.model,
            enabled: provider.enabled !== false,
            apiKeyHint: provider.apiKeyHint || null,
            ...orchestrator.status(PLATFORM, provider.id),
        })),
        catalog: Object.entries(PROVIDERS).map(([type, preset]) => ({ type, label: preset.label, keyUrl: preset.keyUrl, defaultModel: preset.defaultModel })),
        maxProviders: MAX_PROVIDERS_PER_STORE,
    });

    // Todo lo de aquí abajo es de Creceidea: el cliente no tiene esta clave.
    const requirePlatform = createPlatformAuth(options);

    router.get('/admin/ai', requirePlatform, handle(async (req, res) => {
        res.json({ status: true, data: platformAi(await store.getPlatform()) });
    }));

    router.put('/admin/ai', requirePlatform, handle(async (req, res) => {
        const body = req.body || {};
        const current = await store.getPlatform();
        const incoming = Array.isArray(body.providers) ? body.providers : [];
        if (incoming.length > MAX_PROVIDERS_PER_STORE) throw fail(`Máximo ${MAX_PROVIDERS_PER_STORE} proveedores.`);
        const previous = new Map((current?.providers || []).map((provider) => [provider.id, provider]));
        const providers = incoming.map((item) => {
            if (!PROVIDERS[item.type]) throw fail('Proveedor no admitido.');
            const known = previous.get(item.id);
            const apiKey = text(item.apiKey, 500);
            // La clave guardada solo se conserva si el proveedor no cambió de tipo.
            const keep = !apiKey && known && known.type === item.type;
            if (!apiKey && !keep) throw fail(`Falta la clave de ${PROVIDERS[item.type].label}.`);
            const model = text(item.model, 200) || PROVIDERS[item.type].defaultModel;
            if (!model) throw fail(`Elige el modelo de ${PROVIDERS[item.type].label}.`);
            return {
                id: known ? known.id : crypto.randomUUID(),
                type: item.type,
                model,
                enabled: item.enabled !== false,
                apiKeyEncrypted: keep ? known.apiKeyEncrypted : encrypt(apiKey, secret()),
                apiKeyHint: keep ? known.apiKeyHint : `••••${apiKey.slice(-4)}`,
            };
        });
        const saved = await store.savePlatform({ strategy: STRATEGIES.includes(body.strategy) ? body.strategy : 'rotation', providers });
        orchestrator.reset(PLATFORM);
        res.json({ status: true, data: platformAi(saved) });
    }));

    // Comprueba una clave y devuelve los modelos que ofrece.
    router.post('/admin/ai/models', requirePlatform, handle(async (req, res) => {
        const { type, providerId } = req.body || {};
        if (!PROVIDERS[type]) throw fail('Proveedor no admitido.');
        let apiKey = text(req.body.apiKey, 500);
        if (!apiKey) {
            const settings = await store.getPlatform();
            const saved = settings?.providers?.find((provider) => provider.id === providerId && provider.type === type);
            if (!saved) throw fail('Escribe la clave del proveedor.');
            apiKey = decrypt(saved.apiKeyEncrypted, secret());
        }
        res.json({ status: true, data: await providersApi.listModels({ type, apiKey, fetcher }) });
    }));

    const telegramState = async () => {
        const [platform, linkedStores] = await Promise.all([store.getPlatform(), store.countTelegramLinks()]);
        return { connected: Boolean(platform?.telegramTokenEncrypted), username: platform?.telegramBot || null, linkedStores };
    };

    router.get('/admin/telegram', requirePlatform, handle(async (req, res) => {
        res.json({ status: true, data: await telegramState() });
    }));

    // El token se comprueba con Telegram, se guarda cifrado y nunca se devuelve.
    router.put('/admin/telegram', requirePlatform, handle(async (req, res) => {
        const token = text(req.body?.token, 100);
        if (!/^\d+:[\w-]{30,}$/.test(token)) throw fail('El token no tiene el formato que entrega @BotFather.');
        const bot = await telegram.identify(token).catch(() => null);
        if (!bot) throw fail('Telegram no reconoce ese token. Cópialo otra vez desde @BotFather.');
        const previous = (await store.getPlatform())?.telegramBot;
        await store.savePlatform({ telegramTokenEncrypted: encrypt(token, secret()), telegramBot: bot.username });
        if (previous !== bot.username) await store.unlinkAllTelegram();
        res.json({ status: true, data: await telegramState() });
    }));

    router.delete('/admin/telegram', requirePlatform, handle(async (req, res) => {
        await store.savePlatform({ telegramTokenEncrypted: null, telegramBot: null });
        await store.unlinkAllTelegram();
        res.json({ status: true, data: await telegramState() });
    }));

    const platformStore = async (domain) => {
        const [settings, account, usage] = await Promise.all([store.getSettings(domain), store.getAccount(domain), usageOf(domain)]);
        return {
            allowed: account?.allowed === true,
            dailyLimit: account?.dailyLimit || 500,
            monthlyIncluded: usage.included,
            ...profileOf(settings),
            usage,
            packages,
            recharges: account?.recharges || [],
        };
    };

    router.get('/admin/stats', requirePlatform, handle(async (req, res) => {
        res.json({ status: true, data: await platformStats({ store, now: options.now }) });
    }));

    router.get('/admin/store', withDomain, requirePlatform, handle(async (req, res) => {
        res.json({ status: true, data: await platformStore(req.domain) });
    }));

    router.put('/admin/store', withDomain, requirePlatform, handle(async (req, res) => {
        const body = req.body || {};
        const monthlyIncluded = Number(body.monthlyIncluded);
        const dailyLimit = Number(body.dailyLimit);
        if (!Number.isInteger(monthlyIncluded) || monthlyIncluded < 0 || monthlyIncluded > 1000000) throw fail('Cupo mensual no válido.');
        if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 100000) throw fail('Límite diario no válido.');
        await Promise.all([
            store.saveAccount(req.domain, { allowed: body.allowed === true, monthlyIncluded, dailyLimit }),
            store.saveSettings(req.domain, readProfile(body)),
        ]);
        res.json({ status: true, data: await platformStore(req.domain) });
    }));

    router.post('/admin/recharge', withDomain, requirePlatform, handle(async (req, res) => {
        const credits = Number(req.body?.credits);
        const amount = Number(req.body?.amount);
        const reference = text(req.body?.reference, 100);
        if (!Number.isInteger(credits) || credits < 1 || credits > 1000000) throw fail('Cantidad de créditos no válida.');
        if (!(amount >= 0)) throw fail('Indica el monto cobrado.');
        if (!reference) throw fail('Indica la referencia del pago.');
        const added = await store.addRecharge(req.domain, { credits, amount, currency: text(req.body.currency, 5) || 'S/', reference, at: new Date() });
        if (!added) throw fail('Esa referencia de pago ya fue registrada.', 409);
        res.json({ status: true, data: await platformStore(req.domain) });
    }));

    router.get('/public/info', withDomain, handle(async (req, res) => {
        const [settings, account] = await Promise.all([store.getSettings(req.domain), store.getAccount(req.domain)]);
        if (!account?.allowed || !settings?.enabled) return res.json({ status: true, data: { enabled: false } });
        return res.json({ status: true, data: { enabled: true, botName: settings.botName, welcomeMessage: settings.welcomeMessage, color: settings.color } });
    }));

    router.post('/public/chat', withDomain, handle(async (req, res) => {
        const message = text(req.body?.message, 600);
        if (!message) throw fail('Escribe tu consulta.');
        if (!allow(`ip:${req.ip}:${req.domain}`, 10, 60000)) throw fail('Vas muy rápido. Espera un momento.', 429);
        const [settings, account] = await Promise.all([store.getSettings(req.domain), store.getAccount(req.domain)]);
        if (!account?.allowed || !settings?.enabled) throw fail('El chat no está disponible en esta tienda.', 404);
        const session = sessionOf(req.body.session);
        if (session) await identify(req, session);
        // Guarda el intercambio sin demorar ni romper la respuesta.
        const remember = (data) => {
            if (!session) return;
            const said = data.reply || data.command?.say || data.choices?.join(' · ') || '';
            conversations.append(req.domain, session, [conversations.entry('user', message), ...(said ? [conversations.entry('assistant', said.slice(0, 900))] : [])])
                .catch((error) => console.error('Historial:', error.message));
        };
        const send = (reply) => {
            remember({ reply });
            return res.json({ status: true, data: { reply } });
        };
        const conversation = session ? await store.getConversation(req.domain, session) : null;
        const live = conversations.modeOf(conversation) === 'human';
        // Mientras atiende una persona no se usa la IA; los botones de la tienda siguen funcionando.
        const forAgent = async () => {
            await conversations.append(req.domain, session, [conversations.entry('user', message)], { unread: 1 });
            return res.json({ status: true, data: { reply: '', live: { since: new Date(conversation.requestedAt).toISOString() } } });
        };
        if (live && req.body.button !== true) return forAgent();
        const canned = live ? null : cannedReply(message, settings);
        if (canned) return send(canned);
        // Evita que un solo visitante (o un robot) consuma el cupo de la tienda.
        if (!allow(`ip-day:${req.ip}:${req.domain}`, 60, 86400000)) throw fail('Llegaste al máximo de consultas de hoy.', 429);
        if (!allow(`day:${req.domain}`, account.dailyLimit || 500, 86400000)) throw fail('El chat alcanzó su límite de hoy.', 429);

        const rawHistory = (Array.isArray(req.body.history) ? req.body.history : []).filter((item) => item && (item.role === 'user' || item.role === 'assistant'));
        const history = rawHistory.slice(-4).map((item) => ({ role: item.role, content: text(item.content, 500) }));
        const previousMessage = text([...rawHistory].reverse().find((item) => item.role === 'user')?.content, 300);
        const lastReply = text([...rawHistory].reverse().find((item) => item.role === 'assistant')?.content, 600);
        const current = text(req.body.product, 200);
        const cart = (Array.isArray(req.body.cart) ? req.body.cart : []).slice(0, 20)
            .map((item) => ({ title: text(item?.title, 120), qty: Number(item?.qty) || 0, price: Number(item?.price) || 0 }))
            .filter((item) => item.title && item.qty > 0);
        const listed = await catalog.getProducts(req.domain).catch(() => []);
        const config = await store.getConfig(req.domain);
        const products = applyStockRules(listed, config);
        const fixed = fixTypos(message, products);

        // Respuesta sin IA: para los botones de la tienda (órdenes exactas) y si la IA no está disponible.
        const byRules = () => {
            const shop = findShopAction({ message: fixed, products, current, lastReply, previous: previousMessage, symbol: config?.catalogo?.currency?.symbol || 'S/' });
            if (shop) return shop;
            const navigation = findAction({ message: fixed, previous: previousMessage, products });
            if (!navigation) return null;
            const offer = offerFor(navigation.action, products);
            const details = detailsFor(navigation.action, products, { symbol: config?.catalogo?.currency?.symbol || 'S/', showStock: config?.catalogo?.stock?.show_stock_quantity !== false });
            return { reply: details || navigation.reply, action: { ...navigation.action, collapse: !offer }, ...(offer ? { choices: [offer] } : {}) };
        };
        // Cuenta cada vez que el bot lleva al cliente a un producto o a una búsqueda, sin demorar la respuesta.
        const answerWith = (data) => {
            if (data.action?.type === 'navigate' && /^\/(product\/|search\?)/.test(data.action.path)) {
                quota.track(req.domain, config?.timeZone, 'searches').catch((error) => console.error('Búsquedas:', error.message));
            }
            remember(data);
            return res.json({ status: true, data });
        };
        if (req.body.button === true) {
            const data = byRules();
            if (data) return answerWith(data);
        }
        if (live) return forAgent();

        const ticket = await quota.reserve(req.domain, config?.timeZone);
        if (!ticket) {
            const whatsapp = config?.whatsapp_home?.number || config?.catalogo?.whatsapp?.number;
            return answerWith(byRules() || { reply: `Ahora no puedo responder por este medio.${whatsapp ? ` Escríbenos por WhatsApp al ${whatsapp}.` : ''}` });
        }
        try {
            const ai = await store.getPlatform();
            const providers = (ai?.providers || []).map((provider) => {
                try {
                    return { ...provider, apiKey: decrypt(provider.apiKeyEncrypted, secret()) };
                } catch {
                    return { ...provider, apiKey: '' };
                }
            });
            const list = shortlist(products, `${message} ${previousMessage} ${lastReply}`, current);
            const answer = await orchestrator.ask({
                domain: PLATFORM,
                strategy: ai?.strategy || 'rotation',
                providers,
                messages: [
                    { role: 'system', content: buildAgentPrompt({ domain: req.domain, config, settings, list, message, current, cart }) },
                    ...history,
                    { role: 'user', content: message },
                ],
            });
            if (!answer) {
                const data = byRules();
                if (!data) throw fail('En este momento no puedo responder. Inténtalo en unos minutos.', 503);
                await quota.refund(ticket);
                return answerWith(data);
            }
            await quota.record(ticket, answer.reply);
            const decision = parseDecision(answer.reply.text);
            if (decision) {
                const data = runDecision(decision, { list, products, current, settings, config, message, lastReply });
                if (data.handoff) {
                    if (!session || !allow(`human:${req.ip}:${req.domain}`, 5, 3600000)) return answerWith({ reply: 'Escríbenos por WhatsApp y te atiende una persona.' });
                    return res.json({ status: true, data: await conversations.handoff({ domain: req.domain, session, settings, config, message }) });
                }
                if (!data.discountRequest) return answerWith(data);
                // Cada aviso llega al teléfono del dueño: se limita por visitante y por tienda.
                if (!allow(`discount:${req.ip}:${req.domain}`, 3, 3600000) || !allow(`discount-day:${req.domain}`, 100, 86400000)) {
                    return answerWith({ reply: 'Ya hiciste varias consultas de descuento; escríbenos por WhatsApp.' });
                }
                return answerWith(await discounts.request({ domain: req.domain, session: text(req.body.session, 64), settings, config, ...data.discountRequest }));
            }
            // El modelo contestó en texto corrido: se muestra tal cual, con el producto si nombra uno.
            const action = actionFromReply(answer.reply.text, products, req.domain) || findAction({ message: fixed, previous: previousMessage, products })?.action;
            const offer = offerFor(action, products);
            return answerWith({ reply: answer.reply.text.replace(/^\s*[{\[][\s\S]*$/, '¿Me lo repites, por favor?'), ...(action ? { action } : {}), ...(offer ? { choices: [offer] } : {}) });
        } catch (error) {
            // Lo que no se respondió no se cobra.
            await quota.refund(ticket);
            throw error;
        }
    }));

    router.post('/public/handoff', withDomain, handle(async (req, res) => {
        const session = sessionOf(req.body?.session);
        if (!session) throw fail('Sesión no válida.');
        if (!allow(`human:${req.ip}:${req.domain}`, 5, 3600000)) throw fail('Ya pediste un asesor varias veces. Escríbenos por WhatsApp.', 429);
        const { settings } = await activeBot(req.domain);
        const config = await store.getConfig(req.domain);
        await identify(req, session);
        res.json({ status: true, data: await conversations.handoff({ domain: req.domain, session, settings, config }) });
    }));

    router.get('/public/conversation', withDomain, handle(async (req, res) => {
        const session = sessionOf(req.query.session);
        if (!session) throw fail('Sesión no válida.');
        if (!allow(`poll:${req.ip}:${req.domain}`, 60, 60000)) throw fail('Demasiadas consultas.', 429);
        res.json({ status: true, data: await conversations.updates({ domain: req.domain, session, after: text(req.query.after, 30), page: text(req.query.page, 200) }) });
    }));

    router.post('/public/resume', withDomain, handle(async (req, res) => {
        const session = sessionOf(req.body?.session);
        const found = session ? await store.getConversation(req.domain, session) : null;
        if (found) await store.updateConversation(req.domain, String(found._id), { mode: 'bot' });
        res.json({ status: true });
    }));

    // Bandeja del dueño de la tienda.
    const found = (data) => {
        if (!data) throw fail('Conversación no encontrada.', 404);
        return data;
    };

    router.get('/conversations', withDomain, requireOwner, handle(async (req, res) => {
        res.json({ status: true, data: await conversations.list(req.domain) });
    }));

    router.get('/conversations/products', withDomain, requireOwner, handle(async (req, res) => {
        // El dueño necesita el stock al día: aquí el catálogo se guarda solo unos segundos.
        const listed = (await catalog.getProducts(req.domain, 15000).catch(() => [])).filter((product) => product.slug);
        const query = text(req.query.q, 80);
        const config = await store.getConfig(req.domain);
        const symbol = config?.catalogo?.currency?.symbol || 'S/';
        const data = searchProducts(listed, query).map((product) => {
            const price = priceOf(product).final;
            const image = Array.isArray(product.image_default) ? product.image_default[0] : product.image_default;
            // null: la tienda no controla el stock de este producto o depende de la variación.
            const counted = product.type_product !== 'variable' && product.inventory?.tracked !== false;
            const stock = counted ? Number(product.stock) || 0 : null;
            // Si la tienda oculta los agotados, no se le puede mostrar al cliente.
            const hidden = stock !== null && stock <= 0 && config?.catalogo?.stock?.show_out_of_stock_products === false;
            return { slug: product.slug, title: product.title.trim(), image: image || null, price: price > 0 ? `${symbol} ${price.toFixed(2)}` : null, stock, hidden };
        });
        res.json({ status: true, data });
    }));

    router.get('/conversations/:id', withDomain, requireOwner, handle(async (req, res) => {
        res.json({ status: true, data: found(await conversations.read(req.domain, req.params.id)) });
    }));

    router.post('/conversations/:id/messages', withDomain, requireOwner, handle(async (req, res) => {
        const content = text(req.body?.text, 900);
        const slug = text(req.body?.product, 200);
        const config = await store.getConfig(req.domain);
        const product = slug ? applyStockRules(await catalog.getProducts(req.domain), config).find((item) => item.slug === slug) : null;
        if (slug && !product) throw fail('Ese producto ya no está en tu catálogo.', 404);
        if (!content && !product) throw fail('Escribe un mensaje.');
        res.json({ status: true, data: found(await conversations.reply({ domain: req.domain, id: req.params.id, content, product, symbol: config?.catalogo?.currency?.symbol })) });
    }));

    router.post('/conversations/:id/take', withDomain, requireOwner, handle(async (req, res) => {
        res.json({ status: true, data: found(await conversations.take(req.domain, req.params.id)) });
    }));

    router.post('/conversations/:id/release', withDomain, requireOwner, handle(async (req, res) => {
        res.json({ status: true, data: found(await conversations.release(req.domain, req.params.id)) });
    }));

    router.get('/public/discount/:id', withDomain, handle(async (req, res) => {
        const data = await discounts.read({ domain: req.domain, session: text(req.query.session, 64), id: text(req.params.id, 64) });
        if (!data) throw fail('Solicitud no encontrada.', 404);
        res.json({ status: true, data });
    }));

    // Cuenta lo que el chat empuja a la venta. No lleva datos del visitante.
    router.post('/public/event', withDomain, handle(async (req, res) => {
        const field = { add: 'cartAdds', checkout: 'checkouts' }[req.body?.type];
        if (!field) throw fail('Evento no admitido.');
        if (!allow(`event:${req.ip}:${req.domain}`, 30, 3600000)) throw fail('Demasiados eventos.', 429);
        const [settings, account] = await Promise.all([store.getSettings(req.domain), store.getAccount(req.domain)]);
        if (!account?.allowed || !settings?.enabled) throw fail('El chat no está disponible en esta tienda.', 404);
        const config = await store.getConfig(req.domain);
        // Al carrito se cuentan las unidades agregadas.
        const amount = field === 'cartAdds' ? Math.min(Math.max(Math.trunc(Number(req.body.quantity)) || 1, 1), 999) : 1;
        await quota.track(req.domain, config?.timeZone, field, amount);
        res.json({ status: true });
    }));

    router.get('/widget.js', (req, res) => {
        res.set('Cache-Control', 'public, max-age=300');
        res.sendFile(path.join(__dirname, '..', 'public', 'chatbot-widget.js'));
    });

    // Página mínima para probar el widget de una tienda.
    router.get('/demo', withDomain, (req, res) => {
        res.type('html').send(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prueba del chat</title><body style="font-family:system-ui;margin:40px;color:#1e293b"><h1>Prueba del chat</h1><p>Tienda: ${req.domain}</p><script src="widget.js" data-domain="${req.domain}" defer></script></body></html>`);
    });

    // El servidor escucha las respuestas de Telegram solo al arrancar la aplicación, no en las pruebas.
    router.listenTelegram = () => { telegram.poll(discounts.handleUpdate); };

    return router;
}

module.exports = { createChatbotRouter };
