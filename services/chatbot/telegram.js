// Bot de Telegram para avisar al dueño de la tienda. El token lo configura Creceidea y puede cambiar sin reiniciar.
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createTelegram({ getToken, fetcher = fetch }) {
    async function request(token, method, body, timeoutMs = 10000) {
        const response = await fetcher(`https://api.telegram.org/bot${token}/${method}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body || {}),
            signal: AbortSignal.timeout(timeoutMs),
        });
        const payload = await response.json();
        // El mensaje de error no debe arrastrar la URL, que lleva el token.
        if (!payload.ok) throw new Error(`Telegram respondió ${payload.error_code}`);
        return payload.result;
    }

    const call = async (method, body) => {
        const token = await getToken();
        if (!token) throw new Error('No hay un bot de Telegram conectado.');
        return request(token, method, body);
    };

    // Consulta los avisos sin necesitar una dirección pública. Solo debe hacerlo una instancia a la vez.
    async function poll(handle) {
        let offset = 0;
        let polled = '';
        for (;;) {
            try {
                const token = await getToken();
                if (!token) {
                    await wait(5000);
                    continue;
                }
                // Cada bot lleva su propia cuenta de avisos.
                if (token !== polled) [polled, offset] = [token, 0];
                const updates = await request(token, 'getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, 40000);
                // Si el bot se quitó o cambió mientras esperaba, lo recibido ya no vale.
                if ((await getToken()) !== token) continue;
                for (const update of updates) {
                    offset = update.update_id + 1;
                    await handle(update).catch((error) => console.error('Telegram:', error.message));
                }
            } catch (error) {
                console.error('Telegram:', error.message);
                await wait(10000);
            }
        }
    }

    return {
        isEnabled: async () => Boolean(await getToken()),
        botName: async () => (await call('getMe')).username,
        /** Comprueba un token antes de guardarlo y dice de qué bot es. */
        identify: (token) => request(token, 'getMe'),
        call,
        poll,
    };
}

module.exports = { createTelegram };
