const crypto = require('crypto');

// Las claves de los proveedores se guardan cifradas (AES-256-GCM) con CHATBOT_SECRET.
function deriveKey(secret) {
    if (!secret || secret.length < 32) {
        const error = new Error('Falta CHATBOT_SECRET (mínimo 32 caracteres) en el servidor.');
        error.statusCode = 500;
        throw error;
    }
    return crypto.createHash('sha256').update(secret).digest();
}

function encrypt(plain, secret) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(secret), iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64')).join('.');
}

function decrypt(value, secret) {
    const [iv, tag, data] = String(value).split('.').map((part) => Buffer.from(part, 'base64'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt };
