// Arranque común de la API y del chatbot cuando corre aparte.
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const connectDB = require('./config/db');

const localEnvPath = path.resolve(__dirname, '.env');
const parentEnvPath = path.resolve(__dirname, '../.env');

require('dotenv').config({
    path: process.env.DOTENV_CONFIG_PATH || (fs.existsSync(localEnvPath) ? localEnvPath : parentEnvPath),
});

function createServer() {
    connectDB();

    const app = express();
    // Detrás de un proxy, TRUST_PROXY=1 hace que el límite por visitante use su IP real.
    if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));

    app.use(cors());
    app.use(bodyParser.json());
    return app;
}

// Con varias instancias, solo una debe escuchar Telegram.
function listenTelegram(chatbot) {
    if (process.env.CHATBOT_TELEGRAM_POLLING !== 'false') chatbot.listenTelegram();
}

module.exports = { createServer, listenTelegram };
