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

## Server-side validation

`validation.js` is a single module with no dependencies. The browser loads it as
`window.TodoValidation` and `server.js` loads it with `require('./validation.js')`,
so the client and the server apply the exact same rules and cannot drift apart.
The server is the authority: it never trusts the client and re-validates every
payload before touching the stored data.

### What the server validates

| Request                       | Checked value                                  | Rejected when                                            |
| ----------------------------- | ---------------------------------------------- | -------------------------------------------------------- |
| `POST /api/tasks`             | `body.text`                                    | not a string, empty after normalization, >200 chars, contains control characters |
| `PATCH /api/tasks/:id`        | `body.completed`                               | not a boolean                                            |
| `PATCH` / `DELETE /api/tasks/:id` | `:id` from the path                        | not a canonical UUID                                     |
| any request with a body       | raw body                                       | not valid JSON, or larger than 10 KB                     |

### Normalization

`text` is normalized before validation: trimmed at both ends and inner runs of
whitespace collapsed to one space (`"  Buy   milk "` → `"Buy milk"`). The
normalized value is what gets stored and what the client receives back.

`id` and `createdAt` are never taken from the client: the server generates the
UUID (`crypto.randomUUID()`) and the ISO timestamp, so a caller cannot forge
either.

### Error responses

All errors are JSON `{ "error": "message" }` and leave the stored data untouched:

| Status | Meaning                                                            |
| ------ | ------------------------------------------------------------------ |
| `400`  | Payload failed a format rule, or the body is not valid JSON        |
| `404`  | The task id is valid but no such task exists                       |
| `405`  | Method not allowed on that path                                    |
| `413`  | Request body exceeds 10 KB                                         |

Example:

```sh
$ curl -s -X POST http://localhost:3000/api/tasks \
    -H 'Content-Type: application/json' -d '{"text":"   "}'
{"error":"Task text cannot be empty."}

$ curl -s -X PATCH http://localhost:3000/api/tasks/5f0c9a4e-6f4b-4a0e-9c4e-2d6c1a7b8e90 \
    -H 'Content-Type: application/json' -d '{"completed":"yes"}'
{"error":"Completed must be true or false."}
```

### Storage integrity

Tasks are written to `DATA_FILE` atomically (temporary file + `rename`), so a
crash mid-write cannot leave a truncated JSON file. When reading, entries that do
not match the stored shape (`id` string, `text` string, `completed` boolean) are
filtered out instead of being served or crashing the process.

The browser still validates first — using the same module — to give immediate
feedback, but that check is only a convenience: bypassing it (devtools, direct
`curl`) still hits the server-side rules.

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
