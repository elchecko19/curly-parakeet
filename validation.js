// Shared task-format rules. Loaded by the browser (window.TodoValidation) and
// required by the Node server (module.exports), so the client and the server
// always enforce exactly the same formats.
(function (root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.TodoValidation = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const TASK_TEXT_MAX_LENGTH = 200;
  const TASK_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

  function normalizeTaskText(value) {
    return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  }

  function validateTaskText(value) {
    if (typeof value !== 'string') {
      return { valid: false, error: 'Task text must be a string.' };
    }

    const text = normalizeTaskText(value);

    if (text.length === 0) {
      return { valid: false, error: 'Task text cannot be empty.' };
    }

    if (text.length > TASK_TEXT_MAX_LENGTH) {
      return { valid: false, error: `Task text cannot be longer than ${TASK_TEXT_MAX_LENGTH} characters.` };
    }

    if (CONTROL_CHARACTERS.test(text)) {
      return { valid: false, error: 'Task text cannot contain control characters.' };
    }

    return { valid: true, value: text };
  }

  function validateTaskId(value) {
    if (typeof value !== 'string' || !TASK_ID_PATTERN.test(value)) {
      return { valid: false, error: 'Task id is not valid.' };
    }

    return { valid: true, value };
  }

  function validateCompleted(value) {
    if (typeof value !== 'boolean') {
      return { valid: false, error: 'Completed must be true or false.' };
    }

    return { valid: true, value };
  }

  return {
    TASK_TEXT_MAX_LENGTH,
    normalizeTaskText,
    validateTaskText,
    validateTaskId,
    validateCompleted
  };
});
