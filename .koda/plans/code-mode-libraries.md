# Code Mode: библиотеки, три попытки, кеш программ и VFS

> Владелец модулей Code Mode — `submodules/u2ai-subagent` (`@u2ai/subagent`).
> Копии вендорятся в `u2ai-webdev`, `u2ai-server`, `u2ai-images`, `u2ai-measurer`,
> `u2ai-decomposer` скриптом `submodules/u2ai-webdev/scripts/sync-code-mode.mjs`.
>
> Решения пользователя (2026-12-02):
> - библиотеки Code Mode добавляются во **все** пакеты дома, что у них есть;
> - «закон трёх попыток» — неудача в Code Mode даёт модели право переписать программу;
> - **переписывает модель напрямую, внутри одного вызова инструмента** (вариант B):
>   родитель сам просит модель починить программу и повторяет запуск, ходы роли не тратятся;
> - программа, скомпилированная один раз, живёт в кеше в RAM и может быть переиспользована;
> - VFS — **опционально** для NodeJS, но **включён по умолчанию** в `.sh`, `.cmd`, `.ps1`;
> - VFS **не заменяет RAM** — это другой инструмент, для того, что в RAM не влезает;
> - математика: **своя** базовая статистика **+** точечные пакеты stdlib для `erf`/`gamma`;
> - `ml-matrix` и `gl-matrix` — **оба** (разные роли: матрицы/разложения против векторов);
> - `pngjs` обновляется **v6 → v7** во всех пакетах (нужно для `pixelmatch` v8);
> - каждый этап — свой коммит; карта и прогресс ведутся в этом файле.
>
> Проверено на Node 26.13.1, Windows, PowerShell.

---

## Что выяснено до плана (проверено, не предположено)

### 1. Где живёт Code Mode

| Файл | Пакет-владелец | Роль |
|---|---|---|
| `src/shared/code-mode.js` (1065 стр.) | `u2ai-subagent` | песочница: realm `node:vm` в worker thread |
| `src/shared/code-libraries.js` (546 стр.) | `u2ai-subagent` | мост к библиотекам, таблица хэндлов |
| `src/agent/code-mode.js` (398 стр.) | `u2ai-subagent` | сторона родителя: инструмент, заметка, бюджет |
| `bin/ai-code-mode-worker.js` | каждый пакет | вход песочницы |
| `src/access/ramdisk.js` | каждый пакет | RAM-FS и общий блок байт |
| `src/shared/formats.js` | `u2ai-webdev` | **владелец парсера форматов** (не `u2ai-subagent`) |

Копии сейчас **побайтово совпадают** с владельцем, кроме трёх текстовых подстановок
(имя файла песощницы, путь к ramdisk, глубина до корня пакета) — их и правит
`scripts/sync-code-mode.mjs`. Разница в `codeModeBudgetFor` (формула бюджета) — **третья**.

**Важно:** новые модули Code Mode обязаны попасть в `scripts/sync-code-mode.mjs`, иначе
копии разъедутся при первом же прогоне синка. Скрипт **падает** (`exit 1`), если строка
не найдена — это страховка, а не препятствие.

### 2. Границы песочницы — что можно и что нельзя

Проверено предыдущей работой (см. `decisions/code-mode-libraries.md` в памяти дома):

- realm `node:vm` **не умеет** грузить модули → `import`/`require` внутри realm невозможен;
- библиотеки доступны только через фасад `library.call("lib.member", [args])`;
- **ни один объект хоста не является свойством контекста** — хостовый объект в realm = дыра;
- нативный объект (canvas, документ) не покидает хоста: программа держит id `h1`, `h2`;
- байты ходят base64.

**Следствие для библиотек:** любая новая библиотека подключается **только** через
существующий мост `code-libraries.js` — фасад, id-хэндлы, base64. Никакого прямого
`import` в realm.

### 3. Библиотеки — что реально ставится и что работает (проверено установкой)

