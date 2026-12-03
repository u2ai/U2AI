# План: ACP (Agent Client Protocol) для дома Universal-AI

> **Статус: выполнено (2026-12-03).** Все 13 шагов сделаны, каждый — отдельным коммитом.
>
> Спецификация: <https://agentclientprotocol.com> — v1 (стабильная), v2 (Preview, отложена).
> Набор проверок агента: [acp-tck](https://github.com/agentclientprotocol/acp-tck).
>
> Репозитории-владельцы:
> - `C:\Projects\Universal-AI\submodules\u2ai-server` (`@u2ai/server`) — **эталон протокола**;
> - `C:\Projects\Universal-AI\submodules\u2ai-webdev` (`@u2ai/webdev`) — ACP-агент веба;
> - `C:\Projects\Universal-AI\submodules\u2ai-images` (`@u2ai/images`) — ACP-агент картинок.
>
> Пуш не делаем: один коммит на шаг, локально.

---

## 0. Решения пользователя (2026-12-03)

| Вопрос | Решение | Следствие для плана |
|---|---|---|
| Объём | **Все 10 шагов** | план не урезаем |
| Проработка блокеров | **Нужны адаптеры** — не «обойти», а решить | §3: у каждого блокера свой адаптер |
| Проверка магнита (`ai-webdev` как MCP) | **Реализовать** | это шаг 6 + шаг 11 (живая проверка) |
| Реестр ACP | **Пустой** (`authMethods: []`) | регистрация с пустым списком — отдельная строка в шаге 10 |
| ACP-агенты для `u2ai-webdev`/`u2ai-images` | **Да** | протокол — общий; появляются шаги 11–13 |
| Коммиты | **По этапам** | каждый шаг — отдельный коммит с галочкой в `planned.md` |

**Ключевое следствие для вопроса 4.** Пользователь уточнил: `u2ai-images` работает **через
подсистему `u2ai-subagent`** и тоже предоставляет свой инструментарий и реестр — как
`u2ai-server` и `u2ai-webdev`. Значит:

> Три системы дома — три **профиля** одного ACP-агента, а не три разных протокола.

И пользователь добавил важную мысль: `u2ai-webdev` по отношению к серверу работает
**как супер-суб-агент**. Это меняет архитектуру: `ai-webdev` — не «другой агент с
другим набором инструментов», а **делегат**, которому сервер передаёт работу.

---

## 1. Идея и что из неё следует

### 1.1. Что даёт ACP дому

Три поверхности, и ни одна не говорит с чужим редактором:

| Поверхность | Протокол | Кто говорит |
|---|---|---|
| MCP-сервер | MCP | любой MCP-клиент |
| Шина `ai-serve` | свой, v0.4 | расширение VSCode |
| HTTP `/v1/*` | свой REST | расширение VSCode |

ACP добавляет ровно это: `ai-serve acp` — процесс, который любой ACP-клиент (Zed,
Neovim, Helix, JetBrains, OpenCode) запускает как подпроцесс и с которым говорит по
JSON-RPC.

### 1.2. «Магнит» — это конкретный механизм

Ключевая строка спецификации ACP:

> *The Client passes the user's configured MCP servers to the Agent in `session/new`, and the Agent connects to them directly.*

Значит: ACP-клиент (редактор) **передаёт агенту свой список MCP-серверов**. А `u2ai-server`
уже умеет быть MCP-клиентом (`src/client/mcp.js`, `src/client/proxy.js` →
`createToolProxy`, `connectServer`, HTTP + stdio). Сегодня этот механизм берёт серверы
из `~/.ai-serve/mcp.json`; после ACP он берёт их **ещё и от редактора**.

**Тот же код, другой источник конфигурации.** Это и есть «при-магничивание».

### 1.3. Формула дома

> **ACP = как добраться до агента. MCP = что агент умеет.**

Спецификация говорит то же самое: «You don't choose between them. Most ACP Agents are
also MCP clients.»

### 1.4. Главное: ACP — это **тот самый** протокол, который был задуман изначально

> *«Я всю систему изначально задумывал, чтобы оно могло использовать FS и CLI-функции от
> IDE (extension API), а не только от NodeJS… чтобы агент находился например здесь, а
> работать могло даже из под IDE через SSH в Linux (в теории), через функции этого
> VSCode API. И чтобы даже вызовы (инструменты) можно было так пробрасывать, вроде FS,
> CLI, terminal и т.д.»* — пользователь, 2026-12-03

**Это не новая идея — это узнавание.** Дом уже построен ровно так, как вы задумывали;
ACP — стандартный вход в ту же архитектуру.

| Задумано изначально | Как сделано в доме | Что даёт ACP |
|---|---|---|
| FS и CLI **от IDE**, а не от NodeJS | шина `ai-serve`: кадр `tools.register` (клиент публикует свои инструменты) и `processing.claim` (клиент **держит** инструмент и исполняет его сам) | клиент ACP публикует свои инструменты **по стандарту** — вместо самодельного `tools.register` |
| Агент может быть **здесь**, а работать **там** | шина: агент в процессе сервера, инструменты — у клиента (VSCode) | то же самое, но по стандарту: `fs/*` и `terminal/*` — методы **клиента** |
| Обмены данными между процессами и воркерами | `shared/protocol.js` (кадры), `shared/shared.js` (общая память), `shared/worker.js` (поток/процесс) | не меняется — это **внутри** дома |
| Пробрасывать вызовы FS/CLI/terminal | `hub.runTool` → `requestTool` → `tool.request` → `tool.result` | то же, но клиент ACP получает это стандартными `fs/*` и `terminal/*` |
| Через SSH в Linux (в теории) | `src/agent/remote.js` — **заглушка** на 14 строк | ACP даёт **уже готовый** удалённый сценарий: агент — процесс на сервере, клиент — на машине пользователя |

**Что из этого следует для архитектуры:**

1. **ACP — не «ещё один протокол», а стандартизация шины.** Шина `ai-serve` (v0.4) уже
   умеет всё нужное: клиент публикует инструменты, клиент держит инструмент и исполняет
   его сам, агент спрашивает права. ACP даёт этому **стандартное имя и стандартный вход** —
   и редакторы, которые знают ACP, работают без нашего кода.

2. **«Держать инструмент» (`processing.claim`) — это и есть `held`-уровень моста
   терминала.** Уровень `held` из шага 5 — не изобретение адаптера, а **существующий
   механизм дома**, который ACP называет своими словами.

3. **Проброс FS/CLI через IDE уже работает** — через `vscode__read_file` и подобное.
   ACP добавляет: редактору не нужно знать наш протокол, достаточно объявить
   `fs.readTextFile` и `terminal: true`.

4. **SSH-сценарий закрывается ACP-ом без нового кода.** Агент живёт на сервере
   (`ai-serve acp` поднимается там), клиент — у пользователя. Редактор говорит по ACP
   через SSH-туннель, а файлы и терминал остаются у пользователя. Сегодня для этого
   нужен был бы наш собственный протокол поверх WebSocket; ACP — стандартный.

5. **Одно важное различие.** Спецификация ACP говорит: *«The Client performs file system
   and terminal operations itself»* — то есть **клиент исполняет**, а агент только
   спрашивает. Это ровно то, что задумано: права и операции остаются у IDE.

**Значит, порядок шагов меняется:** ACP-адаптер — не «новый агент», а **новый вход в
существующую шину**. Профиль `server` должен говорить с шиной (`hub.runTool`), а не
исполнять инструменты напрямую — тогда пробрасывание в IDE работает **и** через ACP.

### 1.5. Ответ на сомнение о специализации

Специализация `u2ai-webdev` — **не блокер совместимости**, а разные профили:

- `u2ai-server` уже умеет быть разным: `roles/*` + `ROLE_TOOLS` (`read`/`all`/`none`).
  ACP добавляет третье измерение — *режим работы* (mode), а не набор инструментов.
- `u2ai-webdev` (30+ инструментов) **не выражается в ACP и не должен** — он
  подключается **как MCP-сервер**, его инструменты приходят в модель как `webdev__*`.
- Полная совместимость ACP недостижима и не нужна: ACP описывает *доступ к агенту*,
  а не *описание всех его возможностей*.

### 1.6. Новая архитектура: три профиля одного агента

Раз ACP нужен трём системам, протокол должен быть **один**. Иначе получится три
реализации ACP, и каждая будет жить своей жизнью.

```
                       ┌──────────────────────────────────────┐
   редактор (Zed) ───► │  ai-serve acp   ← эталон протокола    │  ← «как добраться»
                       │  @u2ai/server                            │
                       └──────────────────┬───────────────────┘
                                          │ профиль агента
                          ┌───────────────┼───────────────┐
                          ▼               ▼               ▼
                    общий агент    webdev-профиль   images-профиль
                    (файлы,       (свои 30+        (свои 30+,
                     терминал)     инструментов)    реестр ассетов)
                          │               │               │
                          └───────────────┴───────────────┘
                                          │
                       mcpServers из session/new + ~/.ai-serve/mcp.json
                                          ▼
                                 MCP-серверы (внешние)
```

**Ключевое решение: где живёт код протокола.**

Дом вендорит общие модули **побайтово** (проверено хешами):
`shared/protocol.js`, `shared/shared.js`, `shared/worker.js`, `shared/house.js`,
`shared/code-*.js` — одинаковые в пакетах. Это закон дома.

Значит, ACP-модуль вендорится **так же**: эталон — в `u2ai-server/src/acp/`, копия —
в `u2ai-webdev/src/acp/` и `u2ai-images/src/acp/`. Копии **побайтово одинаковы**
(кроме строки `@usedBy`, как в остальных вендоренных файлах).

**Что вендорится, а что нет:**

| Файл | Вендорится? | Почему |
|---|---|---|
| `acp/protocol.js` | **да** — побайтово | чистые константы и функции |
| `acp/stdio.js` | **да** — побайтово | транспорт, ноль знаний о системе |
| `acp/server.js` | **да** — побайтово | диспетчер JSON-RPC |
| `acp/session.js` | **да** — побайтово | сессии, их корни, их отмена |
| `acp/turn.js` | **нет** — **адаптер на систему** | здесь различие профилей |
| `acp/tools.js` | **нет** — **адаптер на систему** | каталог инструментов разный |
| `acp/permissions.js` | **нет** — **адаптер на систему** | разные механизмы прав |
| `acp/proxy.js` | **да** — побайтово | MCP-прокси одинаков |

**Различие профилей — ровно один интерфейс.** Адаптер системы реализует его:

```js
/**
 * Профиль агента: что нужно системе, чтобы говорить по ACP.
 * @typedef {object} AcpProfile
 * @property {string} name                    — имя системы ('server', 'webdev', 'images')
 * @property {string} title                   — имя для человека
 * @property {() => Promise<object[]>} tools  — каталог инструментов: {name, description, parameters, kind}
 * @property {(call: object, ctx: object) => Promise<object>} call — исполнить инструмент
 * @property {(request: object, ctx: object) => Promise<object>} ask — ход: промпт → ответ
 * @property {(ctx: object) => Promise<object>} [sessionOptions] — что ещё сессия умеет
 */
```

Тогда `acp/turn.js` и `acp/tools.js` — **общие**: они работают с профилем, а не с
системой. А профиль — это ~150 строк в каждом пакете.

**Пересмотр: это лучше, чем я предлагал.** Профиль — это не «адаптер», это
**явное место, где живёт специализация**. `u2ai-webdev` говорит ACP своими
инструментами, `u2ai-images` — своими, `u2ai-server` — общими. Протокол один.

### 1.7. `u2ai-webdev` как супер-суб-агент

Ваше уточнение: webdev по отношению к серверу — **супер-суб-агент**. Это уже есть в
коде, но в другой форме:

| Что | Где сейчас | Как будет в ACP |
|---|---|---|
| webdev вызывается сервером | `u2ai-webdev/src/agent/bridges.js` — `runBridge` как **внешний процесс** | webdev — MCP-сервер, его инструменты видны модели |
| webdev как делегат | нет | webdev получает **свою ACP-сессию** в сессии сервера |

**Конкретное решение:** в режиме `webdev` агент сервера работает не своими
инструментами, а инструментами webdev-MCP. Модель сервера видит `webdev__*` и
вызывает их; webdev выполняет их **своим** кодом (свои стадии, своя пайплайн-логика,
свой браузер). Это и есть супер-суб-агент по отношению к серверу — и это уже
работает через MCP, без ACP.

**Значит, отдельный ACP-агент для webdev — это про *другое*.** Есть два разных
требования, и их не надо смешивать:

| Требование | Как решается |
|---|---|
| Сервер вызывает webdev (супер-суб-агент) | **MCP**: webdev поднимается как MCP-сервер, сервер его подключает. Работает уже сегодня |
| Редактор говорит **прямо с webdev** как с агентом | **ACP**: `ai-webdev acp` — отдельный агент со своим профилем |

Оба нужны. Второй — это `ai-webdev acp`: редактор подключается к webdev-профилю
напрямую и получает веб-специализированного агента (30+ инструментов, стадии,
пайплайн) без сервера посередине.

**Итого по вопросу 4:**

| Система | ACP-агент | Профиль |
|---|---|---|
| `@u2ai/server` | `ai-serve acp` | общий: ФС, терминал, workspace, роли дома |
| `@u2ai/webdev` | `ai-webdev acp` | веб: 30+ инструментов, стадии, пайплайн, браузер |
| `@u2ai/images` | `ai-image acp` | картинки: генерация, редактура, SVG, декор, реестр ассетов |

Плюс: `u2ai-images` **не имеет своих текстовых моделей** (после шага 8 плана
`house-images-subagent`) — весь текстовый work идёт через `u2ai-subagent`. Значит
ACP-агент images устроен так: профиль images даёт **контракты ролей** и
**инструментарий**, а исполнитель — `u2ai-subagent` (`runSubAgent` с namespace'ом
images). **Это уже сделано**: `u2ai-images/src/agent/subagent.js` → `createImageSpawner`
с `namespaces: { images: imageNamespace({tools, facilities, roles}) }`.

Значит ACP-профиль images — это **тот же спавнер**, только его вызов приходит из
редактора, а не из CLI.

---

## 2. Решения (зафиксированы)

| Вопрос | Решение |
|---|---|
| Версия протокола | **ACP v1**. v2 — Preview, ломает v1; отдельным слоем позже |
| Транспорт | **stdio** (единственный стабильный; HTTP в RFD) |
| Код протокола | **эталон в `u2ai-server/src/acp/`**, вендорится побайтово в webdev и images |
| Различие систем | **профиль** (`AcpProfile`) — ~150 строк на систему |
| Агент | профиль задаёт каталог и исполнителя; общий ход — в вендоренном `turn.js` |
| Терминал | **(C)**: клиент держит инструмент → исполняет клиент; иначе сервер |
| FS | корень сессии = `cwd` из `session/new`; абсолютные пути ACP → относительные; **выход за корень запрещён** |
| Права | `session/request_permission` вместо `approval.request` |
| `session/load` | **не объявляем** `loadSession` — нет истории; честнее не объявить |
| MCP-серверы | `mcpServers` из `session/new` → `createToolProxy` (для webdev/images — свой клиент) |
| Реестр ACP | запись с **пустым** `authMethods` |
| Коммиты | **по этапам**: каждый шаг — отдельный коммит + галочка в `planned.md` |

---

## 3. Три блокера и их адаптеры

Блокеры не обходятся — каждый получает **свой адаптер**. И все три адаптера уже partly
существуют в доме: см. §1.4 — ACP стандартизирует то, что шина `ai-serve` уже умеет.

### Блокер A — пути

ACP требует абсолютные пути везде: `cwd`, `fs/read_text_file`, `terminal/create`,
`locations`, `diff`. Наши инструменты принимают **относительные** пути от корня,
и привязка — наша **песочница** (`access/paths.js`: нельзя выйти за корень, нельзя
трогать секреты, `.git` и `node_modules` — только на чтение).

**Адаптер `acp/paths.js`** (вендорится побайтово):

```js
/**
 * Перевести путь ACP в путь инструмента.
 * @param {string} root      — корень сессии (абсолютный)
 * @param {string} acpPath   — путь от клиента (абсолютный)
 * @returns {Promise<{rel: string, abs: string}>}  — относительный путь от корня
 * @throws {Error} — путь вне корня
 */
export async function acpPathToRelative(root, acpPath);
```

Правила:
1. `acpPath` должен быть абсолютным; относительный — приводится к корню.
2. `resolveInside(root, relative)` — **единственный** судья: он уже проверяет
   выход за корень, секреты и режим «только чтение».
3. Путь вне корня → **ошибка**, не тихое обрезание.

Без этого `fs/read_text_file` на `/etc/passwd` пробил бы песочницу. Это дыра,
а не несовместимость.

**Второй слой адаптера — клиентский FS.** Если клиент объявил
`fs.readTextFile`/`fs.writeTextFile`, адаптер зовёт **клиента** (у него
несохранённый буфер), а не сервер. Тогда корень сессии — это корень клиента,
и проверка всё равно нужна: путь должен быть внутри root set.

### Блокер B — терминал

В ACP терминал принадлежит **клиенту**: `terminal/create` — запрос агенту от
клиента. У нас терминал серверный: `run_command` исполняется в нашем процессе.

**Адаптер `acp/terminal.js`** (вендорится побайтово) — три уровня:

| Уровень | Когда | Что делает |
|---|---|---|
| **native** | клиент дал `terminal: true` | `terminal/create` → клиенту; `run_command` → `terminal/create`+`wait_for_exit` |
| **held** | клиент **держит** инструмент (`processing.claim`) | `run_command` → `tool.request` → клиент исполняет → `tool.result` |
| **local** | клиент не дал ничего | `run_command` → серверный `executeTool` |

Три уровня, потому что ACP-клиенты разные:
- Zed даёт `terminal: true` → **native**;
- расширение VSCode в доме публикует инструменты шины → **held**;
- минимальный клиент без capability → **local**.

**Важно:** `terminal/*` — это **не инструмент**. У него `terminalId`, живой вывод,
`kill`, `wait_for_exit`, `release`. Отображать `run_command` на `terminal/*` — значит
эмулировать 5 методов. Поэтому уровень `native` реализуется честно: адаптер
создаёт терминал у клиента и потом читает его вывод.

Уровень `held` — **уже работает**: `hub.requestTool` → `tool.request` →
`tool.result`, а `run_command`/`run_script` уже в `PROCESSABLE_TOOLS`.

### Блокер C — роль агента

Два агента: агент шины (свободный разговор с инструментами) и агент ролей
(analyzer → director → executor). Для редактора нужен первый; роли полезны как
**режимы**.

**Адаптер: режимы поверх профиля.** Каждый профиль объявляет свои режимы:

| Режим | Что делает | У кого есть |
|---|---|---|
| `ask` | только чтение, ответ без правок | все три |
| `plan` | план публикуется как `session/update` с `plan` | server (роль `director`), webdev (стадия `plan`) |
| `code` | полный доступ к инструментам | все три |
| `auto` | по умолчанию | все три |
| `webdev` | инструменты webdev-MCP (супер-суб-агент) | server (если webdev поднят) |
| `image` | инструменты images-MCP | server (если images поднят) |

Режим `plan` у сервера переиспользует `director` (`DIRECTOR_SCHEMA` → `plan.steps[]`) —
ACP умеет показывать это как `plan`. У webdev — стадию `plan` пайплайна.

---

## 4. Шаги

Каждый шаг — **отдельный коммит** + галочка в `planned.md` пакета-владельца.

---

### step-1 — Эталон протокола в `u2ai-server`

- [ ] `src/acp/protocol.js` — константы и чистые функции:
      `ACP_PROTOCOL_VERSION = 1`, `ACP_ERROR` (коды JSON-RPC + `-32002` unknown session),
      `ACP_METHODS`, `ACP_SESSION_UPDATES`, `ACP_TOOL_KINDS`,
      `acpKindOf(category)` — `read`→`read`, `write`→`edit`, `exec`→`execute`,
      `acpStopReasonOf(status)`, `acpContentOf(...)`.
- [ ] `src/acp/stdio.js` — `startAcpStdio({server, input, output})`: построчная framing
      (образец: `src/server/stdio.js`), парсер → `-32700`, уведомление → без ответа.
- [ ] `src/acp/server.js` — `createAcpServer({profile, config, root, ...})` →
      `{handle(message), sessions, close()}`. Пока `initialize` + `ping`, остальное → `-32601`.
- [ ] `src/acp/profile.js` — **контракт профиля**: `createProfile({name, title, tools, call, ask, ...})`,
      нормализация, проверка обязательных полей. Это то, что делает систему системой.
- [ ] `src/index.js` — экспорт публичного API адаптера.
- [ ] `test/acp.test.js` — 8 тестов: `initialize` → `protocolVersion: 1` + capabilities;
      неизвестный метод → `-32601`; битая строка → `-32700`; уведомление без ответа;
      `ping` → `{}`; профиль без `ask` → профиль не принимается; профиль без `tools` → ditto;
      `acpKindOf` для трёх категорий.
- [ ] `npm run check`, `npm test`.

**Файлы:**
- `submodules/u2ai-server/src/acp/protocol.js` (новый)
- `submodules/u2ai-server/src/acp/stdio.js` (новый)
- `submodules/u2ai-server/src/acp/server.js` (новый)
- `submodules/u2ai-server/src/acp/profile.js` (новый)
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
      `agentInfo` — **из профиля** (`profile.name`, `profile.title`, версия пакета).
- [ ] Накопление `clientCapabilities`: `fs.readTextFile`, `fs.writeTextFile`,
      `terminal`, `elicitation`, `subagents`, `plan` — **проверяются перед каждым вызовом**
      (спецификация требует проверять, а не угадывать).
- [ ] Версия: клиент просит `2` → отвечаем `1` (v2 не реализован); неизвестная → `1` + `_meta`.
- [ ] `session/new`:
      - `cwd` (абсолютный) → корень сессии; проверка через `resolveInside`;
      - `mcpServers` → подключение через прокси (шаг 6);
      - настройки сессии: модель, режим, effort;
      - ответ: `{ "sessionId": "sess_..." }` + `modes` (из профиля).
- [ ] Ошибки: неизвестная сессия → `-32002`; неверный `cwd` → `-32602`.
- [ ] Тесты: 9 — `initialize` со всеми capability; клиент без `fs` → `fs/*` не зовём;
      `session/new` → id; `cwd` вне проекта → `-32602`; запрос v2 → ответ 1;
      `agentInfo` из профиля; режимы из профиля; `modes.currentModeId`.

**Файлы:**
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/src/acp/session.js` (новый)
- `submodules/u2ai-server/src/acp/profile.js`
- `submodules/u2ai-server/test/acp.test.js`

---

### step-3 — Ход: промпт, обновления, отмена

Ключевое: **переиспользуем цикл**, не пишем новый агент.

- [ ] `src/acp/turn.js` (вендорится) — `runAcpTurn({session, prompt, onUpdate, signal})`:
      1. промпт ACP (`ContentBlock[]`) → текст + `input` для Responses API
         (`textPart`, `imagePart` — в `openai/responses.js` уже есть);
      2. вызов **профиля**: `profile.ask({prompt, tools, system, signal, onEvent})`;
      3. события профиля → `session/update`:
         - `text.delta` → `agent_message_chunk`
         - `reasoning.delta` → `agent_thought_chunk`
         - `tool.call.start` → `tool_call` (`status: pending`)
         - `tool.call.done` → `tool_call_update` (`completed`/`failed`, `content`, `locations`)
         - `warning` → `agent_message_chunk` (или `notice`, если клиент умеет)
         - `error` → `tool_call_update` c `failed` + текст
      4. конец → `{ "stopReason": "end_turn" }`; отмена → `"cancelled"`;
         лимит ходов → `"max_turn_requests"`; отказ модели → `"refusal"`.
- [ ] **Правка ядра №1:** `src/server/agent.js` — `forward()` (строка 171) **теряет**
      `tool.call.start` и `tool.args.done`. Расширяем `forward` — иначе ACP-клиент не
      увидит начало вызова инструмента. *(Правка минимальная, обратно совместимая.)*
- [ ] **Правка ядра №2:** `src/cli.js:156` — `onEvent: (run, event) => renderer?.event?.(event)`
      не совпадает с вызовом `onEvent?.({id: runId, ...event})` в `server/agent.js:147`.
      **Арифметика аргументов не сходится** — рендерер печатает `[text.delta]` без текста.
      Чиним: `onEvent: (event) => renderer?.event?.(event)`. *(Баг найден попутно —
      чинить, т.к. тот же сток использует ACP.)*
- [ ] `session/cancel` — отмена работы; ход доходит до `stopReason: "cancelled"`,
      **не** до ошибки JSON-RPC (спецификация прямо требует этого).
- [ ] `session/close` — отмена работы, освобождение ресурсов, ответ `{}`.
- [ ] Тесты: 13 — текстовый промпт → `agent_message_chunk` + `end_turn`;
      вызов инструмента → `tool_call` + `tool_call_update`; отмена → `cancelled`;
      лимит ходов → `max_turn_requests`; отказ модели → `refusal`;
      уведомление `session/cancel` без ответа; профиль-эхо (`agent_thought_chunk`).

**Файлы:**
- `submodules/u2ai-server/src/acp/turn.js` (новый)
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/src/server/agent.js` (правка `forward`)
- `submodules/u2ai-server/src/cli.js` (правка `onEvent`)
- `submodules/u2ai-server/test/acp.test.js`

---

### step-4 — Права: `session/request_permission`

- [ ] `src/acp/permissions.js` (вендорится) — мост ACP ↔ шина:
      - ACP-вызов `session/request_permission` → `hub.requestApproval(runId, {...}, signal)`;
      - ответ клиента → решение `approveFn`;
      - `allow_once`/`allow_always`/`reject_once`/`reject_always` → режимы шины
        `yes`/`no`/`always`/`abort`;
      - `always` → запомнить в сессии (имя инструмента + категория) —
        «The Agent owns remembered decisions».
- [ ] Маппинг категории → `ToolKind`: `read`→`read`, `write`→`edit`, `exec`→`execute`.
- [ ] `toolCall` в запросе прав: `{toolCallId, title, kind, status, rawInput}` —
      показываем имя инструмента, аргументы и категорию; команда — целиком
      («show commands and paths in full»).
- [ ] Клиент без `session/request_permission` → обычный `approve` режим конфигурации
      (`ask`/`read`/`write`/`all`).
- [ ] Тесты: 10 — разрешение → инструмент исполнен; отказ → не исполнен, модель
      получила отказ; `allow_always` → второй вызов не спрашивает; отмена во время
      ожидания прав → `cancelled`; категория → kind.

**Файлы:**
- `submodules/u2ai-server/src/acp/permissions.js` (новый)
- `submodules/u2ai-server/src/acp/tools.js` (новый)
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/test/acp.test.js`

---

### step-5 — Инструменты: `fs/*`, `terminal/*`, режимы

- [ ] `src/acp/paths.js` (вендорится) — **адаптер блокера A**:
      `acpPathToRelative(root, acpPath)`; правила §3; выход за корень → ошибка.
- [ ] `src/acp/terminal.js` (вендорится) — **адаптер блокера B**: три уровня
      `native` / `held` / `local` (§3).
- [ ] `src/acp/tools.js` (вендорится) — сборка каталога и вызов:
      - **FS через клиента** (если клиент объявил `fs.*`): абсолютный путь →
        относительный → `read_file`/`write_file`; несохранённый буфер редактора виден модели;
      - **FS серверная** (клиент не дал `fs`) — свои `read_file`/`write_file`;
      - **инструменты клиентов шины** (`hub.listClientTools()`) — в каталог сессии,
        чтобы ACP-клиент видел `vscode__*`;
      - **инструменты MCP-прокси** — с префиксом `server__tool` (как `proxyToolName`).
- [ ] **Режимы сессии** (`session/set_mode` + `available_commands_update`):
      | mode | что делает |
      |---|---|
      | `ask` | только чтение, ответ без правок |
      | `plan` | план публикуется как `session/update` с `plan` |
      | `code` | полный доступ к инструментам |
      | `auto` | по умолчанию |
      | `webdev` | инструменты webdev-MCP (супер-суб-агент) — только у сервера |
      | `image` | инструменты images-MCP — только у сервера |
      Текущий режим и список — в ответе `session/new`.
- [ ] **Slash-команды**: `/plan`, `/code`, `/ask` — переключают режим.
- [ ] Тесты: 12 — `fs/read_text_file` внутри корня → текст; **вне корня → ошибка**;
      `fs/write_text_file` → файл записан; клиент без `fs` → `fs/*` не вызывается;
      `terminal/create` без capability → не вызывается; уровень `local` → `run_command`
      сервером; уровень `held` → `tool.request` клиенту; `session/set_mode` →
      `current_mode_update`; `plan` → `session/update` с `plan`.

**Файлы:**
- `submodules/u2ai-server/src/acp/paths.js` (новый)
- `submodules/u2ai-server/src/acp/terminal.js` (новый)
- `submodules/u2ai-server/src/acp/tools.js`
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/src/acp/turn.js`
- `submodules/u2ai-server/test/acp.test.js`

---

### step-6 — MCP-серверы из `session/new` (магнит)

- [ ] `src/acp/proxy.js` (вендорится) — `connectSessionMcp({servers, env, signal})`:
      - stdio: `{name, command, args, env}` → `connectServer`;
      - http: `{type:'http', name, url, headers}` → тот же `connectServer`;
      - ошибки сервера — **предупреждение**, не падение сессии
        («A server that does not come up does not stop the others»).
- [ ] Инструменты MCP-серверов в каталоге сессии с префиксом `server__tool`.
- [ ] Клиент ACP может **сам** быть MCP-сервером для агента (паттерн из архитектуры ACP):
      редактор отдаёт свои инструменты через `mcpServers` в `session/new` (stdio-прокси)
      либо через уже существующий `tools.register` шины.
- [ ] Прокси закрывается вместе с сессией (`session/close`, `session/cancel`).
- [ ] **Живая проверка магнита:** `ai-webdev` (или его MCP-сервер) поднимается,
      его инструменты видны в каталоге сессии и вызываются моделью.
- [ ] Тесты: 8 — stdio-сервер из `session/new` → инструмент в каталоге, вызов доходит;
      http-сервер → то же; битый сервер → сессия жива, ошибка в `_meta`;
      имена с префиксом; закрытие сессии закрывает прокси; **живая проверка с `ai-webdev`**
      (помечается сетевым, гард `AI_SERVER_NETWORK_TESTS`).

**Файлы:**
- `submodules/u2ai-server/src/acp/proxy.js` (новый)
- `submodules/u2ai-server/src/acp/session.js`
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/test/acp.test.js`

---

### step-7 — Сессии: `session/list`, `session/load`, `session/delete`

- [ ] `session/list` — список живых сессий: `{sessionId, cwd, title, updatedAt}`.
      Сессии живут в памяти процесса; для перезапуска — состояние в `.ai/tmp/<session-id>/`.
- [ ] `session/load` — **не в этом шаге.** Требует истории диалога; сейчас
      `.ai/tmp/<run-id>/run.json` хранит состояние прогона, но не реплики.
      Пока `loadSession: false` — и `session/load` → `-32601` (честнее, чем сломаться).
- [ ] `session/delete` — убрать сессию из списка и с диска.
- [ ] `session_info_update` — заголовок сессии ставится по первому промпту.
- [ ] Тесты: 6 — `session/list` показывает сессию; `session/delete` убирает;
      `session/load` → `-32601`; `session_info_update` с заголовком.

**Файлы:**
- `submodules/u2ai-server/src/acp/session.js`
- `submodules/u2ai-server/src/acp/server.js`
- `submodules/u2ai-server/test/acp.test.js`

---

### step-8 — Дом проекта: состояние сессии, контракт, история

- [ ] Сессия ACP пишет своё состояние в **тот же закон дома**, что и прогоны шины:
      `.ai/tmp/<session-id>/session.json` — что это за сессия, `cwd`, модель, режим,
      что она изменила.
- [ ] Файлы, которые сессия изменила, подписываются в контракт проекта **той же
      функцией**, что и у прогона: `signRun(root, sessionId, {changes, state})`
      (`src/server/publish.js`). Одна функция — один закон; никакой отдельной «ACP-логики».
- [ ] История диалога — `.ai/tmp/<session-id>/history.jsonl` (по строке на обмен):
      это то, что позволит включить `session/load` позже без изменения формата.
- [ ] `session/close` → состояние дописывается и подписывается.
- [ ] Тесты: 7 — сессия пишет `session.json`; изменённые файлы в `.ai/manifest.json`
      секцией `server`; `history.jsonl` пишется; закрытие сессии подписывает контракт;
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
- [ ] `src/cli.js` — `commandAcp(opts)`:
      - грузит конфиг, создаёт `createAcpServer` с **профилем сервера**;
      - `startAcpStdio({server})` — **stdout только под ACP**: никаких `console.log`
        в stdout после старта («MUST NOT write anything to stdout that is not a valid
        ACP message»);
      - логи — в **stderr**;
      - `process.stdin` закрыт → сервер останавливается.
- [ ] `src/tui/cli.js` — команда `acp` идёт **мимо** графической оболочки:
      `mainTui` при не-TTY и так уходит в headless-воркер, но для `acp` путь должен
      быть прямым (`bin/ai-serve acp` → сразу stdio-сервер).
- [ ] `package.json` — новая точка входа: `"./acp": "./src/acp/index.js"` —
      чтобы другие пакеты дома могли встроить адаптер.
- [ ] **Профиль сервера** (`src/acp/profile-server.js`) — общий агент:
      каталог = `TOOL_NAMES` (по конфигу) **плюс инструменты клиентов шины**
      (`hub.listClientTools()` — это `vscode__*` и подобное: то самое, что было задумано
      изначально — FS и CLI от IDE);
      исполнитель = **`hub.runTool`** (не прямой вызов: хаб спрашивает держателя
      инструмента, и клиент исполняет его сам — так работает пробрасывание в IDE);
      ход = `createRoleAsk`/`createServerAgent`.
- [ ] Тесты: 6 — `ai-serve acp --help`; `ai-serve acp` отвечает на `initialize` по stdio;
      в stdout нет ничего, кроме ACP-сообщений; `Ctrl-C` → код 0;
      `ai-serve acp` в `COMMAND_NAMES`; профиль сервера отдаёт каталог инструментов
      **вместе с инструментами клиентов шины**.

**Файлы:**
- `submodules/u2ai-server/src/help.js`
- `submodules/u2ai-server/src/cli.js`
- `submodules/u2ai-server/src/tui/cli.js`
- `submodules/u2ai-server/src/acp/index.js` (новый)
- `submodules/u2ai-server/src/acp/profile-server.js` (новый)
- `submodules/u2ai-server/package.json`
- `submodules/u2ai-server/test/acp.test.js`, `submodules/u2ai-server/test/cli.test.js`

---

### step-10 — Документация и реестр ACP

- [ ] `README.md` (EN) — раздел **«The Agent Client Protocol»**:
      - что это и зачем (редакторы, не знающие про `ai-serve`);
      - `ai-serve acp` — как запустить в Zed / Neovim / Helix;
      - таблица возможностей: что объявлено, что не объявлено и почему
        (`loadSession: false`, `audio: false`, `sse: false`);
      - отображение ролей дома на режимы ACP;
      - отображение MCP-серверов редактора на инструменты агента.
- [ ] `planned.md` (RU) — отметки шагов, раздел об ACP.
- [ ] `idea.md` — строка о ACP в назначении пакета.
- [ ] **Реестр ACP** — запись с **пустым** `authMethods` (решение пользователя):
      `agent.json` по схеме <https://github.com/agentclientprotocol/registry/blob/main/agent.schema.json>.
      *Замечание: правила реестра требуют непустых auth-методов — запись с пустым
      списком может быть отклонена; тогда регистрация откладывается, а формат
      записи готовится здесь.*
- [ ] Тесты: 3 — `agent.json` валиден по схеме реестра; README содержит раздел ACP;
      `planned.md` отмечен.

**Файлы:**
- `submodules/u2ai-server/README.md`
- `submodules/u2ai-server/planned.md`
- `submodules/u2ai-server/idea.md`
- `submodules/u2ai-server/acp-registry/agent.json` (новый)

---

### step-11 — Вендоринг протокола в `u2ai-webdev` + `ai-webdev acp`

- [ ] **Вендоринг** (побайтово, как `shared/*` дома):
      `src/acp/protocol.js`, `stdio.js`, `server.js`, `session.js`, `turn.js`,
      `paths.js`, `terminal.js`, `permissions.js`, `tools.js`, `proxy.js`, `profile.js`
      — копии из `u2ai-server/src/acp/`, **побайтово одинаковые** (кроме `@usedBy`).
- [ ] `src/acp/profile-webdev.js` — **профиль webdev**:
      - каталог = `TOOL_SPECS` webdev (`src/agent/tool-specs.js`, 30+ инструментов)
        через `toolSpecs(config.tools)`;
      - исполнитель = `src/agent/tools.js` (`execute`);
      - ход = `src/roles/index.js` (`runRole`/`runAgent`) с пайплайном;
      - режим `plan` = стадия `plan` пайплайна.
- [ ] `src/cli.js` — команда `acp`; `src/help.js` — текст справки.
      Внимание: `ai-webdev` — **не** TUI-обёртка (у него `main` в `src/cli.js`,
      без `src/tui/cli.js`), значит путь проще: команда → `startAcpStdio` → stdout.
- [ ] Тесты: 10 — вендоренные файлы **побайтово** совпадают с эталоном (хеш);
      `ai-webdev acp` отвечает на `initialize`; каталог профиля webdev непуст;
      вызов инструмента webdev через ACP; `plan` публикует план.

**Файлы:**
- `submodules/u2ai-webdev/src/acp/*` (вендоринг, новые)
- `submodules/u2ai-webdev/src/acp/profile-webdev.js` (новый)
- `submodules/u2ai-webdev/src/cli.js`, `submodules/u2ai-webdev/src/help.js`
- `submodules/u2ai-webdev/test/acp.test.js` (новый)

---

### step-12 — Вендоринг протокола в `u2ai-images` + `ai-image acp`

- [ ] **Вендоринг** (побайтово, как в шаге 11).
- [ ] `src/acp/profile-images.js` — **профиль images**:
      - каталог = `toolSpecs(config.tools)` images (30+ инструментов: `generate_image`,
        `edit_image`, `crop_image`, `svg_*`, `decorate`, реестр ассетов);
      - исполнитель = `src/agent/tools.js`;
      - **текстовые роли — контракты**, исполнитель — `u2ai-subagent`:
        `createImageSpawner` (`src/agent/subagent.js`) с namespace'ом images.
        То есть ход ACP у images = вызов спавнера с контрактом роли.
      - режим `image` = генерация; `plan` = роль `planner` (контракт).
- [ ] `src/cli.js` — команда `acp`; `src/help.js` — текст справки.
      Внимание: `u2ai-images` грузит команды **динамически** (`loadCommand` в
      `src/cli.js:363`) — команда `acp` добавляется тем же способом.
- [ ] Тесты: 10 — вендоринг совпадает по хешу; `ai-image acp` отвечает на `initialize`;
      каталог профиля images непуст; вызов `generate_image` через ACP;
      текстовый ход идёт через `u2ai-subagent` (контракт роли), а не через
      собственный клиент images.

**Файлы:**
- `submodules/u2ai-images/src/acp/*` (вендоринг, новые)
- `submodules/u2ai-images/src/acp/profile-images.js` (новый)
- `submodules/u2ai-images/src/cli.js`, `submodules/u2ai-images/src/help.js`
- `submodules/u2ai-images/test/acp.test.js` (новый)

---

### step-13 — Проверка дома: три агента вместе

- [ ] `ai-serve acp` в режиме `webdev` — инструменты webdev видны и вызываются.
- [ ] `ai-serve acp` в режиме `image` — инструменты images видны и вызываются.
- [ ] `ai-webdev acp` и `ai-image acp` — оба отвечают на `initialize`, у каждого
      свой `agentInfo` и свой каталог.
- [ ] **Проверка магнита целиком:** редактор (или тестовый клиент) даёт в
      `session/new` `mcpServers` → сервер поднимает их → модель зовёт их инструменты.
- [ ] Тесты: 8 — три агента поднимаются; каталоги различаются; `mcpServers` из
      редактора работают через `ai-serve acp`; режимы `webdev`/`image` переключаются.

**Файлы:**
- `submodules/u2ai-server/test/acp.test.js`
- `submodules/u2ai-webdev/test/acp.test.js`
- `submodules/u2ai-images/test/acp.test.js`

---

## 5. Порядок и риски

### Порядок

```
step-1 (эталон)  →  step-2 (инициализация)  →  step-3 (ход)
                                          ↘        ↓
                                    step-4 (права) → step-5 (инструменты/режимы)
                                                        ↓
                                             step-6 (MCP-прокси + живая проверка)
                                                        ↓
                                      step-7 (сессии) → step-8 (дом)
                                                        ↓
                                        step-9 (CLI) → step-10 (документация)
                                                        ↓
                          step-11 (webdev) → step-12 (images) → step-13 (проверка дома)
```

Шаги 1–3 — ядро. 4–5 — то, что делает агента **полезным** в редакторе.
6–8 — то, что делает его **домашним**. 9–10 — то, что делает его **видимым**.
11–13 — то, что делает его **общим**.

### Риски

| Риск | Вероятность | Что делаем |
|---|---|---|
| Клиент без `fs`/`terminal` capability | **высокая** | это норма: агент работает своими инструментами. Проверка capability обязательна |
| Редактор ждёт `session/load` | средняя | не объявляем capability → клиент не зовёт |
| ACP v2 уйдёт вперёд | средняя | `protocolVersion` в одном месте; v2 — отдельный слой `src/acp/v2/` |
| Клиент шлёт `mcpServers` с `env` c секретами | средняя | секреты **не** пишем в `_meta`, ошибки и логи |
| Вендоринг разъедется между пакетами | **средняя** | тест на **побайтовое** совпадение (хеш) в каждом пакете — `test/acp.test.js` |
| `u2ai-images` без своих текстовых моделей | **высокая, но решена** | текст идёт через `u2ai-subagent` (уже сделано в плане `house-images-subagent`) |
| Реестр ACP требует auth-методы | **высокая** | запись готовится с пустым `authMethods`; если отклонят — откладываем |
| Правки ядра (шаг 3) ломают шину | низкая | `forward` расширяем, а не меняем; `onEvent` — исправление бага; регресс `npm test` |

### Чего сознательно **не** делаем

- **Не переписываем ядро агента.** ACP — поверхность, а не новый агент.
- **Не выражаем специализацию в ACP.** Она идёт через MCP и профили.
- **Не делаем HTTP-транспорт ACP.** Он в RFD.
- **Не делаем `session/load` в первом проходе.** Нет истории — не объявляем.
- **Не вводим свою аутентификацию.** Ключи — из конфигов, как сейчас.
- **Не делаем три реализации ACP.** Один эталон, вендоринг, профиль на систему.

---

## 6. Критерии готовности

- [ ] `ai-serve acp` отвечает на `initialize`, `session/new`, `session/prompt`,
      `session/cancel`, `session/request_permission`, `session/list`, `session/close`.
- [ ] `ai-webdev acp` и `ai-image acp` — то же самое, со своими каталогами.
- [ ] Вендоренные файлы протокола **побайтово** совпадают с эталоном во всех трёх пакетах.
- [ ] Текст модели приходит как `agent_message_chunk`; вызовы инструментов — как
      `tool_call` + `tool_call_update`; права — как `session/request_permission`.
- [ ] Абсолютный путь за пределами корня сессии **отклоняется**.
- [ ] MCP-сервер из `session/new` поднимается, его инструменты видны модели и вызываются.
- [ ] Изменённые файлы попадают в `.ai/manifest.json` секцией `server`.
- [ ] В stdout процесса — **только** ACP-сообщения.
- [ ] `npm run check` и `npm test` зелёные во всех трёх пакетах; новых тестов ≥ 120.
- [ ] README каждого пакета описывает команду и границы совместимости.

---

## 9. Что сделано (2026-12-03)

Все 13 шагов выполнены, каждый — отдельным коммитом.

| Шаг | Пакет | Коммит | Что сделано |
|---|---|---|---|
| 1 | server | `2e1dbc9` | `protocol.js`, `stdio.js`, `server.js`, `profile.js` |
| 2 | server | `a6fe9b0` | `session.js` — стор сессий, режимы |
| 3 | server | `adbd90d` | `turn.js` — ход; **2 правки ядра** |
| 4 | server | `f61ac6a` | `permissions.js` — права |
| 5 | server | `1e99d61` | `paths.js`, `terminal.js`, `tools.js` — адаптеры блокеров A и B |
| 6 | server | `101caff` | `proxy.js` — MCP-серверы клиента; **живая проверка магнита** |
| 7 | server | `85e1ccd` | список сессий, заголовок, удаление |
| 8 | server | `269b5a5` | `house.js` — закон дома для сессии |
| 9 | server | `3d09df3` | `ai-serve acp`, `profile-server.js`, точка входа `./acp` |
| 10 | server | `bb0b923` | README, `idea.md`, запись в реестре ACP |
| 11 | webdev | `e0062fd` | вендоринг + `profile-webdev.js` + `ai-webdev acp` |
| 12 | images | `532a871` | вендоринг + `profile-images.js` + `ai-image acp` |
| 13 | server | `2285061` | **живая проверка дома**: три агента вместе |

**Тесты:** server 645 (было 533), webdev 1127 (было 1119), images 469 (было 458).

### Две правки ядра (шаг 3)

- `src/server/agent.js` — `forward()` **терял** `tool.call.start` и `tool.args.done`:
  редактор не видел бы начала вызова инструмента.
- `src/cli.js` — `onEvent: (run, event) => renderer?.event?.(event)` не совпадал с вызовом
  `onEvent?.({id: runId, ...event})`: рендерер печатал `[text.delta]` без текста.

### Найденное по дороге

- `u2ai-webdev/src/server/mcp.js` и `stdio.js` — **пустые** (0 байт): webdev умеет быть
  MCP-клиентом, но не сервером. Поэтому живая проверка магнита идёт через
  `ai-serve mcp`.
- `client/proxy.js` есть **только** в `u2ai-server` — значит `acp/proxy.js` не может
  зависеть от него, иначе вендоринг в webdev и images сломался бы. Прокси принимает
  **соединения снаружи**.

---

## 10. Что осталось на потом

- `session/load` — истории диалога ещё нет. Формат уже готов (`.ai/tmp/<id>/history.jsonl`),
  осталось научиться переигрывать.
- HTTP-транспорт ACP — в RFD, стабилен только stdio.
- ACP v2 — в Preview и ломает v1. Место для него — отдельный слой `src/acp/v2/`.
- Подача в реестр ACP: запись готова (`acp-registry/agent.json`), но правила кураторов
  требуют непустых auth-методов. Решение пользователя: «подать и ждать».

---

## 8. Что ACP закрывает из задуманного, а что остаётся на потом

Ваша изначальная идея (2026-12-03, §1.4) — проверена по коду. Вот что ACP закрывает
**полностью**, а что остаётся за его пределами:

| Задумано | ACP | Остаётся |
|---|---|---|
| FS и CLI от IDE | **закрыто**: `fs/*` и `terminal/*` — методы клиента; плюс `tools.register`/`processing.claim` шины для тех, кто знает наш протокол | — |
| Агент здесь, работа там | **закрыто**: агент — процесс, клиент — редактор | — |
| Пробрасывание вызовов FS/CLI/terminal | **закрыто**: три уровня моста терминала + файловая система клиента | — |
| Через SSH в Linux | **закрыто стандартным способом**: `ai-serve acp` на сервере, редактор — по SSH-туннелю | нужен ещё транспорт: HTTP-транспорт ACP в RFD (шаг позже) |
| Обмены данными между процессами и воркерами | **не входит в ACP** — это внутренность дома (`shared/protocol.js`, `shared/shared.js`, `shared/worker.js`) | уже сделано |
| Агент как **супер-суб-агент** (webdev внутри сервера) | **не входит в ACP** — это делегирование, а не доступ | делается через MCP и namespaces (шаг 6) |

**Вывод.** ACP закрывает **внешнюю** половину идеи — как добраться до агента и как
пользоваться его файлами и терминалом из IDE. Внутренняя половина (обмены между
процессами и воркерами, субагенты) остаётся за домом — и она уже сделана.

**Значит, ACP — не отдельный продукт, а последний кусок входа в архитектуру, которая
была задумана с самого начала.**
