# REL-02: мелочи перед 1.0 — версия Node в bin, BOM в parseJson, кэш jiti, проверка PnP + node:test

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> mootantjs/mootant. Источник: `analysis/07-compat-and-release.md` §7.4.6,
> пп. 9, 10, 12, 13 (ветка `analysis/2026-11`); id в анализе: R4, R9, R10,
> R11, R17. Польза: понятная ошибка вместо стека на неподходящем Node, конфиг
> не ломается от BOM и обновления Node, кэш jiti не лежит в общем `/tmp`.
> Риск для вердиктов: нет. Трудоёмкость: S на подзадачу. Тип: реализация (три
> независимых маленьких PR, пп. 1–3; в пп. 1 и 3 — «Решения автора») и
> проверка без кода (п. 4: на main, по-видимому, уже исправлено). Код сверен с
> `main` на cd01085.

## Контекст

Четыре подтверждённые мелочи из §7.2.2 (все — low или medium). Подзадачи 1–3 —
каждая свой PR, порядок любой; подзадача 4 — проверка. Перед каждой проверь,
не сделана ли она уже. Эксперименты M3, M5, M9, M10, M15 — в
`analysis/data/compat-experiments.md`.

Файлы анализа лежат только в ветке `analysis/2026-11`. У неё нет общей истории
с `main`, поэтому не сливай и не перебазируй её, а читай файлы так:

```bash
git fetch origin analysis/2026-11
git show origin/analysis/2026-11:analysis/07-compat-and-release.md
git show origin/analysis/2026-11:analysis/data/compat-experiments.md
git archive origin/analysis/2026-11 analysis/<каталог> | tar -x -C <tmp>
```

## Состояние на main

Анализ снят на 170ec52 (пакет 0.1.0). На main уже v0.4.0, история переписана
(корень cd68c2d, 170ec52 в ней нет), документация переехала в репозиторий
сайта mootantjs/website (c45174c), папки `docs/` на main нет. По подзадачам
(ссылки — в абзацах «main.» ниже):

- 1 (версия Node в bin) и 2 (BOM) — не сделаны.
- 3 (jiti) — сдвинулась: jiti ищется от каталога конфига и берётся для `.ts`
  вне пакета с `"type": "module"`; общий кэш (R9) и R17 для остальных
  TS-конфигов остались.
- 4 (PnP + node:test) — после анализа, по-видимому, закрыта коммитом 92a0bc3
  («fix: run node tests under yarn plug'n'play»); осталось проверить на
  настоящем yarn 4 PnP.

## 1. Проверка версии Node в `bin/mootant.js` (R11, п. 10)

**Анализ.** M9: на Node 18.20.8 `mootant list src` падает с
`Object.keys.toSorted is not a function…`, `run` — с голым `TypeError` и
стеком из `dist/cli/create-run-progress.js`. Сообщения «нужен Node 20.19+»
нет.

**main.** Не сделано: `bin/mootant.js:3` статически импортирует
`../dist/cli/index.js`;
`git grep "process.versions.node" -- bin cli core adapters` даёт только ключ
кэша (`core/cache/get-environment-key.ts:90`). `engines` —
`^20.19.0 || >=22.12.0` (`package.json:162-164`).

**Сделать.** В `bin/mootant.js` сравнить `process.versions.node` с диапазоном
(каким — см. «Решения автора») до загрузки CLI, а CLI грузить динамическим
`await import(...)`: статический импорт связывается раньше кода bin. При
несовпадении — одна строка в stderr, как прочие ошибки CLI (`Error: …`,
`cli/index.ts:19`), например «mootant needs Node.js ^20.19.0 or >=22.12.0, this
is 18.20.8», и код 1. Всё, что выполняется до проверки, — на синтаксисе и API
Node 18. Диапазон не дублировать вручную: `engines` читать через
`createRequire(import.meta.url)('../package.json')` или `readFileSync` и
`JSON.parse`, но не импортом JSON (атрибуты `with`/`assert` разбираются не
всеми версиями Node, и bin упадёт раньше проверки); иначе — тест, что диапазон
в коде совпадает с `engines`. Если логика уходит в отдельный модуль: `bin/` вне
coverage (`vitest.config.ts:59`) и вне сборки (в `dist` попадает достижимое из
`lib.entry`, `vite.config.ts:183-196`), а пакетный тест копирует только
`bin/mootant.js` и `package.json`
(`test/adapters/vitest/index.package.test.ts:127-132`) — новый файл в `bin/`
добавить и туда. Тест — функция с подменённой версией
(`process.versions.node` подменяется через `Object.defineProperty`).

