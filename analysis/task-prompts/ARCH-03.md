# ARCH-03: политика подтверждения таймаута в одном модуле

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> mootantjs/mootant. Источник: `analysis/01-architecture.md` §9.2 (трасса
> «б1»), §3.1 (R3), §12 «План миграции» (шаг 6) (ветка `analysis/2026-11`);
> id в анализе: ARCH-3. Польза: правка политики таймаутов (множитель
> подтверждения, какие причины подтверждать, число попыток batch) — в одном
> месте (`core/run/timeout-policy.ts` или папка `core/run/timeout-policy/`),
> а не в шести файлах; нельзя поменять масштаб в одном пути и забыть про
> другой. Риск для вердиктов: низкий (рефакторинг без изменения поведения).
> Трудоёмкость: M. Тип: реализация (форма модуля — в «Решениях автора»). Код
> сверен с `main` на cd01085.

## Контекст

Мутант с таймаутом не получает `Timeout` сразу: ядро подтверждает его повтором
с удвоенным лимитом. Лимит попытки — `scale × (ceil(factor × d) + constant)`
(`core/run/get-try-limits.ts:6`, `:16-28`), `scale` — 1 или 2. Batch-путь
гоняет файл с попытками «контроль до и после каждого мутанта», отсюда
`2 · k + 1` попыток на тест с `k` мутантами. Адаптеры политики не знают: они
получают абсолютные бюджеты в миллисекундах (`types/adapter/try-limits.d.ts`),
и эту границу стоит сохранить.

## Что нашёл анализ

Трасса §9.2 (на 170ec52): одно решение записано в шести файлах `core/run`,
переходы между ними случайные, а не сущностные:

- масштаб подтверждения — литерал `2`/`1` в трёх местах (`plan-isolated`,
  `run-batch-phases` при вызове `planBatch` и `describeBatch`);
- `scale > 1` и `2 · k + 1` — в двух файлах: в `plan-batch` это половина
  воркеров и бюджет юнита, в `get-batch-unit-cost` — «подтверждающий юнит
  стоит весь свой бюджет» и оценка стоимости;
- какие причины требуют подтверждения — в двух (`get-unit-evidence` для
  isolated, `apply-batch-result` для batch).

Предложение анализа (M): `core/run/timeout-policy.ts` с `CONFIRM_SCALE = 2`,
`needsConfirmation(cause, confirming)`, `getBatchTries(mutants)` и, по желанию,
`getTryLimits` (перенос). Кода почти столько же (−10…−20 строк), но вместо 10
модулей для понимания — около 4. Классификацию `hit-limit`/`time-limit`/`hang`
(`classify-try.ts`, `read-isolated-unit.ts`) и обнаружение таймаута в
адаптерах (трасса «б2») **не трогать** — там переходы сущностные. Это вывод
по коду, не замер.

Файлы анализа лежат только в ветке `analysis/2026-11`. У неё нет общей истории
с `main`, поэтому не сливай и не перебазируй её, а читай файлы так:

```bash
git fetch origin analysis/2026-11
git show origin/analysis/2026-11:analysis/01-architecture.md
git archive origin/analysis/2026-11 analysis/perf-prompts | tar -x -C <tmp>
```

## Состояние на main

Не сделано: на cd01085
`git grep -nE "CONFIRM_SCALE|needsConfirmation|getBatchTries|timeout-policy"`
пуст. Копии на cd01085:

- `core/run/plan-isolated.ts:28` — `request.confirming ? 2 : 1`;
- `core/run/run-batch-phases.ts:77`, `:79` — `planBatch(state, tries, 2)`,
  `describeBatch(state, plan, 2)`; `:161`, `:164` — то же с `1`;
- `core/run/plan-batch.ts:73` — половина воркеров при `scale > 1`; `:97` —
  `scale > 1` для лимита файла; `:117` —
  `test.timeout * (2 * test.mutants.length + 1)`;
- `core/run/get-batch-unit-cost.ts:24-26` — при `scale > 1` юнит стоит весь
  бюджет; `:36` — `2 * test.mutants.length + 1`; то же правило стоимости в
  isolated — `core/run/run-isolated-rounds.ts:126-128`;
- причины: `core/run/get-unit-evidence.ts:53-57` (isolated; остальное в
  функции — kill, crash, `Error`), `core/run/apply-batch-result.ts:171-186`
  (batch);