| Библиотека | Версия | Размер | Установка | Работает | Где уже есть |
|---|---|---|---|---|---|
| `ml-matrix` | 6.15.1 | 1.1 MB | 2 s | ✅ | нигде |
| `gl-matrix` | 3.4.4 | 0.8 MB | 1 s | ✅ | нигде |
| `pixelmatch` | 8.0.0 | 37 KB | 1 s | ✅ | нигде |
| `pngjs` | 7.0.0 | 650 KB | 1 s | ✅ | транзитивно (6.0.0) везде |
| `culori` | 4.0.2 | 1.1 MB | 1 s | ✅ | **уже в measurer** |
| `sharp` | 0.35.5 | ~20 MB | 3 s | ✅ | уже в decomposer/measurer/images |
| `@stdlib/stdlib` | 0.4.1 | **1.6 GB** | **6 min** | — | **отклонено** |

**Решение по `@stdlib/stdlib`: мета-пакет отклонён.** 1.6 GB и 6 минут установки — неприемлемо
для каждого пакета дома. Вместо него берутся **точечные пакеты** stdlib:

| Пакет | Размер | Что даёт |
|---|---|---|
| `@stdlib/math-base-special-erf` | 104 KB | `erf` |
| `@stdlib/math-base-special-erfc` | 120 KB | `erfc` |
| `@stdlib/math-base-special-gamma` | 98 KB | `gamma` |
| `@stdlib/math-base-special-gammaln` | 102 KB | `gammaln` |
| `@stdlib/stats-base-mean` | 40 KB | среднее |
| `@stdlib/stats-base-stdev` | 68 KB | отклонение |
| `@stdlib/stats-base-variance` | 66 KB | дисперсия |

Проверено: 5 пакетов = **7.2 MB, 31 s** установки, 190 транзитивных пакетов.
Это приемлемо. Отдельные пакеты `@stdlib/stats-base-median`, `-corrcoef`, `-quantile`,
`-linear-regression` **не существуют** на npm (404) — проверено.

**Важно про `ml-matrix`:** у экземпляра **нет** методов `det()` и `inverse()` — есть
`determinant()`, `inverse()`, `solve()`, `SVD` как **отдельные экспорты модуля**.
Проверено: `m.det` → `undefined`, `m.transpose` → функция. Значит, программа зовёт
`library.call("mlmatrix.determinant", [m])`, а не `m.det()`.

**Важно про `pixelmatch` v8:** принимает только `Uint8Array`/`Uint8ClampedArray`.
`pngjs` v6 отдаёт `Buffer` — **не подходит** (проверено: `Error: Image data: Uint8Array,
Uint8ClampedArray or Buffer expected`). `pngjs` v7 даёт `Uint8Array` — подходит.

**Важно про `callMember`:** `ml-matrix.Matrix` — это `class Matrix extends AbstractMatrix`,
проверка `/^\s*class[\s{]/` срабатывает, `new Matrix([[1,2],[3,4]])` работает через мост.
Проверено.

### 4. VFS — проверено, и это меняет дизайн

`node:vfs` добавлен в Node **v26.4.0**, статус **Experimental**. Требует флага
`--experimental-vfs`; без него `import('node:vfs')` → `ERR_UNKNOWN_BUILTIN_MODULE`.

**Критическая находка: монтирование — по-поточное.**

```
main thread: mount → \\.\nul\vfs\1
worker thread: mount → \\.\nul\vfs\1   ← тот же путь, но другой мир
main читает worker-mount → ENOENT
worker читает main-mount → пустая строка (не ошибка!)
```

То есть `vfs.mount()` в родителе **не виден** воркеру песочницы и наоборот.
Практический вывод: **VFS живёт в том потоке, где смонтирован**. Для Code Mode это значит,
что VFS-фасад должен мэпить пути программы на пути VFS **внутри воркера**, а монтирование
происходит в воркере.

`--experimental-vfs` **наследуется воркером** (проверено: `execArgv` воркера по умолчанию
равен `process.execArgv` родителя). Значит, флаг достаточно добавить один раз — в launcher.

`process.allowedNodeEnvironmentFlags` содержит `--experimental-vfs` — флаг можно передать
через `NODE_OPTIONS` (проверено: работает).

**VFS не заменяет RAM.** RAM-FS (`access/ramdisk.js`) — это файловая система внутри
инструментов программы, с правилами путей доступа. VFS — это `node:fs`-совместимый слой
для настоящих модулей (`import()` из смонтированного VFS работает). Они не конкуренты,
а два разных инструмента: RAM — для данных программы, VFS — для модулей и файлов,
которым нужен настоящий `node:fs`.

