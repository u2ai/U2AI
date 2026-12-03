# План: ACP (Agent Client Protocol) для `submodules/u2ai-server`

> **Статус: план готов, ждёт подтверждения пользователя.**
>
> Спецификация: <https://agentclientprotocol.com> — v1 (стабильная), v2 (Preview, отложена).
> Референс реализации: [acp-tck](https://github.com/agentclientprotocol/acp-tck) — набор проверок агента.
>
> Репозиторий-владелец: `C:\Projects\Universal-AI\submodules\u2ai-server` (пакет `@u2ai/server`, v0.3.0).
> Пуш не делаем: один коммит на шаг, локально.

---

## 0. Идея и что из неё следует

Пользователь: «сделать ACP для `u2ai-server`… другие модули к нему просто при-магнитятся…
можно было бы повысить/улучшить совместимость. (Хотя полной совместимости достичь сложно:
одна из причин — специализация `u2ai-webdev`, а также модульность самой системы.)»

**Что это даёт дому.** ACP — это протокол *редактор ↔ агент*. Сегодня в доме есть:

| Поверхность | Протокол | Кто говорит |
|---|---|---|
| MCP-сервер | MCP | любой MCP-клиент |
| Шина `ai-serve` | свой, v0.4 | расширение VSCode |
| HTTP `/v1/*` | свой REST | расширение VSCode |

Ни одна из них **не говорит с чужим редактором**. ACP добавляет ровно это: `ai-serve acp` —
процесс, который любой ACP-клиент (Zed, Neovim, Helix, JetBrains, OpenCode, …) запускает
как подпроцесс и с которым говорит по JSON-RPC.

**«Магнит» — это не метафора, а конкретный механизм.** Ключевая строка из спецификации ACP:

> *The Client passes the user's configured MCP servers to the Agent in `session/new`, and the Agent connects to them directly.*

То есть ACP-клиент (редактор) **передаёт агенту свой список MCP-серверов**. А `u2ai-server`
уже умеет быть MCP-клиентом (`src/client/mcp.js`, `src/client/proxy.js` — `createToolProxy`,
`connectServers`, HTTP + stdio). Значит: один и тот же механизм (`createToolProxy`) сегодня
используется для внешних MCP-серверов из `~/.ai-serve/mcp.json`, а после ACP будет
использоваться для серверов, которые дал редактор. **Это один и тот же код**, только
источник конфигурации другой.

**Три следствия, которые стоит зафиксировать до кода:**

1. **Специализация `u2ai-webdev` — не блокер, а разные профили одного агента.**
   `u2ai-server` уже умеет быть разным: `roles/*` (analyzer, director, executor, tooler,
   suggester) и `ROLE_TOOLS` (`read` / `all` / `none`). ACP добавляет третий измерение —
   *модель работы* (mode), а не набор инструментов. Режимы ACP (`ask` / `plan` / `code`)
   ложатся поверх существующих ролей без конфликта.

2. **Модульность — это фича, а не ограничение.** ACP-специализация `u2ai-webdev`
   (дизайн, ассеты, браузер, скриншоты) не выражается в ACP, и не должна: ACP — это
   *протокол доступа к агенту*, а не протокол описания всех его возможностей. Для своих
   возможностей у каждой системы дома уже есть свой путь — **MCP**. То есть правильная
   формула дома:

   > **ACP = как добраться до агента. MCP = что агент умеет.**

   Это ровно то, что говорит спецификация: «You don't choose between them. Most ACP Agents
   are also MCP clients.»

3. **Полная совместимость недостижима — и не нужна.** ACP описывает взаимодействие
   *редактор ↔ агент*. Дом специализирован: `u2ai-webdev` — это веб-дизайн, `u2ai-images` —
   картинки. Клиент ACP, который откроет `ai-serve acp`, получит *агента общего назначения
   с инструментами файловой системы и терминала* — и это ровно то, что умеет `u2ai-server`.
   Специализированные системы подключаются **снаружи** (как MCP-серверы, как sub-agent
   namespaces) — и это ровно то, как устроен дом.

**Позиция по версиям.** ACP v1 — стабильная; v2 — Preview, и v2 **ломает** v1
(`session/prompt` больше не завершает ход, `fs/*` и `terminal/*` удалены, `session/load`
удалён). Реализуем **v1 полностью**, структуру кода держим так, чтобы v2 добавился
отдельным слоем. Обоснование: v1 — то, что поддерживают существующие клиенты; v2 в
Preview и ещё не заморожен.

---

## 1. Что выяснено в коде (проверено, не предположено)

### 1.1. Точки входа, которые уже есть

| Что | Файл | Как устроено |
|---|---|---|
| MCP-сервер | `src/server/mcp.js` | свой JSON-RPC 2.0 без SDK; `createMcpServer({root, config, callTool, listClientTools, callClientTool})` → `{handle, listTools, close}` |
| stdio-транспорт | `src/server/stdio.js` | `startStdioServer({server, input, output})` — **одна строка JSON на сообщение** |
| Шина | `src/server/u2ai.js` | `createHub({token, onStart})`; хаб **ничего не знает о работе** — исполнитель подключается вызывающей стороной |
| Агент шины | `src/server/agent.js` | `createServerAgent({hub, config, root, approve, onEvent})` → `{start(run, frame)}`; команды `ask`/`run`/`chat` |
| Цикл роли | `src/roles/index.js` | `createRoleAsk({client, tools, ...})` → `ask({prompt, schema, schemaName})`; `runAgent` = analyzer → director → executor |
| Каталог инструментов | `src/tools/tools.js` | `TOOL_SPECS` (17 инструментов: `category`/`group`/`risk`/`description`/`parameters`), `toolAllowed`, `needsApproval`, `executeToolRequest` |
| MCP-клиент | `src/client/mcp.js`, `src/client/proxy.js` | `createMcpClient`, `createToolProxy(entries)` → `proxy.has(name)` / `proxy.call(name, args)` |
| Суб-агент | `src/agent/subagent.js` | `createSubagentSpawner({executor, toolNamesFor, ...})` → `spawn({role, task, files})`; `runSubAgent` из `@u2ai/subagent` |
| Роли как контракты | `u2ai-images/src/roles/contracts.js` | `IMAGE_ROLES` = `{instructions, schema, schemaName}`; `imageNamespace({tools, facilities, data, roles})` — **готовый формат namespace'а** |
| Пространства | `u2ai-subagent/src/config/namespaces.js` | `normalizeNamespaces`, `toolRegistry(spec)`, `roleContractOf(spec, role)` |
| Дом проекта | `src/shared/house.js`, `src/server/publish.js` | `.ai/tmp/<run-id>/run.json`, `.ai/manifest.json`, `signRun(root, runId, {changes, state})` |

### 1.2. Точки, где ACP-адаптер встаёт

| ACP-метод | Что уже есть | Комментарий |
|---|---|---|
| `initialize` | — | новое |
| `session/new` | `createAccess({root})` + `TOOL_SPECS` | новое; рабочий каталог = `cwd` |
| `session/prompt` | `createRoleAsk().ask()` / `complete()` в `server/agent.js` | **переиспользовать цикл**, не писать заново |
| `session/update` | `publish(runId, event)` в `server/agent.js` | маппинг `text.delta`→`agent_message_chunk`, `tool.exec.start`→`tool_call`, … |
| `session/request_permission` | `hub.requestApproval` → `approval.request` | **прямой шов**: `approveFn` в `hub.runTool` |
| `session/cancel` | `run.controller.abort()` | прямо |
| `fs/read_text_file`, `fs/write_text_file` | `read_file` / `write_file` инструменты | ACP требует **абсолютные** пути, у нас пути **относительные** |
| `terminal/*` | `run_command` / `run_script` | у ACP терминал — **клиентский**; у нас — серверный |
| `session/load` | `.ai/tmp/<run-id>/run.json` | состояние прогона уже пишется, но **история диалога — нет** |

### 1.3. Три реальных блокера (не косметика)

**Блокер A — пути.** ACP требует абсолютные пути везде: `cwd`, `fs/read_text_file`,
`terminal/create`, `locations`, `diff`. Наши инструменты принимают **относительные** пути
от корня (`tools/filesystem.js` → `resolveInside(root, relative)`), и корневая привязка —
это наша **песочница** (`access/paths.js`: нельзя выйти за корень, нельзя трогать секреты,
`.git` и `node_modules` — только на чтение). Значит, адаптер обязан:

- принимать `cwd` из `session/new` как корень сессии;
- переводить абсолютный путь ACP → относительный от корня сессии;
- **отказывать**, если путь вне корня (это ровно то, что делает `resolveInside`).

Иначе ACP-клиент, спросивший `fs/read_text_file` на `/etc/passwd`, получил бы доступ за
пределами песочницы. Это не «повышение совместимости», это дыра.

**Блокер B — терминал.** В ACP терминал принадлежит **клиенту**: `terminal/create` — это
запрос агенту от клиента («выполни у себя»). У нас терминал серверный: `run_command`
исполняется в нашем процессе. Три варианта:

- **(A) Не объявлять `terminal`.** Клиент не получает `terminal/*`, агент работает своим
  `run_command`. Просто, честно, совместимо на 90%.
- **(B) Проксировать `terminal/*` клиенту.** Тогда `run_command` должен уходить в клиент.
  Инфраструктура для этого **уже есть**: `hub.requestTool` → `tool.request` → `tool.result`
  с `PROCESSABLE_TOOLS` (включая `run_command`, `run_script`). Но `terminal/*` в ACP — это
  **не инструмент**: у него `terminalId`, живой вывод, `kill`, `wait_for_exit`. Отображать
  `run_command` на `terminal/*` — значит эмулировать 5 методов через один инструмент.
- **(C) Смешанный режим:** `run_command` идёт в клиенту **если клиент держит инструмент**
  (тот самый `processing.claim`), иначе — серверу. Это ровно текущая семантика `hub.runTool`.

**Решение: (C).** Механизм `processing.claim` уже реализован, `run_command` уже в
`PROCESSABLE_TOOLS`, и это даёт редактору то, что он хочет — свои терминалы. Когда
клиент терминалы не даёт — агент работает своим. **Это и есть «повышение совместимости»
без потери специализации.**

**Блокер C — роль агента.** У `u2ai-server` есть два разных агента:

- **агент шины** (`server/agent.js`) — свободный разговор с инструментами, команды
  `ask`/`run`/`chat`. Это ближе всего к ACP-агенту.
- **агент ролей** (`roles/index.js`) — `analyzer` → `director` → `executor`, каждый со
  своей схемой ответа, `runAgent` = три фазы.

Для ACP-клиента (редактора) ожидание — «дай задачу, получи работу с инструментами»,
то есть **агент шины**. Роли полезны как **режимы** (mode), а не как основной путь.
Но роли дают то, чего нет у агента шины: **план** (`DIRECTOR_SCHEMA` → `plan.steps[]`),
который ACP умеет показывать как `session/update` с `plan`. Значит: режим `plan`
переиспользует `director` и публикует его шаги как ACP-план.

### 1.4. Специализация `u2ai-webdev` — что с ней делать

`u2ai-webdev` — 30+ инструментов (`src/agent/tool-specs.js`, 47 КБ), 120 КБ ролей,
свои стадии, свой браузер, свои ассеты. **Выражать это в ACP нельзя и не нужно.**

Правильная схема:

```
                     ┌──────────────────────────────┐
  редактор (Zed) ──►│  ai-serve acp  (ACP-агент)   │  ← «как добраться»
                     │  u2ai-server: общий агент     │
                     └───────────────┬──────────────┘
                                     │ mcpServers из session/new
                                     │ + ~/.ai-serve/mcp.json
                                     ▼
                     ┌──────────────────────────────┐
                     │  MCP-серверы                 │  ← «что агент умеет»
                     │  ai-webdev, ai-image, ...    │
                     └──────────────────────────────┘
```

`u2ai-webdev` подключается **как MCP-сервер** (у него уже есть `@modelcontextprotocol/node`
в зависимостях, и `src/agent/mcp.js`). Ничего переписывать не нужно: редактор отдаёт
`ai-webdev` в `mcpServers`, `u2ai-server` поднимает прокси через `createToolProxy`,
модель зовёт `webdev__*`. **Это «при-магнитивание» в буквальном смысле.**

И обратно: `ai-serve mcp` уже публикует инструменты сервера; `ai-serve acp` может
дополнительно публиковать инструменты **клиентов шины** (`hub.listClientTools()`) — так
ACP-клиент получает доступ к `vscode__read_file` и подобным.

---

## 2. Решения (что зафиксировано)

| Вопрос | Решение | Почему |
|---|---|---|
| Версия протокола | **ACP v1** (стабильная). v2 — отдельным слоем позже | v2 в Preview и ломает v1; `session/prompt` в v2 не завершает ход |
| Транспорт | **stdio** — `ai-serve acp` как подпроцесс редактора | единственный стабильный транспорт ACP; HTTP-транспорт ещё в RFD |
| Где живёт код | **новый модуль `src/acp/`** в `u2ai-server` | протокол — отдельная поверхность; `src/server/mcp.js` — образец рядом |
| Кто играет роль агента | **агент шины** (`server/agent.js`) как основа + роли как режимы | редактор ожидает «задача → работа с инструментами» |
| Терминал | **(C): клиент держит → клиент исполняет; иначе сервер** | механизм `processing.claim` уже есть и работает |
| FS | **корень сессии = `cwd` из `session/new`**, абсолютные пути ACP → относительные, выход за корень запрещён | иначе дыра в песочнице |
| Permission | **`session/request_permission`** вместо `approval.request` | прямое отображение; `allow_always` → запомнить |
| Сессии | `session/new` → id + состояние в `.ai/tmp/<session-id>/` | дом проекта уже так устроен |
| `session/load` | **не объявляем** `loadSession` в v1 (сначала) | нужна история диалога, которой нет; лучше не объявлять, чем объявить и сломаться |
| MCP-серверы | `mcpServers` из `session/new` → `createToolProxy` | прямая поддержка из спецификации |
| Команда CLI | `ai-serve acp` (+ `ai-serve acp --stdio`) | `COMMAND_NAMES` уже содержит список команд |
| Тесты | `test/acp.test.js` — офлайн, без сети | гард `test/offline-guard.js` уже есть |
| Совместимость v2 | держать `protocolVersion` в одном месте, слои `acp/v1/*` | v2 добавится рядом |

---

## 3. Архитектура адаптера

```
src/acp/
  protocol.js     — константы ACP: PROTOCOL_VERSION=1, коды ошибок, имена методов,
                    типы sessionUpdate, соответствие category→ToolKind
  server.js       — createAcpServer({config, root, ...}): JSON-RPC диспетчер,
                    initialize / session/new / session/prompt / session/cancel /
                    session/update / session/request_permission / session/list / session/close
  session.js      — createAcpSessionStore(): сессии, их корни, их история, отмена
  turn.js         — ход: промпт → цикл роли/агента → обновления → stopReason
  permissions.js  — session/request_permission ↔ шина: approveFn
  tools.js        — маппинг TOOL_SPECS → ACP tool_call (kind, title, locations),
                    fs/read_text_file + fs/write_text_file через клиента
  proxy.js        — MCP-серверы из session/new → createToolProxy → инструменты
  stdio.js        — транспорт: одна строка JSON на сообщение (по образцу server/stdio.js)
```

**Принцип: адаптер не трогает ядро.** Он **читает** `createServerAgent` / `createRoleAsk`
и **собирает** из них ACP-поверхность. Ядро (`roles/`, `tools/`, `openai/`) остаётся
без изменений, кроме двух точечных правок, перечисленных в шаге 3.

---

## 4. Шаги

Каждый шаг — отдельный коммит (`step-N: <что сделано>`) + галочка в `planned.md`.

---

### step-1 — Скелет протокола ACP

- [ ] `src/acp/protocol.js` — константы и чистые функции:
      `ACP_PROTOCOL_VERSION = 1`, `ACP_ERROR` (коды JSON-RPC + `-32002` unknown session),
      `ACP_METHODS` (список методов), `ACP_SESSION_UPDATES` (список `sessionUpdate`),
      `ACP_TOOL_KINDS` (read/edit/delete/move/search/execute/think/fetch/switch_mode/other),
      `acpKindOf(category)` — `read`→`read`, `write`→`edit`, `exec`→`execute`,
      `acpStopReasonOf(status)`.
- [ ] `src/acp/stdio.js` — `startAcpStdio({server, input, output})`: построчная framing
      (образец: `src/server/stdio.js`), ошибка парсинга → `-32700`, уведомление → без ответа.
- [ ] `src/acp/server.js` — `createAcpServer({...})` → `{handle(message), sessions, close()}`.
      Пока умеет только `initialize` + `ping`, остальное → `-32601`.
- [ ] `src/index.js` — экспорт публичного API адаптера.
- [ ] `test/acp.test.js` — 6 тестов: `initialize` отдаёт `protocolVersion: 1` и
      `agentCapabilities`; неизвестный метод → `-32601`; битая строка → `-32700`;
      уведомление без ответа; `ping` → `{}`.
- [ ] `npm run check`, `npm test`.

**Файлы:**
- `submodules/u2ai-server/src/acp/protocol.js` (новый)
- `submodules/u2ai-server/src/acp/stdio.js` (новый)
- `submodules/u2ai-server/src/acp/server.js` (новый)
- `submodules/u2ai-server/src/index.js`
- `submodules/u2ai-server/test/acp.test.js` (новый)

---

### step-2 — Инициализация и возможности

- [ ] `initialize` — полный ответ:
      ```json
      {
        "protocolVersion": 1,
        "agentCapabilities": {
          "loadSession": false,
          "promptCapabilities": { "image": true, "audio": false, "embeddedContext": true },
          "mcpCapabilities": { "http": true, "sse": false },
          "sessionCapabilities": { "list": {}, "close": {}, "additionalDirectories": {} }
        },
        "agentInfo": { "name": "ai-serve", "title": "Universal-AI server", "version": "0.3.0" },
        "authMethods": []
      }
      ```
- [ ] Накопление `clientCapabilities` клиента: `fs.readTextFile`, `fs.writeTextFile`,
      `terminal`, `elicitation`, `subagents`, `plan` — **проверяются перед каждым вызовом**
      (спецификация требует проверять, а не угадывать).
- [ ] Версия: если клиент просит `protocolVersion: 2` — отвечаем `1` (v2 не реализован);
      если клиент просит неизвестную версию — `1` + предупреждение в `_meta`.
- [ ] `session/new` — создание сессии:
      - `cwd` (абсолютный) → корень сессии; проверка `resolveInside` для корня;
      - `mcpServers` → подключение через `createToolProxy` (stdio + http);
      - настройки из `session/new`: модель, режим, effort;
      - ответ: `{ "sessionId": "sess_..." }` + `modes` (см. шаг 5).
- [ ] Ошибки: неизвестная сессия → `-32002`; неверный `cwd` → `-32602` с текстом.
- [ ] Тесты: 8 — `initialize` со всеми capability; клиент без `fs` → мы не зовём `fs/*`;
      `session/new` возвращает id; `session/new` с `mcpServers` поднимает stdio-сервер
      (подставной) и его инструмент попадает в каталог; `cwd` вне проекта → `-32602`;
      запрос v2 → ответ 1.

**Файлы:**
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/src/acp/session.js` (новый)
- `submodules/u2ai-server/test/acp.test.js`

---

### step-3 — Ход: промпт, обновления, отмена

Ключевое: **переиспользуем цикл**, не пишем новый агент.

- [ ] `src/acp/turn.js` — `runAcpTurn({session, prompt, onUpdate, signal})`:
      1. промпт ACP (`ContentBlock[]`) → текст + `input` для Responses API
         (`textPart`, `imagePart` — в `openai/responses.js` уже есть);
      2. вызов `createRoleAsk`/`ask` с инструментами сессии;
      3. каждый ответ модели → `session/update`:
         - `text.delta` → `agent_message_chunk`
         - `reasoning.delta` → `agent_thought_chunk`
         - `tool.exec.start` → `tool_call` (`status: pending`)
         - `tool.exec.done` → `tool_call_update` (`completed`/`failed`, `content`, `locations`)
         - `warning` → `agent_message_chunk` (или `notice`, если клиент умеет)
         - `error` → `tool_call_update` c `failed` + текст
      4. конец → `{ "stopReason": "end_turn" }`; при отмене → `"cancelled"`;
         при лимите ходов → `"max_turn_requests"`; при отказе модели → `"refusal"`.
- [ ] **Правка ядра №1:** `src/server/agent.js` — `forward()` (строка 171) сейчас
      **теряет** `tool.call.start` и `tool.args.done`. Расширяем `forward` и добавляем
      пробрасывание `tool.call.start` / `tool.args.done` — иначе ACP-клиент не увидит
      начало вызова инструмента. *(Правка минимальная, обратно совместимая.)*
- [ ] **Правка ядра №2:** `src/cli.js:156` — `onEvent: (run, event) => renderer?.event?.(event)`
      не совпадает с вызовом `onEvent?.({id: runId, ...event})` в `server/agent.js:147`.
      **Арифметика аргументов не сходится** — рендерер печатает `[text.delta]` без текста.
      Чиним: `onEvent: (event) => renderer?.event?.(event)`. *(Баг найден попутно —
      чинить, т.к. тот же сток использует ACP.)*
- [ ] `session/cancel` — `run.controller.abort()`; ход доходит до `stopReason: "cancelled"`,
      **не** до ошибки JSON-RPC (спецификация прямо требует этого).
- [ ] `session/close` — отмена работы, освобождение ресурсов, ответ `{}`.
- [ ] Тесты: 12 — текстовый промпт → `agent_message_chunk` + `end_turn`;
      вызов инструмента → `tool_call` + `tool_call_update`;
      отмена → `cancelled`; лимит ходов → `max_turn_requests`;
      отказ модели → `refusal`; уведомление `session/cancel` без ответа.

**Файлы:**
- `submodules/u2ai-server/src/acp/turn.js` (новый)
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/src/server/agent.js` (правка `forward`)
- `submodules/u2ai-server/src/cli.js` (правка `onEvent`)
- `submodules/u2ai-server/test/acp.test.js`

---

### step-4 — Права: `session/request_permission`

- [ ] `src/acp/permissions.js` — мост между ACP и шиной:
      - ACP-вызов `session/request_permission` → `hub.requestApproval(runId, {...}, signal)`;
      - ответ клиента → `approve`/`reject` → решение `approveFn`;
      - `allow_once` / `allow_always` / `reject_once` / `reject_always` —
        **соответствие режимам шины**: `yes`/`no`/`always`/`abort`.
      - `always` → запомнить в сессии (по имени инструмента и категории) —
        «The Agent owns remembered decisions».
- [ ] Маппинг категории → `ToolKind` для `toolCall.kind`:
      `read`→`read`, `write`→`edit`, `exec`→`execute`.
- [ ] `toolCall` в запросе прав: `{toolCallId, title, kind, status, rawInput}` —
      показываем **имя инструмента, аргументы и категорию**; команда показывается
      целиком (спецификация: «show commands and paths in full»).
- [ ] Клиент без `session/request_permission` (то есть не ACP-клиент) → обычный
      `approve` режим конфигурации (`ask`/`read`/`write`/`all`).
- [ ] Тесты: 9 — разрешение → инструмент исполнен; отказ → инструмент не исполнен,
      модель получила отказ; `allow_always` → второй вызов не спрашивает;
      отмена во время ожидания прав → `cancelled`; категория → kind.

**Файлы:**
- `submodules/u2ai-server/src/acp/permissions.js` (новый)
- `submodules/u2ai-server/src/acp/tools.js` (новый)
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/test/acp.test.js`

---

### step-5 — Инструменты: `fs/*`, `terminal/*`, режимы

- [ ] `src/acp/tools.js`:
      - **FS через клиента** (если клиент объявил `fs.readTextFile`/`fs.writeTextFile`):
        ACP-путь (абсолютный) → относительный от корня сессии → `read_file`/`write_file`;
        **выход за корень → ошибка** (`resolveInside` это уже умеет);
        несохранённый буфер редактора виден модели — это и есть смысл `fs/*`.
      - **FS серверная** (клиент не дал `fs`) — агент работает своими `read_file`/`write_file`.
      - **Терминал** (вариант C): `run_command`/`run_script` уходят клиенту, если он
        держит инструмент (`processing.claim`); иначе — серверу. Реализуется через
        `hub.runTool` — без изменений ядра.
      - **Инструменты клиентов шины** (`hub.listClientTools()`) — попадают в каталог
        сессии, чтобы ACP-клиент видел `vscode__*`.
- [ ] **Режимы сессии** (`session/set_mode` + `available_commands_update`):
      | mode | что делает |
      |---|---|
      | `ask` | только чтение, ответ без правок |
      | `plan` | роль `director`: план публикуется как `session/update` с `plan` |
      | `code` | роль `executor`: полный доступ к инструментам |
      | `auto` | по умолчанию: анализ → план → исполнение (как `runAgent`) |
      Текущий режим и список — в ответе `session/new` (`modes.currentModeId`,
      `modes.availableModes`).
- [ ] **Slash-команды** (`available_commands_update`): `/plan`, `/code`, `/ask`,
      `/analyze` — команды переключают режим.
- [ ] Тесты: 11 — `fs/read_text_file` внутри корня → текст; вне корня → ошибка;
      `fs/write_text_file` → файл записан; клиент без `fs` → `fs/*` не вызывается;
      `terminal/create` без capability клиента → не вызывается;
      `session/set_mode` → `current_mode_update`; `plan` → `session/update` с `plan`.

**Файлы:**
- `submodules/u2ai-server/src/acp/tools.js`
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/src/acp/turn.js`
- `submodules/u2ai-server/test/acp.test.js`

---

### step-6 — MCP-серверы из `session/new` (магнит)

- [ ] `src/acp/proxy.js` — `connectSessionMcp({servers, env, signal})`:
      - stdio: `{name, command, args, env}` → `connectServer` (`src/client/proxy.js`);
      - http: `{type:'http', name, url, headers}` → тот же `connectServer`;
      - ошибки сервера — **предупреждение**, не падение сессии
        («A server that does not come up does not stop the others» — тот же принцип, что в MCP-клиенте).
- [ ] Инструменты MCP-серверов попадают в каталог сессии с префиксом `server__tool`
      (как в `proxyToolName`) — имена не конфликтуют с инструментами сервера.
- [ ] Клиент ACP может **сам** быть MCP-сервером для агента (паттерн из архитектуры ACP):
      мы даём редактору простой способ отдать свои инструменты — через `mcpServers`
      в `session/new` (stdio-прокси) либо через уже существующий `tools.register` шины.
- [ ] Прокси закрывается вместе с сессией (`session/close`, `session/cancel`).
- [ ] Тесты: 7 — stdio-сервер из `session/new` → его инструмент в каталоге и вызов
      доходит до него; http-сервер → то же; битый сервер → сессия жива, ошибка в
      `_meta`; имена с префиксом; закрытие сессии закрывает прокси.

**Файлы:**
- `submodules/u2ai-server/src/acp/proxy.js` (новый)
- `submodules/u2ai-server/src/acp/session.js`
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/test/acp.test.js`

---

### step-7 — Сессии: `session/list`, `session/load`, `session/delete`

- [ ] `session/list` — список живых сессий: `{sessionId, cwd, title, updatedAt}`.
      Сессии живут в памяти процесса; для перезапуска — состояние в `.ai/tmp/<session-id>/`.
- [ ] `session/load` — **решаемо, но не в этом шаге.** Требует истории диалога.
      Сейчас `.ai/tmp/<run-id>/run.json` хранит состояние прогона, но не реплики.
      *Вариант на потом:* писать `history.jsonl` в состояние сессии (шаг 8).
      Пока `loadSession: false` — и `session/load` → `-32601` (честнее, чем сломаться).
- [ ] `session/delete` — удалить сессию из списка и с диска.
- [ ] `session_info_update` — заголовок сессии ставится по первому промпту.
- [ ] Тесты: 6 — `session/list` показывает сессию; `session/delete` убирает;
      `session/load` → `-32601` (пока не реализовано); `session_info_update` с заголовком.

**Файлы:**
- `submodules/u2ai-server/src/acp/session.js`
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/test/acp.test.js`

---

### step-8 — Дом проекта: состояние сессии, контракт, история

- [ ] Сессия ACP пишет своё состояние в **тот же закон дома**, что и прогоны шины:
      `.ai/tmp/<session-id>/session.json` — что это за сессия, `cwd`, модель, режим,
      что она изменила.
- [ ] Файлы, которые сессия изменила, подписываются в контракт проекта
      **той же функцией**, что и у прогона: `signRun(root, sessionId, {changes, state})`
      (`src/server/publish.js`). Одна функция — один закон; никакой отдельной «ACP-логики».
- [ ] История диалога — `.ai/tmp/<session-id>/history.jsonl` (по строке на обмен):
      это то, что позволит включить `session/load` позже без изменения формата.
- [ ] `session/close` → состояние дописывается и подписывается.
- [ ] Тесты: 6 — сессия пишет `session.json`; изменённые файлы в `.ai/manifest.json`
      в секции `server`; `history.jsonl` пишется; закрытие сессии подписывает контракт;
      путь в контракте — относительный, со слэшами.

**Файлы:**
- `submodules/u2ai-server/src/acp/session.js`
- `submodules/u2ai-server/src/server/publish.js` (возможно — общий помощник)
- `submodules/u2ai-server/test/acp.test.js`

---

### step-9 — Команда CLI `ai-serve acp`

- [ ] `src/help.js` — `COMMAND_NAMES` += `'acp'`; текст справки:
      ```
      acp                Run the Agent Client Protocol agent: stdio, for an editor.
      ```
- [ ] `src/cli/parser.js` — флаг `--stdio` уже есть; отдельный флаг не нужен.
- [ ] `src/cli.js` — `commandAcp(opts)`:
      - грузит конфиг (`loadConfig`), создаёт `createAcpServer`;
      - `startAcpStdio({server})` — **stdout только под ACP**: никаких `console.log`
        в stdout после старта (правило протокола: «MUST NOT write anything to stdout
        that is not a valid ACP message»);
      - логи — в **stderr**;
      - `process.stdin` закрыт → сервер останавливается.
- [ ] `bin/ai-serve.js` / `src/tui/cli.js` — команда `acp` идёт **мимо** графической
      оболочки: `mainTui` при не-TTY и так уходит в headless-воркер, но для `acp`
      путь должен быть прямым (`bin/ai-serve acp` → сразу stdio-сервер).
      Проверяем и при необходимости правим `src/tui/cli.js`.
- [ ] `package.json` — новая точка входа в `exports`:
      `"./acp": "./src/acp/index.js"` — чтобы другие пакеты дома могли встроить адаптер.
- [ ] Тесты: 5 — `ai-serve acp --help`; `ai-serve acp` поднимается и отвечает на
      `initialize` по stdio; в stdout нет ничего, кроме ACP-сообщений; `Ctrl-C` → код 0;
      `ai-serve acp` в `COMMAND_NAMES`.

**Файлы:**
- `submodules/u2ai-server/src/help.js`
- `submodules/u2ai-server/src/cli.js`
- `submodules/u2ai-server/src/tui/cli.js`
- `submodules/u2ai-server/package.json`
- `submodules/u2ai-server/src/acp/index.js` (новый)
- `submodules/u2ai-server/test/acp.test.js`, `submodules/u2ai-server/test/cli.test.js`

---

### step-10 — Документация

- [ ] `README.md` (EN) — раздел **«The Agent Client Protocol»**:
      - что это и зачем (редакторы, не знающие про `ai-serve`);
      - `ai-serve acp` — как запустить в Zed / Neovim / Helix;
      - таблица возможностей: что объявлено, что не объявлено и почему
        (`loadSession: false`, `audio: false`, `sse: false`);
      - отображение ролей дома на режимы ACP;
      - отображение MCP-серверов редактора на инструменты агента.
- [ ] `planned.md` (RU) — отметки шагов, раздел об ACP.
- [ ] `idea.md` — строка о ACP в назначении пакета.
- [ ] Регистр ACP (по желанию, отдельным шагом): `agent.json` в
      <https://github.com/agentclientprotocol/registry> — «Submit your Agent».
      *Требует authMethods непустых по правилам реестра — значит отложен: у нас
      нет протокольного auth.*

**Файлы:**
- `submodules/u2ai-server/README.md`
- `submodules/u2ai-server/planned.md`
- `submodules/u2ai-server/idea.md`

---

## 5. Порядок и риски

### Порядок (жёсткая зависимость)

```
step-1 (скелет)  →  step-2 (инициализация)  →  step-3 (ход)
                                    ↘            ↓
                                  step-4 (права) → step-5 (инструменты/режимы)
                                                       ↓
                                            step-6 (MCP-прокси)
                                                       ↓
                                     step-7 (сессии) → step-8 (дом)
                                                       ↓
                                       step-9 (CLI) → step-10 (документация)
```

Шаги 1–3 — ядро. Без них остальное не имеет смысла.
Шаги 4–5 — то, что делает агента **полезным** в редакторе (права и инструменты).
Шаги 6–8 — то, что делает его **домашним** (MCP, сессии, закон дома).

### Риски и что делаем, если они сбудутся

| Риск | Вероятность | Что делаем |
|---|---|---|
| Клиент без `fs`/`terminal` capability | **высокая** | это норма: агент работает своими инструментами. Проверка capability — обязательна |
| Редактор ждёт `session/load` | средняя | не объявляем capability → клиент не зовёт. Позже — шаг с историей |
| ACP v2 уйдёт вперёд | средняя | `protocolVersion` в одном месте; v2 — отдельный слой `src/acp/v2/` |
| Клиент шлёт `mcpServers` с `env` c секретами | средняя | секреты **не** пишем в `_meta`, ошибки и логи (требование спецификации) |
| Редактор не переваривает 17 инструментов | низкая | каталог и так небольшой; `tools.read/write/terminal` в конфиге режут |
| `acp-tck` требует `session/load` | низкая | tck экспериментален; пройдём те, что покрываем |
| Правки ядра (шаг 3) ломают шину | **низкая, но важно** | `forward` расширяем, а не меняем; `onEvent` — исправление бага; регресс `npm test` |

### Чего сознательно **не** делаем

- **Не переписываем ядро агента.** ACP — поверхность, а не новый агент.
- **Не выражаем специализацию `u2ai-webdev` в ACP.** Она идёт через MCP.
- **Не делаем HTTP-транспорт ACP.** Он в RFD; stdio — стабильный.
- **Не делаем `session/load` в первом проходе.** Нет истории — не объявляем.
- **Не трогаем `u2ai-webdev`/`u2ai-images`.** Их подключение — через MCP и namespaces,
  а это уже работает.
- **Не вводим свою аутентификацию.** Ключи — из `~/.ai-serve/config.json`, как сейчас.

---

## 6. Критерии готовности

- [ ] `ai-serve acp` отвечает на `initialize`, `session/new`, `session/prompt`,
      `session/cancel`, `session/request_permission`, `session/list`, `session/close`.
- [ ] Текст модели приходит как `agent_message_chunk`; вызовы инструментов — как
      `tool_call` + `tool_call_update`; права — как `session/request_permission`.
- [ ] Абсолютный путь за пределами корня сессии **отклоняется**.
- [ ] MCP-сервер из `session/new` поднимается, его инструменты видны модели и вызываются.
- [ ] Изменённые файлы попадают в `.ai/manifest.json` секцией `server`.
- [ ] В stdout процесса — **только** ACP-сообщения.
- [ ] `npm run check` и `npm test` зелёные; новых тестов ≥ 80.
- [ ] README описывает команду и границы совместимости.

---

## 7. Открытые вопросы (нужен ответ пользователя)

1. **Объём первой итерации.** Делать все 10 шагов сразу, или сначала ядро
   (1–5: `ai-serve acp` + ход + права + инструменты), а MCP-прокси и сессии — вторым
   заходом? *Рекомендация: шаги 1–5 первым коммитом-серией, 6–10 — следом.*
2. **`u2ai-webdev` как MCP.** Проверяем ли мы вживую, что `ai-webdev` поднимается как
   MCP-сервер и его инструменты видны через ACP? Это проверка «магнита» — но требует
   `ai-webdev` в рабочем состоянии.
3. **Реестр ACP.** Откладываем (нет auth-методов) или добавляем запись с пустым `authMethods`?
4. **`u2ai-webdev`/`u2ai-images` — отдельные ACP-агенты?** Можно ли сделать так, чтобы
   `ai-webdev acp` тоже говорил по ACP со своими инструментами? Это уже не «протокол
   доступа», а «протокол специализации» — и это отдельный вопрос (см. §1.4).
