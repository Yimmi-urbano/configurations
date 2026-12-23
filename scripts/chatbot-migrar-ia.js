// Una sola vez: copia a la IA general los proveedores que se habían guardado en una tienda.
// Uso: node scripts/chatbot-migrar-ia.js <dominio>
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const mongoose = require('mongoose');

(async () => {
    const domain = process.argv[2];
    if (!domain) throw new Error('Indica el dominio de la tienda.');
    await mongoose.connect(process.env.MONGO_URI || process.env.MONGO_URI_CRECEIDEA);
    const db = mongoose.connection.db;
    const source = await db.collection('chatbot_settings').findOne({ domain });
    if (!source?.providers?.length) throw new Error('Esa tienda no tiene proveedores guardados.');
    if ((await db.collection('chatbot_platform').findOne({ key: 'default' }))?.providers?.length) throw new Error('La IA general ya tiene proveedores; no se cambió nada.');
    await db.collection('chatbot_platform').updateOne({ key: 'default' }, { $set: { strategy: source.strategy || 'rotation', providers: source.providers, updatedAt: new Date() } }, { upsert: true });
    console.log(`Copiados ${source.providers.length} proveedores a la IA general.`);
})().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
