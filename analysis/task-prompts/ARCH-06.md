# ARCH-06: пакет — `.d.ts` только для публичных входов и бандл входов CLI

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> mootantjs/mootant. Источник: `analysis/01-architecture.md` §8.5, §3.1 (R6),
> §12 «План миграции» (шаги 15–16) и §14 (ветка `analysis/2026-11`), замер
> `analysis/architecture/data/startup-bench.txt`; id в анализе: ARCH-6.
> Польза (по замеру на 170ec52): пакет примерно на 40 % меньше;
> `mootant --help` быстрее примерно на 150 мс за вызов; для `list` и циклов
> агента (`run --mutant <id>`) это прогноз по тому же замеру. Риск для
> вердиктов: низкий для `.d.ts`, средний для бандла (идентичность модулей,
> раскладка `dist`, id сборки в ключе кэша). Трудоёмкость: S–M (шаг 1,
> декларации) + M (шаг 2, бандл). Тип: шаг 1 — реализация; шаг 2 — прототип
> с критерием «делать / не делать» (см. «Решения автора»). Код сверен с
> `main` на cd01085.

## Контекст

Сборка — `vite build` (`vite.config.ts`). Входов `lib.entry` двенадцать
(`vite.config.ts:183-196`): CLI, ядро, рантайм, четыре адаптера, runner
Vitest, preload node:test и mocha, reporter node:test (`:184`), общие хуки.
Вывод — `preserveModules: true` (`:203`): каждый исходный модуль — отдельный
файл `dist`. Плагин `buildHash` (`:140-175`, появился после анализа)
хэширует имена и код всех файлов сборки и пишет хэш на место заглушки
`BUILD_HASH` — это id сборки в ключах кэша (см. «Риски и границы»). Декларации —
`dts({ include: ['adapters', 'cli', 'core', 'types'], copyDtsFiles: true })`
(`:217-222`) с переписыванием относительных путей на `.js`
(`beforeWriteFile`, `:24-61`). Публичные входы — `exports` в `package.json`
(`:25-51`): `.`, `./jest`, `./mocha`, `./node-test`, `./runtime`, `./vitest`;
бинарь `bin/mootant.js` импортирует `dist/cli/index.js`. `vitest.config.ts`
строится из `vite.config.ts` (`mergeConfig`, `:3`, `:25`): если меняется
форма конфигурации сборки, поправить и его.

## Что нашёл анализ

Замер на 170ec52 (4 vCPU, общая машина, Node 22.23.4, `nice -n 19`, 15
чередующихся запусков; бандл — esbuild 0.25 `--bundle --splitting --minify
--packages=external` из того же `dist`):

- В пакете 1 434 файла, 1,75 МБ распакованного; из них 822 `.d.ts` (798 КБ),
  а четырём типовым входам того времени нужны 62 (77 КБ). Остальные 760 —
  декларации внутренностей, включая 54 файла браузерного клиента HTML-отчёта,
  код которого встроен строкой. Глубокие импорты закрыты `exports`, так что
  вреда нет — только вес и шум.
- `mootant --help`: медиана 241 мс (p25 201, p75 253) в `dist` против 93 мс
  (p25 78, p75 105) в бандле; распределения почти не пересекаются. На старте
  CLI грузится 469 модулей. Мерили только `--help`.
- preload node:test без юнита: 51 → 44 мс, ≈7 мс на тестовый процесс
  (1 000 мутантов ≈ 7 с суммарно по воркерам). Сам анализ считает эту
  разницу шумом и оценкой (§14). На полный прогон старт CLI не влияет.
- Риск бандла — копии модулей в разных бандлах. Рантайм к этому готов:
  `installMutantRuntime` переиспользует `globalThis.__mootant`
  (`core/runtime/install-mutant-runtime.ts:20-22`), `isHitLimitError`
  сравнивает `name`, а не `instanceof` (`core/runtime/is-hit-limit-error.ts:13`).
  Остальное, общее для воркера и главного процесса, надо проверить e2e на
  собранном пакете. На 170ec52 e2e Vitest шли по исходникам
  (`adapters/vitest/get-runner-path.ts:12-15` берёт `runner.ts`, если
  `runner.js` нет); работу адаптеров из бандла анализ не проверял (§14).

Файлы анализа лежат только в ветке `analysis/2026-11`. У неё нет общей истории
с `main`, поэтому не сливай и не перебазируй её, а читай файлы так:

```bash
git fetch origin analysis/2026-11
git show origin/analysis/2026-11:analysis/01-architecture.md
git archive origin/analysis/2026-11 analysis/architecture | tar -x -C <tmp>
```