### 5. Синхронизация копий — как это устроено

`scripts/sync-code-mode.mjs` копирует из `u2ai-subagent` в 5 пакетов:
`code-mode.js`, `code-libraries.js`, `agent/code-mode.js` + форматы из `u2ai-webdev`.
Различия — **текстовые подстановки**, и скрипт **падает**, если строка не найдена.

Значит: новые библиотеки/модули добавляются в **владельца**, а в `sync-code-mode.mjs`
добавляется список новых файлов и новые подстановки.

### 6. Три попытки — где именно

Сейчас при провале программы `createCodeModeRunner` возвращает строку
`«The program did not run: … Fix the program and call it again.»` — и **следующий ход
роли** должен вызвать `code_mode` снова. Это «попытка через ход», а не «три попытки»:
цикл роли может исчерпать `maxTurns` раньше, чем модель починит программу.

Три попытки должны быть **внутри одного вызова инструмента**: прогон сам даёт модели
шанс переписать программу, не тратя ход роли.

### 7. Кеш программ — где он живёт

Сейчас кеша текста программ **нет**: каждый вызов `code_mode` компилирует заново.

У дома уже есть два подходящих механизма:
- `context.cached(key)` / `context.put(key, ...)` — кеш ответов в каталоге прогона
  (`.ai/tmp/<id>/context/cache/`) — **на диске**, переживает ход;
- `createSharedByteCache` — общий блок байт в RAM между родителем и песочницей.

Требование пользователя — «держать в (RAM) кеше, доступным даже для возможного
переиспользования». Значит: кеш **в памяти процесса**, с TTL и потолком, общий для
пакета, живущий между вызовами `code_mode`.

---

## Фаза 1 — фундамент: кеш программ и закон трёх попыток

1. [x] **Кеш программ в RAM (владелец: `u2ai-subagent`)**
   - Навыки: koda-coder
   - Файлы:
     - `src/shared/code-cache.js` — **НОВЫЙ**. Кеш скомпилированных/готовых программ в
       памяти процесса: ключ = хеш кода + имя набора инструментов + версия; значение =
       исходный текст + метаданные (время, число попыток, счётчик использований);
       TTL (по умолчанию 30 мин) и потолок по числу записей (по умолчанию 64) и по
       суммарному объёму байт.
     - `src/shared/code-mode.js` — подключение кеша: `createCodeModeSpec` получает поле
       `cacheKey`, `runCodeMode` — необязательный параметр `cache`.
     - `src/shared/code-cache.js` — `exports CODE_CACHE_VERSION, CODE_CACHE_LIMITS,
       createCodeCache, codeCacheKey, codeCacheStats`
   - Проверка: `test/code-cache.test.js` — 11 тестов, все зелёные. Запись/чтение,
     истечение TTL, вытеснение по потолку, стабильность ключа.

2. [x] **Закон трёх попыток (владелец: `u2ai-subagent`)**
   - Навыки: koda-coder
   - Файлы:
     - `src/agent/code-mode.js` — `createCodeModeRunner` получает `maxAttempts = 3`
       (по умолчанию) и **`repair`** — функцию починки:
       `async (broken, report) => string|null` — она возвращает новый текст программы
       или `null`, если починить нечем.
     - `src/agent/code-mode.js` — новый цикл попыток: попытка → провал → `repair` →
       новая попытка. Три провала → понятный ответ с причиной каждой попытки.
     - `src/agent/code-repair.js` — **НОВЫЙ**. `codeRepairInstructions`,
       `codeRepairInput`, `extractCode`, `responseText`, `repairProgram`.
       Модуль **самодостаточен**: он не импортирует ничего от пакета, где живёт, — иначе
       вендоринг в шесть пакетов сломался бы о разных помощниках ответов.
   - **Кто починит (решено пользователем):** модель, **напрямую внутри вызова**.
     Узкий запрос: `tools: null`, `schema: null`, без истории роли — только текст
     программы и причина провала. Это дёшево и не портит контекст роли.
   - Проверка: `test/code-repair.test.js` — 12 тестов, все зелёные. Программа падает
     дважды, третий раз работает; три провала → понятный ответ; починка без инструментов.