## 2. BOM в `parseJson` (R10, п. 12)

**Анализ.** M5: `package.json` с UTF-8 BOM на пути от cwd до `$HOME` (или
`/`) → `Error: Cannot load package.json: Unexpected token …` (токен — сам BOM).
Node и npm такой файл читают; lilconfig свой BOM срезает, а загрузчик Mootant —
нет.

**main.** Не сделано: `core/config/load-config.ts:145-147` —
`return JSON.parse(text)`, он же загрузчик `.json` и `noExt`
(`load-config.ts:58-59`); `git grep -n -i "ufeff" -- core cli adapters bin`
пуст.

**Сделать.** Срезать ведущий BOM (U+FEFF; в коде — `\uFEFF`, не сам невидимый
символ) перед `JSON.parse`, как JSON-загрузчик lilconfig. Тест в
`test/core/config/load-config.test.ts` на `package.json` и `.mootantrc` (его
читает `noExt`) с BOM. Вывод по коду, анализ это не проверял: после среза
`package.json` проекта с BOM дойдёт до читателей, которые ошибку разбора
глотают, и вместо понятной ошибки получится тихо неверный результат —
`core/files/read-package-type.ts:16-21` (тип пакета `null`; её зовут загрузка
TS-конфига, preload тестовых процессов и проверка TS в node:test),
`adapters/shared/read-test-scripts.ts:206-222` (по скриптам ищутся команды
node:test, Jest и Mocha), `cli/html/read-project-name.ts:11-21`. Срезать и там
одной общей функцией — в том же PR с тестом на каждый вызов или отдельным PR.
`core/files/resolve-export.ts:29` читает манифесты установленных пакетов
(jiti, vitest, svelte, vue), не проекта.

## 3. Кэш jiti и R17 (R9, R17, п. 13)

**Анализ.** M3: `createJiti(import.meta.url)` пишет транспилированный конфиг в
общий `/tmp/jiti` (или `$TMPDIR/jiti`); подложенный туда файл с тем же
хвостом-хэшем исполнился вместо `mootant.config.ts` (low: нужна
многопользовательская машина). Повреждённая запись тоже ломает загрузку. M15
(R17): на Node 22.18+ jiti не используется, даже если установлен, и конфиг с
`enum` или импортом без расширения, работавший на 22.12, падает на 22.23.

**main.** С анализа загрузчик изменился. Уже в корне переписанной истории
(cd68c2d) на Node с type stripping `.ts` вне пакета с `"type": "module"` идёт в
jiti, когда он установлен (`core/config/load-typescript-config.ts:32-51`);
6f482cb («fix: load peer packages from the project») добавил поиск jiti сначала
от каталога конфига, затем рядом с mootant (`core/config/import-jiti.ts:20-22`).
Осталось:

- `createJiti(import.meta.url, { interopDefault: false })`
  (`load-typescript-config.ts:47-49`) — без `fsCache`, кэш по-прежнему общий;
- на Node с type stripping (22.18+) нативный `import()` без jiti получают
  `.ts` в пакете с `"type": "module"` (`:32-41`) и `.mts`/`.cts` в любом пакете
  (`:27-30`) — для них R17 не закрыт.

**Сделать.** (а) `fsCache: false` или кэш в
`<root>/node_modules/.cache/mootant/jiti` (рядом с кэшем вердиктов,
`core/cache/get-cache-path.ts:13-21`); анализ предлагает оба, выбор — по
стоимости повторной транспиляции (конфиг маленький, `fsCache: false` проще).
(б) R17 — после решения автора (варианты — в «Решения автора»). Тесты в
`test/core/config/load-typescript-config.test.ts` на передаваемые опции и
выбор пути.

