// Cupo mensual incluido + créditos comprados. Se cuenta solo cada respuesta generada con IA.
const DEFAULT_MONTHLY_INCLUDED = 2500;

// Precios de venta sugeridos; se cambian con CHATBOT_CREDIT_PACKAGES sin tocar el código.
const DEFAULT_PACKAGES = [
    { credits: 1000, price: 29, currency: 'S/' },
    { credits: 5000, price: 119, currency: 'S/' },
    { credits: 10000, price: 199, currency: 'S/' },
];

function readPackages(raw) {
    try {
        const list = JSON.parse(raw);
        const valid = Array.isArray(list) && list.every((item) => item.credits > 0 && item.price > 0);
        return valid ? list.map((item) => ({ credits: item.credits, price: item.price, currency: item.currency || 'S/' })) : DEFAULT_PACKAGES;
    } catch {
        return DEFAULT_PACKAGES;
    }
}

// El mes se corta según la zona horaria de la tienda.
function monthOf(time, timeZone) {
    const format = (zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit' }).format(new Date(time)).slice(0, 7);
    try {
        return format(timeZone || 'America/Lima');
    } catch {
        return format('America/Lima');
    }
}

function nextMonthStart(month) {
    const [year, number] = month.split('-').map(Number);
    return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
}

function createQuota({ store, now = Date.now, defaultIncluded = DEFAULT_MONTHLY_INCLUDED }) {
    const includedFor = (account) => account?.monthlyIncluded ?? defaultIncluded;

    async function summary(domain, timeZone) {
        const month = monthOf(now(), timeZone);
        const [account, usage] = await Promise.all([store.getAccount(domain), store.getUsage(domain, month)]);
        const included = includedFor(account);
        const usedIncluded = usage?.included || 0;
        const credits = account?.credits || 0;
        return {
            month,
            included,
            used: usedIncluded + (usage?.extra || 0),
            credits,
            available: Math.max(0, included - usedIncluded) + credits,
            resetsOn: nextMonthStart(month),
            cartAdds: usage?.cartAdds || 0,
            checkouts: usage?.checkouts || 0,
        };
    }

    // Aparta una respuesta antes de llamar a la IA, para que dos consultas simultáneas no pasen el límite.
    async function reserve(domain, timeZone) {
        const month = monthOf(now(), timeZone);
        const included = includedFor(await store.getAccount(domain));
        if (await store.takeIncluded(domain, month, included)) return { domain, month, source: 'included' };
        if (await store.takeCredit(domain, month)) return { domain, month, source: 'extra' };
        return null;
    }

    const track = (domain, timeZone, field, amount = 1) => store.addEvent(domain, monthOf(now(), timeZone), field, amount);

    return {
        track,
        summary,
        reserve,
        refund: (ticket) => store.giveBack(ticket.domain, ticket.month, ticket.source),
        record: (ticket, tokens) => store.addTokens(ticket.domain, ticket.month, tokens),
    };
}

module.exports = { createQuota, readPackages, monthOf, DEFAULT_MONTHLY_INCLUDED };
