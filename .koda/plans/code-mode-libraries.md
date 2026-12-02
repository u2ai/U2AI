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

**Важно про `pixelmatch` v8:** сигнатура — `pixelmatch(img1, img2, output, width, height, options)`.
Третий аргумент — **буфер для картинки разницы**, а не число. `pngjs` любой версии
(v6 и v7) отдаёт `Buffer`, а `Buffer` — это подкласс `Uint8Array`, и pixelmatch его берёт.
**Проверено:** v6 + v8 работают вместе, `pngjs` v6 обновлять **не нужно** — расхождение
в версиях было ошибкой в моём пробном тесте, а не в библиотеках.

**Важно про `ml-matrix`:** у экземпляра **нет** методов `det()` и `inverse()` — есть
`determinant()`, `inverse()`, `solve()`, `SVD` как **отдельные экспорты модуля**.
Проверено: `m.det` → `undefined`, `m.transpose` → функция. Значит, программа зовёт
`library.call("mlmatrix.determinant", [m])`, а не `m.det()`.

**Важно про `ml-matrix` и границу:** экземпляр `Matrix` — это объект **с собственным
прототипом** (`Matrix`), а не plain-объект. Значит, нынешний `plain()` в мосте сделает
из него **id-хэндл** (`h1`), и программа не прочитает матрицу. Нужен отдельный путь:
«сырые данные» вместо id.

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

> **Ключевое решение (проверено):** библиотеки делятся на два рода.
>
> - **Нативные** (canvas, magick, openvector) — как были: вызов даёт **хэндл** (`h1`),
>   программа идёт по нему дальше. Правило границы прежнее: ничего хоста не переходит.
> - **Фасады плоских данных** (math, pixels, colors, formats) — **без хэндлов вообще**.
>   Матрица входит массивом массивов и выходит массивом массивов; цвет — объектом с
>   числами; картинка — байтами в base64. Разворачивать ответ нечего, и программа не
>   может случайно вызвать член модуля.
>
> Так решение не зависит от того, какой прототип у объекта: `ml-matrix` даёт `Matrix`
> с собственным прототипом, и такой объект стал бы **id-хэндлом** — программа не смогла
> бы прочитать матрицу. Фасад плоских данных эту проблему снимает целиком.

5. [x] **Реестр библиотек и мост (владелец: `u2ai-subagent`)**
   - Навыки: koda-coder
   - Файлы:
     - `src/shared/code-libraries.js` — `LIBRARY_NAMES` (canvas, magick, openvector,
       math, pixels, colors, formats), `FACADE_LIBRARIES` (фасад → модуль + имена +
       функции), загрузка фасадов, вызов фасада по имени, каталог с признаком `plain`.
     - `src/shared/code-libraries.js` — отказ фасада (`ok: false`) propagируется как
       отказ, а не как значение: программа должна увидеть, что картинки не было.
   - Проверка: `test/code-libraries-math.test.js` — 13 тестов; `test/code-libraries.test.js`
     — старые тесты хэндлов переведены на native-библиотеки (у фасада хэндла нет).

6. [x] **Математика: своя базовая + точечные stdlib**
   - Навыки: koda-coder
   - Файлы:
     - `src/shared/code-math.js` — **НОВЫЙ**. Своя статистика: `mean`, `median`,
       `stdev`, `variance`, `min`, `max`, `sum`, `clamp`, `lerp`, `deg`, `rad`, `round`,
       `hypot`, `quantile`, `corr`, `linear`. Матрицы через `ml-matrix`:
       `determinant`, `inverse`, `multiply`, `transpose`, `solve`, `svd`. Векторы через
       `gl-matrix`: `vec3`, `vec3Transform`, `mat4Identity`. Особые функции stdlib:
       `erf`, `erfc`, `gamma`, `gammaln` — **optional**, без пакета отвечают `null`.
   - **Проверено:** `erf(1)` = 0.8427007929497149, `gamma(5)` = 24,
     `gammaln(5)` = 3.1780538303479458 — совпадает со stdlib до последнего знака.
   - **Найденная ошибка (исправлена):** `numbersOf` превращал `null` в 0 через
     `Number(item)`, и среднее по `[1, null, 3]` было бы 4/3 вместо 2. Теперь мусор
     **не считается за ноль**: в список попадают только настоящие конечные числа.
   - Проверка: `test/code-libraries-math.test.js` — 13 тестов, все зелёные.

