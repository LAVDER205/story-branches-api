import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/server.js';
import { validateStory } from '../src/story.js';

function draft() {
  return {
    title: 'В тумане',
    startSceneId: 'start',
    scenes: [
      { id: 'start', title: 'Ворота', body: 'Свет горит.', choices: [
        { label: 'К башне', targetId: 'tower' }, { label: 'Домой', targetId: 'shelter' },
      ] },
      { id: 'tower', title: 'Башня', body: 'Туман отступил.', choices: [] },
      { id: 'shelter', title: 'Укрытие', body: 'До рассвета.', choices: [] },
    ],
  };
}

async function start(t, filename = ':memory:') {
  const server = createApp(filename);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => close(server));
  return { server, request: (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options) };
}

async function close(server) {
  if (server.listening) await new Promise((resolve) => server.close(resolve));
}

function json(method, value) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) };
}

test('валидный граф разрешает петлю, если из неё можно выйти', () => {
  const story = draft();
  story.scenes[1].choices.push({ label: 'Обратно', targetId: 'start' });
  assert.deepEqual(validateStory(story), story);
});

test('проверяет дубликаты, старт, битые переходы, недостижимые сцены и тупиковые циклы', () => {
  const invalidCases = [
    [(s) => { s.scenes[1].id = 'start'; }, /повторяется/],
    [(s) => { s.startSceneId = 'missing'; }, /Стартовая сцена отсутствует/],
    [(s) => { s.scenes[0].choices[0].targetId = 'missing'; }, /отсутствующую сцену/],
    [(s) => { s.scenes[0].choices.pop(); }, /недостижима/],
    [(s) => { s.scenes[1].choices.push({ label: 'Ещё круг', targetId: 'tower' }); }, /добраться до финала/],
    [(s) => { s.scenes[1].choices = s.scenes[2].choices = [{ label: 'Назад', targetId: 'start' }]; }, /финальную сцену/],
  ];
  for (const [change, message] of invalidCases) {
    const story = draft();
    change(story);
    assert.throws(() => validateStory(story), message);
  }
});

test('HTTP создаёт, читает, обновляет и удаляет историю', async (t) => {
  const { request } = await start(t);
  const health = await request('/health');
  assert.deepEqual(await health.json(), { status: 'ok' });
  const response = await request('/api/stories', json('POST', draft()));
  assert.equal(response.status, 201);
  const story = await response.json();
  const path = response.headers.get('Location');
  assert.equal(path, `/api/stories/${story.id}`);
  const list = await (await request('/api/stories')).json();
  assert.deepEqual(list, [{ id: story.id, title: story.title, updatedAt: story.updatedAt }]);
  assert.deepEqual(await (await request(path)).json(), story);
  const revised = { ...draft(), title: 'Новый заголовок' };
  const saved = await request(path, json('PUT', revised));
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).title, revised.title);
  assert.equal((await request(path, { method: 'DELETE' })).status, 204);
  assert.equal((await request(path)).status, 404);
  assert.deepEqual(await (await request('/api/stories')).json(), []);
});

test('ошибки JSON и графа возвращают 400, а не изменяют историю', async (t) => {
  const { request } = await start(t);
  assert.equal((await request('/health', { method: 'POST' })).status, 405);
  const invalidJson = { ...json('POST', {}), body: '{' };
  assert.equal((await request('/api/stories', invalidJson)).status, 400);
  assert.equal((await request('/api/stories', { method: 'POST', body: '{}' })).status, 415);
  const created = await request('/api/stories', json('POST', draft()));
  const path = created.headers.get('Location');
  const original = await created.json();
  const invalidGraph = draft();
  invalidGraph.scenes[0].choices.pop();
  assert.equal((await request(path, json('PUT', invalidGraph))).status, 400);
  assert.deepEqual(await (await request(path)).json(), original);
});

test('preflight разрешён для Pages и отклоняется для постороннего origin', async (t) => {
  const { request } = await start(t);
  const origin = 'https://lavder205.github.io';
  const allowed = await request('/api/stories', {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
  });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), origin);
  assert.match(allowed.headers.get('Access-Control-Allow-Headers'), /Content-Type/);
  const blocked = await request('/api/stories', { headers: { Origin: 'https://example.org' } });
  assert.equal(blocked.status, 403);
});

test('история остаётся в SQLite после закрытия и повторного запуска сервера', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'story-test-'));
  const filename = join(directory, 'stories.sqlite');
  const first = await start(t, filename);
  const result = await first.request('/api/stories', json('POST', draft()));
  const path = result.headers.get('Location');
  await result.json();
  await close(first.server);
  const second = await start(t, filename);
  try {
    assert.equal((await (await second.request(path)).json()).title, 'В тумане');
  } finally {
    await close(second.server);
    await rm(directory, { recursive: true, force: true });
  }
});
