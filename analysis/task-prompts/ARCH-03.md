# ARCH-03: политика подтверждения таймаута в одном модуле

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> azat-io/mootant. Источник: `analysis/01-architecture.md` §9.2 (трасса «б1»),
> §3 (R3), §12 (шаг 6) (ветка `analysis/2026-11`); id в анализе: ARCH-3.
> Польза: правка политики таймаутов (множитель подтверждения, какие причины
> подтверждать, число попыток batch) — один модуль и один тест вместо шести;
> нельзя поменять масштаб в одном пути и забыть про другой. Риск для вердиктов:
> низкий (рефакторинг без изменения поведения). Трудоёмкость: M. Тип:
> реализация. Код сверен с `main` на 3c8aeb7.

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
- `scale > 1` → половина воркеров и `2 · k + 1` попыток — в двух
  (`plan-batch`, `get-batch-unit-cost`);
- какие причины требуют подтверждения — в двух (`get-unit-evidence` для
  isolated, `apply-batch-result` для batch).

Предложение анализа (M): `core/run/timeout-policy.ts` с `CONFIRM_SCALE = 2`,
`needsConfirmation(cause, confirming)`, `getBatchTries(mutants)` и, по желанию,
`getTryLimits` (перенос). Кода не меньше (−10…−20 строк), но вместо 10 модулей
для понимания — около 4. Классификацию `hit-limit`/`time-limit`/`hang`
(`classify-try.ts`, `read-isolated-unit.ts`) и обнаружение таймаута в
адаптерах (трасса «б2») **не трогать** — там переходы сущностные. Это вывод
по коду, не замер.

## Состояние на main

Не сделано: `core/run/timeout-policy.ts` нет, `CONFIRM_SCALE`,
`needsConfirmation`, `getBatchTries` в `core/` не встречаются. Копии на
3c8aeb7:

- `core/run/plan-isolated.ts:28` — `request.confirming ? 2 : 1`;
- `core/run/run-batch-phases.ts:77`, `:79` — `planBatch(state, tries, 2)`,
  `describeBatch(state, plan, 2)`; `:161`, `:164` — то же с `1`;
- `core/run/plan-batch.ts:73`, `:97` — `scale > 1`; `:117` —
  `test.timeout * (2 * test.mutants.length + 1)`;
- `core/run/get-batch-unit-cost.ts:24` — `scale > 1`; `:36` —
  `2 * test.mutants.length + 1`;
- `core/run/get-test-file-limits.ts:13`, `core/run/get-try-limits.ts:13` —
  «1, or 2 to confirm a timeout» в JSDoc;
- причины: `core/run/get-unit-evidence.ts:33-57` (isolated),
  `core/run/apply-batch-result.ts:171-186` (batch).

Политика с анализа усложнилась, и модуль должен это вместить:

- `hit-limit` теперь подтверждается в isolated с **поднятым** лимитом:
  `request.raised` (`plan-isolated.ts:30-32`, `get-unit-evidence.ts:54`,
  `apply-isolated-result.ts:119`); в batch `hit-limit` уводится в isolated
  (`apply-batch-result.ts:172-173`);
- `crash` подтверждается повтором (`get-unit-evidence.ts:41-43`) — шаг 6 плана
  адаптеров сделан;
- повтор kill и неубедительных юнитов (`request.kills`, `inconclusive`)
  живёт там же, в `getUnitEvidence`.

## Что сделать

1. Создать `core/run/timeout-policy.ts` (или несколько файлов в
   `core/run/timeout-policy/`, если так требует «одна функция — один файл»):
   масштаб подтверждения, число попыток batch, число воркеров для
   подтверждающего batch, правило «какие причины таймаута требуют
   подтверждения» для обоих путей, прибавка лимита при `raised`.
2. Заменить литералы и копии правил в шести файлах вызовами модуля.
   `getUnitEvidence` оставить владельцем решения о kill, crash и `Error`,
   а за таймауты спрашивать модуль.
3. Перенос `get-try-limits.ts` в модуль — по желанию, отдельным коммитом.
4. Не менять ожидания существующих тестов. Новые unit-тесты — на сам модуль
   (таблица: причина × подтверждающий × поднятый лимит).

## Как проверить

- Без изменения ожиданий: `test/core/run/{plan-isolated,plan-batch,
  run-batch-phases,get-batch-unit-cost,get-unit-evidence,apply-batch-result,
  classify-try}.test.ts`, `test/core/run-mutants.test.ts`, e2e с таймаутами в
  `test/adapters/{vitest,node-test,jest}/index.test.ts` и
  `test/adapters/mocha/index.isolated.test.ts`.
- `git grep -nE "confirming \? 2|2 \* test\.mutants|scale > 1" -- core/run` —
  совпадения только в новом модуле.
- Если готов ARCH-00 — его сценарии таймаутов зелёные.

## Риски и границы

- Риск — тонкие отличия путей: batch при `confirming` ставит `Timeout` сразу,
  isolated различает `raised` и `confirming`. Не «унифицируй» их: модуль
  должен описать оба правила явно, поведение — побайтно прежнее.
- Адаптерам по-прежнему передаются только абсолютные бюджеты; не протаскивай
  политику в `types/adapter`.
- Обнаружение таймаута в адаптерах (`is-timeout-message.ts`,
  `get-unit-deadline.ts` и т. п.) — вне задачи.

## Связанные промпты

- ARCH-00 — страховочная сеть, лучше сделать до этой задачи.
- PERF-08 (`analysis/perf-prompts/PERF-08.md`, калибровка и кэш таймаутов)
  и PERF-02 (кэш `hit-limit`) правят ту же политику: кто идёт вторым,
  встраивается в модуль.

## Критерий готовности

- Модуль политики с собственными табличными тестами; литералов масштаба и
  `2 · k + 1` вне него в `core/run` нет.
- Существующие тесты проходят без изменения ожиданий.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются: любое расхождение вердиктов с базой — блокер.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Не ломай публичный API (`exports` в `package.json`, типы в `types/`, формат
  конфига `run.timeout` и отчётов).
- Сообщения коммитов — Conventional Commits (commitlint), например
  `refactor: keep timeout policy in one module`.