## 4. Yarn PnP + node:test: проверить, что закрыто (R4, п. 9)

**Анализ.** M10: yarn 4.10.3, PnP, node:test — 0 killed, 0 survived, 12 «no
coverage», exit 0 и одно предупреждение `config-overridden` про
`.pnp.loader.mjs` (yarn кладёт его в `NODE_OPTIONS` как
`--experimental-loader`). Прогон выглядит успешным и бесполезен. Предложение:
если ни один тестовый процесс не увидел переключаемых модулей из-за известного
лоадера — ошибка, а не warning; в документации — «yarn PnP: для node:test
`nodeLinker: node-modules`». Настоящая поддержка PnP — L, не здесь.

**main.** По-видимому, закрыто после анализа коммитом 92a0bc3 («fix: run node
tests under yarn plug'n'play», 2026-12-02). При legacy-лоадере первым
`--require` идёт модуль, который грузит preload только в главном потоке
(`adapters/shared/place-test-preload.ts:36-46`,
`adapters/shared/write-main-thread-preload.ts`). Тест эквивалентности под
лоадером, который, как PnP, сам читает файлы проекта, ждёт вердиктов, равных
эталону, и одну диагностику `config-overridden`
(`test/adapters/node-test/index.test.ts:901-938`, фикстура
`test/fixtures/node-test/loader`). Процесс, закончившийся до установки хуков
mootant (нет start-записи), останавливает прогон ошибкой
(`adapters/node-test/run-dry.ts:98-105`,
`adapters/shared/describe-early-end.ts`). Документация того коммита (теперь на
сайте, `guide/compatibility`): с PnP node:test нужен Node 22.15+, на старых
версиях — ошибка, обход — `nodeLinker: node-modules`. Предупреждение
`config-overridden` осталось
(`adapters/node-test/start-node-test-session.ts:178-187`); Mocha под PnP
отказывает сразу, с тем же советом (`adapters/mocha/resolve-mocha.ts:27-37`).
В тестах репозитория PnP только имитируется лоадером фикстуры.

**Сделать.** Проверить на настоящем yarn 4 PnP: собрать и упаковать пакет с
main, поставить tarball в маленькую фикстуру node:test с `nodeLinker: pnp`
(yarn — через corepack, как в M10) и запустить `yarn mootant run src`, чтобы
`.pnp.loader.mjs` попал в `NODE_OPTIONS`.

- Node 22.15+: вердикты совпадают с прогоном той же фикстуры без PnP (npm или
  `nodeLinker: node-modules`) на той же версии Node. 6/5/1 из M1 сняты на
  0.1.0 — эталон снимать на main.
- Node ниже 22.15 (например, 20.19 или 22.12): ошибка и ненулевой код выхода,
  а не «no coverage» с кодом 0.

Совпало — п. 9 закрыт, кода и тестов не добавлять. Опционально (S): если в
корне или выше есть `.pnp.cjs`, дописать к ошибке в `run-dry.ts:98-105` совет
`nodeLinker: node-modules`, как в `resolve-mocha.ts:28-33`, с тестом. Не
совпало — описать расхождение и не вводить эвристику «ни один модуль не
загружен» (legacy-лоадеры ts-node и tsx модули переключают), пока не ясно,
почему не сработала остановка в `run-dry.ts:98-105`. Без сети (corepack,
реестр) проверку не выполнить — так и записать, п. 9 не закрывать.

## Решения автора

- **П. 1 — какой Node отсекать.** (1) Всё вне `engines`: закроет и 21.x, и
  22.0–22.11, которых M1 не проверял; диапазон совпадает с `engines` vite и
  oxc-parser (§7.1.2). (2) Только ниже 20.19 — это и есть R11 (M9 проверял
  18.20.8); остальное вне `engines` — без проверки или с предупреждением.
  Анализ строгость не выбирает.
