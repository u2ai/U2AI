# План: субагенты в ACP — совместимость с `subagent_update`

> **Статус: выполнено (2026-12-04).** Шаги 1–5 (протокол) и 16–19 (субагенты) сделаны.
>
> Спецификация: <https://agentclientprotocol.com/protocol/v1/subagents> (v1) и
> <https://agentclientprotocol.com/protocol/v2/subagents> (v2).
>
> Продолжение плана `.koda/plans/acp-for-u2ai-server.md` (шаги 1–15 сделаны).

---

## 0. Вопрос пользователя и ответ на него

> *«А что там с `submodules/u2ai-subagent` и… subagents? Может и там тоже сделать
> некоторую совместимость?»*

**Да, и это ровно то, что нужно дому.** Но сначала — что уже есть и что не хватает.

### Что уже есть в доме

| Механизм | Где | Что делает |
|---|---|---|
| Спавнер субагента | `u2ai-server/src/agent/subagent.js` — `createSubagentSpawner` | роль → отдельный воркер (поток или процесс) |
| Ядро субагента | `u2ai-subagent/src/agent/core.js` — `runSubAgent` | цикл модели с гейтом записи, общей памятью, флагом отмены |
| События субагента | `subagent.start` / `subagent.status` / `subagent.done` | публикуются в шину |
| Роли как контракты | `u2ai-subagent/src/config/namespaces.js`, `u2ai-images/src/roles/contracts.js` | реестр ролей, пространства имён |
| Разделение труда | `src/server/agent.js:470` (`complete`) | `subagent` обработан **в цикле прогона шины** |

### Чего не хватает — и это главное

**Субагент не подключён в режиме протокола.** Проверено:

```
executeToolRequest('subagent', …) → ok: false
error: The tool `subagent` is wired in the agent of the run, not in the catalog.
```

Обработка `call.name === 'subagent'` есть только в `complete()` — цикле **прогона шины**
(`src/server/agent.js:470`). В `answer()` — цикле, который отвечает на промпт протокола —
её нет, и вызов падает.

**Значит: дом уже умеет делегировать, но не умеет это показать.** ACP умеет показывать
ровно это — и вот тут дом становится заметно лучше других агентов.

---

## 1. Что даёт ACP-субагент

Спецификация ACP (v1) описывает **дочерние сессии**: у ребёнка свой `sessionId`, свои
сообщения, свои вызовы инструментов, своё состояние. Клиент видит дерево сессий.

| Что видит клиент | Как это в ACP |
|---|---|
| Ребёнок появился | `subagent_update` на родителе: `sessionId`, `title`, `description`, `cwd` |
| Что ребёнку сказали | `session_message` в транскрипте ребёнка: `senderSessionId` = родитель |
| Что ребёнок делает | `session/update` с `sessionId` ребёнка: текст, вызовы инструментов |
| Ребёнок закончил | `state` в `subagent_update`: `{state: 'idle', stopReason: 'end_turn'}` |
| Ребёнка можно отменить | `capabilities: {cancel: {}}` → клиент шлёт `session/cancel` |

### Разница v1 и v2 — важна для совместимости

| | v1 | v2 |
|---|---|---|
| Capability клиента | **нужна**: `clientCapabilities.subagents: {}` | не нужна |
| Состояние ребёнка | в поле `state` объявления | отдельным `state_update` на сессии ребёнка, а в `subagent_update` — зеркало |
| `session/cancel` ребёнка | только при `capabilities.cancel` | то же |

**Дом говорит v1** (решение шага 1). Значит: **проверка capability обязательна** — иначе
клиент v1 вправе отвергнуть сообщение. В v2 проверка не нужна — значит, код готовим так,
чтобы переключение capability было одной строкой.

### Проверка совместимости с SDK

Официальный SDK `@agentclientprotocol/sdk` уже знает `subagent_update` (проверено в
`dist/schema/types.gen.d.ts` и `dist/schema/guards.gen.js`): тип `SubagentUpdate` и
`SubagentSessionCapabilities` есть, guard умеет проверять. Значит, сообщения дома пройдут
валидацию SDK.

---

## 2. Решения

| Вопрос | Решение | Почему |
|---|---|---|
| Что показываем | **дочерние сессии** по ACP: `subagent_update` + `session_message` + обновления ребёнка | это то, что умеет ACP; дом умеет делегировать |
| Capability | проверяем `clientCapabilities.subagents` перед отправкой; в v2 — всегда | v1 требует, v2 — нет |
| Отмена ребёнка | `capabilities: {cancel: {}}` — только если мы умеем её принять | клиент шлёт `session/cancel` с id ребёнка |
| Глубина | **один уровень** (как и в доме: `depth > 0` отвергается) | дом не умеет вкладывать; врать не надо |
| Поток ребёнка | ребёнок **не стримит** в доме — `u2ai-subagent` не шлёт события модели | значит: обновления ребёнка — это его финальный отчёт, а не поток |
| Куда живёт код | общий модуль `src/acp/subagent.js` — **вендорится побайтово** | правила протокола одинаковы для всех систем дома |
| События субагента | `server/agent.js` публикует `subagent.*` → адаптер превращает их в обновления ACP | один источник правды |

