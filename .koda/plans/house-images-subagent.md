# Кросс-совместимость: `u2ai-images` ↔ `u2ai-subagent`

> **Статус: выполнено (2026-12-03).** Шаги 1–9 сделаны, каждый — отдельным коммитом.
>
> | # | Шаг | Пакет | Коммит |
> |---|---|---|---|
> | 1 | Реестр пространств | subagent | `f8f4a03` |
> | 2 | Канал ответа и проверка схемы | subagent | `9b5eae4` |
> | 3 | Роли-контракты images | images | `58fa173` |
> | 4 | images подключает subagent | subagent `8bbb957`, images `24794d5` |
> | 5 | Мост ответов объект ↔ текст | subagent | `55eba2c` |
> | 6 | Общий буфер с регионами | house | `da01cb2`, `47860f8`, `31f5fee` |
> | 7 | CLI: умный и прямой режимы | images | `59421cf` |
> | 8 | Текстовые модели уходят в subagent | images | `200e1ee` |
> | 9 | Документация | house | (этот коммит) |
>
> Тесты: subagent 172, images 458, webdev 1119, server 533 — все зелёные.
>
> Решения пользователя (2026-12-03):
> - зависимость: **`u2ai-images` → `@u2ai/subagent`** (`file:../u2ai-subagent`), как уже
>   сделали `u2ai-webdev` и `u2ai-server`;
> - **текстовые роли остаются в `u2ai-images`** как роли-контракты (инструкции + схемы +
>   исполнитель через subagent), а не переезжают в subagent;
> - **объём итерации**: сначала `u2ai-images` + `u2ai-subagent`; `u2ai-webdev` — следующим
>   шагом;
> - **shared память**: **пространства в spec subagent** (регистр «пространств», а не
>   расширение `SHARED_REGIONS`).
>
> Проверено на Node 26.13.1, Windows, PowerShell.

---

## 0. Что выяснено до плана (проверено в коде, не предположено)

### 1.1. Где сегодня текстовые модели в `u2ai-images`

Полный перечень — 12 мест, где пакет сам ходит в текстовую модель:

| Файл | Что делает | Схема ответа |
|---|---|---|
| `src/agent/ask.js` | `askRole()` — общий помощник: `client.responses.create` + `text.format` | любая |
| `src/roles/planner.js` | стратегия прогона (purpose/size/alpha/crop/pad) | `PLANNER_SCHEMA` |
| `src/roles/corrector.js` | `judgeResult()` — разбор дефектов картинки | `CORRECTOR_SCHEMA` |
| `src/roles/prompt-editor.js` | `editPrompt()` — бриф для seedream | `PROMPT_EDITOR_SCHEMA` (локальная) |
| `src/roles/svg-editor.js` | `askSvgEdits()` — правки SVG по коду | `SVG_EDITOR_SCHEMA` |
| `src/roles/svg-drawer.js` | `drawSvgDocument()` — SVG целиком | `SVG_DRAWER_SCHEMA` |
| `src/roles/decorator.js` | `buildDecoration()` — CSS или SVG-декор | **без схемы**, свободный текст |
| `src/assets/autotags.js` | `tagAsset()` — теги ассета | `ASSET_TAGS_SCHEMA` |
| `src/openai/parser.js` | `makeParserInvoke()` — ИИ-парсер ответа API картинок | **без схемы**, JS-скрипт |
| `src/agent/tools.js:472` | `view_image` — описание картинки | **без схемы** |
| `src/agent/code-repair.js` | `repairProgram()` — починка программы Code Mode | **без схемы** |
| `src/agent/worker.js:332` | `runImageCycle()` — цикл worker'а | tool-calling |

**Роли, которые модель НЕ зовут:** `learner` (только JSON-ноты), `processor` (исполняется
стадиями), `vectorizer` (звёт **картиночную** модель через `client.images.vectorize`).

### 1.2. Что уже есть в `u2ai-subagent` и что можно переиспользовать

