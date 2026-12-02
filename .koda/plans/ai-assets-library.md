# Менеджер ассетов (`~/.ai-assets`) и обновлённый `ai-image`

> Пакет-владелец: `submodules/u2ai-images` (`@u2ai/images`, CLI `ai-image`).
> Копии модуля вендорятся в `u2ai-webdev`, `u2ai-server`, `u2ai-measurer`, `u2ai-decomposer`
> по образцу `shared/tools.js` и `access/*` (тело побайтово, разница только в `@usedBy`).
>
> Решения пользователя (2026-12-02):
> - менеджер живёт модулем в `@u2ai/images` + вендоринг в остальные;
> - хранение гибридное: свой файл → blob по хешу, чужой файл → ссылка;
> - удаление мягкое: запись помечается, файл остаётся;
> - теги: автотеги vision-моделью по флагу + ручная правка.
>
> Правило этапов: каждый пункт — свой коммит, тесты зелёные на момент коммита.

---

## Фаза 1 — фундамент библиотеки

1. [x] **Схема БД и путь дома `~/.ai-assets`**
   - Навыки: koda-coder
   - Файлы:
     - `src/assets/paths.js` — `defaultHome()` = `AI_ASSETS_HOME` или `~/.ai-assets`; подкаталоги `blobs/`, `assets.db`
     - `src/assets/db.js` — SQLite: `assets`, `collections`, `tags`, `asset_tags`; FTS5 по `name/tags/description` с триггерами
     - `src/config/constants.js` — `ENUMS.assetKinds`, `assetStore`
   - Проверка: `test/assets-db.test.js`

2. [x] **Blob-слой: content-addressed хранение**
   - Навыки: koda-coder
   - Файлы:
     - `src/assets/blobs.js` — `blobs/<sha[0:2]>/<sha256>`, дедуп по хешу, чтение, путь
     - `test/assets-blobs.test.js`
   - Проверка: два одинаковых файла → один blob; внешний файл → запись-ссылка.

3. [x] **CRUD ассетов + мягкое удаление**
   - Навыки: koda-coder
   - Файлы:
     - `src/assets/store.js` — `addAsset`, `getAsset`, `listAssets`, `updateAsset`, `removeAsset` (мягкое), `restoreAsset`, `purgeAsset`
     - `src/assets/tags.js` — теги, FTS-поиск `searchAssets(query)`
     - `test/assets-store.test.js`
   - Проверка: удаление оставляет файл; `purge` убирает.

## Фаза 2 — CLI и подключение к `ai-image`

4. [x] **Команда `ai-image assets`**
   - Навыки: koda-coder
   - Файлы:
     - `src/commands/assets.js` — `add`, `list`, `search`, `show`, `tag`, `rm`, `restore`, `purge`, `path`
     - `src/help.js`, `src/cli.js` — флаги `--tags`, `--kind`, `--name`, `--collection`, `--store`
     - `test/assets-command.test.js`
   - Проверка: разбор аргументов, `--json`, коды выхода.

5. [x] **Инструменты агента (`agent/tools.js`)**
   - Навыки: koda-coder
   - Файлы:
     - `src/agent/tool-specs.js` — `asset_search`, `asset_add`, `asset_use` (конфиг-ключи `asset_*`)
     - `src/agent/tools.js` — реализация; `asset_use` отдаёт путь/URL/base64
     - `src/config/defaults.js` — `assets: { enabled, autoTags, tagModel, store }`
     - `test/assets-tools.test.js`
   - Проверка: поиск, добавление, выдача пути.

6. [x] **Автотеги vision-моделью (по флагу) + ручная правка**
   - Навыки: koda-coder
   - Файлы:
     - `src/assets/autotags.js` — малая модель через `client.responses.create` + `input_image`
     - `src/agent/schemas.js` — `ASSET_TAGS_SCHEMA`
     - `src/config/validate.js`, `src/config/env.js` — `assets.autoTags`, `AI_ASSETS_AUTO_TAGS`, `AI_ASSETS_TAG_MODEL`
     - `test/assets-autotags.test.js`
   - Проверка: модель ответила / не ответила.

## Фаза 3 — доступ из других систем (вендоринг)

7. [x] **Копии модуля в другие пакеты**
   - Навыки: koda-coder
   - Файлы:
     - `scripts/sync-assets.mjs` — владелец `u2ai-images` → копии
     - `src/assets/*.js` — копии
     - `package.json` — `exports: { "./assets": "./src/assets/index.js" }`
   - Проверка: скрипт идемпотентен; `node --check`.

8. [x] **Инструмент `asset_search` в ролях webdev**
   - Навыки: koda-coder
   - Файлы:
     - `u2ai-webdev/src/agent/tool-specs.js` — `asset_search`
     - `u2ai-webdev/src/agent/tools.js` — вызов
     - `u2ai-webdev/src/stages/assets-inspect.js` — взгляд сначала смотрит в библиотеку
     - `test/assets-inspect.test.js`
   - Проверка: найденный в библиотеке ассет не рисуется заново.

9. [x] **Договор: путь ассета в `.ai/manifest.json`**
   - Навыки: koda-coder
   - Файлы:
     - `src/shared/house.js` (все копии) — секция `assets` в контракте
     - `src/core/publish.js` — `publishAssets`
     - `test/house.test.js`
   - Проверка: секция `assets` в контракте.