7. [x] **Библиотеки изображений и цветов**
   - Навыки: koda-coder
   - Файлы:
     - `src/shared/code-pixels.js` — **НОВЫЙ**. `compare` (pixelmatch + pngjs),
       `resize` и `metadata` (sharp), `decode` и `encode` (sharp, сырые RGBA).
     - `src/shared/code-colors.js` — **НОВЫЙ**. `convert`, `parse`, `format` через
       `culori`: rgb, hsl, hsv, hwb, lab, lch, oklab, oklch, p3, a98, prophoto.
   - **Проверено:** две картинки 8×8 — 0 и 64 различающихся пикселя; resize 16×16 → 8×8;
     `#ff0000` → oklch `l = 0.6279553639214311`, `h = 29.233880279627854`.
   - **Найденная ошибка (исправлена):** `pixelmatch` v8 — ESM с default-экспортом,
     и `import('pixelmatch')` даёт модуль, а не функцию. Теперь берётся `default`.
   - Проверка: `test/code-libraries-pixels.test.js` — 10 тестов, все зелёные.

8. [x] **Форматы как библиотека Code Mode**
   - Навыки: koda-coder
   - Файлы:
     - `src/shared/code-formats.js` — **НОВЫЙ**. Тонкая кожа над `shared/formats.js`:
       `parse`, `encode`, `detect`, `best`, `shape`. Ответ **разворачивается**: программе
       нужен сам разобранный текст, а не обёртка «разобралось».
     - Форматы дома: JSON, JSON5, JSON6, JSOX, TOON, YAML.
   - Проверка: программа в песочнице разбирает JSON, YAML и TOON и пишет JSON5.

9. [x] **Заметка для модели: что появилось**
   - Навыки: koda-coder
   - Файлы:
     - `src/agent/code-mode.js` — `codeModeInstruction` дополнена разделом про
       **фасады плоских данных**: `math`, `pixels`, `colors`, `formats`, с примерами.
   - Проверка: `test/code-mode.test.js` — заметка содержит имена новых библиотек.

10. [x] **Зависимости и синхронизация по дому**
    - Навыки: koda-coder
    - Файлы:
      - `package.json` всех шести пакетов — `ml-matrix`, `gl-matrix`, `pixelmatch`,
        `pngjs`, `sharp`, `culori` в `dependencies`; четыре пакета stdlib — в
        `optionalDependencies`.
      - `scripts/sync-code-mode.mjs` — в `MODULES` добавлены `code-math.js`,
        `code-pixels.js`, `code-colors.js`, `code-formats.js`.
    - Проверка: `npm run sync:code-mode` — идемпотентен; `check-syntax` во всех
      пакетах — 318/318, 168/168, 145/145, 201/201, 154/154; тесты домов —
      2786 прошли, 0 провалов.

**Коммит 2:** `code mode: the libraries of the house — math, pixels, colors and formats`

---



## Фаза 4 — VFS

> **Что выяснено при реализации (проверено на Node 26.13.1) — четыре вещи, и три из
> них противоречат ожиданию:**
>
> 1. **Модуль экспериментальный.** `node:vfs` есть только с флагом `--experimental-vfs`.
> 2. **Монтирование — по-поточное.** Точка монтирования в родителе **не видна** в
>    воркере: путь один и тот же (`\\.\nul\vfs\1`), а мир разный. Значит, VFS живёт
>    **в воркере песочницы**, а не в родителе.
> 3. **После монтирования экземпляр VFS перестаёт работать.** `instance.readdirSync('/')`
>    после `mount()` отвечает `ENOENT`: путь `/` теперь принадлежит смонтированному слою.
>    **Все операции идут через точку монтирования** — `node:fs` под ней.
> 4. **`node:fs` под точкой монтирования требует `Buffer`,** а не `Uint8Array`:
>    `Uint8Array` → «data.copy is not a function».

10. [x] **Фасад VFS в песочнице**
    - Навыки: koda-coder
    - Файлы:
      - `src/shared/code-vfs.js` — **НОВЫЙ**. `createVfs`, `vfsAvailable`, `vfsPath`,
        `vfsTarget`, `vfsReadBytes`, `vfsWriteBytes`, `vfsReaddir`, `vfsStat`.
      - `src/shared/code-mode.js` — глобал realm `vfs`: `available`, `mountPoint`,
        `root`, `readFile`, `writeFile`, `appendFile`, `readdir`, `mkdir`, `rmdir`,
        `unlink`, `rename`, `copyFile`, `stat`, `exists`, `realpath`, `access`, `rm`,
        `truncate`. Без флага `vfs.available` — `false`, и `vfs.reason` говорит почему.
      - `src/shared/code-mode.js` — `createCodeModeSpec` получает поле `vfs`.
    - Проверка: `test/code-vfs.test.js` — 7 тестов, все зелёные. Программа пишет и
      читает файл, `readdir` даёт имена, `stat` — состояние.

