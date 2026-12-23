// Registra una compra de créditos una vez cobrada.
// Uso: node scripts/chatbot-recarga.js <dominio> <creditos> <monto> <referencia-del-pago>
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const [domain, credits, amount, reference] = process.argv.slice(2);
const api = process.env.CHATBOT_API_URL || `http://127.0.0.1:${process.env.PORT || 7000}/api/chatbot`;

(async () => {
    if (!domain || !credits || !amount || !reference) throw new Error('Uso: node scripts/chatbot-recarga.js <dominio> <creditos> <monto> <referencia>');
    const response = await fetch(`${api}/admin/recharge`, {
        method: 'POST',
        headers: { domain, 'Content-Type': 'application/json', 'x-admin-key': process.env.PLATFORM_ADMIN_KEY || '' },
        body: JSON.stringify({ credits: Number(credits), amount: Number(amount), reference }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message);
    console.log(`Listo. ${domain} tiene ${body.data.usage.available} respuestas disponibles (${body.data.usage.credits} créditos comprados).`);
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
