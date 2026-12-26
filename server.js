const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const qrcode = require('./vendor/qrcode.js');
const {
  validateCredential,
  validateVaultEntry,
  validateId,
  validateLoginPassword
} = require('./validation.js');
const { JsonStore } = require('./lib/store.js');
const { createAuth, SESSION_TTL_MS } = require('./lib/auth.js');
const { resolveKey, encrypt, decrypt } = require('./lib/vault.js');
const { buildCredential, credentialValidity, publicCredential } = require('./lib/credentials.js');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const PUBLIC_HOST_SUFFIX = process.env.BASE44_PUBLIC_HOST_SUFFIX || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin1234';
const MAX_BODY_BYTES = 20 * 1024;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;

const auth = createAuth({ password: ADMIN_PASSWORD });
const vaultKey = resolveKey(DATA_DIR);
const credentialsStore = new JsonStore(path.join(DATA_DIR, 'credentials.json'));
const vaultStore = new JsonStore(path.join(DATA_DIR, 'vault.json'));
const verificationsStore = new JsonStore(path.join(DATA_DIR, 'verifications.json'));
const loginAttempts = new Map();

const STATIC_FILES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/verificar.html': 'verificar.html',
  '/verificar.js': 'verificar.js',
  '/script.js': 'script.js',
  '/styles.css': 'styles.css',
  '/validation.js': 'validation.js',
  '/favicon.svg': 'favicon.svg'
};

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml'
};

function sendJson(response, statusCode, payload, extraHeaders = {}) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  response.end(JSON.stringify(payload));
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    request.on('data', (chunk) => {
      size += chunk.length;

      if (size > MAX_BODY_BYTES) {
        request.destroy();
        reject(Object.assign(new Error('Request body is too large.'), { statusCode: 413 }));
        return;
      }

      chunks.push(chunk);
    });

    request.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { statusCode: 400 }));
      }
    });

    request.on('error', reject);
  });
}

function parseCookies(header) {
  const cookies = {};

  String(header || '')
    .split(';')
    .forEach((part) => {
      const index = part.indexOf('=');
      if (index === -1) return;
      const name = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      if (name) cookies[name] = decodeURIComponent(value);
    });

  return cookies;
}

function sessionToken(request) {
  return parseCookies(request.headers.cookie).sid;
}

function isAuthenticated(request) {
  return auth.hasSession(sessionToken(request));
}

function requireAuth(request, response) {
  if (isAuthenticated(request)) {
    return true;
  }

  sendJson(response, 401, { error: 'Tu sesión expiró. Vuelve a iniciar sesión.' });
  return false;
}

function publicBase(request) {
  if (PUBLIC_URL) {
    return PUBLIC_URL;
  }

  if (PUBLIC_HOST_SUFFIX) {
    return `https://3000-${PUBLIC_HOST_SUFFIX}`;
  }

  const protocol = request.headers['x-forwarded-proto'] || 'http';
  const host = request.headers.host || `localhost:${PORT}`;
  return `${protocol}://${host}`;
}

