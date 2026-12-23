const test = require('node:test');
const assert = require('node:assert');
const { platformStats, lastMonths } = require('../services/chatbot/stats');

test('los últimos meses cruzan el cambio de año', () => {
    assert.deepStrictEqual(lastMonths('2027-02', 4), ['2026-11', '2026-12', '2027-01', '2027-02']);
});

test('suma el consumo del mes, las búsquedas y el carrito', async () => {
    const store = {
        listAccounts: async () => [
            { domain: 'a.pe', allowed: true, monthlyIncluded: 100, credits: 40, recharges: [{ credits: 50 }] },
            { domain: 'b.pe', allowed: true, credits: 0 },
            { domain: 'apagada.pe', allowed: false },
        ],
        listUsage: async () => [
            { domain: 'a.pe', month: '2026-12', included: 100, extra: 10, searches: 7, cartAdds: 3, checkouts: 2 },
            { domain: 'a.pe', month: '2026-11', included: 30, extra: 0 },
        ],
    };
    const data = await platformStats({ store, now: () => Date.UTC(2026, 11, 15) });

    assert.deepStrictEqual(data.stores.map((item) => item.domain), ['a.pe', 'b.pe']);
    assert.strictEqual(data.stores[0].percent, 100);
    assert.strictEqual(data.totals.used, 110);
    assert.strictEqual(data.totals.included, 2600);
    assert.strictEqual(data.totals.percent, 3.8);
    assert.strictEqual(data.totals.searches, 7);
    assert.strictEqual(data.totals.creditsSold, 50);
    assert.deepStrictEqual(data.history.at(-2), { month: '2026-11', used: 30, searches: 0, cartAdds: 0 });
});