3. [x] **Синхронизация новых модулей по дому**
   - Навыки: koda-coder
   - Файлы:
     - `submodules/u2ai-webdev/scripts/sync-code-mode.mjs` — добавлены
       `code-cache.js` в `MODULES`, `code-repair.js` в `AGENT_MODULES`.
       **Попутно исправлено:** синк молча затирал формулу бюджета чтения у измерителя
       и декомпозера (`cap / 8` → `cap / 6.4`) — теперь у каждого пакета своя
       `readBudgetFormula`, и разница не теряется.
     - копии в `u2ai-webdev`, `u2ai-images`, `u2ai-measurer`, `u2ai-decomposer`,
       `u2ai-server` (`src/shared/house/`).
   - Проверка: `npm run sync:code-mode` — идемпотентен (второй прогон: «the copies are
     up to date.»); `node scripts/check-syntax.mjs` — 314/314, 164/164, 141/141,
     197/197, 150/150.

4. [x] **Починка подключена в пакетах**
   - Навыки: koda-coder
   - Файлы:
     - `u2ai-webdev/src/agent/tools.js` + `src/roles/index.js` — клиент, модель и усилие
       передаются как **функции**: ход может сменить модель фазой прогона, и починка
       должна идти той моделью, что пишет программу сейчас.
     - `u2ai-measurer/src/agent/tools.js` + `src/shared/pipeline.js`
     - `u2ai-decomposer/src/agent/tools.js` (клиент уже был в наборе)
     - `u2ai-images/src/agent/tools.js` (клиент уже был в наборе)
     - `u2ai-server/src/tools/tools.js` + `src/server/u2ai.js` + `src/server/agent.js`
   - Проверка: тесты всех шести пакетов — 2786 прошли, 0 провалов.

**Коммит 1:** `code mode: the cache of the programs and the law of three attempts`

---

## Фаза 2 — библиотеки Code Mode

4. [ ] **Реестр библиотек и мост (владелец: `u2ai-subagent`)**
   - Навыки: koda-coder
   - Файлы:
     - `src/shared/code-libraries.js` — расширить `LIBRARY_NAMES` и `LOADERS`:
       `mlmatrix` (ml-matrix), `glmatrix` (gl-matrix), `math` (точечные stdlib),
       `pixelmatch`, `png`, `sharp` (где есть), `culori` (где есть).
       - Мост уже умеет всё нужное: класс → `new`, свойство → значение, байты → base64.
       - Нужна **проверка**: `ml-matrix` экспортирует функции (`determinant`,
         `inverse`, `solve`) — они не классы и не объекты; вызов через `library.call`
         вернёт `plain(value)` — а `plain()` для массива чисел обрезает до 256 элементов.
         Матрица 3×3 = 9 чисел — влезает. Но `Matrix` (экземпляр) — это **объект с
         собственным прототипом** → станет id-хэндлом, а не данными. Это проблема:
         программа не сможет прочитать матрицу. **Нужен отдельный путь** — «сырые данные»
         вместо id.
     - `src/shared/code-libraries.js` — новый режим ответа: `plain()` должен уметь
       разворачивать **собственные** объекты данных (не нативные) в plain-структуру.
       Проверено: `isPlainObject` уже есть, но `Matrix` — не plain (прототип `AbstractMatrix`).
       Значит: нужен признак «это данные, а не нативный хэндл».
   - Проверка: `test/code-libraries.test.js` — матрица приходит данными, а не id;
     детерминант считается; `pixelmatch` отвечает числом.