## Состояние на main

Не сделано (`git grep "rollupTypes\|npm pack\|pnpm pack"` на cd01085 пуст):
`preserveModules: true` и `dts` с `include` всех четырёх папок и
`copyDtsFiles: true` на месте; `rollupTypes` нет; проверки состава пакета нет
ни в `scripts`, ни в `.github/workflows`.

Сдвинулось с анализа:

- Публичных входов шесть вместо четырёх (`./jest`, `./mocha`). Входов сборки
  двенадцать вместо девяти: добавились `adapters/jest/index.ts`,
  `adapters/mocha/index.ts` и preload mocha, а хуки переехали из
  `adapters/node-test/preload/hooks.ts` в `adapters/shared/preload/hooks.ts`.
  В `files` пакета появился `./skills` (`package.json:55-59`) — эталон
  состава пакета должен его учитывать.
- Плагин `inlineBundle` (`vite.config.ts:78-138`) к прежнему `?inline-script`
  клиента отчёта добавил `?inline-cjs`: файлы воркера Jest собираются в
  CommonJS (`adapters/jest/write-worker-files.ts:6-9`).
- e2e Vitest на собранном пакете уже есть:
  `test/adapters/vitest/index.package.test.ts:114-154` собирает пакет
  `vite build` во временный `node_modules/mootant`, запускает
  `bin/mootant.js run src --all --json` и сверяет вердикты; остальные e2e
  Vitest идут по исходникам.
- e2e node:test и mocha грузят preload, который собирает не `vite.config.ts`,
  а `test/helpers/build-preload.ts:21-54` — свой список входов и
  `preserveModules: true`. Путь к нему подставляет мок `getPreloadPath`
  (например, `test/adapters/node-test/index.test.ts:68-70`,
  `test/adapters/mocha/index.isolated.test.ts:63-65`); тот же helper
  используют ещё шесть тестов mocha и `test/cli/index.interrupt.test.ts`.
- Кэш компиляции V8 (PERF-05) на main уже включён — см. «Связанные промпты».
- Числа замера с 170ec52 на `main` не перемерялись.

## Что сделать

Два шага, независимых друг от друга: каждый — законченное изменение, и автор
может закоммитить их отдельно. Оба, вероятно, затронут `vite.config.ts`,
поэтому в итоге укажи, какие правки к какому шагу относятся, и предложи по
сообщению коммита на шаг (см. «Ограничения»).

1. **Декларации (шаг 1).** Выпускать `.d.ts` только для публичных входов
   (`core/index.ts`, `core/runtime/index.ts`, `adapters/*/index.ts`) и того,
   что из них достижимо. Способ — в «Решения автора»; условия каждого:
   - `rollupTypes` у `vite-plugin-dts`: нужен `@microsoft/api-extractor` в
     devDependencies (необязательный peer плагина, в проекте его нет:
     `pnpm-lock.yaml:6011-6019`) и проверка, что он принимает TypeScript 6.
     Свёртка, по-видимому, пойдёт по всем входам `lib.entry` — непубличные
     (cli, runner, preload, reporter, hooks) отсечь.
   - `tsc --emitDeclarationOnly` с этими файлами: tsc выпускает `.d.ts` для
     всего замыкания импортов, не копирует рукописные `.d.ts` (`types/**`,
     `adapters/*/types/**` — на них ссылаются публичные входы) и не
     дописывает `.js` к относительным путям. Нужны копирование достижимых
     рукописных `.d.ts`, отсев недостижимых и та же правка путей, что в
     `beforeWriteFile` (`vite.config.ts:24-61`).

   Проверка состава пакета: скрипт сравнивает `npm pack --dry-run --json` со
   списком-эталоном (или правилами: нет `.d.ts` вне достижимых из `exports`)
   и шаг в CI после `./.github/actions/build-package`.
