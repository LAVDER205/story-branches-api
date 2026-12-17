export class InputError extends Error {}

function requireValue(condition, message) {
  if (!condition) throw new InputError(message);
}

function cleanText(value, label, max) {
  requireValue(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max,
    `${label}: укажите от 1 до ${max} символов.`);
  return value.trim();
}

function cleanId(value, label) {
  requireValue(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(value),
    `${label}: допустимы латинские буквы, цифры, дефис и подчёркивание (до 40 символов).`);
  return value;
}

function reachableFrom(initial, neighbors) {
  const reached = new Set(initial);
  const pending = [...initial];
  while (pending.length) {
    for (const id of neighbors(pending.pop())) {
      if (reached.has(id)) continue;
      reached.add(id);
      pending.push(id);
    }
  }
  return reached;
}

export function validateStory(input) {
  requireValue(input && typeof input === 'object', 'Ожидается объект истории.');
  const title = cleanText(input.title, 'Название истории', 100);
  const startSceneId = cleanId(input.startSceneId, 'Стартовая сцена');
  requireValue(Array.isArray(input.scenes) && input.scenes.length >= 1 && input.scenes.length <= 60,
    'История должна содержать от 1 до 60 сцен.');

  const byId = new Map();
  for (const item of input.scenes) {
    requireValue(item && typeof item === 'object', 'Ожидается объект сцены.');
    const id = cleanId(item.id, 'ID сцены');
    requireValue(!byId.has(id), `ID сцены ${id} повторяется.`);
    const sceneTitle = cleanText(item.title, `Название сцены ${id}`, 100);
    const body = cleanText(item.body, `Текст сцены ${sceneTitle}`, 3000);
    requireValue(Array.isArray(item.choices) && item.choices.length <= 8,
      `В сцене «${sceneTitle}» допустимо до 8 вариантов выбора.`);
    const choices = item.choices.map((choice) => {
      requireValue(choice && typeof choice === 'object', 'Ожидается объект выбора.');
      return {
        label: cleanText(choice.label, `Подпись выбора в сцене ${sceneTitle}`, 100),
        targetId: cleanId(choice.targetId, `Цель перехода в сцене ${sceneTitle}`),
      };
    });
    byId.set(id, { id, title: sceneTitle, body, choices });
  }

  requireValue(byId.has(startSceneId), 'Стартовая сцена отсутствует.');
  const scenes = [...byId.values()];
  const incoming = new Map(scenes.map(({ id }) => [id, []]));
  for (const scene of scenes) {
    for (const { targetId } of scene.choices) {
      requireValue(byId.has(targetId), `Сцена «${scene.title}» ведёт в отсутствующую сцену.`);
      incoming.get(targetId).push(scene.id);
    }
  }

  const reached = reachableFrom([startSceneId], (id) => byId.get(id).choices.map((choice) => choice.targetId));
  const disconnected = scenes.find(({ id }) => !reached.has(id));
  requireValue(!disconnected, disconnected && `Сцена «${disconnected.title}» недостижима со старта.`);

  const endings = scenes.filter(({ choices }) => choices.length === 0).map(({ id }) => id);
  requireValue(endings.length > 0, 'Добавьте хотя бы одну финальную сцену без вариантов выбора.');
  const canFinish = reachableFrom(endings, (id) => incoming.get(id));
  const trap = scenes.find(({ id }) => !canFinish.has(id));
  requireValue(!trap, trap && `Из сцены «${trap.title}» нельзя добраться до финала.`);
  return { title, startSceneId, scenes };
}
