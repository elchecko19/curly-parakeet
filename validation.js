// Shared format rules for the credentials app. Loaded by the browser
// (window.CredValidation) and required by the Node server (module.exports), so
// the client and the server always enforce exactly the same rules.
(function (root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.CredValidation = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

  const CREDENTIAL_TYPES = ['empleado', 'visitante', 'contratista', 'proveedor'];
  const CREDENTIAL_STATUSES = ['active', 'revoked'];

  function normalizeText(value) {
    return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  }

  function validateText(value, label, options = {}) {
    const required = Boolean(options.required);
    const min = options.min || 0;
    const max = options.max || 200;

    if (typeof value !== 'string') {
      return required
        ? { valid: false, error: `${label} es obligatorio.` }
        : { valid: true, value: '' };
    }

    const text = normalizeText(value);

    if (text.length === 0) {
      return required
        ? { valid: false, error: `${label} es obligatorio.` }
        : { valid: true, value: '' };
    }

    if (text.length < min) {
      return { valid: false, error: `${label} debe tener al menos ${min} caracteres.` };
    }

    if (text.length > max) {
      return { valid: false, error: `${label} no puede superar ${max} caracteres.` };
    }

    if (CONTROL_CHARACTERS.test(text)) {
      return { valid: false, error: `${label} no puede contener caracteres de control.` };
    }

    return { valid: true, value: text };
  }

  function isValidDate(value) {
    if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
      return false;
    }

    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function validateCredential(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { valid: false, error: 'Los datos de la credencial no son válidos.' };
    }

    const name = validateText(input.name, 'El nombre', { required: true, min: 2, max: 80 });
    if (!name.valid) return name;

    const role = validateText(input.role, 'El cargo', { required: true, min: 2, max: 60 });
    if (!role.valid) return role;

    const company = validateText(input.company, 'La empresa', { max: 80 });
    if (!company.valid) return company;

    const notes = validateText(input.notes, 'Las notas', { max: 300 });
    if (!notes.valid) return notes;

    const type = input.type === undefined ? 'empleado' : input.type;
    if (!CREDENTIAL_TYPES.includes(type)) {
      return { valid: false, error: 'El tipo de credencial no es válido.' };
    }

    const status = input.status === undefined ? 'active' : input.status;
    if (!CREDENTIAL_STATUSES.includes(status)) {
      return { valid: false, error: 'El estado de la credencial no es válido.' };
    }

    const email = normalizeText(input.email);
    if (email.length > 120) {
      return { valid: false, error: 'El correo electrónico es demasiado largo.' };
    }
    if (email.length > 0 && !EMAIL_PATTERN.test(email)) {
      return { valid: false, error: 'El correo electrónico no es válido.' };
    }

    if (!isValidDate(input.validFrom)) {
      return { valid: false, error: 'La fecha de inicio no es válida.' };
    }

    if (!isValidDate(input.validTo)) {
      return { valid: false, error: 'La fecha de fin no es válida.' };
    }

    if (input.validTo < input.validFrom) {
      return { valid: false, error: 'La fecha de fin debe ser posterior a la fecha de inicio.' };
    }

    return {
      valid: true,
      value: {
        name: name.value,
        role: role.value,
        type,
        company: company.value,
        email,
        notes: notes.value,
        validFrom: input.validFrom,
        validTo: input.validTo,
        status
      }
    };
  }

  function validateVaultEntry(input, options = {}) {
    const requirePassword = options.requirePassword !== false;

    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { valid: false, error: 'Los datos de la entrada no son válidos.' };
    }

    const service = validateText(input.service, 'El servicio', { required: true, min: 1, max: 80 });
    if (!service.valid) return service;

    const username = validateText(input.username, 'El usuario', { required: true, min: 1, max: 120 });
    if (!username.valid) return username;

    const url = validateText(input.url, 'La URL', { max: 200 });
    if (!url.valid) return url;

    const notes = validateText(input.notes, 'Las notas', { max: 300 });
    if (!notes.valid) return notes;

    if (typeof input.password !== 'string') {
      return requirePassword
        ? { valid: false, error: 'La contraseña es obligatoria.' }
        : { valid: true, value: { service: service.value, username: username.value, url: url.value, notes: notes.value, password: '' } };
    }

    if (input.password.length === 0) {
      if (requirePassword) {
        return { valid: false, error: 'La contraseña es obligatoria.' };
      }

      return {
        valid: true,
        value: { service: service.value, username: username.value, url: url.value, notes: notes.value, password: '' }
      };
    }

    if (input.password.length > 200) {
      return { valid: false, error: 'La contraseña no puede superar 200 caracteres.' };
    }

    return {
      valid: true,
      value: { service: service.value, username: username.value, url: url.value, notes: notes.value, password: input.password }
    };
  }

  function validateLoginPassword(value) {
    if (typeof value !== 'string' || value.length === 0) {
      return { valid: false, error: 'La contraseña es obligatoria.' };
    }

    if (value.length > 200) {
      return { valid: false, error: 'La contraseña no es válida.' };
    }

    return { valid: true, value };
  }

  function validateId(value) {
    if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
      return { valid: false, error: 'El identificador no es válido.' };
    }

    return { valid: true, value };
  }

  return {
    CREDENTIAL_TYPES,
    CREDENTIAL_STATUSES,
    normalizeText,
    isValidDate,
    validateCredential,
    validateVaultEntry,
    validateLoginPassword,
    validateId
  };
});