| Механизм | Файл | Готовность |
|---|---|---|
| Цикл модели с tools | `src/agent/core.js` | работает |
| Спека (контракт) | `src/config/spec.js` | работает, **но без реестра инструментов** |
| Write gate + back-request | `src/agent/gate.js`, `src/agent/back-request.js` | работает |
| Общая память | `src/shared/shared.js` | работает, регионы фиксированы: `instructions`, `notes` |
| Code Mode + facility | `src/agent/code-mode.js`, `src/access/facility.js` | работает — **единственная точка плагина** |
| Транспорт thread/process | `src/shared/worker.js` | работает |
| Память работы | `src/agent/memory.js` | работает |

**Главный блокер:** в `src/agent/core.js:189-193` для любого имени инструмента из
`spec.role.tools` подставляется **заглушка**:
```js
{ type: 'function', name, description: `The tool ${name} of the project.`,
  parameters: { type: 'object', properties: {}, additionalProperties: true } }
```
То есть модель не знает аргументов. `u2ai-webdev` и `u2ai-images` имеют полноценные
каталоги (`src/agent/tool-specs.js`, 30 инструментов в images) — но subagent их не видит.

**Второй блокер:** `src/agent/gate.js:86-94` — `READ_ONLY_TOOLS` и `WRITE_TOOLS` захардкожены.
Внешний инструмент (напр. `generate_image`) не классифицирован: `hasActionTools` откроет
гейт, но `isWriteTool` не признает его записью.

**Третий блокер:** в цикле нет **проверки схемы ответа**. `u2ai-webdev/src/roles/index.js:1397`
делает `schemaProblems(data, schema)`; в subagent этого нет — модель может ответить мусором,
и это молча уйдёт в отчёт.

### 1.3. Различия в канале ответа (важно для совместимости)

| | `u2ai-images` | `u2ai-subagent` | `u2ai-webdev` |
|---|---|---|---|
| схема едет как | `text.format` (json_schema) | **tool-call** (`strict:true`) | tool-call или `text.format` |
| ответ читается как | `client.responses.text()` + `parseJsonAnswer` | `answer.toolCalls[]` | `toolCalls` + `schemaProblems` |
| канал выбора | только `text.format` | только tool | `schemaChannel: auto/tool/format` |

**Вывод:** `u2ai-images` не может просто «отдать роль в subagent» — модель там отвечает
**вызовом инструмента**, а images ждёт **текст с JSON**. Нужен слой, который принимает
оба канала.

### 1.4. Что уже совпадает байт-в-байт (вендоринг дома)

Проверено хешами: `access/ramdisk.js`, `shared/protocol.js`, `shared/shared.js`,
`shared/code-libraries.js`, `shared/code-cache.js`, `shared/tools.js`, `agent/code-mode.js`,
`agent/code-repair.js`, `shared/worker.js` — **SAME** во всех трёх пакетах.

Расходятся: `shared/code-mode.js` (одна строка — имя файла песочницы),
`access/facility.js` (наборы `access.*` различаются: 11 в subagent против 13 в webdev/images).

### 1.5. Зависимости дома сейчас

```
u2ai-webdev → @u2ai/subagent (file:../u2ai-subagent)   ✅ уже есть
u2ai-server → @u2ai/subagent (file:../u2ai-subagent)   ✅ уже есть
u2ai-images → (ничего)                                  ❌ надо добавить
u2ai-decomposer, u2ai-measurer → (ничего)
```

Связь images ↔ webdev сейчас — **только через CLI-мост**: webdev зовёт `ai-image` как
внешний процесс (`src/agent/bridges.js`, инструмент `call_ai_image`).

---

## 1. Целевая архитектура

```
                        ┌──────────────────────────────────────┐
                        │        @u2ai/subagent (исполнитель)  │
                        │  цикл модели · гейт · память · CM    │
                        │                                      │
                        │  ПРОСТРАНСТВА (новое):               │
                        │   spec.namespaces = {                │
                        │     images: { roles, tools, ... },   │
                        │     webdev: { roles, tools, ... },   │
                        │   }                                  │
                        └──────────────┬───────────────────────┘
                                       │ spec + onCall
        ┌──────────────────────────────┼──────────────────────────────┐
        │                              │                              │
┌───────▼────────┐            ┌────────▼─────────┐          ┌────────▼────────┐
│  @u2ai/images  │            │ @u2ai/subagent   │          │ @u2ai/webdev    │
│  роли-контракты│            │  пространства    │          │ (следующий шаг) │
│  инструменты   │            │  реестр          │          │                 │
│  API картинок  │            │  общий буфер     │          │                 │
└───────┬────────┘            └──────────────────┘          └─────────────────┘
        │
        │ ai-image CLI: умный режим → через subagent
        │                одиночный режим → прямой вызов
        ▼
   локальные операции (crop/pad/fit/…) — без модели вообще
```

