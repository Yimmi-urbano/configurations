// Proveedores admitidos. Todos exponen una API compatible con OpenAI.
// Las URL son fijas a propósito: el servidor nunca llama a una dirección escrita por el usuario.
const PROVIDERS = {
    groq: { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys', defaultModel: '' },
    gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey', defaultModel: '' },
    openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', defaultModel: 'openrouter/free' },
    cerebras: { label: 'Cerebras', baseUrl: 'https://api.cerebras.ai/v1', keyUrl: 'https://cloud.cerebras.ai', defaultModel: '' },
    mistral: { label: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys', defaultModel: '' },
};

const MAX_PROVIDERS_PER_STORE = 4;

class ProviderError extends Error {
    constructor(message, status, retryAfterSeconds) {
        super(message);
        this.status = status;
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

async function request(type, apiKey, path, options, fetcher, timeoutMs) {
    const preset = PROVIDERS[type];
    if (!preset) throw new ProviderError('Proveedor no admitido', 400);
    let response;
    try {
        response = await fetcher(`${preset.baseUrl}${path}`, {
            ...options,
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch {
        throw new ProviderError(`${preset.label} no respondió a tiempo`, 0);
    }
    if (!response.ok) {
        const retryAfter = Number(response.headers.get('retry-after'));
        // No se reenvía el cuerpo del error: puede incluir datos de la cuenta.
        throw new ProviderError(`${preset.label} respondió ${response.status}`, response.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined);
    }
    return response.json();
}

async function complete({ type, apiKey, model, messages, fetcher = fetch, timeoutMs = 20000 }) {
    const payload = await request(type, apiKey, '/chat/completions', {
        method: 'POST',
        body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 400 }),
    }, fetcher, timeoutMs);
    const text = payload?.choices?.[0]?.message?.content;
    // Algunos modelos gratuitos devuelven su razonamiento dentro de <think>.
    const clean = typeof text === 'string' ? text.replace(/<think>[\s\S]*?<\/think>/g, '').trim() : '';
    if (!clean) throw new ProviderError(`${PROVIDERS[type].label} devolvió una respuesta vacía`, 502);
    return { text: clean, inputTokens: Number(payload.usage?.prompt_tokens) || 0, outputTokens: Number(payload.usage?.completion_tokens) || 0 };
}

async function listModels({ type, apiKey, fetcher = fetch }) {
    const payload = await request(type, apiKey, '/models', { method: 'GET' }, fetcher, 15000);
    const items = Array.isArray(payload?.data) ? payload.data : [];
    const ids = items.map((item) => String(item.id || '').replace(/^models\//, '')).filter(Boolean);
    const onlyFree = type === 'openrouter' ? ids.filter((id) => id === 'openrouter/free' || id.endsWith(':free')) : ids;
    return onlyFree.sort();
}

module.exports = { PROVIDERS, MAX_PROVIDERS_PER_STORE, ProviderError, complete, listModels };
