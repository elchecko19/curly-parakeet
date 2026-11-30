const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  validateTaskText,
  validateTaskId,
  validateCompleted
} = require('./validation.js');

const PORT = Number(process.env.PORT) || 80;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'tasks.json');
const ROOT = __dirname;
const MAX_BODY_BYTES = 10 * 1024;

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function isStoredTask(task) {
  return Boolean(
    task &&
      typeof task === 'object' &&
      typeof task.id === 'string' &&
      typeof task.text === 'string' &&
      typeof task.completed === 'boolean'
  );
}

function readTasks() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed.filter(isStoredTask) : [];
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Could not read stored tasks:', error.message);
    }
    return [];
  }
}

function writeTasks(tasks) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const temporaryFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(tasks, null, 2));
  fs.renameSync(temporaryFile, DATA_FILE);
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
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

async function handleApi(request, response, pathname) {
  if (pathname === '/api/tasks') {
    if (request.method === 'GET') {
      sendJson(response, 200, { tasks: readTasks() });
      return;
    }

    if (request.method === 'POST') {
      const body = await readJsonBody(request);
      const text = validateTaskText(body.text);

      if (!text.valid) {
        sendJson(response, 400, { error: text.error });
        return;
      }

      const tasks = readTasks();
      const task = {
        id: crypto.randomUUID(),
        text: text.value,
        completed: false,
        createdAt: new Date().toISOString()
      };

      tasks.unshift(task);
      writeTasks(tasks);
      sendJson(response, 201, { task });
      return;
    }

    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  if (pathname === '/api/tasks/clear-completed') {
    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'Method not allowed.' });
      return;
    }

    const tasks = readTasks().filter((task) => !task.completed);
    writeTasks(tasks);
    sendJson(response, 200, { tasks });
    return;
  }

  const taskRoute = pathname.match(/^\/api\/tasks\/([^/]+)$/);

  if (taskRoute) {
    const id = validateTaskId(taskRoute[1]);

    if (!id.valid) {
      sendJson(response, 400, { error: id.error });
      return;
    }

    const tasks = readTasks();
    const index = tasks.findIndex((task) => task.id === id.value);

    if (index === -1) {
      sendJson(response, 404, { error: 'Task not found.' });
      return;
    }

    if (request.method === 'PATCH') {
      const body = await readJsonBody(request);
      const completed = validateCompleted(body.completed);

      if (!completed.valid) {
        sendJson(response, 400, { error: completed.error });
        return;
      }

      tasks[index] = { ...tasks[index], completed: completed.value };
      writeTasks(tasks);
      sendJson(response, 200, { task: tasks[index] });
      return;
    }

    if (request.method === 'DELETE') {
      const [removed] = tasks.splice(index, 1);
      writeTasks(tasks);
      sendJson(response, 200, { task: removed, tasks });
      return;
    }

    sendJson(response, 405, { error: 'Method not allowed.' });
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

  const requestedPath = pathname === '/' ? '/index.html' : pathname;
  const segments = requestedPath.split('/');

  if (segments.some((segment) => segment.startsWith('.'))) {
    response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Forbidden');
    return;
  }

  const filePath = path.join(ROOT, path.normalize(requestedPath));

  if (!filePath.startsWith(ROOT + path.sep)) {
    response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }

    response.writeHead(200, {
      'Content-Type': CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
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
  console.log(`Todo app listening on port ${PORT} (data file: ${DATA_FILE})`);
});