function clientIp(request) {
  const forwarded = String(request.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || request.socket.remoteAddress || 'desconocida';
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function credentialForClient(credential, request) {
  return {
    ...credential,
    validity: credentialValidity(credential, today()),
    verifyUrl: `${publicBase(request)}/verificar.html?t=${credential.token}`
  };
}

function sortedCredentials() {
  return credentialsStore
    .read()
    .slice()
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function loginAttemptKey(request) {
  return clientIp(request);
}

function isLoginBlocked(request) {
  const record = loginAttempts.get(loginAttemptKey(request));
  if (!record) return false;
  if (record.resetAt < Date.now()) {
    loginAttempts.delete(loginAttemptKey(request));
    return false;
  }
  return record.count >= LOGIN_MAX_ATTEMPTS;
}

function registerLoginFailure(request) {
  const key = loginAttemptKey(request);
  const record = loginAttempts.get(key);

  if (!record || record.resetAt < Date.now()) {
    loginAttempts.set(key, { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS });
    return;
  }

  record.count += 1;
}

function vaultEntryForClient(entry) {
  return {
    id: entry.id,
    service: entry.service,
    username: entry.username,
    url: entry.url || '',
    notes: entry.notes || '',
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt
  };
}

async function handleAuthApi(request, response, pathname) {
  if (pathname === '/api/session') {
    if (request.method !== 'GET') {
      sendJson(response, 405, { error: 'Method not allowed.' });
      return true;
    }

    sendJson(response, 200, { authenticated: isAuthenticated(request) });
    return true;
  }

  if (pathname === '/api/login') {
    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'Method not allowed.' });
      return true;
    }

    if (isLoginBlocked(request)) {
      sendJson(response, 429, { error: 'Demasiados intentos. Espera unos minutos antes de volver a intentar.' });
      return true;
    }

    const body = await readJsonBody(request);
    const password = validateLoginPassword(body.password);

    if (!password.valid) {
      sendJson(response, 400, { error: password.error });
      return true;
    }

    if (!auth.verifyPassword(password.value)) {
      registerLoginFailure(request);
      sendJson(response, 401, { error: 'Contraseña incorrecta.' });
      return true;
    }

    loginAttempts.delete(loginAttemptKey(request));
    const token = auth.createSession();
    const maxAge = Math.floor(SESSION_TTL_MS / 1000);

    sendJson(response, 200, { authenticated: true }, {
      'Set-Cookie': `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
    });
    return true;
  }

  if (pathname === '/api/logout') {
    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'Method not allowed.' });
      return true;
    }

    auth.destroySession(sessionToken(request));
    sendJson(response, 200, { authenticated: false }, {
      'Set-Cookie': 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'
    });
    return true;
  }

  return false;
}

async function handleCredentialApi(request, response, pathname) {
  if (pathname === '/api/credentials') {
    if (!requireAuth(request, response)) return;

    if (request.method === 'GET') {
      const credentials = sortedCredentials().map((credential) => credentialForClient(credential, request));
      sendJson(response, 200, { credentials });
      return;
    }

    if (request.method === 'POST') {
      const body = await readJsonBody(request);
      const result = validateCredential(body);

      if (!result.valid) {
        sendJson(response, 400, { error: result.error });
        return;
      }

      const takenTokens = new Set(credentialsStore.read().map((item) => item.token));
      const credential = buildCredential(result.value, takenTokens);
      await credentialsStore.update((items) => {
        items.unshift(credential);
        return credential;
      });

      sendJson(response, 201, { credential: credentialForClient(credential, request) });
      return;
    }

    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  const qrRoute = pathname.match(/^\/api\/credentials\/([^/]+)\/qr\.svg$/);

  if (qrRoute) {
    if (!requireAuth(request, response)) return;

    if (request.method !== 'GET') {
      sendJson(response, 405, { error: 'Method not allowed.' });
      return;
    }

    const id = validateId(qrRoute[1]);

    if (!id.valid) {
      sendJson(response, 400, { error: id.error });
      return;
    }

    const credential = credentialsStore.read().find((item) => item.id === id.value);

    if (!credential) {
      sendJson(response, 404, { error: 'Credencial no encontrada.' });
      return;
    }

    const verifyUrl = `${publicBase(request)}/verificar.html?t=${credential.token}`;
    const qr = qrcode(0, 'M');
    qr.addData(verifyUrl);
    qr.make();
    const svg = qr.createSvgTag(5, 2);

    response.writeHead(200, {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    response.end(svg);
    return;
  }

  const credentialRoute = pathname.match(/^\/api\/credentials\/([^/]+)$/);

  if (credentialRoute) {
    if (!requireAuth(request, response)) return;

    const id = validateId(credentialRoute[1]);

    if (!id.valid) {
      sendJson(response, 400, { error: id.error });
      return;
    }

    const credentials = credentialsStore.read();
    const index = credentials.findIndex((item) => item.id === id.value);

    if (index === -1) {
      sendJson(response, 404, { error: 'Credencial no encontrada.' });
      return;
    }

    if (request.method === 'PATCH') {
      const body = await readJsonBody(request);
      const result = validateCredential(body);

      if (!result.valid) {
        sendJson(response, 400, { error: result.error });
        return;
      }

      const updated = {
        ...credentials[index],
        ...result.value,
        updatedAt: new Date().toISOString()
      };

      await credentialsStore.update((items) => {
        const target = items.findIndex((item) => item.id === id.value);
        if (target !== -1) items[target] = updated;
        return updated;
      });

      sendJson(response, 200, { credential: credentialForClient(updated, request) });
      return;
    }

    if (request.method === 'DELETE') {
      await credentialsStore.update((items) => {
        const target = items.findIndex((item) => item.id === id.value);
        if (target !== -1) items.splice(target, 1);
        return true;
      });

      sendJson(response, 200, { deleted: id.value });
      return;
    }

    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  sendJson(response, 404, { error: 'Not found.' });
}

async function handleVaultApi(request, response, pathname) {
  if (pathname === '/api/vault') {
    if (!requireAuth(request, response)) return;

    if (request.method === 'GET') {
      sendJson(response, 200, { entries: vaultStore.read().map(vaultEntryForClient) });
      return;
    }

    if (request.method === 'POST') {
      const body = await readJsonBody(request);
      const result = validateVaultEntry(body, { requirePassword: true });

      if (!result.valid) {
        sendJson(response, 400, { error: result.error });
        return;
      }

      const now = new Date().toISOString();
      const entry = {
        id: crypto.randomUUID(),
        service: result.value.service,
        username: result.value.username,
        url: result.value.url,
        notes: result.value.notes,
        secret: encrypt(vaultKey, result.value.password),
        createdAt: now,
        updatedAt: now
      };

      await vaultStore.update((items) => {
        items.unshift(entry);
        return entry;
      });

      sendJson(response, 201, { entry: vaultEntryForClient(entry) });
      return;
    }

    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  const revealRoute = pathname.match(/^\/api\/vault\/([^/]+)\/reveal$/);

  if (revealRoute) {
    if (!requireAuth(request, response)) return;

    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'Method not allowed.' });
      return;
    }

    const id = validateId(revealRoute[1]);

    if (!id.valid) {
      sendJson(response, 400, { error: id.error });
      return;
    }

    const entry = vaultStore.read().find((item) => item.id === id.value);

    if (!entry) {
      sendJson(response, 404, { error: 'Entrada no encontrada.' });
      return;
    }

    try {
      sendJson(response, 200, { password: decrypt(vaultKey, entry.secret) });
    } catch (error) {
      console.error('Could not decrypt vault entry:', error.message);
      sendJson(response, 500, { error: 'No se pudo descifrar la contraseña guardada.' });
    }
    return;
  }

  const vaultRoute = pathname.match(/^\/api\/vault\/([^/]+)$/);

  if (vaultRoute) {
    if (!requireAuth(request, response)) return;

    const id = validateId(vaultRoute[1]);

    if (!id.valid) {
      sendJson(response, 400, { error: id.error });
      return;
    }

    const entries = vaultStore.read();
    const index = entries.findIndex((item) => item.id === id.value);

    if (index === -1) {
      sendJson(response, 404, { error: 'Entrada no encontrada.' });
      return;
    }

    if (request.method === 'PATCH') {
      const body = await readJsonBody(request);
      const result = validateVaultEntry(body, { requirePassword: false });

      if (!result.valid) {
        sendJson(response, 400, { error: result.error });
        return;
      }

      const updated = {
        ...entries[index],
        service: result.value.service,
        username: result.value.username,
        url: result.value.url,
        notes: result.value.notes,
        updatedAt: new Date().toISOString()
      };

      if (result.value.password.length > 0) {
        updated.secret = encrypt(vaultKey, result.value.password);
      }

      await vaultStore.update((items) => {
        const target = items.findIndex((item) => item.id === id.value);
        if (target !== -1) items[target] = updated;
        return updated;
      });

      sendJson(response, 200, { entry: vaultEntryForClient(updated) });
      return;
    }

    if (request.method === 'DELETE') {
      await vaultStore.update((items) => {
        const target = items.findIndex((item) => item.id === id.value);
        if (target !== -1) items.splice(target, 1);
        return true;
      });

      sendJson(response, 200, { deleted: id.value });
      return;
    }

    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  sendJson(response, 404, { error: 'Not found.' });
}

async function handleVerifyApi(request, response, pathname) {
  const match = pathname.match(/^\/api\/verify\/([^/]+)$/);

  if (!match) {
    sendJson(response, 404, { error: 'Not found.' });
    return;
  }

  if (request.method !== 'GET') {
    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  const token = match[1];
  const credential = /^[0-9a-f]{32}$/.test(token)
    ? credentialsStore.read().find((item) => item.token === token)
    : null;

  const reason = credential ? credentialValidity(credential, today()) : 'not_found';

  await verificationsStore.update((items) => {
    items.unshift({
      id: crypto.randomUUID(),
      credentialId: credential ? credential.id : null,
      credentialName: credential ? credential.name : 'Credencial desconocida',
      code: credential ? credential.code : '—',
      result: reason,
      at: new Date().toISOString(),
      ip: clientIp(request),
      userAgent: String(request.headers['user-agent'] || '').slice(0, 160)
    });

    if (items.length > 500) {
      items.length = 500;
    }

    return true;
  });

  if (!credential) {
    sendJson(response, 200, { found: false, valid: false, reason: 'not_found' });
    return;
  }

  sendJson(response, 200, publicCredential(credential, today()));
}

async function handleStatsApi(request, response) {
  if (!requireAuth(request, response)) return;

  if (request.method !== 'GET') {
    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  const day = today();
  const credentials = credentialsStore.read();
  const validity = credentials.map((credential) => credentialValidity(credential, day));
  const expiringLimit = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const verifications = verificationsStore.read();

  sendJson(response, 200, {
    stats: {
      credentials: credentials.length,
      active: validity.filter((value) => value === 'valid').length,
      revoked: validity.filter((value) => value === 'revoked').length,
      expiringSoon: credentials.filter((credential, index) => validity[index] === 'valid' && credential.validTo <= expiringLimit).length,
      vaultEntries: vaultStore.read().length,
      verificationsToday: verifications.filter((entry) => String(entry.at).slice(0, 10) === day).length
    }
  });
}

async function handleApi(request, response, pathname) {
  if (await handleAuthApi(request, response, pathname)) {
    return;
  }

  if (pathname.startsWith('/api/credentials')) {
    await handleCredentialApi(request, response, pathname);
    return;
  }

  if (pathname.startsWith('/api/vault')) {
    await handleVaultApi(request, response, pathname);
    return;
  }

  if (pathname === '/api/stats') {
    await handleStatsApi(request, response);
    return;
  }

  if (pathname === '/api/verifications') {
    if (!requireAuth(request, response)) return;

    if (request.method !== 'GET') {
      sendJson(response, 405, { error: 'Method not allowed.' });
      return;
    }

    sendJson(response, 200, { verifications: verificationsStore.read().slice(0, 100) });
    return;
  }

  if (pathname.startsWith('/api/verify/')) {
    await handleVerifyApi(request, response, pathname);
    return;
  }

  sendJson(response, 404, { error: 'Not found.' });
}

function serveStatic(request, response, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Method not allowed');
    return;
  }

  const fileName = STATIC_FILES[pathname];

  if (!fileName) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  const filePath = path.join(ROOT, fileName);

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }

    response.writeHead(200, {
      'Content-Type': CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin'
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  });
}

const server = http.createServer((request, response) => {
  let pathname;

  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch (error) {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Bad request');
    return;
  }

  if (pathname.startsWith('/api/')) {
    handleApi(request, response, pathname).catch((error) => {
      if (!error.statusCode) {
        console.error('Unexpected API error:', error);
      }
      sendJson(response, error.statusCode || 500, {
        error: error.statusCode ? error.message : 'Internal server error.'
      });
    });
    return;
  }

  serveStatic(request, response, pathname);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Credentials app listening on port ${PORT} (data dir: ${DATA_DIR})`);
});