### 1.1. Пространства — что это

**Пространство** — именованный реестр, который система (images, webdev) отдаёт subagent'у.
Внутри пространства:

| Поле | Что это | Пример для images |
|---|---|---|
| `roles` | роли-контракты: инструкции + схема ответа | `planner`, `svgEditor`, `decorator` |
| `tools` | спецификации инструментов (описание + схема аргументов) | `generate_image`, `crop_image` |
| `facilities` | вызовы для Code Mode | `images.generate`, `assets.search` |
| `data` | тексты и куски данных, общие для пространства | заметки прогонов, purpose-карта |

Спека получает поле `namespaces`. Subagent:
- строит **общий** список инструментов хода из всех пространств (у images — свои 30,
  у webdev — свои);
- **не дублирует**: инструмент, названный дважды, берётся из первого пространства;
- классифицирует инструменты (read/write) **по описанию пространства**, а не по
  захардкоженному списку.

### 1.2. Канал ответа — оба

Subagent сегодня отвечает только tool-call'ом. Чтобы roles-контракты images (а они
сегодня ждут JSON в тексте) заработали без переписывания ролей, subagent получает:

- **`schemaChannel`** в спеке — `tool` (по умолчанию) | `format` | `auto`;
- **`answer`** в отчёте — `data` (разобранный объект) рядом с `report` (текст);
- **проверку схемы** — `schemaProblems()` на стороне subagent (порт из webdev).

Тогда `u2ai-images` может отдать роль в subagent и получить **готовый объект**.

---

## 2. Шаги

### Шаг 1. Реестр пространств в `u2ai-subagent`

**Навыки:** `koda-coder`

**Файлы:**
- `submodules/u2ai-subagent/src/config/namespaces.js` (новый) — нормализация и чтение
- `submodules/u2ai-subagent/src/config/spec.js` — поле `namespaces` в `normalizeSpec()`
- `submodules/u2ai-subagent/src/agent/tools.js` — классификация инструментов по пространствам
- `submodules/u2ai-subagent/src/agent/core.js` — сборка инструментов хода из пространств
- `submodules/u2ai-subagent/test/namespaces.test.js` (новый)

**Содержимое `src/config/namespaces.js`:**
```js
export const DEFAULT_NAMESPACE = 'default';
export function normalizeNamespaces(value);   // → { '<ns>': { roles, tools, facilities, data } }
export function namespaceNames(spec);          // → string[]
export function namespaceOf(spec, name);        // → '<ns>' | null
export function toolsOfNamespaces(spec);       // → [{ name, namespace, description, parameters, write }]
export function rolesOfNamespaces(spec);       // → [{ name, namespace, instructions, schema, schemaName }]
export function dataOfNamespaces(spec);        // → [{ namespace, key, text }]
```

**Спека — новое поле:**
```js
namespaces: {
  images: {
    roles: { planner: { instructions, schema, schemaName }, ... },
    tools: { generate_image: { description, parameters, write: false }, ... },
    facilities: ['images.generate', 'assets.search', ...],
    data: { purposeMap: '...' },
  },
}
```

**Классификация read/write.** Сейчас `gate.js` держит два массива. Меняем на:
- `gate.js` получает **динамический** классификатор: `spec` → множество write-инструментов;
- если инструмент не в `READ_ONLY_TOOLS` и не помечен в пространстве — он **действующий**
  (`hasActionTools` → true), но **не пишущий** (`isWriteTool` → false). Это безопасный
  дефолт: гейт откроется, но перехват записи не сработает — а запись проверяет родитель.

**Проверка:**
- тест: два пространства с разными инструментами → в теле запроса видны спецификации
  обоих, а не заглушка;
- тест: инструмент, помеченный `write: true` в пространстве, признаётся пишущим;
- тест: один и тот же инструмент в двух пространствах → одна спецификация;
- `npm test` в `u2ai-subagent` — зелёные.

