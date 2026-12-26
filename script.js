const { validateCredential, validateVaultEntry } = window.CredValidation;

const TYPE_LABELS = {
  empleado: 'Empleado',
  visitante: 'Visitante',
  contratista: 'Contratista',
  proveedor: 'Proveedor'
};

const VALIDITY_LABELS = {
  valid: 'Vigente',
  revoked: 'Revocada',
  expired: 'Expirada',
  not_yet: 'Aún no vigente'
};

const RESULT_LABELS = {
  valid: 'Válida',
  revoked: 'Revocada',
  expired: 'Expirada',
  not_yet: 'Aún no vigente',
  not_found: 'No encontrada'
};

const TYPE_HUES = {
  empleado: 240,
  visitante: 190,
  contratista: 32,
  proveedor: 285
};

const VIEW_META = {
  dashboard: {
    eyebrow: 'Administración',
    title: 'Panel',
    subtitle: 'Resumen de tu operación de credenciales.',
    primary: 'Nueva credencial'
  },
  credentials: {
    eyebrow: 'Emisión',
    title: 'Credenciales',
    subtitle: 'Emite y controla las credenciales digitales del equipo.',
    primary: 'Nueva credencial'
  },
  vault: {
    eyebrow: 'Seguridad',
    title: 'Bóveda de contraseñas',
    subtitle: 'Accesos guardados y cifrados para el administrador.',
    primary: 'Nueva entrada'
  },
  verifications: {
    eyebrow: 'Bitácora',
    title: 'Verificaciones',
    subtitle: 'Cada escaneo de un código QR queda registrado aquí.',
    primary: null
  }
};

const state = {
  credentials: [],
  vault: [],
  verifications: [],
  stats: null,
  view: 'dashboard',
  credentialQuery: '',
  credentialType: 'all',
  credentialStatus: 'all',
  vaultQuery: '',
  editingCredentialId: null,
  editingVaultId: null,
  revealed: {},
  confirmResolve: null,
  toastTimer: null
};

const $ = (id) => document.getElementById(id);

/* Helpers */
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[character];
  });
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.charAt(0)).join('').toUpperCase() || '?';
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function timeAgo(value) {
  const date = new Date(value);
  const diff = Date.now() - date.getTime();
  if (Number.isNaN(diff)) return '—';
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `hace ${days} d`;
  return formatDate(value);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await response.json().catch(() => ({}));

  if (response.status === 401) {
    if (!url.startsWith('/api/login')) {
      showLogin();
    }
    throw new Error(data.error || 'Tu sesión expiró. Vuelve a iniciar sesión.');
  }

  if (!response.ok) {
    throw new Error(data.error || 'No se pudo completar la operación.');
  }

  return data;
}

function showToast(message, isError = false) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.toggle('is-error', Boolean(isError));
  toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 3200);
}

function showFormError(id, message) {
  const element = $(id);
  element.textContent = message;
  element.hidden = false;
}

function clearFormError(id) {
  const element = $(id);
  element.textContent = '';
  element.hidden = true;
}

async function copyText(text, message = 'Copiado al portapapeles.') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(message);
  } catch (error) {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    document.execCommand('copy');
    document.body.removeChild(field);
    showToast(message);
  }
}

/* Modals */
function openModal(id) {
  const modal = $(id);
  if (!modal) return;
  modal.hidden = false;
  document.body.classList.add('modal-open');
}

function closeModal(id) {
  const modal = $(id);
  if (!modal) return;
  modal.hidden = true;

  if (id === 'confirm-modal' && state.confirmResolve) {
    const resolve = state.confirmResolve;
    state.confirmResolve = null;
    resolve(false);
  }

  if (!document.querySelector('.modal:not([hidden])')) {
    document.body.classList.remove('modal-open');
  }
}

function closeAllModals() {
  document.querySelectorAll('.modal').forEach((modal) => {
    modal.hidden = true;
  });
  document.body.classList.remove('modal-open');
}

function askConfirm(options) {
  return new Promise((resolve) => {
    state.confirmResolve = resolve;
    $('confirm-title').textContent = options.title;
    $('confirm-message').textContent = options.message;
    const accept = $('confirm-accept');
    accept.textContent = options.acceptLabel || 'Eliminar';
    accept.className = `btn ${options.danger === false ? 'btn-primary' : 'btn-danger'}`;
    openModal('confirm-modal');
    accept.focus();
  });
}