- JSDoc «1, or 2 …»: `get-try-limits.ts:13`, `get-test-file-limits.ts:13`,
  `get-batch-unit-cost.ts:16`, `plan-batch.ts:41`, `:86`,
  `run-batch-phases.ts:183`; прозой («twice», «doubled», «half the
  workers»): `plan-batch.ts:33-37`, `run-batch-phases.ts:36-37`,
  `plan-isolated.ts:9-12`, `apply-batch-result.ts:52-53`,
  `apply-isolated-result.ts:22-23`, `get-unit-evidence.ts:18-21`,
  `run-isolated-rounds.ts:29-30`. После смены множителя они станут ложными.

Политика с анализа усложнилась, и модуль должен это вместить:

- `hit-limit` теперь подтверждается в isolated с **поднятым** лимитом:
  `request.raised` (`plan-isolated.ts:30-32`, `get-unit-evidence.ts:54`,
  `apply-isolated-result.ts:119`); в batch `hit-limit` уводится в isolated
  (`apply-batch-result.ts:173-174`);
- подтверждающий batch даёт каждому тесту удвоенный лимит времени всего
  файла (`plan-batch.ts:97-101`); на 170ec52 у теста был собственный
  удвоенный лимит. Лимиты файла считает новый
  `core/run/get-test-file-limits.ts`, общий для `plan-isolated.ts:25-29` и
  `plan-batch.ts:97`;
- `crash` подтверждается повтором (`get-unit-evidence.ts:41-43`) — шаг 6
  плана миграции адаптеров (§10 подраздела адаптеров) сделан;
- повтор kill и неубедительных юнитов (`request.kills`, `inconclusive`)
  живёт там же, в `getUnitEvidence`;
- кэш подтверждённых `hit-limit`-таймаутов (PERF-02, часть Б PERF-08)
  сделан: из таймаутов `core/cache/create-run-cache.ts:353-359` хранит
  только isolated `hit-limit` и только вне fast-режима
  (`timeouts: !input.fast`, `core/cache/prepare-run-cache.ts:336`), а
  улики, ждущие подтверждения, в `recordUnit` не попадают
  (`apply-isolated-result.ts:92-98`). Это ещё одна запись политики, за
  пределами `core/run`.

## Что сделать

1. Создать модуль политики (форма — в «Решениях автора»): масштаб
   подтверждения, число попыток batch, число воркеров и лимит теста (лимит
   всего файла) в подтверждающем batch, стоимость подтверждающего юнита для
   прогресса (batch и isolated), правило «какие причины таймаута требуют
   подтверждения» для обоих путей, прибавка лимита при `raised`.
2. Заменить литералы и копии правил из «Состояния на main» вызовами модуля.
   `getUnitEvidence` оставить владельцем решения о kill, crash и `Error`, а
   за таймауты спрашивать модуль. В JSDoc из того же списка ссылаться на
   модуль, а не повторять числа.
3. Правило кэша (`create-run-cache.ts:353-359`) оставить в кэше, но не
   повторять в нём политику: либо брать признак окончательного таймаута из
   модуля, либо сослаться на модуль в JSDoc.
4. Перенос `get-try-limits.ts` в модуль — по желанию, отдельным шагом после
   1–3: автор может закоммитить его отдельно, поэтому предложи для него своё
   сообщение коммита. Тест `test/core/run/get-try-limits.test.ts` переезжает
   за исходником по зеркальному пути: в
   `test/core/run/timeout-policy/get-try-limits.test.ts` для папки или в
   `test/core/run/timeout-policy.test.ts` для одного файла; ожидания —
   прежние.
5. Не менять ожидания существующих тестов. Новые unit-тесты — на сам модуль
   (таблица: причина × подтверждающий × поднятый лимит).

Решения автора:

- Форма модуля. `contributing.md:251` требует «One exported function per
  file, named after the file», а модуль из анализа (константа и 3–4 функции
  в одном файле) это правило нарушает. Варианты: (а) папка
  `core/run/timeout-policy/` — по файлу и тесту на функцию, тесты в
  `test/core/run/timeout-policy/<файл>.test.ts`; (б) один
  `core/run/timeout-policy.ts` с тестом `test/core/run/timeout-policy.test.ts`,
  как в анализе (§9.2), — исключение из правила; такую группировку анализ
  описывает правилом «модуль = концепт» (§6.3, ARCH-7), но в проекте оно не
  принято. Без ответа автора действует правило проекта, то есть (а).

