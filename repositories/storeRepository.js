const mongoose = require('mongoose');

// Solo lectura: tiendas registradas, su configuración y la actividad de cada una.
function createStoreRepository({ connection = mongoose.connection, catalogDbName = process.env.CATALOG_DB || 'catalog-db' } = {}) {
    const main = (name) => connection.db.collection(name);
    const catalog = (name) => connection.useDb(catalogDbName, { useCache: true }).db.collection(name);

    return {
        listDomains: () => main('domains').find({}, { projection: { domain: 1, type_domain: 1, userID: 1 } }).toArray(),
        listChatbotAccounts: () => main('chatbot_accounts').find({}, { projection: { domain: 1, allowed: 1 } }).toArray(),
        listChatbotSettings: () => main('chatbot_settings').find({}, { projection: { domain: 1, enabled: 1 } }).toArray(),
        listConfigs: () => main('configuration').find({}, { projection: { domain: 1, title: 1, logo: 1, type_store: 1 } }).toArray(),
        // Del propietario solo se lee el correo.
        listOwners: (ids) => main('users')
            .find({ _id: { $in: ids.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(String(id))) } }, { projection: { email: 1 } })
            .toArray(),
        countProducts: () => catalog('products').aggregate([
            { $match: { is_trash: { $ne: true } } },
            { $group: { _id: '$domain', total: { $sum: 1 } } },
        ]).toArray(),
        summarizeOrders: (since) => main('orders').aggregate([
            { $group: { _id: '$domain', total: { $sum: 1 }, recent: { $sum: { $cond: [{ $gte: ['$createdAt', since] }, 1, 0] } }, lastAt: { $max: '$createdAt' } } },
        ]).toArray(),
    };
}

module.exports = { createStoreRepository };
