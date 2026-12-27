const { createServer, listenTelegram } = require('./server');
const configRoutes = require('./routes/configRoutes');
const { createChatbotRouter } = require('./routes/chatbotRoutes');
const { createPlatformRouter } = require('./routes/platformRoutes');

const app = createServer();
const port = process.env.PORT || 7000;

// CHATBOT_STANDALONE=true: el chatbot lo atiende chatbot.js en su propio proceso.
const chatbot = process.env.CHATBOT_STANDALONE === 'true' ? null : createChatbotRouter();
if (chatbot) app.use('/api/chatbot', chatbot);
app.use('/api/platform', createPlatformRouter());
app.use('/api', configRoutes);

app.listen(port, () => {
    console.log(`Server is running on http://localhost:${port}`);
    if (chatbot) listenTelegram(chatbot);
});