function resolveConfirm(value) {
  const resolve = state.confirmResolve;
  state.confirmResolve = null;
  closeModal('confirm-modal');
  if (resolve) resolve(value);
}

/* Auth */
function showLogin() {
  closeAllModals();
  $('app-view').hidden = true;
  $('login-view').hidden = false;
  setTimeout(() => $('login-password').focus(), 50);
}

async function enterApp() {
  $('login-view').hidden = true;
  $('app-view').hidden = false;
  $('login-password').value = '';
  clearFormError('login-error');
  await loadData();
  setView('dashboard');
}

async function loadData() {
  const [credentialsData, vaultData, verificationsData, statsData] = await Promise.all([
    api('/api/credentials'),
    api('/api/vault'),
    api('/api/verifications'),
    api('/api/stats')
  ]);

  state.credentials = credentialsData.credentials;
  state.vault = vaultData.entries;
  state.verifications = verificationsData.verifications;
  state.stats = statsData.stats;
  state.revealed = {};
  renderAll();
}

/* Views */
function setView(view) {
  const meta = VIEW_META[view] || VIEW_META.dashboard;
  state.view = view;

  document.querySelectorAll('.nav-item').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.view === view);
  });

  document.querySelectorAll('.view').forEach((section) => {
    section.hidden = section.id !== `view-${view}`;
  });

  $('view-eyebrow').textContent = meta.eyebrow;
  $('view-title').textContent = meta.title;
  $('view-subtitle').textContent = meta.subtitle;

  const primary = $('primary-action');
  primary.hidden = !meta.primary;
  if (meta.primary) {
    primary.textContent = meta.primary;
  }

  renderAll();
}

function renderAll() {
  renderStats();
  renderRecent();
  renderCredentials();
  renderVault();
  renderVerifications();
}

function renderStats() {
  const stats = state.stats || {
    credentials: 0,
    active: 0,
    revoked: 0,
    expiringSoon: 0,
    vaultEntries: 0,
    verificationsToday: 0
  };

  $('stat-credentials').textContent = stats.credentials;
  $('stat-credentials-foot').textContent =
    stats.credentials === 1 ? '1 credencial registrada' : `${stats.credentials} credenciales registradas`;
  $('stat-active').textContent = stats.active;
  $('stat-active-foot').textContent = stats.revoked
    ? `${stats.revoked} ${stats.revoked === 1 ? 'revocada' : 'revocadas'}`
    : 'Listas para verificarse';
  $('stat-expiring').textContent = stats.expiringSoon;
  $('stat-vault').textContent = stats.vaultEntries;
  $('stat-vault-foot').textContent = `${stats.verificationsToday} ${
    stats.verificationsToday === 1 ? 'verificación hoy' : 'verificaciones hoy'
  }`;
}

function renderRecent() {
  const list = $('recent-list');
  const items = state.verifications.slice(0, 6);

  if (items.length === 0) {
    list.innerHTML =
      '<li class="activity-item"><span class="activity-body"><span>Sin verificaciones todavía. Escanea el QR de una credencial para empezar.</span></span></li>';
    return;
  }

  list.innerHTML = items
    .map((entry) => {
      const isBad = entry.result === 'revoked' || entry.result === 'not_found';
      const isWarn = entry.result === 'expired' || entry.result === 'not_yet';
      const toneClass = isBad ? 'is-bad' : isWarn ? 'is-warn' : '';
      const mark = isBad ? '!' : isWarn ? '…' : '✓';

      return `<li class="activity-item">
        <span class="activity-dot ${toneClass}">${mark}</span>
        <span class="activity-body">
          <strong>${esc(entry.credentialName)}</strong>
          <span>${esc(RESULT_LABELS[entry.result] || entry.result)} · ${esc(entry.code)}</span>
        </span>
        <span class="activity-time">${esc(timeAgo(entry.at))}</span>
      </li>`;
    })
    .join('');
}