**Коммит:** `subagent: the registry of the namespaces — roles, tools and data of a system`

---

### Шаг 2. Канал ответа и проверка схемы в `u2ai-subagent`

**Навыки:** `koda-coder`

**Файлы:**
- `submodules/u2ai-subagent/src/agent/schemas.js` (новый) — порт `schemaProblems()` и
  `assertStrictSchema()` из `u2ai-webdev/src/agent/schemas.js` (без зависимости от webdev)
- `submodules/u2ai-subagent/src/openai/client.js` — `schemaChannel` в `buildModelBody()`
- `submodules/u2ai-subagent/src/agent/core.js` — разбор ответа схемы, `data` в отчёте
- `submodules/u2ai-subagent/src/client/interface.js` — `data` и `problems` в отчёте
- `submodules/u2ai-subagent/test/answer-channel.test.js` (новый)

**Суть:**
- `buildModelBody()` получает `schemaChannel: 'tool' | 'format' | 'auto'`.
  - `tool` — как сейчас: схема едет отдельным function-tool'ом.
  - `format` — `text: { format: { type: 'json_schema', name, schema, strict: true } }`.
  - `auto` — `tool`, если у роли есть другие инструменты, иначе `format`.
- Цикл читает **оба** канала: вызов инструмента-схемы **или** `text` с JSON.
  Ответ — `data` (объект) рядом с `report` (текст).
- `schemaProblems(data, schema)` проверяет ответ; проблемы — в `report.problems`.
  Невалидный ответ **не принимается**: `data` остаётся `null`, а проблема названа.

**Проверка:**
- тест: `schemaChannel: 'format'` → в теле запроса `text.format`, а не tool;
- тест: ответ-схема tool-call'ом → `report.data` заполнен;
- тест: ответ текстом с JSON → `report.data` заполнен (канал `format`);
- тест: ответ с лишним полем → `report.data === null`, в `problems` — причина;
- `npm test` в `u2ai-subagent` — зелёные.

**Коммит:** `subagent: the answer comes in two channels — the tool and the format`

---

### Шаг 3. Роли-контракты `u2ai-images` наружу

**Навыки:** `koda-coder`

**Файлы:**
- `submodules/u2ai-images/src/roles/contracts.js` (новый) — реестр ролей-контрактов
- `submodules/u2ai-images/src/roles/planner.js` — инструкция наружу
- `submodules/u2ai-images/src/roles/corrector.js` — инструкция наружу
- `submodules/u2ai-images/src/roles/svg-editor.js` — инструкция наружу
- `submodules/u2ai-images/src/roles/svg-drawer.js` — инструкция наружу
- `submodules/u2ai-images/src/roles/decorator.js` — инструкция наружу + **схема ответа**
- `submodules/u2ai-images/src/roles/prompt-editor.js` — инструкция наружу
- `submodules/u2ai-images/src/assets/autotags.js` — инструкция наружу
- `submodules/u2ai-images/src/index.js` — экспорт нового бараrel
- `submodules/u2ai-images/package.json` — новый экспорт `./roles`
- `submodules/u2ai-images/test/roles-contract.test.js` (новый)

**Содержимое `src/roles/contracts.js`:**
```js
export const IMAGE_ROLES = Object.freeze({
  planner:      { instructions: PLANNER_INSTRUCTIONS,      schema: PLANNER_SCHEMA,      schemaName: 'strategy' },
  corrector:    { instructions: CORRECTOR_INSTRUCTIONS,    schema: CORRECTOR_SCHEMA,    schemaName: 'verdict' },
  svgEditor:    { instructions: SVG_EDITOR_INSTRUCTIONS,    schema: SVG_EDITOR_SCHEMA,    schemaName: 'edits' },
  svgDrawer:    { instructions: SVG_DRAWER_INSTRUCTIONS,    schema: SVG_DRAWER_SCHEMA,    schemaName: 'document' },
  promptEditor: { instructions: PROMPT_EDITOR_INSTRUCTIONS, schema: PROMPT_EDITOR_SCHEMA, schemaName: 'brief' },
  assetTagger:  { instructions: TAGGER_INSTRUCTIONS,        schema: ASSET_TAGS_SCHEMA,    schemaName: 'tags' },
  decorator:    { instructions: DECORATOR_INSTRUCTIONS,    schema: DECORATION_SCHEMA,   schemaName: 'decoration' },
});
export function roleContract(name);
export function roleContracts();          // → все контракты
export function imageNamespace({ tools, facilities, data });  // → объект пространства
```

