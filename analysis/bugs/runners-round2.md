# Раннеры. Второй проход

**Три первоочередные причины ложных 100 баллов** — другое окружение Vitest (BUG-961), устаревший кэш после перестановки алиасов (BUG-962) и потеря аргумента в `npm run` для Node Test и Jest (BUG-966). На последних двух ошибках проверил реальный порог `--threshold 100`. Обе возвращают код 0 при проходящей на диске мутации. В BUG-961 сравнил score без порога.

Машина из [базовой линии](../00-baseline.md), Linux x64, Node 24.22.3, pnpm 11.25.0, npm 11.19.1, Mootant 0.5.0 на `219ac2d3c560f8e768cada9262455506baf9ded0`. У Vitest 5.1.2 используется Vite 8.4.3. Проверки относятся к корректности. Времена в логах не использую для оценки производительности.

## Как читать результаты

В каждом случае свежий тестовый проект. Ниже описан порядок для случаев, когда адаптер дошёл до вердикта. Изменений зависимостей нет, маленькие `package.json` записаны в diff. Сначала запустил тесты обычной командой с исходным кодом и проверил выход 0. Затем получил полный отчёт Mootant в режиме `--all --verbose --json`. Без отдельной оговорки кэш выключен, `--fast` и `--incremental` не используются. Сверил, что единственная замена `7mhp1g0t6f8c` в `add.js` действительно меняет `subtotal + shipping` на `subtotal`. По полям `start`, `end` и `replacement` применил эту замену на диске только к временному проекту, заново запустил тесты штатной командой и сопоставил исход с `status` и `killedIn`.

Тест на бесплатную доставку проверяет `add(2, 0) === 2` и проходит с обеими реализациями. Сильная проверка `add(2, 3) === 5` должна обнаружить потерю доставки, если использует этот модуль. Все результаты относятся к конкретным входам.

Для повторения в отдельной чистой копии получи нужный diff из ветки анализа и выполни команды подраздела в корне. Скрипт печатает путь временного проекта первой строкой и оставляет его для проверки. Перед полным `pnpm test` перенеси созданные проекты за пределы дерева. При ложном результате скрипт должен упасть именно на сверке вердикта. При отказе адаптера до оценки это указано отдельно. В промптах даны команды, которые сохраняют результаты за пределами репозитория.

```bash
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/BUG-961.diff | git apply -
pnpm install --frozen-lockfile
pnpm build
bash test/repros/BUG-961.sh
```

### Контроли выбора Vitest