function filteredCredentials() {
  const query = state.credentialQuery.trim().toLowerCase();

  return state.credentials.filter((credential) => {
    if (state.credentialType !== 'all' && credential.type !== state.credentialType) return false;
    if (state.credentialStatus !== 'all' && credential.validity !== state.credentialStatus) return false;
    if (!query) return true;

    const haystack = [credential.name, credential.role, credential.code, credential.company, credential.email]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

function credentialCardMarkup(credential) {
  const hue = TYPE_HUES[credential.type] || 240;
  const toggleLabel = credential.status === 'revoked' ? 'Reactivar' : 'Revocar';

  return `<article class="cred-card" data-id="${esc(credential.id)}">
    <div class="cred-card-top">
      <span class="cred-avatar" style="--hue:${hue}">${esc(initials(credential.name))}</span>
      <span class="status-pill status-${esc(credential.validity)}">${esc(
        VALIDITY_LABELS[credential.validity] || credential.validity
      )}</span>
    </div>
    <h3>${esc(credential.name)}</h3>
    <p class="cred-role">${esc(credential.role)}${credential.company ? ` · ${esc(credential.company)}` : ''}</p>
    <div class="cred-meta">
      <span class="chip">${esc(TYPE_LABELS[credential.type] || credential.type)}</span>
      <span class="mono">${esc(credential.code)}</span>
    </div>
    <div class="cred-actions">
      <button class="cred-action" data-action="card" type="button">Tarjeta</button>
      <button class="cred-action" data-action="edit" type="button">Editar</button>
      <button class="cred-action" data-action="toggle" type="button">${toggleLabel}</button>
      <button class="cred-action is-danger push-right" data-action="delete" type="button">Eliminar</button>
    </div>
  </article>`;
}

function renderCredentials() {
  const items = filteredCredentials();
  const grid = $('credentials-grid');
  const empty = $('credentials-empty');

  $('credentials-count').textContent = `${items.length} de ${state.credentials.length}`;
  grid.innerHTML = items.map(credentialCardMarkup).join('');
  grid.hidden = items.length === 0;
  empty.hidden = items.length > 0;
}

function filteredVault() {
  const query = state.vaultQuery.trim().toLowerCase();

  return state.vault.filter((entry) => {
    if (!query) return true;
    return `${entry.service} ${entry.username}`.toLowerCase().includes(query);
  });
}

function vaultRowMarkup(entry) {
  const revealed = state.revealed[entry.id];
  const safeUrl = /^https?:\/\//i.test(entry.url || '') ? entry.url : '';

  return `<div class="vault-item" data-id="${esc(entry.id)}">
    <span class="vault-service">
      <strong>${esc(entry.service)}</strong>
      ${safeUrl ? `<a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">${esc(safeUrl)}</a>` : ''}
    </span>
    <span class="vault-user">${esc(entry.username)}</span>
    <span class="vault-secret">
      <code>${revealed ? esc(revealed) : '••••••••'}</code>
      <button class="reveal-btn" data-vault-action="reveal" type="button">${revealed ? 'Ocultar' : 'Ver'}</button>
      <button class="reveal-btn" data-vault-action="copy" type="button">Copiar</button>
    </span>
    <span class="vault-updated">${esc(formatDateTime(entry.updatedAt))}</span>
    <span class="vault-actions">
      <button class="icon-btn" data-vault-action="edit" type="button" title="Editar" aria-label="Editar ${esc(entry.service)}">✎</button>
      <button class="icon-btn" data-vault-action="delete" type="button" title="Eliminar" aria-label="Eliminar ${esc(entry.service)}">✕</button>
    </span>
  </div>`;
}

function renderVault() {
  const items = filteredVault();
  const list = $('vault-list');
  const empty = $('vault-empty');

  $('vault-count').textContent = `${items.length} de ${state.vault.length}`;
  list.innerHTML = items.map(vaultRowMarkup).join('');
  list.hidden = items.length === 0;
  empty.hidden = items.length > 0;
}

function renderVerifications() {
  const list = $('verifications-list');
  const empty = $('verifications-empty');
  const items = state.verifications;

  empty.hidden = items.length > 0;
  list.hidden = items.length === 0;

  list.innerHTML = items
    .map((entry) => {
      const statusClass =
        entry.result === 'valid'
          ? 'status-valid'
          : entry.result === 'revoked' || entry.result === 'not_found'
          ? 'status-revoked'
          : 'status-expired';

      return `<div class="verification-item">
        <span><strong>${esc(entry.credentialName)}</strong><small>${esc(RESULT_LABELS[entry.result] || entry.result)}</small></span>
        <span class="col-code mono">${esc(entry.code)}</span>
        <span><span class="status-pill ${statusClass}">${esc(RESULT_LABELS[entry.result] || entry.result)}</span></span>
        <span class="col-date">${esc(formatDateTime(entry.at))}</span>
        <span class="col-origin verification-origin">${esc(entry.ip || '—')}</span>
      </div>`;
    })
    .join('');
}

/* Credential actions */
function openCredentialModal(credential) {
  state.editingCredentialId = credential ? credential.id : null;
  $('credential-modal-title').textContent = credential ? 'Editar credencial' : 'Nueva credencial';
  $('credential-form').reset();
  clearFormError('credential-error');
  $('credential-status-field').hidden = !credential;

  const today = new Date().toISOString().slice(0, 10);
  const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  $('credential-name').value = credential ? credential.name : '';
  $('credential-role').value = credential ? credential.role : '';
  $('credential-type').value = credential ? credential.type : 'empleado';
  $('credential-company').value = credential ? credential.company : '';
  $('credential-email').value = credential ? credential.email : '';
  $('credential-valid-from').value = credential ? credential.validFrom : today;
  $('credential-valid-to').value = credential ? credential.validTo : nextYear;
  $('credential-notes').value = credential ? credential.notes : '';
  $('credential-status').value = credential ? credential.status : 'active';

  openModal('credential-modal');
  setTimeout(() => $('credential-name').focus(), 40);
}

async function submitCredential(event) {
  event.preventDefault();
  clearFormError('credential-error');

  const editingId = state.editingCredentialId;
  const input = {
    name: $('credential-name').value,
    role: $('credential-role').value,
    type: $('credential-type').value,
    company: $('credential-company').value,
    email: $('credential-email').value,
    validFrom: $('credential-valid-from').value,
    validTo: $('credential-valid-to').value,
    notes: $('credential-notes').value,
    status: editingId ? $('credential-status').value : 'active'
  };

  const result = validateCredential(input);

  if (!result.valid) {
    showFormError('credential-error', result.error);
    return;
  }

  const submit = $('credential-form').querySelector('button[type="submit"]');
  submit.disabled = true;

  try {
    await api(editingId ? `/api/credentials/${editingId}` : '/api/credentials', {
      method: editingId ? 'PATCH' : 'POST',
      body: JSON.stringify(result.value)
    });
    closeModal('credential-modal');
    await loadData();
    showToast(editingId ? 'Credencial actualizada.' : 'Credencial creada.');
  } catch (error) {
    showFormError('credential-error', error.message);
  } finally {
    submit.disabled = false;
  }
}

async function toggleCredential(credential) {
  const revoking = credential.status !== 'revoked';
  const confirmed = await askConfirm({
    title: revoking ? 'Revocar credencial' : 'Reactivar credencial',
    message: revoking
      ? `La credencial de ${credential.name} dejará de verificarse como válida hasta que la reactives.`
      : `La credencial de ${credential.name} volverá a verificarse como válida si está dentro de su vigencia.`,
    acceptLabel: revoking ? 'Revocar' : 'Reactivar',
    danger: revoking
  });

  if (!confirmed) return;

  try {
    await api(`/api/credentials/${credential.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: credential.name,
        role: credential.role,
        type: credential.type,
        company: credential.company,
        email: credential.email,
        notes: credential.notes,
        validFrom: credential.validFrom,
        validTo: credential.validTo,
        status: revoking ? 'revoked' : 'active'
      })
    });
    await loadData();
    showToast(revoking ? 'Credencial revocada.' : 'Credencial reactivada.');
  } catch (error) {
    showToast(error.message, true);
  }
}

