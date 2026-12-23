// Consumo de todas las tiendas para la plataforma: el mes en curso y la evolución de los últimos meses.
const { monthOf, DEFAULT_MONTHLY_INCLUDED } = require('./credits');

const HISTORY_MONTHS = 6;

function lastMonths(month, count) {
    const [year, number] = month.split('-').map(Number);
    return Array.from({ length: count }, (_, index) => new Date(Date.UTC(year, number - count + index, 1)).toISOString().slice(0, 7));
}

const percentOf = (used, total) => (total > 0 ? Math.round((used / total) * 1000) / 10 : 0);
const sum = (items, field) => items.reduce((total, item) => total + (item[field] || 0), 0);

async function platformStats({ store, now = Date.now }) {
    const month = monthOf(now());
    const months = lastMonths(month, HISTORY_MONTHS);
    const [accounts, usage] = await Promise.all([store.listAccounts(), store.listUsage(months)]);

    const current = usage.filter((item) => item.month === month);
    // Las habilitadas y, además, las que consumieron este mes aunque ya no lo estén.
    const domains = [...new Set([...accounts.filter((item) => item.allowed).map((item) => item.domain), ...current.map((item) => item.domain)])];

    const stores = domains.map((domain) => {
        const account = accounts.find((item) => item.domain === domain);
        const row = current.find((item) => item.domain === domain) || {};
        const included = account?.allowed ? account.monthlyIncluded ?? DEFAULT_MONTHLY_INCLUDED : 0;
        return {
            domain,
            included,
            usedIncluded: row.included || 0,
            usedExtra: row.extra || 0,
            used: (row.included || 0) + (row.extra || 0),
            percent: percentOf(row.included || 0, included),
            credits: account?.credits || 0,
            searches: row.searches || 0,
            cartAdds: row.cartAdds || 0,
            checkouts: row.checkouts || 0,
        };
    }).sort((a, b) => b.used - a.used || b.cartAdds - a.cartAdds || a.domain.localeCompare(b.domain));

    const included = sum(stores, 'included');
    const usedIncluded = sum(stores, 'usedIncluded');

    return {
        month,
        totals: {
            stores: stores.length,
            included,
            used: sum(stores, 'used'),
            usedIncluded,
            usedExtra: sum(stores, 'usedExtra'),
            percent: percentOf(usedIncluded, included),
            credits: sum(stores, 'credits'),
            creditsSold: accounts.reduce((total, account) => total + sum(account.recharges || [], 'credits'), 0),
            searches: sum(stores, 'searches'),
            cartAdds: sum(stores, 'cartAdds'),
            checkouts: sum(stores, 'checkouts'),
            inputTokens: sum(current, 'inputTokens'),
            outputTokens: sum(current, 'outputTokens'),
        },
        history: months.map((key) => {
            const rows = usage.filter((item) => item.month === key);
            return {
                month: key,
                used: sum(rows, 'included') + sum(rows, 'extra'),
                searches: sum(rows, 'searches'),
                cartAdds: sum(rows, 'cartAdds'),
            };
        }),
        stores,
    };
}

module.exports = { platformStats, lastMonths };
