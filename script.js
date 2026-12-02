const { validateTaskText } = window.TodoValidation;

const todoForm = document.getElementById('todo-form');
const todoInput = document.getElementById('todo-input');
const todoList = document.getElementById('todo-list');
const taskCount = document.getElementById('task-count');
const clearCompletedBtn = document.getElementById('clear-completed');
const formError = document.getElementById('form-error');
const filterButtons = document.querySelectorAll('.filter-btn');

let tasks = [];
let currentFilter = 'all';

function showError(message) {
  if (!message) {
    formError.textContent = '';
    formError.hidden = true;
    return;
  }

  formError.textContent = message;
  formError.hidden = false;
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }

  return data;
}

function getFilteredTasks() {
  if (currentFilter === 'active') {
    return tasks.filter((task) => !task.completed);
  }

  if (currentFilter === 'completed') {
    return tasks.filter((task) => task.completed);
  }

  return tasks;
}

function updateTaskCount() {
  const remaining = tasks.filter((task) => !task.completed).length;
  const label = remaining === 1 ? 'task left' : 'tasks left';
  taskCount.textContent = `${remaining} ${label}`;
}

function renderTasks() {
  const filteredTasks = getFilteredTasks();

  todoList.innerHTML = '';

  if (filteredTasks.length === 0) {
    const emptyState = document.createElement('li');
    emptyState.className = 'todo-empty';
    emptyState.textContent = 'No tasks here yet.';
    todoList.appendChild(emptyState);
    updateTaskCount();
    return;
  }

  filteredTasks.forEach((task) => {
    const listItem = document.createElement('li');
    listItem.className = `todo-item ${task.completed ? 'completed' : ''}`;
    listItem.dataset.id = task.id;

    const main = document.createElement('div');
    main.className = 'todo-main';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = task.completed;
    checkbox.setAttribute('aria-label', `Mark task as ${task.completed ? 'incomplete' : 'complete'}`);
    checkbox.addEventListener('change', () => toggleTask(task.id));

    const text = document.createElement('span');
    text.textContent = task.text;

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'delete-btn';
    deleteButton.textContent = 'Delete';
    deleteButton.setAttribute('aria-label', `Delete task: ${task.text}`);
    deleteButton.addEventListener('click', () => deleteTask(task.id));

    main.appendChild(checkbox);
    main.appendChild(text);
    listItem.appendChild(main);
    listItem.appendChild(deleteButton);
    todoList.appendChild(listItem);
  });

  updateTaskCount();
}

async function loadTasks() {
  try {
    const data = await request('/api/tasks');
    tasks = data.tasks;
    showError('');
  } catch (error) {
    tasks = [];
    showError(error.message);
  }

  renderTasks();
}

async function addTask(text) {
  const result = validateTaskText(text);

  if (!result.valid) {
    showError(result.error);
    todoInput.focus();
    return;
  }

  try {
    const data = await request('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ text: result.value })
    });

    tasks.unshift(data.task);
    todoInput.value = '';
    showError('');
    renderTasks();
  } catch (error) {
    showError(error.message);
  }

  todoInput.focus();
}

async function toggleTask(taskId) {
  const task = tasks.find((item) => item.id === taskId);

  if (!task) {
    return;
  }

  try {
    const data = await request(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed: !task.completed })
    });

    tasks = tasks.map((item) => (item.id === taskId ? data.task : item));
    showError('');
    renderTasks();
  } catch (error) {
    showError(error.message);
    renderTasks();
  }
}

async function deleteTask(taskId) {
  try {
    const data = await request(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: 'DELETE'
    });

    tasks = data.tasks;
    showError('');
    renderTasks();
  } catch (error) {
    showError(error.message);
  }
}

async function clearCompleted() {
  try {
    const data = await request('/api/tasks/clear-completed', { method: 'POST' });
    tasks = data.tasks;
    showError('');
    renderTasks();
  } catch (error) {
    showError(error.message);
  }
}

function setFilter(filter) {
  currentFilter = filter;

  filterButtons.forEach((button) => {
    button.classList.toggle('active', button.dataset.filter === filter);
  });

  renderTasks();
}

todoForm.addEventListener('submit', (event) => {
  event.preventDefault();
  addTask(todoInput.value);
});

clearCompletedBtn.addEventListener('click', clearCompleted);

filterButtons.forEach((button) => {
  button.addEventListener('click', () => setFilter(button.dataset.filter));
});

loadTasks();