**Важно — `decorator` сегодня без схемы.** Он отвечает свободным текстом, а
`parseDecoration()` вытаскивает JSON. Чтобы роль стала контрактом, у него появляется
**схема** `DECORATION_SCHEMA` (`{kind, name, content, snippet, notes}`), и `parseDecoration()`
остаётся как запасной путь для моделей, которые проигнорируют схему. Это меняет поведение
роли — значит, отдельный тест.

**Проверка:**
- тест: у каждой роли есть инструкция и схема; схема строгая (`assertStrictSchema` — 0 претензий);
- тест: `imageNamespace()` отдаёт пространство, пригодное для `spec.namespaces`;
- `npm test` в `u2ai-images` — зелёные.

**Коммит:** `images: the roles are contracts — instructions and schemas for the house`

---

### Шаг 4. `u2ai-images` подключает subagent

**Навыки:** `koda-coder`

**Файлы:**
- `submodules/u2ai-images/package.json` — зависимость `"@u2ai/subagent": "file:../u2ai-subagent"`,
  новый экспорт `./roles`
- `submodules/u2ai-images/src/agent/subagent.js` (новый) — спавнер subagent для images
- `submodules/u2ai-images/src/agent/executor.js` (новый) — исполнитель инструментов images
- `submodules/u2ai-images/test/subagent.test.js` (новый)

**Содержимое `src/agent/subagent.js`** — по образцу `u2ai-webdev/src/agent/subagent.js`,
но для images:

```js
export function createImageSpawner({ config, cwd, env, client, tools, model, effort, baseURL, apiKey, signal })
// → async (args) => { ok, data, report, problems, files }
```

Спека, которую он собирает:
```js
{
  name: `${role}-${Date.now().toString(36)}`,
  role: { name: 'images:' + role, instructions: '', tools: [...], schema: null },
  goal, reason, files,
  rights: { cwd, write: true },
  budget: { maxTurns },
  output: { maxOutputTokens, models: config.models ?? {} },
  model: { model, baseURL, apiKey, effort },
  namespaces: { images: imageNamespace({ tools: toolSpecs, facilities, data }) },
  context: { parts },
  shared: shared?.buffer ?? null,
  memory: { dir, enabled },
}
```

**Ключевое решение — `role.schema = null`, а схема едет в пространстве.**
Роль в спеке — это *исполнитель*, а контракт (инструкции + схема) лежит в
`namespaces.images.roles[role]`. Так работает и «исполнитель, прослойка»: subagent
находит контракт по имени роли и говорит с моделью **его** голосом.

**Содержимое `src/agent/executor.js`:**
```js
export function createImageExecutor({ tools, client, config, cwd, signal })
// → async (name, args) => { ok, data, text }
```
Вызывает `tools.execute(name, args)`; ловит ошибку → `{ ok: false, text: причина }`.
**Важно:** ответ инструмента — это **объект** (`{files, model, route}`), а subagent ждёт
текст. Поэтому executor возвращает `JSON.stringify(data)` — и это же даёт subagent'у
**машиночитаемый** ответ, если тот умеет разбирать JSON (а он не умеет — см. шаг 5).

**Проверка:**
- тест: спавнер собирает спеку, в которой `namespaces.images` содержит все инструменты
  images со **схемами аргументов** (не заглушками);
- тест: executor отдаёт JSON ответа инструмента;
- `npm test` в `u2ai-images` — зелёные.

**Коммит:** `images: the subagent is connected — the roles run through the executor`

---

### Шаг 5. Мост ответов: объект ↔ текст

**Навыки:** `koda-coder`

**Файлы:**
- `submodules/u2ai-subagent/src/agent/core.js` — разбор JSON-ответа инструмента в `data`
- `submodules/u2ai-subagent/src/client/interface.js` — `data` в отчёте
- `submodules/u2ai-subagent/src/shared/utils.js` — `parseData()` (порт из webdev `shared/formats.js`)
- `submodules/u2ai-images/src/agent/executor.js` — без изменений (уже отдаёт JSON)
- `submodules/u2ai-subagent/test/tool-answer.test.js` (новый)