5. [ ] **Математика: своя базовая + точечные stdlib**
   - Навыки: koda-coder
   - Файлы:
     - `src/shared/code-libraries.js` — библиотека `math`:
       - **своя** реализация: `mean`, `median`, `stdev`, `variance`, `min`, `max`,
         `sum`, `clamp`, `lerp`, `deg`, `rad`, `round`, `hypot` — 0 KB зависимостей;
       - **stdlib-точечные**: `erf`, `erfc`, `gamma`, `gammaln` — из
         `@stdlib/math-base-special-*` (проверено: 7.2 MB, 31 s, 190 транзитивных);
       - `stdlib` — **optionalDependency**: пакет без него работает, а `erf`/`gamma`
         просто не отвечают.
     - `package.json` каждого пакета — `optionalDependencies` со stdlib-точечными.
   - **Решение пользователя:** своя базовая статистика **+** точечные stdlib.
     Точечные stdlib — optional: отсутствие пакета не ломает пакет, а каталог честно
     говорит, чего нет (как сейчас с `magick`).
   - Проверка: `test/code-libraries.test.js` — `math.mean([1,2,3])` = 2,
     `math.median` на чётном и нечётном, `math.stdev` = 1 для [2,4,4,4,5,5,7,9];
     `math.erf(1)` ≈ 0.8427007929497149 (сверка с stdlib, если он есть).

6. [ ] **Библиотеки изображений в webdev (resize + сравнение)**
   - Навыки: koda-coder
   - Файлы:
     - `package.json` `u2ai-webdev` — `pixelmatch`, `pngjs` (v7!), `sharp` (resize)
     - `src/shared/code-libraries.js` — библиотеки `pixelmatch`, `png`, `sharp`.
   - **Проверено:** `sharp` + `pixelmatch` v8 + `pngjs` v7 вместе ставятся за 3 s / 20.9 MB
     и работают: `pixelmatch` даёт 64 различающихся пикселя на 8×8, `sharp.resize` даёт 4×4.
   - Проверка: `test/code-libraries.test.js` — программа сравнивает две картинки и получает
     число различий и картинку разницы.

7. [ ] **Библиотеки в decomposer и measurer**
   - Навыки: koda-coder
   - Файлы:
     - `package.json` `u2ai-decomposer` — `ml-matrix`, `gl-matrix`, `pixelmatch`, `pngjs`
     - `package.json` `u2ai-measurer` — то же + `culori` (уже есть)
     - `src/shared/code-libraries.js` (копии) — те же библиотеки.
   - Проверка: `npm run check` в каждом пакете; тест: программа в декомпозере считает
     матрицу, в измерителе — цвет.

8. [ ] **Заметка для модели: что появилось**
   - Навыки: koda-coder
   - Файлы:
     - `src/agent/code-mode.js` — `codeModeInstruction` дополняется разделом про новые
       библиотеки (коротко: имена и что они делают).
     - `src/agent/tool-specs.js` — описание инструмента `code_mode` упоминает их.
   - Проверка: `test/code-mode.test.js` — заметка содержит имена новых библиотек.

**Коммит 2:** `code mode: the libraries of the house — matrix, math, pixels and formats`

---

## Фаза 3 — парсеры и кодировщики форматов

9. [ ] **Форматы как библиотека Code Mode**
   - Навыки: koda-coder
   - Файлы:
     - `src/shared/code-libraries.js` — библиотека `formats`: `parse`, `encode`,
       `detect` — через уже существующий `shared/formats.js` (владелец — `u2ai-webdev`).
     - Нужна проверка: `formats.js` **не** в `u2ai-subagent`? Проверено: `formats.js`
       есть **везде**, включая `u2ai-subagent`. Значит, `u2ai-subagent` может его импортировать.
   - Форматы дома: `json`, `json5`, `json6`, `jsox`, `toon`, `yaml` (все шесть).
   - Проверка: `test/code-libraries.test.js` — программа разбирает TOON и пишет JSON5.

**Коммит 3:** `code mode: the formats of the house inside the sandbox`

---

## Фаза 4 — VFS

10. [ ] **Фасад VFS в песочнице**
    - Навыки: koda-coder
    - Файлы:
      - `src/shared/code-mode.js` — новый глобал realm `vfs`: `readFile`, `writeFile`,
        `readdir`, `stat`, `mkdir`, `exists` — **внутри воркера** (VFS по-поточный!).
        Флаг `--experimental-vfs` добавляется в `execArgv` воркера.
        Fallback: если `node:vfs` недоступен — `vfs` = `null`, программа видит честный
        «VFS is not available here».
      - `src/shared/code-mode.js` — `createCodeModeSpec` получает `vfs: boolean`.
    - **Важно:** монтирование — в воркере; пути программы — POSIX-стиль, абсолютные.
      Точка монтирования — `\\.\nul\vfs\<n>` на Windows.
    - Проверка: `test/code-mode.test.js` — программа пишет и читает файл через `vfs`.