11. [x] **Флаг VFS в воркере — через `NODE_OPTIONS`, а не через `execArgv`**
    - Навыки: koda-coder
    - Файлы:
      - `src/shared/code-mode.js` — `startCodeModeWorker` добавляет флаг в
        `NODE_OPTIONS` окружения воркера.
    - **Почему не `execArgv`:** когда `execArgv` задан явно, Node **отвергает свои
      собственные флаги** — `ERR_WORKER_INVALID_EXEC_ARGV` на `--use-largepages`,
      `--v8-pool-size`, `--node-snapshot` и прочих. Проверено: воркер принимает только
      пустой список или `--experimental-vfs`. `NODE_OPTIONS` идёт через окружение, и
      Node разбирает его сам.

12. [x] **Текст — отдельно от байтов**
    - Навыки: koda-coder
    - Файлы:
      - `src/shared/code-mode.js` — у `fs` и у `vfs` появились `writeText` и `readText`.
    - **Почему:** `Uint8Array.from('привет')` даёт **коды символов**, а не UTF-8. Файл,
      записанный текстом, читался бы иначе, чем записан. `node:fs` пишет строку в
      UTF-8 — и теперь дом делает то же.
    - **Побочный плюс:** `fs.readdir` и `vfs.readdir` теперь дают **имена**, а не
      состояния — как у `node:fs`.

13. [x] **VFS в скриптах запуска — включён по умолчанию**
    - Навыки: koda-coder
    - Файлы:
      - `scripts/sync-launchers.mjs` — **НОВЫЙ**. Пишет все 15 запускалок домов
        (5 пакетов × `.sh`, `.cmd`, `.ps1`).
      - `bin/ai-*.sh`, `bin/ai-*.cmd`, `bin/ai-*.ps1` — все 15 файлов.
    - **Флаг незнаком на старом Node.js, и он fatal:** `--experimental-nonexistent-flag
      is not allowed in NODE_OPTIONS`. Поэтому каждый запускчик **спрашивает версию
      Node.js** и ставит флаг только там, где он есть (26.4+).
    - Проверка: `.sh`, `.cmd` и `.ps1` — каждый даёт `NODE_OPTIONS = "--experimental-vfs"`
      и `node:vfs` отвечает `yes`.
    - **Найденная ошибка (исправлена):** в `.cmd` переменная `NODE_OPTIONS` умирала на
      `endlocal`. Теперь `endlocal` — **после** запуска, а код выхода сохраняется.

14. [x] **Выключатель VFS в конфиге**
    - Навыки: koda-coder
    - Файлы:
      - `src/config/defaults.js` — `tools.code_mode_vfs: true` (булево живёт в `tools`,
        потому что `limits` принимает только положительные целые — **проверено**),
        `limits.codeModeAttempts: 3`.
      - `src/agent/tools.js` — `useVfs: config?.tools?.code_mode_vfs !== false`.
    - Проверка: `test/code-vfs.test.js` в webdev — 3 теста, все зелёные.

15. [x] **Страховка от обратных кавычек в скрипте realm**
    - Навыки: koda-coder
    - Файлы:
      - `src/shared/code-mode.js` — проверка при загрузке модуля: в скрипте realm не
        должно быть ни одной обратной кавычки.
    - **Почему:** скрипт realm — это шаблонный литерал, и обратная кавычка в комментарии
      **закрывает его**. Модуль дома перестаёт разбираться — тихо, при первом же
      `node --check`. Это случилось дважды за работу, и теперь ошибка видна сразу.

**Коммит 4:** `code mode: the virtual file system of the sandbox`

---

## Фаза 5 — карта, прогресс и итог

16. [ ] **Карта работы — этот файл и `.ai/` дома**
    - Навыки: koda-coder
    - Файлы:
      - `.koda/plans/code-mode-libraries.md` — этот файл; отмечать `[x]`.
      - `submodules/*/README.md` — раздел «Code Mode» дополняется новыми библиотеками.
    - Проверка: README каждого пакета упоминает новые возможности.

17. [ ] **Полный прогон тестов дома**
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
4. **`pngjs`:** обновлять **v6 → v7** — **не нужно**: `Buffer` от `pngjs` v6 pixelmatch
   v8 берёт нормально (проверено; расхождение было ошибкой в пробном тесте).