## Фаза 4 — `ai-image` как artist/editor (глава 2)

10. [x] **SVG на входе + текстовая модель рисует вектор**
    - Навыки: koda-coder
    - Файлы:
      - `src/openai/images.js` — приём SVG как входа правки
      - `src/image/svg-document.js` — разбор документа как кода
      - `src/roles/svg-editor.js` — роль текстовой модели
      - `test/svg-input.test.js`
    - Проверка: правка SVG-источника.

11. [x] **Локальный редактор: ImageMagick (wasm) + node-canvas v4**
    - Навыки: koda-coder
    - Файлы:
      - `src/image/magick-wasm.js` — операции: `trim`, `resize`, `blur`, `sharpen`, `modulate`
      - `src/image/canvas.js` — `canvasDraw` (текст, фигуры)
      - `src/image/raster.js` — новые операции в общем контракте
      - `test/raster.test.js`
    - Проверка: круговое преобразование через 4 движка.

12. [x] **Очереди: ассет вместо новой генерации**
    - Навыки: koda-coder
    - Файлы:
      - `src/roles/planner.js` — стратегия получает поле `reuse`
      - `src/roles/processor.js` — копирует/берёт вместо оплаты генерации
      - `src/stages/process.js` — ветка `reuse`
      - `test/assets-reuse.test.js`
    - Проверка: при найденном ассете модель не вызывается.

## Фаза 5 — документация и коммиты

13. [x] **README + planned.md + этот план**
    - Навыки: koda-coder
    - Файлы:
      - `submodules/u2ai-images/README.md` (EN)
      - `submodules/u2ai-images/planned.md` (RU)
      - `.koda/plans/ai-assets-library.md`
    - Проверка: `npm test`, `npm run check`, `git diff --check`.

14. [x] **Поэтапные коммиты**
    - Фаза 1 → `step-27: the schema of the library`, `step-28: the blobs`, `step-29: the store`
    - Фаза 2 → `step-30: the command of the library`, `step-31: the tools`, `step-32: the tags of the model`
    - Фаза 3 → `step-33: the copies of the library`, `step-34: the assets of the other systems`, `step-35: the contract of the project`
    - Фаза 4 → `step-36: the svg on the input`, `step-37: the local editor`, `step-38: the reuse instead of the generation`
    - Фаза 5 → `step-39: the docs`

---

Критерии приёмки: `ai-image assets add файл.png --tags лого` → `ai-image assets search "лого"`
находит; удаление оставляет файл; webdev находит ассет в библиотеке и не рисует его заново;
тесты `u2ai-images` зелёные; коммит на каждый пункт.

---

## Что получилось (2026-12-02)

Все фазы выполнены, коммиты `step-27` … `step-38` в `submodules/u2ai-images`,
`step-33` … `step-35` — в `u2ai-webdev`, `u2ai-server`, `u2ai-measurer`, `u2ai-decomposer`.

**Библиотека.** `~/.ai-assets`: индекс — SQLite с FTS5 (`assets`, `collections`, `tags`),
байты — blob'ы по хешу (`blobs/<sha[0:2]>/<sha256>`), чужой файл — запись-ссылка.
Мягкое удаление: строка помечается, файл цел; `restore` возвращает, `purge` убирает
blob, и только если на него больше нет живых ссылок.

**Команда.** `ai-image assets add|list|search|show|use|tag|rm|restore|purge|tags|path`.
Байты выдаются как путь, data URL, base64 или байты — по выбору вызывающего.

**Инструменты.** `asset_search`, `asset_add`, `asset_use` — у всех систем дома;
в Code Mode — facility `assets.search` / `assets.add` / `assets.use`.

**Автотеги.** Малая модель с vision по флагу `assets.autoTags` (или `--auto-tags`).
Теги человека первыми, модель добавляет; падение модели не ломает прогон.

**Взгляд перед рисунком.** В webdev библиотека смотрится **до** платного взгляда модели:
найденный в библиотеке ассет — `prepared`, а не `missing`, и роль не рисует его заново.

**Контракт.** `publishAssets` пишет в `.ai/manifest.json`, откуда взялся ассет.

**Глава 2 (`ai-image` как artist/editor).**
- `svg draw` — новая роль: **текстовая** модель пишет документ целиком (SVG — код).
- SVG на входе правки рисуется локально (ReSVG), без модели.
- Локальные фильтры: `blur`, `sharpen`, `modulate`, `grayscale` — sharp и wasm
  ImageMagick, числа дома переводятся внутри адаптера.
- Локальное рисование: `ai-image draw` — shapes и текст через node-canvas v4.
- Очередь: планировщик спрашивает библиотеку **до** модели; стратегия получает поле
  `reuse`; обработчик берёт ассет и копирует его в проект.

### Что важно помнить

- **Ноль — это число.** `Number(x) || 100` превращает ноль в сто: у `modulate`
  сатурация 0 — это «без цвета», а не «как есть». Читать такие числа через `??`.
- **Числа движков разные.** sharp: яркость и насыщенность — множители (1 = как есть),
  оттенок — в градусах (0 = как есть). ImageMagick: всё в процентах (100 = как есть).
  Перевод живёт в адаптере.
- **Заголовок — единственная разница копий.** Модуль без `import` (barrel)
  разделяется по первому `export`.
- **Мягкое удаление спасает пути**, прописанные в коде проекта.

