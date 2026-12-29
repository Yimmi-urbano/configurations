const mongoose = require('mongoose');

// Qué módulos tiene cada tienda. Va aparte de la configuración, que se lee sin sesión.
function createModuleRepository({ connection = mongoose.connection } = {}) {
    const collection = () => connection.db.collection('store_modules');

    return {
        find: (domain) => collection().findOne({ domain }),
        list: () => collection().find({}).toArray(),
        setModules: (domain, { plan, modules }) => collection().updateOne(
            { domain },
            // Lo que ya se activó deja de estar pendiente.
            { $set: { plan, modules, updatedAt: new Date() }, $pull: { requests: { module: { $in: modules } } } },
            { upsert: true },
        ),
        addRequest: (domain, module) => collection().updateOne(
            { domain, 'requests.module': { $ne: module } },
            { $push: { requests: { module, at: new Date() } } },
        ).then(async (result) => {
            if (result.matchedCount) return;
            if (await collection().findOne({ domain })) return;
            await collection().insertOne({ domain, plan: '', modules: [], requests: [{ module, at: new Date() }] });
        }),
    };
}

module.exports = { createModuleRepository };
