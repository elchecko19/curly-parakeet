const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// AES-256-GCM key for the password vault. VAULT_KEY wins when provided (any
// string, normalized with SHA-256); otherwise a random key is generated once
// and kept next to the data with owner-only permissions.
function resolveKey(dataDir) {
  if (process.env.VAULT_KEY) {
    return crypto.createHash('sha256').update(process.env.VAULT_KEY).digest();
  }

  const keyPath = path.join(dataDir, '.vault-key');

  try {
    const existing = fs.readFileSync(keyPath);
    if (existing.length === 32) {
      return existing;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }

  const key = crypto.randomBytes(32);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(keyPath, key, { mode: 0o600 });
  return key;
}

function encrypt(key, plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);

  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}

function decrypt(key, payload) {
  if (!payload || typeof payload.iv !== 'string' || typeof payload.tag !== 'string' || typeof payload.data !== 'string') {
    throw new Error('Stored secret is not readable.');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));

  return Buffer.concat([
    decipher.update(Buffer.from(payload.data, 'base64')),
    decipher.final()
  ]).toString('utf8');
}

module.exports = { resolveKey, encrypt, decrypt };