- **П. 3 (б) — R17** (`.ts` в пакете с `"type": "module"`, `.mts` и `.cts` на
  Node 22.18+). (1) Предпочитать jiti, когда он находится (рекомендация
  анализа, §7.4.6 п. 13). Риск: находится и транзитивная копия, поднятая в
  `node_modules`, и копия рядом с mootant, так что ESM-конфиги, которые сейчас
  грузятся нативно, молча перейдут на jiti; нужны тесты на top-level `await`
  и `import.meta` в конфиге. (2) Оставить нативный путь и записать на сайте
  «на 22.18+ только erasable syntax и явные расширения в импортах»
  (альтернатива анализа, §7.4.2 п. 2); ошибку можно уточнить, но не советом
  «установите jiti» — R17 как раз про случаи, когда он установлен. (3) Не из
  анализа: сначала нативный `import()`, при ошибке type stripping или
  ненайденном относительном импорте — повтор через jiti, если он есть; коды
  ошибок проверить на 22.18+.

## В репозитории сайта

Отдельным PR в mootantjs/website, не в критерии готовности этой задачи.
`readme.md` не трогать: за версиями Node и ограничениями он отсылает на сайт
(`readme.md:85-86`).

- `guide/configuration`, абзац о TS-конфиге — по решению о R17; если кэш jiti
  переедет в `node_modules/.cache/mootant`, упомянуть его рядом с кэшем
  вердиктов.
- `guide/compatibility`: про yarn PnP + node:test там уже написано (92a0bc3);
  править, только если п. 4 покажет другое.

## Как проверить

- По подзадаче: свой тест (unit или фикстура) плюс воспроизведение M9, M5, M3
  или M10 из `analysis/data/compat-experiments.md` до и после. Для M9 нужен
  Node 18 (анализ брал его с nodejs.org). M3 на Node 22.18+ воспроизводится
  только с `.ts`-конфигом вне пакета с `"type": "module"` и установленным jiti:
  иначе jiti не участвует. M10 — см. п. 4.
- На фикстурах без BOM, PnP и старого Node вердикты и вывод не меняются.

## Риски и границы

- Bin: не ломать Node, который пропускает выбранный диапазон, и `bunx`. Под
  `bunx --bun` (рантайм Bun, R12) в `process.versions.node` — версия, которую
  называет Bun (у него есть `process.versions.bun`): не отказывать по ней без
  решения автора. Не добавлять зависимостей (semver) ради одной проверки.
- Bin: если `engines` читается из `package.json` пакета — перед публикацией его
  переписывает `clear-package-json` (`package.json:63`,
  `.github/workflows/release.yml:98-99`); убедиться, что поле остаётся.
- jiti: опция `fsCache` должна существовать во всём диапазоне peer
  (`jiti ^2.0.0`, `package.json:137`).
- Не входят: Node 20 в `engines` (п. 11), граница поиска конфига (п. 3, R3).

## Связанные промпты

- REL-01 (Windows) — независим.
- ARCH-06, PR 2 (бандл входов CLI): меняет раскладку `dist`, а для замера
  копирует `bin/mootant.js` — проверку из п. 1 согласовать с ним.
- PERF-05 (кэш компиляции V8) на main уже сделан
  (`adapters/shared/enable-compile-cache.ts`, вызов —
  `adapters/shared/preload/start-unit.ts:74`) — с п. 4 не пересекается.

## Критерий готовности

- Пп. 1–3: по тесту на каждый (п. 1 — проверка с подменённой версией; п. 2 —
  `package.json` и `.mootantrc` с BOM; п. 3 — опции jiti и, по решению автора
  о R17, выбор пути).
- П. 4: отчёт о проверке на yarn 4 PnP (версии yarn и Node, вердикты против
  прогона без PnP, коды выхода); код и тест — только для опционального совета
  `nodeLinker: node-modules`.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются, если задача не про них: любое неожиданное
  расхождение вердиктов с базой — блокер.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Не ломай публичный API (`exports` в `package.json`, типы в `types/`, формат
  конфига и отчётов) без явной необходимости; если без этого нельзя — опиши
  компромисс.
- Сообщения коммитов — Conventional Commits (commitlint).