## Как проверить

Существующие тесты — без изменения ожиданий (вызовы со `scale` в тестах можно
менять, ожидания — нет):

```bash
pnpm vitest run test/core/run/{plan-isolated,plan-batch,run-batch-phases,get-batch-unit-cost,get-unit-evidence,apply-batch-result,apply-isolated-result,run-isolated-rounds,get-test-file-limits,get-try-limits,classify-try}.test.ts test/core/run-mutants.test.ts
```

Кэш таймаутов проверяют `test/core/run-mutants.test.ts:1986`, `:2198`,
`:2340`. e2e с таймаутами: `test/adapters/vitest/index.test.ts`,
`test/adapters/node-test/index.test.ts`,
`test/adapters/jest/index.equivalence.test.ts`,
`test/adapters/mocha/index.isolated.test.ts`. Если готов ARCH-00 — его
сценарии таймаутов зелёные.

Литералы политики вне модуля ищет такой `git grep`; совпадения должны остаться
только в новом модуле (на cd01085 — 11 строк в четырёх файлах):

```bash
git grep -nE "confirming \? 2|2 \* (test\.)?mutants|scale > 1|workers / 2|hitLimit\.factor \* limits\.hitLimit\.floor|(planBatch|describeBatch|getBatchUnitCost|getTestFileLimits|getTryLimits)\([^)]*, *[12]\)" -- core/run
```

## Риски и границы

- Риск — тонкие отличия путей: batch при `confirming` сразу ставит `Timeout`
  для `time-limit` и `hang`, а `hit-limit` и тогда уводит в isolated
  (`apply-batch-result.ts:173-174`); isolated различает `raised` и
  `confirming`. Не «унифицируй» их: модуль должен описать оба правила явно,
  поведение — побайтно прежнее.
- Адаптерам по-прежнему передаются только абсолютные бюджеты; не протаскивай
  политику в `types/adapter`. Эту границу держит не совместимость API, а то,
  что политика одна для всех раннеров и новый адаптер её не реализует (§9.2),
  поэтому допустимость ломающих изменений её не снимает.
- Обнаружение таймаута в адаптерах (`is-timeout-message.ts`,
  `get-unit-deadline.ts` и т. п.) — вне задачи.

## Связанные промпты

- ARCH-00 — страховочная сеть, лучше сделать до этой задачи.
- PERF-02 и PERF-08 (`analysis/perf-prompts/`): кэш подтверждённых
  `hit-limit`-таймаутов и снимок dry run на main уже есть (см. «Состояние на
  main»), так что ARCH-03 идёт после них и учитывает правило кэша («Что
  сделать», п. 3). Часть А PERF-08, калибровка бюджета `time-limit`, меняет
  значения `run.timeout` по умолчанию (на main прежние, 3 и 250:
  `core/config/resolve-run-settings.ts:35-38`), а не политику подтверждения.

## Критерий готовности

- Политика в `core/run/timeout-policy*` (файл или папка — см. «Решения
  автора») с табличными тестами в `test/core/run/timeout-policy*`; литералов
  масштаба, `2 · k + 1`, «половины воркеров» и прибавки при `raised` вне неё
  в `core/run` нет (проверка `git grep` из «Как проверить»).
- Существующие тесты проходят без изменения ожиданий.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются: любое расхождение вердиктов с базой — блокер.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Ломающие изменения публичного API (`exports` в `package.json`, типы в
  `types/`, формат конфига `run.timeout` и отчётов) допустимы: проект в
  активной разработке. Если они есть, перечисли их в итоге и пометь сообщение
  коммита `!`.
- Тесты лежат по зеркальному пути: структура `test/` повторяет корневую, тест
  для `path/to/file.ts` — `test/path/to/file.test.ts`. Фикстуры — в
  `test/fixtures/`.
- Не создавай коммиты, ветки и pull request. В конце предложи сообщение
  коммита в формате Conventional Commits (commitlint), с `!` для ломающих
  изменений; если шаги независимы — по сообщению на шаг. Например,
  `refactor: keep timeout policy in one module` (шаги 1–3 и 5) и, если сделан
  шаг 4, `refactor: move try limits into timeout policy`.