async function deleteCredential(credential) {
  const confirmed = await askConfirm({
    title: 'Eliminar credencial',
    message: `Se eliminará la credencial de ${credential.name}. Su código QR dejará de verificar de inmediato.`,
    acceptLabel: 'Eliminar',
    danger: true
  });

  if (!confirmed) return;

  try {
    await api(`/api/credentials/${credential.id}`, { method: 'DELETE' });
    await loadData();
    showToast('Credencial eliminada.');
  } catch (error) {
    showToast(error.message, true);
  }
}

function openCardModal(credential) {
  $('id-card-avatar').textContent = initials(credential.name);
  $('id-card-name').textContent = credential.name;
  $('id-card-role').textContent = credential.role;
  $('id-card-company').textContent = credential.company || '';
  $('id-card-type').textContent = TYPE_LABELS[credential.type] || credential.type;

  const status = $('id-card-status');
  status.textContent = VALIDITY_LABELS[credential.validity] || credential.validity;
  status.className = `status-pill status-${credential.validity}`;

  $('id-card-qr').src = `/api/credentials/${credential.id}/qr.svg`;
  $('id-card-code').textContent = credential.code;
  $('id-card-validity').textContent = `${formatDate(credential.validFrom)} — ${formatDate(credential.validTo)}`;
  $('id-card-url').textContent = credential.verifyUrl;
  $('id-card-token').textContent = credential.token;
  $('token-value').textContent = credential.token;
  $('copy-token').dataset.token = credential.token;
  $('open-verify-link').href = credential.verifyUrl;
  $('copy-verify-link').dataset.url = credential.verifyUrl;

  openModal('card-modal');
}

