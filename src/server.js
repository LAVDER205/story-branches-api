import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { InputError, validateStory } from './story.js';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, value) {
  res.statusCode = status;
  if (value === undefined) {
    res.end();
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(value));
}

const maxBodyBytes = 1_000_000;

async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new HttpError(415, 'Ожидается Content-Type: application/json.');
  }
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBodyBytes) tooLarge = true;
    if (!tooLarge) chunks.push(chunk);
  }
  if (tooLarge) throw new HttpError(413, 'История превышает допустимый размер запроса.');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Не удалось прочитать JSON.');
  }
}

export function createApp(filename, uiOrigin = 'https://lavder205.github.io') {
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout = 5000; CREATE TABLE IF NOT EXISTS stories (id TEXT PRIMARY KEY, title TEXT NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL)');
  const select = db.prepare('SELECT payload FROM stories WHERE id = ?');
  const list = db.prepare('SELECT id, title, updated_at AS updatedAt FROM stories ORDER BY updated_at DESC, id LIMIT 200');
  const insert = db.prepare('INSERT INTO stories (id, title, payload, updated_at) VALUES (?, ?, ?, ?)');
  const update = db.prepare('UPDATE stories SET title = ?, payload = ?, updated_at = ? WHERE id = ?');
  const remove = db.prepare('DELETE FROM stories WHERE id = ?');

  const server = createServer(async (req, res) => {
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const origin = req.headers.origin;
    if (origin && (origin === uiOrigin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Expose-Headers', 'Location');
    } else if (origin) {
      send(res, 403, { error: 'Доступ с этого сайта не разрешён.' });
      return;
    }

    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      const isList = path === '/api/stories';
      const match = /^\/api\/stories\/([a-f0-9-]{36})$/.exec(path);
      if (req.method === 'OPTIONS' && (isList || match || path === '/health')) {
        send(res, 204);
      } else if (path === '/health' && req.method === 'GET') {
        db.prepare('SELECT 1 FROM stories LIMIT 1').get();
        send(res, 200, { status: 'ok' });
      } else if (isList && req.method === 'GET') {
        send(res, 200, list.all());
      } else if (isList && req.method === 'POST') {
        const input = validateStory(await readJson(req));
        const story = { ...input, id: randomUUID(), updatedAt: new Date().toISOString() };
        insert.run(story.id, story.title, JSON.stringify(story), story.updatedAt);
        res.setHeader('Location', '/api/stories/' + story.id);
        send(res, 201, story);
      } else if (match && req.method === 'GET') {
        const row = select.get(match[1]);
        if (!row) throw new HttpError(404, 'История не найдена.');
        send(res, 200, JSON.parse(row.payload));
      } else if (match && req.method === 'PUT') {
        const input = validateStory(await readJson(req));
        const story = { ...input, id: match[1], updatedAt: new Date().toISOString() };
        const result = update.run(story.title, JSON.stringify(story), story.updatedAt, story.id);
        if (!result.changes) throw new HttpError(404, 'История не найдена.');
        send(res, 200, story);
      } else if (match && req.method === 'DELETE') {
        if (!remove.run(match[1]).changes) throw new HttpError(404, 'История не найдена.');
        send(res, 204);
      } else {
        const knownPath = isList || match || path === '/health';
        if (knownPath) res.setHeader('Allow', isList ? 'GET, POST, OPTIONS' : match ? 'GET, PUT, DELETE, OPTIONS' : 'GET, OPTIONS');
        throw new HttpError(knownPath ? 405 : 404, knownPath ? 'Метод не поддерживается.' : 'Маршрут не найден.');
      }
    } catch (error) {
      const status = error instanceof InputError ? 400 : error.status ?? 500;
      if (status === 500) console.error(error);
      send(res, status, { error: status === 500 ? 'Внутренняя ошибка сервера.' : error.message });
    }
  });
  server.once('close', () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const directory = process.env.DATA_DIR ?? 'data';
  mkdirSync(directory, { recursive: true });
  const server = createApp(join(directory, 'stories.sqlite'), process.env.UI_ORIGIN);
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '127.0.0.1';
  server.listen(port, host, () => console.log('Story API слушает http://' + host + ':' + server.address().port));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.close());
  }
}
