const providersApi = require('./providers');

const STRATEGIES = ['random', 'rotation', 'priority'];

// Segundos que un proveedor queda en pausa según el fallo.
function cooldownFor(error) {
    if (error.status === 429) return error.retryAfterSeconds || 60;
    if (error.status === 401 || error.status === 403 || error.status === 402) return 600;
    if (error.status === 400 || error.status === 404) return 300;
    return 30;
}

// El estado vive en memoria: con varias instancias, cada una lleva su propia cuenta.
function createOrchestrator({ complete = providersApi.complete, now = Date.now, random = Math.random } = {}) {
    const health = new Map();
    const turns = new Map();

    function order(domain, strategy, providers) {
        if (strategy === 'priority') return [...providers];
        if (strategy === 'rotation') {
            const turn = turns.get(domain) || 0;
            turns.set(domain, turn + 1);
            const start = turn % providers.length;
            return [...providers.slice(start), ...providers.slice(0, start)];
        }
        const shuffled = [...providers];
        for (let i = shuffled.length - 1; i > 0; i -= 1) {
            const j = Math.floor(random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return shuffled;
    }

    async function ask({ domain, strategy, providers, messages }) {
        const usable = providers.filter((provider) => provider.enabled && provider.apiKey && provider.model);
        if (!usable.length) return null;
        const sorted = order(domain, strategy, usable);
        // Los que están en pausa quedan fuera; si todos lo están, no se insiste.
        const available = sorted.filter((provider) => (health.get(`${domain}:${provider.id}`)?.until || 0) <= now());
        for (const provider of available) {
            const key = `${domain}:${provider.id}`;
            try {
                const reply = await complete({ type: provider.type, apiKey: provider.apiKey, model: provider.model, messages });
                health.delete(key);
                return { reply, providerId: provider.id, type: provider.type };
            } catch (error) {
                health.set(key, { until: now() + cooldownFor(error) * 1000, error: error.message });
            }
        }
        return null;
    }

    function status(domain, providerId) {
        const entry = health.get(`${domain}:${providerId}`);
        if (!entry) return { lastError: null, pausedSeconds: 0 };
        return { lastError: entry.error, pausedSeconds: Math.max(0, Math.ceil((entry.until - now()) / 1000)) };
    }

    // Al cambiar la clave o el modelo se levanta la pausa.
    function reset(domain) {
        for (const key of health.keys()) if (key.startsWith(`${domain}:`)) health.delete(key);
    }

    return { ask, status, reset };
}

module.exports = { createOrchestrator, cooldownFor, STRATEGIES };
