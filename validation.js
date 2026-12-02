// Shared task-format rules. Loaded by the browser (window.TodoValidation) and
// required by the Node server (module.exports), so the client and the server
// always enforce exactly the same formats and return the same error messages.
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

  // Every validation message lives here, so wording is defined once.
  const ERROR_MESSAGES = {
    textType: 'Task text must be a string.',
    textEmpty: 'Task text cannot be empty.',
    textTooLong: `Task text cannot be longer than ${TASK_TEXT_MAX_LENGTH} characters.`,
    textControlCharacters: 'Task text cannot contain control characters.',
    idInvalid: 'Task id is not valid.',
    completedType: 'Completed must be true or false.'
  };

  function valid(value) {
    return { valid: true, value };
  }

  function invalid(messageKey) {
    return { valid: false, error: ERROR_MESSAGES[messageKey] };
  }

  function normalizeTaskText(value) {
    return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  }

  function validateTaskText(value) {
    if (typeof value !== 'string') {
      return invalid('textType');
    }

    const text = normalizeTaskText(value);

    if (text.length === 0) {
      return invalid('textEmpty');
    }

    if (text.length > TASK_TEXT_MAX_LENGTH) {
      return invalid('textTooLong');
    }

    if (CONTROL_CHARACTERS.test(text)) {
      return invalid('textControlCharacters');
    }

    return valid(text);
  }

  function validateTaskId(value) {
    if (typeof value !== 'string' || !TASK_ID_PATTERN.test(value)) {
      return invalid('idInvalid');
    }

    return valid(value);
  }

  function validateCompleted(value) {
    if (typeof value !== 'boolean') {
      return invalid('completedType');
    }

    return valid(value);
  }

  return {
    TASK_TEXT_MAX_LENGTH,
    ERROR_MESSAGES,
    normalizeTaskText,
    validateTaskText,
    validateTaskId,
    validateCompleted
  };
});