11. [ ] **VFS в скриптах запуска — включён по умолчанию**
    - Навыки: koda-coder
    - Файлы:
      - `bin/*.sh` — `exec node --experimental-vfs "$dir/....js" "$@"`
      - `bin/*.cmd` — `"%NODE_EXE%" --experimental-vfs "%~dp0....js" %*`
      - `bin/*.ps1` — `& node --experimental-vfs $ai @args`
      - То же в корне `bin/` (`ai.sh`, `ai.cmd`, `ai.ps1`).
    - **Проверено:** `--experimental-vfs` наследуется воркером; флаг безопасен
      (Node 26.13.1 работает; в Node < 26.4 — `bad option`, поэтому нужен fallback).
    - Fallback: если Node старый и не знает флага — `NODE_OPTIONS` или проверка версии.
      Проверено: `NODE_OPTIONS="--experimental-vfs"` работает.
    - Проверка: `bin/ai-webdev.sh --help` на Windows через `bash`; `node --check` скриптов.

12. [ ] **VFS — опционально для Node, включён по умолчанию в скриптах**
    - Навыки: koda-coder
    - Файлы:
      - `src/config/defaults.js` — `limits.codeModeVfs: true` (можно выключить).
      - `src/config/validate.js` / `env.js` — `AI_CODE_MODE_VFS=0` выключает.
    - Проверка: тест на дефолт и на выключение флагом.

**Коммит 4:** `code mode: the virtual file system of the sandbox`

---

## Фаза 5 — карта, прогресс и итог

13. [ ] **Карта работы — этот файл и `.ai/` дома**
    - Навыки: koda-coder
    - Файлы:
      - `.koda/plans/code-mode-libraries.md` — этот файл; отмечать `[x]`.
      - `submodules/*/README.md` — раздел «Code Mode» дополняется новыми библиотеками.
    - Проверка: README каждого пакета упоминает новые возможности.

14. [ ] **Полный прогон тестов дома**
    - Файлы: тесты `code-mode`, `code-libraries`, `code-cache` в каждом пакете.
    - Проверка: `npm test` в `u2ai-subagent`, `u2ai-webdev`, `u2ai-decomposer`,
      `u2ai-measurer`, `u2ai-images`, `u2ai-server` — зелёные.

**Коммит 5:** `code mode: the whole house — libraries, attempts, cache and vfs`

---

## Риски и как с ними живём

| Риск | Что делаем |
|---|---|
| `@stdlib/stdlib` весит 1.6 GB | отклонён; берём точечные пакеты или пишем сами |
| `ml-matrix` не имеет `det()`/`inverse()` в методах | программа зовёт `library.call("mlmatrix.determinant", [m])` |
| экземпляр `Matrix` станет id-хэндлом, а не данными | нужен путь «сырые данные» в мосте |
| `pixelmatch` v8 не берёт `Buffer` от `pngjs` v6 | обновляем `pngjs` до v7 (`Uint8Array`) |
| VFS по-поточный | монтируем в воркере; родитель и воркер не видят друг друга |
| `--experimental-vfs` не в Node < 26.4 | fallback: `NODE_OPTIONS` или тихий отказ |
| копии Code Mode разъедутся | `sync-code-mode.mjs` обновлён **в том же коммите** |
| `gl-matrix` и `ml-matrix` дублируют друг друга | оба оставлены: `gl-matrix` — низкоуровневые векторы для графики, `ml-matrix` — матрицы и разложения |
| три попытки съедают ходы роли | вариант B (переписывание внутри вызова) — если подтвердить |

## Решения пользователя (2026-12-02, подтверждены)

1. **Кто переписывает программу при провале:** модель **напрямую внутри вызова
   инструмента** (вариант B). Родитель делает узкий запрос к модели и повторяет запуск.
2. **Математика:** своя базовая статистика **+** точечные пакеты stdlib для `erf`/`gamma`.
3. **`ml-matrix` и `gl-matrix`:** оставить **оба** — разные роли.
4. **`pngjs`:** обновить **v6 → v7** во всех пакетах (нужно для `pixelmatch` v8).
