// El chatbot como proceso aparte: si se cae, la configuración de las tiendas sigue en pie.
// Debe correr una sola instancia (límites y catálogo en memoria, un solo lector de Telegram).
const mongoose = require('mongoose');
const { createServer, listenTelegram } = require('./server');
const { createChatbotRouter } = require('./routes/chatbotRoutes');

const app = createServer();
const port = process.env.CHATBOT_PORT || 7001;

// Para comprobar desde fuera que el proceso vive y llega a la base.
app.get('/api/chatbot/health', (req, res) => {
    const ok = mongoose.connection.readyState === 1;
    res.status(ok ? 200 : 503).json({ status: ok });
});

const chatbot = createChatbotRouter();
app.use('/api/chatbot', chatbot);

app.listen(port, () => {
    console.log(`Chatbot is running on http://localhost:${port}`);
    listenTelegram(chatbot);
});
