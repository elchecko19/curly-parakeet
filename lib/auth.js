const crypto = require('crypto');

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

// Single-admin authentication: the configured password is hashed once at boot
// with scrypt and compared in constant time. Sessions live in memory, so a
// server restart simply asks for the password again.
function createAuth(options) {
  const password = String(options.password);
  const salt = crypto.randomBytes(16);
  const expected = crypto.scryptSync(password, salt, 64);
  const sessions = new Map();

  function verifyPassword(candidate) {
    if (typeof candidate !== 'string' || candidate.length === 0) {
      return false;
    }

    const actual = crypto.scryptSync(candidate, salt, 64);
    return crypto.timingSafeEqual(actual, expected);
  }

  function createSession() {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, Date.now() + SESSION_TTL_MS);
    return token;
  }

  function hasSession(token) {
    if (typeof token !== 'string') {
      return false;
    }

    const expiresAt = sessions.get(token);

    if (!expiresAt) {
      return false;
    }

    if (expiresAt < Date.now()) {
      sessions.delete(token);
      return false;
    }

    return true;
  }

  function destroySession(token) {
    sessions.delete(token);
  }

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [token, expiresAt] of sessions) {
      if (expiresAt < now) {
        sessions.delete(token);
      }
    }
  }, 10 * 60 * 1000);
  cleanup.unref();

  return { verifyPassword, createSession, hasSession, destroySession };
}

module.exports = { createAuth, SESSION_TTL_MS };