**Суть.** Сейчас subagent **теряет** структуру ответа инструмента: `onCall` → `textOf(output)`
→ строка. Для images это не годится: `generate_image` возвращает `{files, model, route}`,
и роль должна знать путь файла.

**Решение:**
- `onCall` может вернуть **объект** `{ text, data }` — тогда `data` идёт в `report.data`
  ответа инструмента, а `text` — в разговор;
- если вернулась строка — subagent **пытается разобрать** её как JSON (уже есть порт
  `parseData` из `shared/formats.js` дома: JSON, JSON5, JSON6, jsox, TOON, YAML);
- разобралось — `data` есть; не разобралось — `data = null`, работа продолжается на тексте.

**Проверка:**
- тест: инструмент отдаёт `{text, data}` → `data` доезжает до отчёта;
- тест: инструмент отдаёт JSON-строку → `data` разобран;
- тест: инструмент отдаёт обычный текст → `data === null`, работа не сломалась;
- `npm test` в `u2ai-subagent` — зелёные.

**Коммит:** `subagent: the answer of a tool keeps its structure`

---

### Шаг 6. Общий буфер: пространства пишут в один блок

**Навыки:** `koda-coder`

**Файлы:**
- `submodules/u2ai-subagent/src/shared/shared.js` — **расширение**: именованные регионы
- `submodules/u2ai-subagent/src/shared/shared.js` — вендорится в images и webdev
- `submodules/u2ai-images/src/shared/shared.js`
- `submodules/u2ai-webdev/src/shared/shared.js`
- `submodules/u2ai-webdev/scripts/sync-code-mode.mjs` — синхронизация общего модуля
- `submodules/u2ai-subagent/test/shared.test.js` (новый/правка)

**Суть.** Сейчас регионы фиксированы: `SHARED_REGIONS = ['instructions', 'notes']`.
Для «пространств» нужно больше: инструкции роли, заметки пространства, данные, память.

**Решение — расширяемый, а не фиксированный список:**
```js
export const SHARED_REGIONS = Object.freeze(['instructions', 'notes']);  // базовые, не меняются
export function createSharedBlock(strings = {}, regions = SHARED_REGIONS);
// → { buffer, regions: [...] }   // regions — именованный список, порядок фиксирован
export function readSharedBlock(buffer);
// → { regions, text(name), cancelled(), cancel() }
```
Заголовок получает **число регионов** вместо проверки «число == SHARED_REGIONS.length».
Старый блок (2 региона) читается новым кодом — потому что проверка теперь «по факту».

**Версионирование.** `SHARED_VERSION` поднимается до 2. Старый блок с `version: 1`
читается **старым** кодом, новый — только новым. Обе версии живут в доме, поэтому
поднимать версию можно только вместе с синхронизацией всех трёх пакетов — **в этом шаге
так и делается**: три файла меняются в одном коммите.

**Почему не расширять `SHARED_REGIONS` константой:** тогда добавление третьего
пространства снова станет правкой трёх файлов. Список регионов приходит **вместе с
блоком** — это и есть «пространства в spec».

**Проверка:**
- тест: блок с 5 регионами → все 5 читаются, имена совпадают;
- тест: блок, созданный старым кодом (2 региона, version 1), читается новым;
- тест: `sync-code-mode.mjs` после прогона оставляет три файла идентичными;
- `npm test` во всех трёх пакетах — зелёные.

**Коммит:** `house: the shared block carries named regions — the buffer of the spaces`

---

### Шаг 7. `ai-image` CLI: умный режим через subagent

**Навыки:** `koda-coder`

**Файлы:**
- `submodules/u2ai-images/src/commands/process.js` — умный режим через subagent
- `submodules/u2ai-images/src/agent/pipeline.js` — **прямой режим** остаётся
- `submodules/u2ai-images/src/commands/generate.js` — одиночный прямой вызов
- `submodules/u2ai-images/src/cli.js` — флаг `--direct` (и `--subagent`)
- `submodules/u2ai-images/src/help.js` — справка
- `submodules/u2ai-images/src/index.js` — экспорт
- `submodules/u2ai-images/test/cli-mode.test.js` (новый)

