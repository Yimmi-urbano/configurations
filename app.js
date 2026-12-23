const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const connectDB = require('./config/db');
const configRoutes = require('./routes/configRoutes');
const { createChatbotRouter } = require('./routes/chatbotRoutes');
const { createPlatformRouter } = require('./routes/platformRoutes');

const localEnvPath = path.resolve(__dirname, '.env');
const parentEnvPath = path.resolve(__dirname, '../.env');

require('dotenv').config({
    path: process.env.DOTENV_CONFIG_PATH || (fs.existsSync(localEnvPath) ? localEnvPath : parentEnvPath),
});

const app = express();
const port = process.env.PORT || 7000;

connectDB();

// Detrás de un proxy, TRUST_PROXY=1 hace que el límite por visitante use su IP real.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));

app.use(cors());
app.use(bodyParser.json());

const chatbot = createChatbotRouter();
app.use('/api/chatbot', chatbot);
app.use('/api/platform', createPlatformRouter());
app.use('/api', configRoutes);

app.listen(port, () => {
    console.log(`Server is running on http://localhost:${port}`);
    // Con varias instancias, solo una debe escuchar Telegram.
    if (process.env.CHATBOT_TELEGRAM_POLLING !== 'false') chatbot.listenTelegram();
});
