const mongoose = require('mongoose');
const ChatbotSettings = require('../../models/chatbotSettings');
const ChatbotAccount = require('../../models/chatbotAccount');
const ChatbotPlatform = require('../../models/chatbotPlatform');
const ChatbotUsage = require('../../models/chatbotUsage');
const ChatbotDiscount = require('../../models/chatbotDiscount');
const ConfigDataSchema = require('../../models/configData');

const getConfigModel = () => mongoose.models.Config || mongoose.model('Config', ConfigDataSchema, 'configuration');

const usageKey = (domain, month) => ({ domain, month });
const addUsage = (domain, month, inc) => ChatbotUsage.updateOne(usageKey(domain, month), { $inc: inc }, { upsert: true });

module.exports = {
    getAccount: (domain) => ChatbotAccount.findOne({ domain }).lean(),
    getUsage: (domain, month) => ChatbotUsage.findOne(usageKey(domain, month)).lean(),
    takeIncluded: async (domain, month, limit) => {
        await ChatbotUsage.init();
        await ChatbotUsage.updateOne(usageKey(domain, month), { $setOnInsert: usageKey(domain, month) }, { upsert: true })
            .catch((error) => { if (error.code !== 11000) throw error; });
        const result = await ChatbotUsage.updateOne({ ...usageKey(domain, month), included: { $lt: limit } }, { $inc: { included: 1 } });
        return result.modifiedCount === 1;
    },
    takeCredit: async (domain, month) => {
        const result = await ChatbotAccount.updateOne({ domain, credits: { $gt: 0 } }, { $inc: { credits: -1 } });
        if (result.modifiedCount !== 1) return false;
        await addUsage(domain, month, { extra: 1 });
        return true;
    },
    giveBack: async (domain, month, source) => {
        await addUsage(domain, month, { [source]: -1 });
        if (source === 'extra') await ChatbotAccount.updateOne({ domain }, { $inc: { credits: 1 } });
    },
    addTokens: (domain, month, { inputTokens = 0, outputTokens = 0 }) => addUsage(domain, month, { inputTokens, outputTokens }),
    addEvent: (domain, month, field, amount = 1) => addUsage(domain, month, { [field]: amount }),
    listAccounts: () => ChatbotAccount.find().lean(),
    listUsage: (months) => ChatbotUsage.find({ month: { $in: months } }).lean(),
    // Devuelve false si la referencia de pago ya se había registrado.
    addRecharge: async (domain, recharge) => {
        await ChatbotAccount.init();
        await ChatbotAccount.updateOne({ domain }, { $setOnInsert: { domain } }, { upsert: true })
            .catch((error) => { if (error.code !== 11000) throw error; });
        const result = await ChatbotAccount.updateOne(
            { domain, 'recharges.reference': { $ne: recharge.reference } },
            { $inc: { credits: recharge.credits }, $push: { recharges: recharge } },
        );
        return result.modifiedCount === 1;
    },
    saveAccount: (domain, data) => ChatbotAccount.updateOne({ domain }, { $set: data }, { upsert: true }),
    getPlatform: () => ChatbotPlatform.findOne({ key: 'default' }).lean(),
    savePlatform: (data) => ChatbotPlatform.findOneAndUpdate({ key: 'default' }, { $set: data }, { new: true, upsert: true, setDefaultsOnInsert: true }).lean(),
    // Otro bot no puede escribirle a quienes vincularon el anterior.
    unlinkAllTelegram: () => ChatbotSettings.updateMany({}, { $set: { telegramChatId: null, telegramLinkCode: null } }),
    countTelegramLinks: () => ChatbotSettings.countDocuments({ telegramChatId: { $ne: null } }),
    getSettings: (domain) => ChatbotSettings.findOne({ domain }).lean(),
    saveSettings: (domain, data) => ChatbotSettings.findOneAndUpdate(
        { domain },
        { $set: data },
        { new: true, upsert: true, setDefaultsOnInsert: true },
    ).lean(),
    createDiscount: (item) => ChatbotDiscount.create(item),
    getDiscount: (id) => ChatbotDiscount.findById(id).lean(),
    findDiscount: (query) => ChatbotDiscount.findOne(query).sort({ createdAt: -1 }).lean(),
    findDiscountByMessage: (chatId, messageId) => ChatbotDiscount.findOne({ chatId, messageId }).lean(),
    updateDiscount: (id, patch) => ChatbotDiscount.updateOne({ _id: id }, { $set: patch }),
    // Solo se decide una vez, aunque lleguen dos toques a la vez.
    decideDiscount: async (id, patch) => (await ChatbotDiscount.updateOne({ _id: id, status: 'pending' }, { $set: patch })).modifiedCount === 1,
    removeDiscount: (id) => ChatbotDiscount.deleteOne({ _id: id }),
    findSettingsByLinkCode: (code) => ChatbotSettings.findOne({ telegramLinkCode: code }).lean(),
    getConfig: (domain) => getConfigModel().findOne({ domain }).lean(),
};
