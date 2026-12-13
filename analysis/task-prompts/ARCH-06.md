# ARCH-06: пакет — `.d.ts` только для публичных входов и бандл входов CLI

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> azat-io/mootant. Источник: `analysis/01-architecture.md` §8.5 и §3 (R6)
> (ветка `analysis/2026-11`), замер
> `analysis/architecture/data/startup-bench.txt`; id в анализе: ARCH-6.
> Польза: пакет примерно на 40 % меньше; `mootant --help`, `list` и циклы агента
> (`run --mutant <id>`) быстрее примерно на 150 мс за вызов. Риск для
> вердиктов: низкий для `.d.ts`, средний для бандла (идентичность модулей
> между процессами). Трудоёмкость: S–M. Тип: реализация, два независимых PR.
> Код сверен с `main` на 3c8aeb7.

## Контекст

Сборка — `vite build` (`vite.config.ts`). Входы `lib.entry` —
`vite.config.ts:183-196`: CLI, ядро, рантайм, четыре адаптера, runner Vitest,
preload node:test и mocha, общие хуки. Вывод — `preserveModules: true`
(`:203`): каждый исходный модуль — отдельный файл `dist`. Декларации —
`dts({ include: ['adapters', 'cli', 'core', 'types'], copyDtsFiles: true })`
(`:217-222`) с переписыванием относительных путей на `.js`
(`beforeWriteFile`, `:24-60`). Публичные входы — `exports` в `package.json`
(`:25-50`): `.`, `./jest`, `./mocha`, `./node-test`, `./runtime`, `./vitest`;
бинарь `bin/mootant.js` импортирует `dist/cli/index.js`.

## Что нашёл анализ

Замер на 170ec52 (4 vCPU, общая машина, Node 22.23.4, `nice -n 19`, 15
чередующихся запусков; бандл — esbuild 0.25 `--bundle --splitting --minify
--packages=external` из того же `dist`):

- В пакете 1 434 файла, 1,75 МБ распакованного; из них 822 `.d.ts` (798 КБ),
  а публичным входам нужны 62 (77 КБ). Остальные 760 — декларации
  внутренностей, включая 54 файла браузерного клиента HTML-отчёта, код
  которого встроен строкой. Глубокие импорты закрыты `exports`, так что вреда
  нет — только вес и шум.
- `mootant --help`: медиана 241 мс (p25 201, p75 253) в `dist` против 93 мс
  (p25 78, p75 105) в бандле; распределения почти не пересекаются. На старте
  CLI грузится 469 модулей.
- preload node:test без юнита: 51 → 44 мс, ≈7 мс на тестовый процесс
  (1 000 мутантов ≈ 7 с суммарно по воркерам). На полный прогон старт CLI не
  влияет.
- Риск бандла — копии модулей в разных бандлах. Рантайм к этому готов:
  `installMutantRuntime` переиспользует `globalThis.__mootant`
  (`core/runtime/install-mutant-runtime.ts:20-22`), `isHitLimitError`
  сравнивает `name`, а не `instanceof` (`core/runtime/is-hit-limit-error.ts:13`).
  Остальное, общее для воркера и главного процесса, надо проверить e2e на
  собранном пакете: сейчас e2e идут по исходникам —
  `adapters/vitest/get-runner-path.ts:12-15` берёт `runner.ts`, если
  `runner.js` нет.

## Состояние на main

Не сделано: `preserveModules: true` и `dts` с `include` всех четырёх папок и
`copyDtsFiles: true` на месте; `rollupTypes` нет; проверки состава пакета
(`npm pack --dry-run`) нет ни в `scripts`, ни в `.github/workflows`.

Сдвинулось с анализа: публичных входов теперь шесть (добавились `./jest` и
`./mocha`), входов сборки — двенадцать (preload mocha,
`adapters/shared/preload/hooks.ts`). Прецедент бандлинга уже есть: плагин
`inlineBundle` (`vite.config.ts:78-138`) собирает воркер Jest в CommonJS через
`?inline-cjs` (`adapters/jest/write-worker-files.ts:6-7`) и клиент отчёта через
`?inline-script`. Числа замера с 170ec52 на `main` не перемерялись.

## Что сделать

Два PR, независимых друг от друга.

1. **Декларации.** Генерировать `.d.ts` только из публичных входов
   (`core/index.ts`, `core/runtime/index.ts`, `adapters/*/index.ts`):
   `rollupTypes` у `vite-plugin-dts` или отдельный
   `tsc --emitDeclarationOnly` с этими файлами. Добавить проверку состава
   пакета: скрипт сравнивает `npm pack --dry-run --json` со списком-эталоном
   (или правилами: нет `.d.ts` вне достижимых из `exports`), и шаг в CI.
2. **Бандл входов.** Собирать в бандл входы, которые грузятся на старте CLI и
   в чужих процессах: `cli/index`, `adapters/vitest/runner`, preload
   node:test и mocha, `adapters/shared/preload/hooks`. Остальные входы можно
   оставить с `preserveModules`. Добавить e2e адаптеров на собранном пакете
   (`dist`), а не на исходниках, хотя бы по одному сценарию на адаптер.
3. Перемерить `startup-bench.sh` (`analysis/architecture/scripts/`) до и
   после второго PR.

## Как проверить

- `npm pack --dry-run`: число `.d.ts` на порядок меньше, `tsc` на примере
  потребителя видит все типы шести `exports` (`test:types`, плюс маленький
  проект-потребитель).
- e2e на `dist` для Vitest, node:test, Jest и mocha проходят; вердикты на
  фикстурах совпадают с прогоном по исходникам.
- `mootant --help` и preload — медиана не хуже замера анализа, ≥15
  чередующихся запусков.

## Риски и границы

- Идентичность модулей: всё, что сравнивается по ссылке между бандлами
  (классы, символы, `instanceof`, модульные синглтоны), — проверить и
  перевести на сравнение по имени или `globalThis`, как в рантайме.
- `rollupTypes` может сломать `declare module` и типы с `import()`; проверка
  — `test:types` и проект-потребитель.
- Ключ кэша вердиктов может включать хэш файлов рантайма; после смены
  раскладки `dist` кэш пользователей один раз промахнётся — это допустимо,
  но отметь в changelog.

## Связанные промпты

- PERF-05 (`analysis/perf-prompts/PERF-05.md`, кэш компиляции V8) — тоже
  про старт процессов; эффекты складываются, мерить отдельно.
- ARCH-00 — e2e на собранном пакете удобно гонять тем же набором.

## Критерий готовности

- В пакете только `.d.ts`, достижимые из `exports`; проверка состава пакета
  в CI.
- Входы CLI и preload собраны бандлом; e2e на `dist` для всех адаптеров.
- Замер до/после в описании PR.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются: любое расхождение вердиктов между `dist` и
  исходниками — блокер.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Не ломай публичный API (`exports` в `package.json`, типы шести входов,
  формат конфига и отчётов).
- Сообщения коммитов — Conventional Commits (commitlint), например
  `build: emit declarations only for public entries`.
