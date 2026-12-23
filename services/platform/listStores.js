const ACTIVE_DAYS = 30;

// Activa: con pedidos recientes. Publicada: con productos pero sin pedidos recientes. Vacía: sin productos.
async function listStores({ repository, now = Date.now }) {
    const since = new Date(now() - ACTIVE_DAYS * 86400000);
    const domains = await repository.listDomains();
    const [configs, owners, products, orders, accounts, bots] = await Promise.all([
        repository.listConfigs(),
        repository.listOwners(domains.map((item) => item.userID).filter(Boolean)),
        repository.countProducts(),
        repository.summarizeOrders(since),
        repository.listChatbotAccounts(),
        repository.listChatbotSettings(),
    ]);
    const configByDomain = new Map(configs.map((item) => [item.domain, item]));
    const emailById = new Map(owners.map((item) => [String(item._id), item.email]));
    const productsByDomain = new Map(products.map((item) => [item._id, item.total]));
    const ordersByDomain = new Map(orders.map((item) => [item._id, item]));

    const allowed = new Set(accounts.filter((item) => item.allowed).map((item) => item.domain));
    const switchedOn = new Set(bots.filter((item) => item.enabled).map((item) => item.domain));

    const stores = domains.map((item) => {
        const config = configByDomain.get(item.domain);
        const activity = ordersByDomain.get(item.domain);
        const productCount = productsByDomain.get(item.domain) || 0;
        return {
            domain: item.domain,
            name: config?.title || item.domain,
            logo: config?.logo || null,
            type: config?.type_store || null,
            ownerEmail: emailById.get(String(item.userID)) || null,
            createdAt: item._id?.getTimestamp ? item._id.getTimestamp().toISOString() : null,
            productCount,
            orderCount: activity?.total || 0,
            recentOrderCount: activity?.recent || 0,
            lastOrderAt: activity?.lastAt ? new Date(activity.lastAt).toISOString() : null,
            // off: no habilitado por Creceidea; allowed: habilitado; on: habilitado y encendido.
            chatbot: !allowed.has(item.domain) ? 'off' : switchedOn.has(item.domain) ? 'on' : 'allowed',
            status: activity?.recent ? 'active' : productCount ? 'published' : 'empty',
        };
    }).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    return { activeDays: ACTIVE_DAYS, stores };
}

module.exports = { listStores };