/* Vault actions */
function openVaultModal(entry) {
  state.editingVaultId = entry ? entry.id : null;
  $('vault-modal-title').textContent = entry ? 'Editar entrada' : 'Nueva entrada';
  $('vault-form').reset();
  clearFormError('vault-error');

  $('vault-service').value = entry ? entry.service : '';
  $('vault-username').value = entry ? entry.username : '';
  $('vault-url').value = entry ? entry.url : '';
  $('vault-notes').value = entry ? entry.notes : '';
  $('vault-password').value = '';
  $('vault-password').type = 'password';
  $('vault-password-toggle').textContent = 'Ver';
  $('vault-password-hint').textContent = entry
    ? 'Déjala en blanco para conservar la contraseña actual.'
    : 'Se guarda cifrada con AES-256.';

  openModal('vault-modal');
  setTimeout(() => $('vault-service').focus(), 40);
}

async function submitVault(event) {
  event.preventDefault();
  clearFormError('vault-error');

  const editingId = state.editingVaultId;
  const input = {
    service: $('vault-service').value,
    username: $('vault-username').value,
    password: $('vault-password').value,
    url: $('vault-url').value,
    notes: $('vault-notes').value
  };

  const result = validateVaultEntry(input, { requirePassword: !editingId });

  if (!result.valid) {
    showFormError('vault-error', result.error);
    return;
  }

  const submit = $('vault-form').querySelector('button[type="submit"]');
  submit.disabled = true;

  try {
    await api(editingId ? `/api/vault/${editingId}` : '/api/vault', {
      method: editingId ? 'PATCH' : 'POST',
      body: JSON.stringify(result.value)
    });
    closeModal('vault-modal');
    await loadData();
    showToast(editingId ? 'Entrada actualizada.' : 'Contraseña guardada.');
  } catch (error) {
    showFormError('vault-error', error.message);
  } finally {
    submit.disabled = false;
  }
}

async function revealVaultEntry(entry) {
  if (state.revealed[entry.id]) {
    delete state.revealed[entry.id];
    renderVault();
    return;
  }

  try {
    const data = await api(`/api/vault/${entry.id}/reveal`, { method: 'POST' });
    state.revealed[entry.id] = data.password;
    renderVault();
  } catch (error) {
    showToast(error.message, true);
  }
}

async function copyVaultEntry(entry) {
  let password = state.revealed[entry.id];

  if (!password) {
    try {
      const data = await api(`/api/vault/${entry.id}/reveal`, { method: 'POST' });
      password = data.password;
    } catch (error) {
      showToast(error.message, true);
      return;
    }
  }

  await copyText(password);
}

async function deleteVaultEntry(entry) {
  const confirmed = await askConfirm({
    title: 'Eliminar entrada',
    message: `Se eliminará la contraseña de ${entry.service} de la bóveda. Esta acción no se puede deshacer.`,
    acceptLabel: 'Eliminar',
    danger: true
  });

  if (!confirmed) return;

  try {
    await api(`/api/vault/${entry.id}`, { method: 'DELETE' });
    await loadData();
    showToast('Entrada eliminada.');
  } catch (error) {
    showToast(error.message, true);
  }
}

