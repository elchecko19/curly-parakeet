(function () {
  const TYPE_LABELS = {
    empleado: 'Empleado',
    visitante: 'Visitante',
    contratista: 'Contratista',
    proveedor: 'Proveedor'
  };

  const REASONS = {
    valid: {
      tone: '',
      icon: '✓',
      title: 'Credencial válida',
      text: 'La credencial está vigente y fue emitida por la organización.',
      short: 'Vigente'
    },
    revoked: {
      tone: 'is-bad',
      icon: '!',
      title: 'Credencial revocada',
      text: 'Esta credencial fue revocada por el administrador y ya no es válida.',
      short: 'Revocada'
    },
    expired: {
      tone: 'is-warn',
      icon: '!',
      title: 'Credencial expirada',
      text: 'La vigencia de esta credencial terminó.',
      short: 'Expirada'
    },
    not_yet: {
      tone: 'is-warn',
      icon: '…',
      title: 'Credencial aún no vigente',
      text: 'La credencial fue emitida, pero su vigencia todavía no comienza.',
      short: 'Aún no vigente'
    }
  };

  const card = document.getElementById('verify-card');
  const token = new URLSearchParams(window.location.search).get('t') || '';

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

  function renderNotFound() {
    card.className = 'verify-card is-bad';
    card.innerHTML = `
      <div class="verify-status">
        <span class="verify-icon">×</span>
        <div>
          <h1>Credencial no encontrada</h1>
          <p>Este código no corresponde a ninguna credencial emitida por la organización.</p>
        </div>
      </div>
      <p class="verify-note">Si crees que se trata de un error, contacta al administrador.</p>`;
  }

  function renderError() {
    card.className = 'verify-card is-warn';
    card.innerHTML = `
      <div class="verify-status">
        <span class="verify-icon">!</span>
        <div>
          <h1>No se pudo verificar</h1>
          <p>Hubo un problema al consultar el registro. Intenta de nuevo en unos segundos.</p>
        </div>
      </div>`;
  }

  function render(data) {
    if (!data.found) {
      renderNotFound();
      return;
    }

    const credential = data.credential;
    const reason = REASONS[data.reason] || REASONS.revoked;
    card.className = `verify-card ${reason.tone}`;

    card.innerHTML = `
      <div class="verify-status">
        <span class="verify-icon">${reason.icon}</span>
        <div>
          <h1>${reason.title}</h1>
          <p>${reason.text}</p>
        </div>
      </div>

      <div class="verify-person">
        <span class="verify-avatar">${esc(initials(credential.name))}</span>
        <div>
          <h2>${esc(credential.name)}</h2>
          <p>${esc(credential.role)}${credential.company ? ` · ${esc(credential.company)}` : ''}</p>
        </div>
      </div>

      <dl class="verify-details">
        <div>
          <dt>Tipo</dt>
          <dd>${esc(TYPE_LABELS[credential.type] || credential.type)}</dd>
        </div>
        <div>
          <dt>Código</dt>
          <dd>${esc(credential.code)}</dd>
        </div>
        <div>
          <dt>Vigencia</dt>
          <dd>${esc(formatDate(credential.validFrom))} — ${esc(formatDate(credential.validTo))}</dd>
        </div>
        <div>
          <dt>Estado</dt>
          <dd>${esc(reason.short)}</dd>
        </div>
      </dl>

      <p class="verify-note">Verificado el ${esc(
        new Date().toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })
      )} · Registro oficial de Credenciales.</p>`;
  }

  async function load() {
    if (!/^[0-9a-f]{32}$/.test(token)) {
      renderNotFound();
      return;
    }

    try {
      const response = await fetch(`/api/verify/${token}`);
      if (!response.ok) {
        renderError();
        return;
      }

      render(await response.json());
    } catch (error) {
      renderError();
    }
  }

  load();
})();