---

## 3. Шаги

### step-16 — Субагент в цикле протокола

- [ ] `src/server/agent.js` — `answer()` обрабатывает `call.name === 'subagent'` так же,
      как `complete()`: через `subagentSpawner(run, frame, tools, system)`. Отчёт
      суб-агента возвращается модели как вывод вызова.
- [ ] `src/server/agent.js` — события субагента (`subagent.start` / `subagent.status` /
      `subagent.done`) идут в наблюдателя: `answer()` сейчас не публикует их вовсе —
      `subagentSpawner` получает `notify`, и он должен доставать до `seen`.
- [ ] Тесты: `subagent` в цикле протокола даёт отчёт модели, а не ошибку «wired in the
      agent of the run».

---

### step-17 — Дочерние сессии в протоколе

- [ ] `src/acp/subagent.js` (общий, вендорится) — `createSubagentBridge({...})`:
      - **реестр детей**: `childId → { sessionId, parentSessionId, title, description, cwd, state }`;
      - `announce(child)` → `subagent_update` на родителе:
        `{ sessionUpdate: 'subagent_update', sessionId: <child>, title, description, cwd,
           capabilities: { cancel: {} } }`;
      - `message(child, content)` → `session_message` в транскрипте ребёнка:
        `{ sessionUpdate: 'session_message', messageId, senderSessionId: <parent>,
           recipientSessionId: <child>, content: [...] }`;
      - `state(child, state)` → `subagent_update` с полем `state`:
        `{ state: 'running' | 'idle' | 'requires_action' | 'unknown', stopReason? }`;
      - **проверка capability**: `subagent_update` уходит только когда клиент объявил
        `subagents` (v1). Флаг `requireSubagents` — одна строка, чтобы v2 мог её снять.
- [ ] `src/acp/turn.js` — обновления ребёнка идут с его `sessionId`:
      `session/update` с `params.sessionId` = id ребёнка, а не родителя.
- [ ] `src/acp/turn.js` — вызов инструмента, породивший ребёнка, получает содержимое
      вида `{ type: 'session', sessionId: <child> }` — редактор покажет связь.
- [ ] `src/acp/server.js` — `session/cancel` с `sessionId` ребёнка отменяет **ребёнка**,
      а не родителя (если у ребёнка объявлена `capabilities.cancel`).
- [ ] `src/acp/server.js` — `session/close` родителя отменяет и детей.
- [ ] Тесты: объявление ребёнка, сообщение ребёнку, состояние ребёнка, обновление с
      id ребёнка, содержимое `session` в вызове инструмента, отмена ребёнка, закрытие
      родителя, **отказ отправлять `subagent_update` клиенту без capability**.

---

### step-18 — Проверка дома

- [ ] `test/acp-subagent.test.js` — **живая проверка**: агент получает задачу, модель
      зовёт `subagent`, и клиент видит `subagent_update` + `session_message` + отчёт ребёнка.
- [ ] Проверка с официальным SDK: `subagent_update` проходит валидацию SDK.
- [ ] Вендоринг синхронизирован, тесты на хеши зелёные.

---

## 4. Чего не делаем

- **Не вкладываем субагентов глубже одного уровня** — дом этого не умеет.
- **Не стримим ребёнка** — `u2ai-subagent` не шлёт события модели. Показываем его
  финальный отчёт и состояние. (Большая работа: стрим в `u2ai-subagent` — отдельный
  вопрос, если он понадобится.)
- **Не делаем `u2ai-subagent` отдельным ACP-агентом.** Он — **механизм** делегирования,
  а не агент для редактора. Показывать его через ACP — правильно; отдавать его
  редактору напрямую — не нужно: редактору нужен агент, а не воркер.

---

## 5. Открытый вопрос

**Тот же вопрос про `u2ai-subagent` как пакет:** он не имеет CLI и не имеет своего
профиля. Сейчас он — библиотека, которую зовут `u2ai-server`, `u2ai-webdev` и
`u2ai-images`. Ничего менять не надо: его роль — **делегирование внутри агента**, а не
быть агентом для редактора.

Но если захочется, чтобы `ai-subagent` сам говорил по ACP (например, чтобы
`u2ai-webdev` мог отдать делегирование ещё глубже) — это **профиль** в
`u2ai-subagent/src/acp/profile-subagent.js`, по образцу `profile-server.js`.
Стоит ли это делать сейчас? *Рекомендация: нет* — сначала покажем ребёнка через
субагента родителя.
`,
});