/* Event wiring */
$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormError('login-error');
  const submit = event.target.querySelector('button[type="submit"]');
  submit.disabled = true;

  try {
    await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({ password: $('login-password').value })
    });
    await enterApp();
  } catch (error) {
    showFormError('login-error', error.message);
    $('login-password').select();
  } finally {
    submit.disabled = false;
  }
});

$('logout-btn').addEventListener('click', async () => {
  try {
    await api('/api/logout', { method: 'POST' });
  } catch (error) {
    /* The session is already gone; just show the login screen. */
  }

  state.credentials = [];
  state.vault = [];
  state.verifications = [];
  state.stats = null;
  state.revealed = {};
  showLogin();
});

document.querySelectorAll('.nav-item').forEach((button) => {
  button.addEventListener('click', () => setView(button.dataset.view));
});

document.querySelectorAll('[data-view-link]').forEach((button) => {
  button.addEventListener('click', () => setView(button.dataset.viewLink));
});

document.querySelectorAll('[data-quick]').forEach((button) => {
  button.addEventListener('click', () => {
    if (button.dataset.quick === 'credential') openCredentialModal();
    else if (button.dataset.quick === 'vault') openVaultModal();
    else setView('verifications');
  });
});

$('primary-action').addEventListener('click', () => {
  if (state.view === 'vault') openVaultModal();
  else openCredentialModal();
});

$('credential-form').addEventListener('submit', submitCredential);
$('vault-form').addEventListener('submit', submitVault);

$('credentials-grid').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const card = button.closest('.cred-card');
  const credential = state.credentials.find((item) => item.id === card.dataset.id);
  if (!credential) return;

  if (button.dataset.action === 'card') openCardModal(credential);
  else if (button.dataset.action === 'edit') openCredentialModal(credential);
  else if (button.dataset.action === 'toggle') toggleCredential(credential);
  else if (button.dataset.action === 'delete') deleteCredential(credential);
});

$('vault-list').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-vault-action]');
  if (!button) return;

  const row = button.closest('.vault-item');
  const entry = state.vault.find((item) => item.id === row.dataset.id);
  if (!entry) return;

  if (button.dataset.vaultAction === 'reveal') revealVaultEntry(entry);
  else if (button.dataset.vaultAction === 'copy') copyVaultEntry(entry);
  else if (button.dataset.vaultAction === 'edit') openVaultModal(entry);
  else if (button.dataset.vaultAction === 'delete') deleteVaultEntry(entry);
});

$('credential-search').addEventListener('input', (event) => {
  state.credentialQuery = event.target.value;
  renderCredentials();
});

$('credential-type-filter').addEventListener('change', (event) => {
  state.credentialType = event.target.value;
  renderCredentials();
});

$('credential-status-filter').addEventListener('change', (event) => {
  state.credentialStatus = event.target.value;
  renderCredentials();
});

$('vault-search').addEventListener('input', (event) => {
  state.vaultQuery = event.target.value;
  renderVault();
});

$('vault-password-toggle').addEventListener('click', () => {
  const field = $('vault-password');
  const show = field.type === 'password';
  field.type = show ? 'text' : 'password';
  $('vault-password-toggle').textContent = show ? 'Ocultar' : 'Ver';
});

$('copy-verify-link').addEventListener('click', () => {
  copyText($('copy-verify-link').dataset.url || '');
});

$('copy-token').addEventListener('click', () => {
  copyText($('copy-token').dataset.token || '', 'Token copiado.');
});

$('print-card').addEventListener('click', () => {
  window.print();
});

$('confirm-accept').addEventListener('click', () => resolveConfirm(true));
$('confirm-cancel').addEventListener('click', () => resolveConfirm(false));

document.querySelectorAll('[data-close]').forEach((element) => {
  element.addEventListener('click', () => closeModal(element.dataset.close));
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;

  const visible = Array.from(document.querySelectorAll('.modal:not([hidden])')).pop();
  if (!visible) return;

  if (visible.id === 'confirm-modal') resolveConfirm(false);
  else closeModal(visible.id);
});

/* Boot */
async function boot() {
  try {
    const data = await api('/api/session');
    if (data.authenticated) {
      await enterApp();
    } else {
      showLogin();
    }
  } catch (error) {
    showLogin();
  }
}

boot();
