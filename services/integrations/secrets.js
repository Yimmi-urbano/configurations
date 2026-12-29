const crypto = require('crypto');

// Las claves de las tiendas conectadas se guardan cifradas (AES-256-GCM).
function createSecretBox(secret) {
    if (String(secret || '').length < 32) return null;
    const key = crypto.createHash('sha256').update(secret).digest();

    return {
        seal(value) {
            const iv = crypto.randomBytes(12);
            const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
            const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
            return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64')).join('.');
        },
        open(sealed) {
            const [iv, tag, data] = String(sealed).split('.').map((part) => Buffer.from(part, 'base64'));
            const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
            decipher.setAuthTag(tag);
            return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'));
        },
    };
}

module.exports = { createSecretBox };