2. **Бандл входов (шаг 2, если автор решит его делать).** Собирать в бандл
   входы, которые грузятся на старте CLI и в чужих процессах: `cli/index`,
   `adapters/vitest/runner`, preload node:test и mocha,
   `adapters/node-test/preload/reporter`, `adapters/shared/preload/hooks`.
   Остальные входы можно оставить с `preserveModules`. Сохранить пути
   раскладки и id сборки (см. «Риски и границы»). e2e: по образцу
   `test/adapters/vitest/index.package.test.ts` — тесты на собранном пакете
   для node:test, Jest и mocha, каждый по зеркальному пути входа адаптера
   (`adapters/<адаптер>/index.ts`):
   `test/adapters/node-test/index.package.test.ts`,
   `test/adapters/jest/index.package.test.ts` и
   `test/adapters/mocha/index.package.test.ts`, хотя бы по сценарию на
   адаптер. Пакет — одна сборка на прогон, а не на файл: сборку, которую
   сейчас делает тест Vitest, вынести в общий helper в `test/helpers/`.
   `test/helpers/build-preload.ts` перевести на конфигурацию пакета (общий
   список входов и режим бандла из `vite.config.ts`), иначе e2e node:test и
   mocha проверят старую раскладку. Если бандл — отдельная команда после
   `vite build`, её выполняет и общая сборка пакета в тестах.
3. **Замер до и после шага 2** скриптами анализа
   `analysis/architecture/scripts/{startup,preload}-bench.sh` (через
   `git show`, см. выше). `startup-bench.sh <P> 15` сравнивает
   `$P/bin/mootant.js` и `$P/bin/mootant-bundle.js`: main (без правок шага 2)
   собрать в `dist`, код шага 2 — в `dist-bundle`
   (`vite build --outDir dist-bundle`), `bin/mootant-bundle.js` — копия
   `bin/mootant.js` с импортом `../dist-bundle/cli/index.js`. В
   `preload-bench.sh` путь `$P/dist-bundle/preload/preload.js` поправить под
   раскладку шага 2. Временные файлы (`bin/mootant-bundle.js`, `dist-bundle`,
   скрипты замера) после замера удали: в изменения шага они не входят.

Решения автора:

- Делать ли шаг 2. Анализ помечает бандлинг как опциональный (§12, шаг 16) и
  проверял только старт `--help`. Критерий: делать, если замер на main
  (п. 3) показывает выигрыш `--help` того же порядка, что в анализе, а e2e
  на собранном пакете для четырёх адаптеров и проверка пути хуков (см.
  «Риски и границы») проходят; иначе остановиться на шаге 1: правки
  прототипа откатить, замер и причину описать в итоге.
- Способ деклараций в шаге 1 (условия — в п. 1): `rollupTypes` (новая
  devDependency) или `tsc --emitDeclarationOnly` (без неё, но копирование,
  отсев и правка путей — свои). Анализ называет оба и не выбирает (§8.5);
  `analysis/07-compat-and-release.md` §7.3 оценивает свёртку в M.

## Как проверить

- `npm pack --dry-run`: `.d.ts` на порядок меньше; маленький
  проект-потребитель (`moduleResolution: NodeNext`) видит в `tsc` все типы
  шести `exports`. `pnpm test:types` видит `dist` только после сборки: в CI
  job Types сначала собирает пакет (`.github/workflows/test.yml:163-167`),
  локально — сначала `pnpm build`.
- e2e на собранном пакете для Vitest, node:test, Jest и mocha проходят;
  вердикты на фикстурах совпадают с прогоном по исходникам.
- `grep -r __MOOTANT_BUILD_HASH__ dist` пуст; правка любого входа (CLI,
  runner, preload, hooks) меняет хэш сборки.
- Замер до и после шага 2 на одной машине, не меньше 15 чередующихся запусков
  каждого варианта: медиана `mootant --help` после шага 2 ниже, чем до; числа
  анализа (241 → 93 мс на 170ec52) — ориентир, а не порог. Для preload —
  медиана и p75 не хуже, чем до; выигрыша не требовать.

## Риски и границы

- Раскладка `dist`. Соседние файлы пакета ищутся от своего модуля:
  `adapters/vitest/get-runner-path.ts:12-15` (`runner.js`),
  `adapters/{node-test,mocha}/get-preload-path.ts:13-20`
  (`preload/preload.js`),
  `adapters/node-test/start-node-test-session.ts:190-193` (`reporter.js`
  рядом с preload), `adapters/shared/preload/start-unit.ts:86-92`
  (`hooks.js` рядом со `start-unit`, через `import.meta.url`); на пути `dist`
  опирается и `SELF_RUNTIME_PATTERN` (`core/run/select-run-files.ts:27-28`).
  Бандл не должен их ломать: адаптеры, которые CLI грузит динамическим
  `import` (`cli/get-built-in-adapters.ts:30-60`), остаются отдельными
  входами, а не чанками CLI; `hooks.js` и `reporter.js` лежат рядом с
  файлом, куда попал код `start-unit` и preload; либо пути делаются явными.
