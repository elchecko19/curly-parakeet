const crypto = require('crypto');

function makeCode(token) {
  return `CRD-${token.slice(0, 6).toUpperCase()}`;
}

function buildCredential(value, takenTokens = new Set()) {
  const now = new Date().toISOString();
  let token = crypto.randomBytes(16).toString('hex');

  while (takenTokens.has(token)) {
    token = crypto.randomBytes(16).toString('hex');
  }

  return {
    id: crypto.randomUUID(),
    token,
    code: makeCode(token),
    ...value,
    createdAt: now,
    updatedAt: now
  };
}

// Returns 'valid' | 'revoked' | 'expired' | 'not_yet' for a given ISO day.
function credentialValidity(credential, today) {
  if (credential.status === 'revoked') {
    return 'revoked';
  }

  const day = today || new Date().toISOString().slice(0, 10);

  if (credential.validTo < day) {
    return 'expired';
  }

  if (credential.validFrom > day) {
    return 'not_yet';
  }

  return 'valid';
}

// Public shape used by the QR verification page: enough to prove the
// credential, nothing sensitive (no email, notes or token).
function publicCredential(credential, today) {
  const reason = credentialValidity(credential, today);

  return {
    found: true,
    valid: reason === 'valid',
    reason,
    credential: {
      name: credential.name,
      role: credential.role,
      type: credential.type,
      company: credential.company || '',
      code: credential.code,
      validFrom: credential.validFrom,
      validTo: credential.validTo,
      status: credential.status
    }
  };
}

module.exports = { buildCredential, credentialValidity, publicCredential, makeCode };