**Суть.** Сейчас `ai-image process` = `runPipeline` = 5 стадий, где 3 из них зовут
текстовую модель напрямую (`planner`, `corrector`, `svg-editor`).

**Решение — два режима:**
| Режим | Что делает | Когда |
|---|---|---|
| **умный** (по умолчанию) | стадии, требующие текста, идут **через subagent**: роль-контракт из пространства images, исполнитель — инструменты images | `ai-image process "..."` |
| **прямой** (`--direct`) | стадии идут через собственный `client.responses` | `--direct` |

Одиночные команды (`generate`, `edit`, `background`, `alpha`, `vectorize`, `crop`, `pad`,
`fit`, `resize`, `trim`, `split`, `compare`, `filter`, `draw`, `info`, `purpose`,
`assets`, `config`) **не меняются**: они не зовут текстовую модель напрямую, кроме
`svg draw/edit`, `decorate` и `assets --auto-tags` — эти три переводятся на subagent.

**Падение без сбоя.** Если subagent недоступен (нет ключа, нет пакета), умный режим
**не падает**: он говорит «subagent недоступен» и **идёт в прямой режим** — с тем же
предупреждением в отчёте. Прогон, который стоил денег на старте, не теряется из-за
отсутствующего потока.

**Проверка:**
- тест: `--dry-run` печатает, какой режим выбран;
- тест: умный режим без ключа → предупреждение и прямой режим, а не исключение;
- тест: `--direct` идёт мимо subagent (проверяется подменой `runSubAgent`);
- `npm test` в `u2ai-images` — зелёные.

**Коммит:** `images: the CLI works through the subagent — the smart mode and the direct one`

---

### Шаг 8. `u2ai-images` отдаёт текстовые модели subagent'у

**Навыки:** `koda-coder`

**Файлы:**
- `submodules/u2ai-images/src/agent/ask.js` — `askRole()` уходит в subagent
- `submodules/u2ai-images/src/roles/planner.js` — план через контракт
- `submodules/u2ai-images/src/roles/corrector.js` — разбор через контракт
- `submodules/u2ai-images/src/roles/svg-editor.js` — правки через контракт
- `submodules/u2ai-images/src/roles/svg-drawer.js` — документ через контракт
- `submodules/u2ai-images/src/roles/decorator.js` — декор через контракт
- `submodules/u2ai-images/src/roles/prompt-editor.js` — бриф через контракт
- `submodules/u2ai-images/src/assets/autotags.js` — теги через контракт
- `submodules/u2ai-images/src/openai/parser.js` — ИИ-парсер через контракт
- `submodules/u2ai-images/src/agent/code-repair.js` — починка через контракт
- `submodules/u2ai-images/src/agent/tools.js` — `view_image` через контракт
- `submodules/u2ai-images/src/config/defaults.js` — секция `subagent`
- `submodules/u2ai-images/src/config/validate.js` — проверка секции
- `submodules/u2ai-images/src/config/parser.js` — allow-list секций
- `submodules/u2ai-images/test/text-model-moved.test.js` (новый)

**Суть — главный шаг итерации.** `u2ai-images` **больше не имеет своих текстовых
моделей**. Все 12 мест из §1.1 перестают ходить в API напрямую и идут в subagent.

**Как именно.** `askRole()` (и его аналоги) перестаёт быть владельцем запроса:
```js
// было
const answer = await askRole({ client, model, instructions, input, schema, name, signal, effort });

// стало
const answer = await askRole({ client, model, instructions, input, schema, name, signal, effort, subagent });
// внутри: если subagent доступен → идём в subagent с контрактом роли;
//         иначе → прямой вызов client.responses.create (запасной путь)
```

**Ключевое: `client.responses` в images остаётся** — он нужен для **картиночных** вызовов
(`/images/generations`, `/images/edits`) и как **запасной путь** текста. Убирать нельзя:
картиночный API и текстовый идут через один клиент с общей ротацией бэкендов.

**Что это даёт:**
- текстовые модели images **дублируют** таблицы моделей (`model/text.js` против
  `subagent/config/profiles.js`) — после шага это одно место;
- `roles.*.model` в конфиге images остаётся (это выбор пользователя), но **используется
  как `model` в спеке subagent**, а не как прямой вызов;