- В [проверке setupFiles](../experiments/runner-setup.diff) `setup.js` импортирует функцию и присваивает её `globalThis.add`. Сильный тест сам не содержит импорта проверяемого файла. [Два теста, Killed в strong.test.js](../data/runners-round2/runner-setup/control/run.log) совпадают с физической заменой. [Vitest 5.1.2 учитывает зависимости setupFiles](https://unpkg.com/vitest@5.1.2/dist/chunks/cli-api.9v9AxcPO.js#L5739) при построении списка для `getRelevantTestSpecifications` (`adapters/vitest/run-dry.ts:307`). Повторить через `bash test/repros/runner-setup.sh`.
- `bash test/repros/runner-vite-ignore.sh` — [прямой динамический импорт с литералом](../experiments/runner-vite-ignore.diff) и комментарием `/* @vite-ignore */` сохранил [оба теста и Killed](../data/runners-round2/runner-vite-ignore/control/run.log). Этот пример ограничивает вывод по BUG-964.
- `bash test/repros/runner-projects.sh` — [два проекта Vitest](../experiments/runner-projects.diff) с разными алиасами `@charges`. Один и тот же `strong.test.js` получает копию в проекте `copy`, оригинал в проекте `real`. Обычный Vitest исполняет три теста, адаптер выбирает два связанных с `add.js`. [Физическое падение только в real](../data/runners-round2/runner-projects/control/mutant.log) и [Killed в strong.test.js](../data/runners-round2/runner-projects/control/report.json) согласуются. Отбор по проекту и пути в `adapters/vitest/run-dry.ts:313–316` и `adapters/vitest/run-dry.ts:377` сохранил нужную проверку. Здесь тесты загружают разные модули, обе привязки постоянны.

## Результаты

В [29 целевых сравнениях](../data/runners-round2/cases.tsv) семь ложных Killed, десять ложных Survived и двенадцать совпадений. Для каждого скрипта и набора аргументов учитываю основной результат. В BUG-962 это повтор с кэшем, в BUG-961 запуск с обычным окружением. Повторные проверки без кэша или с явными переменными внутри тех же скриптов отдельно не считаю. В сводке нет двух прогонов без вердикта — корректного отказа Mocha и ошибки поиска в Jest. Примеры специально подобраны для воспроизведения ошибок, по ним нельзя оценивать частоту в реальных проектах.

| ID | Наблюдаемое расхождение | Серьёзность | Статус | Код | Воспроизведение |
|---|---|---|---|---|---|
| [BUG-960](../prompts/BUG-960.md) | Vitest переключает только один экземпляр JS при `?instance=fresh`. Ложные Survived и Killed | medium | подтверждён | `adapters/vitest/get-switchable-path.ts:16–24` | [Патч](../experiments/BUG-960.diff) · [Сравнение](../data/runners-round2/BUG-960/match/run.log) |
| [BUG-961](../prompts/BUG-961.md) | Vitest получает другое окружение. Ложные Killed и Survived из-за условий в конфиге и в тестах | high | подтверждён | `adapters/vitest/start-vitest-session.ts:114` | [Патч](../experiments/BUG-961.diff) · [Сравнение](../data/runners-round2/BUG-961/alias/run.log) |
| [BUG-962](../prompts/BUG-962.md) | Кэш Vitest теряет смену целей двух алиасов. Устаревший Killed проходит порог 100 | high | подтверждён | `adapters/vitest/get-cache-inputs.ts:90–115` | [Патч](../experiments/BUG-962.diff) · [Сравнение](../data/runners-round2/BUG-962/forward/run.log) |
| [BUG-963](../prompts/BUG-963.md) | Vitest и `createRequire` одновременно загружают ESM с заменой и без неё. Ложные Killed и Survived | medium | подтверждён | `adapters/vitest/create-mootant-plugin.ts:36–54` | [Патч](../experiments/BUG-963.diff) · [Сравнение](../data/runners-round2/BUG-963/match/run.log) |
| [BUG-964](../prompts/BUG-964.md) | Vitest пропускает прямой `vi.importActual(path)` с путём из переменной. Ложный Survived | medium | подтверждён | `adapters/vitest/find-computed-imports.ts:26` | [Патч](../experiments/BUG-964.diff) · [Сравнение](../data/runners-round2/BUG-964/variable/run.log) |
| [BUG-965](../prompts/BUG-965.md) | Vitest пропускает тест с импортом через ссылку при `preserveSymlinks`. Ложный Survived | medium | подтверждён | `adapters/vitest/run-dry.ts:305–307` | [Патч](../experiments/BUG-965.diff) · [Сравнение](../data/runners-round2/BUG-965/preserve/run.log) |
| [BUG-966](../prompts/BUG-966.md) | Node Test и Jest теряют аргументы `npm run` или второй вызов через `&&`. Порог 100 проходит ошибочно | high | подтверждён | `adapters/shared/read-test-scripts.ts:143–147`, `adapters/shared/find-script-command.ts:48` | [Патч](../experiments/BUG-966.diff) · [Сравнение](../data/runners-round2/BUG-966/node-test/forward/run.log) |
| [BUG-967](../prompts/BUG-967.md) | Jest получает нераскрытый шаблон. Ложный Survived или ENOENT при `--runTestsByPath` | medium | подтверждён | `adapters/jest/find-jest-command.ts:80`, `adapters/shared/remove-shell-words.ts:32` | [Патч](../experiments/BUG-967.diff) · [Сравнение](../data/runners-round2/BUG-967/glob/run.log) |

## BUG-960. Два экземпляра JavaScript у Vite

`bash test/repros/BUG-960.sh` меняет только путь во втором импорте. Слабая проверка получает `./add.js`. Сильная получает `./add.js?instance=fresh`. [Оба теста выбраны](../data/runners-round2/BUG-960/query/report.json), но результат — Survived, score 0. [После физической замены](../data/runners-round2/BUG-960/query/mutant.log) второй тест падает на значении 2 вместо 5. Конфигурация пустая, оба импорта статические.

Дополнительные контроли из того же патча локализуют проблему.

- `bash test/repros/BUG-960-same.sh` — в самом сильном тесте ещё и вызываем второй импорт без параметра с нулевой доставкой. Тест должен видеть мутант и при планировании по отдельному покрытию. [Остаётся Survived](../data/runners-round2/BUG-960/same/run.log).
- `bash test/repros/BUG-960-explicit.sh` — убираем запрос из пути, не меняя исходную проверку. [Возвращается Killed](../data/runners-round2/BUG-960/explicit/run.log).

Vite-хук сначала проверяет идентификатор (`adapters/vitest/create-mootant-plugin.ts:38–41`). Любой запрос кроме внешнего скрипта Vue возвращает `null` (`adapters/vitest/get-switchable-path.ts:16–24`). Отдельный экземпляр исполняет исходный JS. Прямой импорт уже отметил файл как обслуженный (`adapters/vitest/create-mootant-plugin.ts:47`), поэтому диагностика `never-served` не возникает (`core/run/run-dry-phase.ts:568`, `core/run/run-dry-phase.ts:582`).
- `bash test/repros/BUG-960-match.sh` — сравниваем `regular(2, 3)` и `add(2, 3)` из двух экземпляров. В обычном прогоне оба равны 5, [после физической замены тесты также проходят](../data/runners-round2/BUG-960/match/mutant.log), поскольку оба возвращают 2. [Mootant видит 2 и 5](../data/runners-round2/BUG-960/match/report.json) и ставит Killed со score 100. Это ложный успех в узком сценарии проверки согласованности экземпляров, поэтому оценка medium.

Для исполняемых JS-модулей с дополнительным параметром стоит искать исходник по пути до запроса и сверять фактический текст (`core/instrument/resolve-switched-text.ts:19`). Сохранить отдельные идентификаторы экземпляров и исключения для ресурсов `?raw`, `?url`, виртуальных модулей и частей компонентов.

## BUG-961. Окружение до чтения конфигурации Vitest

В [ноябрьском BUG-753](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bugs/perf-proto.md#L15) описано изменение `NODE_ENV` в главном процессе. Тогда вывод об отсутствии последствий опирался на учёт окружения воркеров в ключе кэша. Декабрьская проверка меняет вывод. Проблема возникает **ещё при вычислении конфига**, воспроизводится с `--no-cache` и до вычисления ключей.

Обычный [запуск Vitest 5.1.2](https://unpkg.com/vitest@5.1.2/dist/chunks/cli-api.9v9AxcPO.js#L14901) выставляет `TEST="true"`, `VITEST="true"`, `NODE_ENV ??= "test"` до вызова `createVitest`. В Mootant точка входа — сам `createVitest` (`adapters/vitest/start-vitest-session.ts:114`). Уже первый выбор путей использует прочитанный конфиг (`adapters/vitest/start-vitest-session.ts:150`). Переменные скриптов явно исключены документацией (`website/content/guide/compatibility.mdx:112`). Здесь команда проекта — просто `vitest run`, без переменных.

Конфиг при `NODE_ENV=test` включает все тесты, в остальных случаях только `weak.test.js`. [Обычный Vitest](../data/runners-round2/BUG-961/include/original.log) видит `test` и `VITEST=true`, выполняет два теста. [Через Mootant](../data/runners-round2/BUG-961/include/report.log) конфиг видит `development` и `VITEST=undefined`. Один тест даёт [Survived, score 0, предупреждений нет](../data/runners-round2/BUG-961/include/report.json). [Физическая замена](../data/runners-round2/BUG-961/include/mutant.log) падает в `strong.test.js`, ожидается Killed и 100.

Ещё два входа показывают **ложный Killed**. По два теста в каждом, нет исключённых путей и предупреждений. Установка `NODE_ENV=test TEST=true VITEST=true` только для запуска Mootant возвращает оба правильных вердикта. Тогда для `alias` остаётся один связанный тест, поскольку `@charges` указывает на копию, а для `worker` — два.

| Скрипт в `test/repros/` | Где используется условие | Обычный Mootant | С явным окружением CLI | Физическая замена |
|---|---|---|---|---|
| [BUG-961-alias.sh](../data/runners-round2/BUG-961/alias/run.log) | `resolve.alias` отправляет `@charges` на тестовую копию при `VITEST`, иначе на мутируемый файл | [Killed, 100](../data/runners-round2/BUG-961/alias/report.json) | [Survived, 0](../data/runners-round2/BUG-961/alias/control.json) | [оба теста проходят](../data/runners-round2/BUG-961/alias/mutant.log) |
| [BUG-961-worker.sh](../data/runners-round2/BUG-961/worker/run.log) | Даже с безусловным `export default {}` тест задаёт доставку 0 при `NODE_ENV=test`, иначе 3, и сравнивает с `2 + shipping` | [Killed, 100](../data/runners-round2/BUG-961/worker/report.json) | [Survived, 0](../data/runners-round2/BUG-961/worker/control.json) | [оба теста проходят](../data/runners-round2/BUG-961/worker/mutant.log) |

Для повтора используй `bash test/repros/BUG-961-alias.sh` и `bash test/repros/BUG-961-worker.sh` после применения того же патча. При создании окружения [пул Vitest 5.1.2](https://unpkg.com/vitest@5.1.2/dist/chunks/index.6pLw0FLK.js#L6318) выбирает `process.env.NODE_ENV || "test"`. Непустое `development` сохраняется. Выбор по умолчанию в конфиге через `??=` и в пуле через `||` различаются для пустой строки. Это важно проверить отдельно при исправлении.

Исправлению нужна инициализация, эквивалентная CLI, до чтения конфигурации. Сохранить явно заданное `NODE_ENV` пользователя и восстановить окружение вызывающего процесса даже при сбое. Проверить пересекающиеся сессии API и старый кэш. Установка переменных внутри теста не вернёт исключённые файлы.

## BUG-962. Две цели алиасов поменялись местами, кэш остался

В [ноябрьском BUG-409](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bugs/cache-since.md#L137) список настроек Vitest оказался неполным на примере `expect.requireAssertions`. Здесь другой механизм изменения поведения. Цели двух импортов меняются местами, набор загруженных модулей и выполняемый тест остаются прежними. Получено уверенное прохождение порога 100 при выжившем мутанте.

Тест загружает `@free` и `@paid` и проверяет соответственно 2 + 0 и 2 + 3. Есть две реализации с одинаковым исходным текстом. Мутируем только `add.js`. При `SWAP=0` именно этот файл реализует `@paid`, при `SWAP=1` — `@free`. Переменную читает только `vitest.config.js` при заполнении `resolve.alias`. В самом тесте нет условий, обращения к окружению или плагинов пользователя.

| Прогон с `--threshold 100` | Наполнение кэша | Обычный повтор после смены `SWAP` | Повтор с `--no-cache` | Диск в конечной конфигурации |
|---|---|---|---|---|
| [forward, 0 → 1](../data/runners-round2/BUG-962/forward/run.log) | [Killed](../data/runners-round2/BUG-962/forward/seed.json) | [Killed, 100, exit 0](../data/runners-round2/BUG-962/forward/warm.json) | [Survived, 0, exit 1](../data/runners-round2/BUG-962/forward/fresh.json) | [проходит](../data/runners-round2/BUG-962/forward/mutant-1.log) |
| [reverse, 1 → 0](../data/runners-round2/BUG-962/reverse/run.log) | [Survived](../data/runners-round2/BUG-962/reverse/seed.json) | [Survived, 0, exit 1](../data/runners-round2/BUG-962/reverse/warm.json) | [Killed, 100, exit 0](../data/runners-round2/BUG-962/reverse/fresh.json) | [падает на 2 вместо 5](../data/runners-round2/BUG-962/reverse/mutant-0.log) |

```bash
bash test/repros/BUG-962.sh forward
bash test/repros/BUG-962.sh reverse
```

В обоих повторах `summary.runs.dry=1`, `cached=true` и диагностик нет. Это устаревший вердикт при свежем dry run. Почему снимок не использовался, опыт не изолирует. Меняется окружение, появляются файлы отчётов. Устаревший результат виден в самом поле `cached` при фактическом повторе dry run.

В `adapters/vitest/get-cache-inputs.ts:54–66` в ключ идут файлы настроек и результат `describeProjectSettings`. В `adapters/vitest/get-cache-inputs.ts:90–115` нет эффективных привязок алиасов. Ключ конкретного теста учитывает прочитанные переменные и набор зависимостей (`core/cache/get-test-file-keys.ts:47–66`). Упорядочивание по путям стирает перестановку ролей (`core/cache/list-file-hashes.ts:27–37`). Предлагаю добавить в ключ упорядоченную таблицу фактических привязок для каждого проекта. До исправления после такой смены стоит очистить кэш или применять `--no-cache` (`website/content/guide/configuration.mdx:419`).

## BUG-963. Частичная замена в ESM при createRequire

[Ноябрьский BUG-507](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bugs/cli-env.md#L76) описал NoCoverage у CommonJS, который загрузил сам Node. Здесь у одного файла два пути исполнения одновременно. Используется `"type":"module"`, `export function add` и Node 24.22.3 с поддержкой синхронной загрузки ESM через `require()`. В обоих случаях отсутствуют и NoCoverage, и предупреждение `never-served`.

| Команда | Наблюдение | Диск |
|---|---|---|
| `bash test/repros/BUG-963.sh` | Слабый тест получает модуль через Vite. Сильный тест вызывает `createRequire(import.meta.url)('./add.js')`. [Выбран один тест, Survived, score 0](../data/runners-round2/BUG-963/native/run.log) | [Сильный тест падает](../data/runners-round2/BUG-963/native/mutant.log) |
| `bash test/repros/BUG-963-match.sh` | Сильный тест загружает тот же ESM двумя способами и сравнивает вычисления. [Выбраны оба теста, 2 и 5 различаются, Killed, score 100](../data/runners-round2/BUG-963/match/report.json) | [Оба теста проходят](../data/runners-round2/BUG-963/match/mutant.log), обе реализации после замены возвращают 2 |

Во втором варианте нельзя объяснить ложный Killed пропуском теста. Обе загрузки расположены в одном тестовом файле. У Vitest переключение выполняет Vite (`adapters/vitest/create-mootant-plugin.ts:36–54`), прямой импорт скрывает пропуск нативной загрузки за признаком `served` для всего пути (`core/run/run-dry-phase.ts:568`, `core/run/run-dry-phase.ts:582`). У оценок medium для BUG-963 и BUG-960 причина одна — ложное прохождение требует довольно специфического сравнения экземпляров, частоту которого в проектах не измерял.

Одной доработки отбора в `adapters/vitest/run-dry.ts:305–316` недостаточно. Следует отдельно оценить применимость синхронных модульных хуков при загрузке через Node (`adapters/shared/preload/install-module-hooks.ts:100–111`). Патч только `Module.prototype._compile` у ESM неполон (`adapters/shared/list-required-esm.ts:3–10`). Если переключить такой модуль на версии Node нельзя, полезна явная диагностика с отказом от оценки частично заменённого файла.

## BUG-964. Путь передан в vi.importActual через переменную

В [первом наборе](adapters.md) прямая загрузка через `vi.importActual` с известным путём дала Killed. Здесь в том же файле теста выносим путь в переменную, получаем `let path = './add.js'` и `await vi.importActual(path)`. Фабрики `vi.mock`, вычисляемого `import()` и вспомогательного файла нет. В список описанных ограничений (`website/content/guide/compatibility.mdx:123–128`) такой вызов не входит.

- `bash test/repros/BUG-964.sh` — [оба теста проходят](../data/runners-round2/BUG-964/variable/original.log), [физическая замена убита](../data/runners-round2/BUG-964/variable/mutant.log). В [отчёте Mootant](../data/runners-round2/BUG-964/variable/report.json) один тест и Survived без предупреждений.
- `bash test/repros/BUG-964-literal.sh` заменяет аргумент на саму строку `'./add.js'`. В [такой же фикстуре](../data/runners-round2/BUG-964/literal/run.log) два теста и правильный Killed.

Родственная [ноябрьская BUG-903](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bug-prompts/BUG-903.md) касалась вычисляемого `import()`. Новое расширение списка связанных тестов (`adapters/vitest/run-dry.ts:305–316`, `adapters/vitest/find-computed-imports.ts:26`) использует синтаксические импорты модуля и реэкспорты (`core/run/read-import-specifiers.ts:32–53`). Вызов метода `vi` в этот список не попадает. Стоит включить прямые вызовы с непрозрачными для Vitest аргументами в дополнительный dry run, сохранив фильтр реально затронутых файлов (`adapters/vitest/run-dry.ts:260–267`). Если у разбора появится быстрый предварительный фильтр, он тоже должен пропускать такие файлы.

## BUG-965. Символьная ссылка и preserveSymlinks

`bash test/repros/BUG-965.sh` создаёт `alias.js -> add.js`. Оба импорта статические. В `vitest.config.js` только `resolve.preserveSymlinks: true`. Слабый тест импортирует `./add.js`, сильный — `./alias.js`. Обычный запуск [выполняет два теста](../data/runners-round2/BUG-965/preserve/original.log). [Физическая замена](../data/runners-round2/BUG-965/preserve/mutant.log) обнаружена в `strong.test.js`. [У Mootant](../data/runners-round2/BUG-965/preserve/report.json) всего один тест, Survived, без предупреждений.

`bash test/repros/BUG-965-resolve.sh` меняет только этот флаг на `false`. [Результат совпадает с физической заменой](../data/runners-round2/BUG-965/resolve/run.log). Выбраны оба теста, Killed в `strong.test.js`, score 100.

У переключающего плагина уже есть приведение пути к реальному (`adapters/vitest/create-mootant-plugin.ts:43`, `adapters/vitest/get-file-key.ts:17`). Проблема проявилась раньше. В `related` передаётся имя `add.js` с нормализацией разделителей (`adapters/vitest/run-dry.ts:305–307`, `adapters/vitest/get-vite-path.ts:11–12`), при сохранении символьных ссылок имя для второй точки входа в графе другое. Следует учесть оба пути при выборе тестов или консервативно расширить выбор в проектах с этим флагом. Безусловное разыменование в самом Vite меняет идентичность модулей проекта.

## BUG-966. npm-скрипт теряет аргумент или второй вызов

При `test: npm run specs -- weak.test.js` и `specs: node --test` только тест бесплатной доставки должен определять оценку. Вместо этого ошибка исчезает из отчёта благодаря тесту, который **не входит** в команду проекта. И Node Test 24.22.3, и Jest 30.5.2 (`jest --maxWorkers=1`, `NODE_OPTIONS=--experimental-vm-modules`) проходят `--threshold 100`. В обратную сторону достаточно добавить отдельный вызов через `&&`. Все аргументы статические, нет шаблонов путей или переменных shell. Так отделяем проблему от [BUG-906](adapters.md).

| Сценарий | Что делает `npm test` после физической замены | Node Test, Mootant | Jest, Mootant |
|---|---|---|---|
| `forward`, через `npm run specs -- weak.test.js` | 1 тест, проходит | [2, Killed, 100, exit 0](../data/runners-round2/BUG-966/node-test/forward/run.log) | [2, Killed, 100, exit 0](../data/runners-round2/BUG-966/jest/forward/run.log) |
| `chain`, первый вызов с `weak.test.js`, второй с `strong.test.js` | 2 теста, падает второй | [1, Survived, 0, exit 1](../data/runners-round2/BUG-966/node-test/chain/run.log) | [1, Survived, 0, exit 1](../data/runners-round2/BUG-966/jest/chain/run.log) |
| `one`, прямой вызов с `weak.test.js` | 1 тест, проходит | [1, Survived, 0, exit 1](../data/runners-round2/BUG-966/node-test/one/run.log) | [1, Survived, 0, exit 1](../data/runners-round2/BUG-966/jest/one/run.log) |
| `both`, прямой вызов с обоими путями | 2 теста, падает второй | [2, Killed, 100, exit 0](../data/runners-round2/BUG-966/node-test/both/run.log) | [2, Killed, 100, exit 0](../data/runners-round2/BUG-966/jest/both/run.log) |

В ячейках указаны число выбранных тестов, статус, score и код выхода Mootant. У всех восьми отчётов `diagnostics: []`. Контроль Mocha 12.0.3 в `forward` [останавливается до оценивания](../data/runners-round2/BUG-966/mocha/forward/run.log) и предлагает задать команду вручную. Здесь физическую замену не выполнял, поскольку нет вердикта для сравнения.

```bash
for runner in node-test jest; do
  for mode in forward chain one both; do
    bash test/repros/BUG-966.sh "$runner" "$mode"
  done
done
bash test/repros/BUG-966.sh mocha forward
```

`adapters/shared/read-test-scripts.ts:135–151` перечисляет скрипты, при переходе к вызываемому скрипту в очередь добавляется только его имя. В `adapters/node-test/find-test-command.ts:26–29` и `adapters/jest/find-jest-command.ts:35–38` используется именно эта форма данных. Общий поиск завершён при первом подходящем вызове (`adapters/shared/find-script-command.ts:46–49`). Так теряются либо аргументы вложенного вызова, либо остаток цепочки. Ветка для Mocha уже знает о факте передачи аргументов и повторном вызове (`adapters/shared/read-test-scripts.ts:182–191`, `adapters/mocha/find-mocha-command.ts:70–85`).

Рекомендую передавать пути вместе с конкретным вызовом и объединять эквивалентные простые вызовы с одним окружением. При неразрешимой неоднозначности остановить прогон с указанием `command`. До правки можно явно задать один вызов со всеми нужными файлами через `nodeTestAdapter` или `jestAdapter` (`website/content/guide/configuration.mdx:563–565`, `website/content/guide/configuration.mdx:615–620`).

## BUG-967. Оболочка и аргументы Jest

Без `--runTestsByPath` потеря раскрытия шаблона маскируется под обычный результат. В `package.json` команда `jest --maxWorkers=1 weak.test.js strong*.test.js`. У Mootant всего один тест, ноль диагностик и Survived. В `npm test` под `/bin/sh` участвуют оба файла и физическая замена убита. В отчёте самого Jest видно различие полученных аргументов.

| Аргумент в `scripts.test` | Что получает Jest от npm | После замены на диске | Mootant |
|---|---|---|---|
| `strong*.test.js` | [strong-shipping.test.js](../data/runners-round2/BUG-967/glob/original.log) | [убита](../data/runners-round2/BUG-967/glob/mutant.log) | [1, Survived](../data/runners-round2/BUG-967/glob/run.log) |
| `'strong*.test.js'` | [strong*.test.js](../data/runners-round2/BUG-967/quoted/original.log) | [выжила](../data/runners-round2/BUG-967/quoted/mutant.log) | [1, Survived](../data/runners-round2/BUG-967/quoted/run.log) |
| `strong-shipping.test.js` | [strong-shipping.test.js](../data/runners-round2/BUG-967/explicit/original.log) | [убита](../data/runners-round2/BUG-967/explicit/mutant.log) | [2, Killed](../data/runners-round2/BUG-967/explicit/run.log) |

```bash
bash test/repros/BUG-967.sh glob
bash test/repros/BUG-967.sh quoted
bash test/repros/BUG-967.sh explicit
```

`bash test/repros/BUG-967-exact.sh glob` задаёт команду `jest --maxWorkers=1 --runTestsByPath weak.test.js strong*.test.js`. На Linux с `/bin/sh` и npm 11.19.1 [Jest 30.5.2 получает оба пути и проходит](../data/runners-round2/BUG-967/exact/original.log). [Mootant останавливается](../data/runners-round2/BUG-967/exact/run.log) с `ENOENT` для буквального `strong*.test.js`. Вердикт не получен. Именно в этом варианте до физической замены дело не дошло.

У команд Jest `adapters/jest/find-jest-command.ts:80–84` вызывает `removeShellWords`, который снимает признак кавычек (`adapters/shared/remove-shell-words.ts:32`). Аргументы поступают в фильтр Jest (`adapters/jest/start-jest-session.ts:103`), затем при получении списка файлов для путей вызывается `realpath` (`adapters/jest/list-jest-test-files.ts:35–40`). У Mocha есть обработчик подстановок по словам (`adapters/mocha/expand-glob.ts:32–44`). Предлагаю выделить общую стадию до удаления признаков кавычек с учётом оболочки. В Jest позиционные аргументы могут ещё и интерпретироваться как регулярные выражения. Эта стадия отличается от применения шаблонов Node Test в [BUG-906](adapters.md).
