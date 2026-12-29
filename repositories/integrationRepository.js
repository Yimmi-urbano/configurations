const mongoose = require('mongoose');

function createIntegrationRepository({ connection = mongoose.connection } = {}) {
    const collection = () => connection.db.collection('store_integrations');
    const filter = (domain) => ({ domain, key: 'woocommerce' });

    return {
        find: (domain) => collection().findOne(filter(domain)),
        findByState: (state) => collection().findOne({ key: 'woocommerce', 'pending.state': state }),
        save: (domain, data) => collection().updateOne(filter(domain), { $set: data }, { upsert: true }),
        remove: (domain) => collection().deleteOne(filter(domain)),
    };
}

module.exports = { createIntegrationRepository };