- `hooks.js` нужен только `register()` на Node без `module.registerHooks`
  (20.19+, 22.12–22.14, 23.0–23.4 из `engines`;
  `adapters/shared/preload/install-module-hooks.ts:65-66`, `:100-101`), а CI
  идёт на Node 26 и 24.11.0 (`.github/actions/install-tools/action.yml:14`,
  `.github/workflows/test.yml:210`), так что e2e в CI такую поломку не
  увидят. Нужен тест, что URL хуков из собранного preload указывает на
  существующий файл, или прогон e2e на Node 22.12–22.14 (Vitest 5 там
  работает; отдельный job CI — на усмотрение автора). URL строит
  `adapters/shared/preload/start-unit.ts`, поэтому тест — по его зеркальному
  пути с инфиксом `.package`, как у тестов собранного пакета:
  `test/adapters/shared/preload/start-unit.package.test.ts`.
- Id сборки в ключе кэша. В ключи кэша вердиктов и снимка dry run входят
  версия пакета и `getBuildId()` (`core/cache/get-environment-key.ts:81-82`,
  `core/cache/get-dry-snapshot-key.ts:60-61`), в сборке это `BUILD_HASH`.
  (1) Каждый выход с кодом `core/cache/build-hash` должен пройти через
  `buildHash`, иначе `getBuildId()` (`core/cache/get-build-id.ts:20-26`)
  вернёт `__MOOTANT_BUILD_HASH__` для любой сборки этой версии и кэш отдаст
  вердикты другого кода. (2) При нескольких сборках хэш должен покрывать код
  всех процессов (CLI, runner, preload, hooks), иначе правка runner или
  preload не сменит ключ. (3) Отдельная сборка с тем же набором плагинов, в
  чей код `build-hash` не попал, упадёт (`vite.config.ts:166-168`). Разовый
  промах кэша после обновления пакета — обычное дело (версия в ключе); в
  `changelog.md` его не отмечать: файл собирает changelogen при релизе, а
  коммиты `build:` туда не попадают (`changelog.config.ts:17`).
- Идентичность модулей: всё, что сравнивается по ссылке между бандлами
  (классы, символы, `instanceof`, модульные синглтоны), — проверить и
  перевести на сравнение по имени или `globalThis`, как в рантайме.
- `rollupTypes` может сломать `declare module` и типы с `import()`; проверка
  — `test:types` и проект-потребитель.

## Связанные промпты

- PERF-05 (`analysis/perf-prompts/PERF-05.md`, кэш компиляции V8) на main
  уже сделан (`adapters/shared/enable-compile-cache.ts`, вызовы —
  `adapters/shared/preload/start-unit.ts:74`, `adapters/vitest/runner.ts:524`),
  так что замер «до» его включает. Кэш включается в `startUnit`, после
  загрузки модулей самого preload: выигрыш бандла preload он не съедает и на
  `preload-bench.sh` (без юнита) не влияет.
- ARCH-00 — e2e на собранном пакете удобно гонять тем же набором.
- REL-02 меняет `bin/mootant.js` (проверка версии Node до импорта CLI) —
  согласовать с шагом 2 и с `bin/mootant-bundle.js` для замера.

## Критерий готовности

- Шаг 1: в пакете только `.d.ts`, достижимые из `exports`; проверка состава
  пакета в CI; проект-потребитель видит типы шести `exports`.
- Шаг 2, если он делается: входы CLI, runner, preload, reporter и hooks
  собраны бандлом; e2e на собранном пакете для всех четырёх адаптеров
  (`test/adapters/<адаптер>/index.package.test.ts`) и проверка пути хуков
  для Node без `registerHooks`; в `dist` нет `__MOOTANT_BUILD_HASH__`; замер
  до и после — в итоге.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются: любое расхождение вердиктов между `dist` и
  исходниками — блокер.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Ломающие изменения публичного API (`exports` в `package.json`, типы шести
  входов, формат конфига и отчётов) допустимы: проект в активной разработке.
  Если они есть, перечисли их в итоге и пометь сообщение коммита `!`.
- Тесты лежат по зеркальному пути: структура `test/` повторяет корневую, тест
  для `path/to/file.ts` — `test/path/to/file.test.ts`. Фикстуры — в
  `test/fixtures/`.
- Не создавай коммиты, ветки и pull request. В конце предложи сообщение
  коммита в формате Conventional Commits (commitlint), с `!` для ломающих
  изменений; если шаги независимы — по сообщению на шаг, например
  `build: emit declarations only for public entries` (шаг 1) и
  `build: bundle cli, runner and preload entries` (шаг 2).
