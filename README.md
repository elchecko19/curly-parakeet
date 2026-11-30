gemini en termux project

# Todo List

A dependency-free todo list: `index.html` + `styles.css` are the page, `script.js` is
the browser logic and `server.js` is a small Node.js (stdlib only) server that serves
the page and stores tasks.

## Data format

Every task has this shape:

```json
{
  "id": "5f0c9a4e-6f4b-4a0e-9c4e-2d6c1a7b8e90",
  "text": "Buy milk",
  "completed": false,
  "createdAt": "2026-11-30T12:00:00.000Z"
}
```

Validation rules live in `validation.js` and are shared by the browser and the
server, so the same format is enforced on both sides:

| Field       | Rule                                                                  |
| ----------- | --------------------------------------------------------------------- |
| `text`      | Required string. Trimmed, inner whitespace collapsed. 1–200 characters. No control characters. |
| `completed` | Must be `true` or `false`.                                             |
| `id`        | Server-generated UUID; must match the UUID pattern when addressed.     |

Invalid input is rejected with HTTP `400` and `{ "error": "..." }`; the task is not
stored.

## API

| Method | Path                         | Body                 | Result                     |
| ------ | ---------------------------- | -------------------- | -------------------------- |
| GET    | `/api/tasks`                 | —                    | `{ "tasks": [...] }`       |
| POST   | `/api/tasks`                 | `{ "text": "..." }`  | `201 { "task": {...} }`    |
| PATCH  | `/api/tasks/:id`             | `{ "completed": bool }` | `200 { "task": {...} }` |
| DELETE | `/api/tasks/:id`             | —                    | `200 { "task": ..., "tasks": [...] }` |
| POST   | `/api/tasks/clear-completed` | —                    | `200 { "tasks": [...] }`   |

Tasks are stored in a JSON file (`DATA_FILE`, default `data/tasks.json`).

## Run locally

```sh
PORT=3000 DATA_FILE=/tmp/tasks.json node server.js
```

No dependencies to install.