- `effort` едет так же.

**Конфиг — новая секция:**
```json
{
  "subagent": {
    "enabled": true,
    "transport": "thread",
    "maxTurns": 8,
    "memoryDir": ".ai-image/memory",
    "fallback": "direct"
  }
}
```
`fallback: 'direct'` — поведение при недоступности subagent (по умолчанию: не падать).

**Проверка:**
- тест: `askRole` при наличии subagent **не** вызывает `client.responses.create`;
- тест: при недоступном subagent — вызывает, и ответ совпадает с прежним;
- тест: `grep` по `src/` — ни одного прямого `responses.create` для текста, кроме
  запасного пути и картиночного API (тест-скрипт проверяет список вызовов);
- `npm test` в `u2ai-images` — зелёные.

**Коммит:** `images: the text models are gone — the roles work through the subagent`

---

### Шаг 9. Документация и карта

**Навыки:** `koda-coder`

**Файлы:**
- `submodules/u2ai-images/README.md` — раздел «The subagent» и «The roles are contracts»
- `submodules/u2ai-subagent/README.md` — раздел «The namespaces»
- `submodules/u2ai-images/planned.md` — статус шагов
- `submodules/u2ai-subagent/planned.md` (новый) — план пакета
- `.koda/plans/house-images-subagent.md` — этот файл, отметки о выполненном

**Проверка:** README описывает реальное поведение; примеры из README работают.

**Коммит:** `house: the images and the subagent are described`

---

## 3. Что НЕ входит в эту итерацию

| Не делаем | Почему | Когда |
|---|---|---|
| `u2ai-webdev` берёт роли images через subagent | объём: сначала images + subagent (решение пользователя) | следующий шаг |
| `u2ai-decomposer`, `u2ai-measurer` подключают subagent | не входят в итерацию | позже |
| Мост webdev → images через API вместо CLI | CLI-мост работает и его чинить незачем | — |
| Переезд `learner`/`processor`/`vectorizer` | они не зовут текстовую модель | — |
| `spec.rights.write` начинает действовать | это отдельная правка контракта, не связанная с задачей | позже |
| Удаление `src/client/*` и `src/server/*` (пустые) в images | не связано; но **стоит завести задачу** | позже |
| 33 пустых файла в `u2ai-subagent` | не связано; `src/media/` (untracked, сломан) — отдельная задача | позже |
| `--worker` в CLI subagent (флаг разбирается, но не работает) | не связано | позже |

---

## 4. Критерии успеха

- `npm test` — зелёные в `u2ai-subagent` и `u2ai-images` (и в `u2ai-webdev`, `u2ai-server` —
  вендоринг не должен ничего сломать).
- `npm run check` (`node --check` по всем файлам) — без ошибок в обоих пакетах.
- В `u2ai-images` **нет ни одного** прямого вызова текстовой модели, кроме запасного пути.
- Модель в роли images видит **настоящие схемы аргументов** инструментов (не заглушки).
- Роль images, отданная subagent'у, возвращает **объект** по схеме, а не текст.
- Общий буфер несёт **именованные регионы** и переживает смену версии.
- `ai-image process` работает в умном режиме через subagent и в прямом режиме; при
  недоступном subagent не падает.
- Каждый шаг — **отдельный коммит**; после каждого — тесты зелёные.

---

## 5. Карта шагов

| # | Шаг | Пакет | Коммит |
|---|---|---|---|
| 1 | Реестр пространств | subagent | `subagent: the registry of the namespaces` |
| 2 | Канал ответа и проверка схемы | subagent | `subagent: the answer comes in two channels` |
| 3 | Роли-контракты images | images | `images: the roles are contracts` |
| 4 | images подключает subagent | images | `images: the subagent is connected` |
| 5 | Мост ответов объект ↔ текст | subagent | `subagent: the answer of a tool keeps its structure` |
| 6 | Общий буфер с регионами | house | `house: the shared block carries named regions` |
| 7 | CLI: умный и прямой режимы | images | `images: the CLI works through the subagent` |
| 8 | Текстовые модели уходят в subagent | images | `images: the text models are gone` |
| 9 | Документация | house | `house: the images and the subagent are described` |
