# FEAT-02: `--format github` (аннотации и сводка) и SARIF

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> azat-io/mootant. Источник: `analysis/03-competitors.md` §6.2,
> `analysis/06-ux-and-agents.md` §6.2 («Аннотации, сводка, комментарий») и
> §6.7 (R6) (ветка `analysis/2026-11`). Польза: выжившие мутанты видны в PR
> рядом с кодом, без конвертера в workflow пользователя. Риск для вердиктов:
> нет. Трудоёмкость: M (S–M по §6.2). Тип: реализация; основа — прототип
> `analysis/ux/mootant-github.mjs`. Код сверен с `main` на 3c8aeb7.

## Контекст

`--since` и `--threshold` уже дают сценарий для PR, но результат остаётся в
логе CI. Вывод отчёта сейчас — два формата: `ReportFormat = 'json' | 'text'`
(`cli/report/format-report.ts:10`), таблица форматтеров —
`cli/report/format-run-report.ts:11-18`, выбор — по флагу `--json`
(`cli/run-mutation.ts:86-94`, флаг — `cli/parse-arguments.ts:30`, `:86`).
Флага `--format` нет. Слим-модель отчёта — `cli/report/slim-run-report.ts:27`.
Переменные GitHub Actions на main встречаются только в списке переменных,
которые не попадают в ключ кэша (`core/cache/ci-run-variables.ts:10-23`).

## Что нашёл анализ

- В `cli/`, `core/`, `adapters/`, `types/` нет `::warning`, `::error`,
  `sarif`, `GITHUB_STEP_SUMMARY`, `reviewdog`, `junit` (§6.2 обоих файлов).
- Прототип `analysis/ux/mootant-github.mjs` (130 строк) делает из `--json`:
  - аннотации `::warning file=…,line=…,col=…,endLine=…,title=…::<дифф,
    Extend, Covering test, Re-check>` — до 10 на тип, остальное `::notice` и
    в сводку: GitHub показывает 10 предупреждений и 10 ошибок на шаг и 50
    аннотаций на задачу (лимиты по документации actions/toolkit, не
    измерены);
  - Markdown для `$GITHUB_STEP_SUMMARY` и липкого комментария (счётчики,
    `<details>` с диффом, тестом и командой перепроверки);
  - SARIF 2.1.0 для `github/codeql-action/upload-sarif` (без лимита
    аннотаций, `partialFingerprints` по id мутанта);
  - rdjson для reviewdog.
- Результат на PR из эксперимента — `analysis/ux/ci/` (`annotations.txt`,
  `comment.md`, `mootant.sarif`, `mootant.rdjson`), workflow —
  `analysis/ux/mootant-workflow.yml`. Проверены `actionlint` и локальный
  прогон; на GitHub workflow не запускался (§6.8).
- PR из форков: у `GITHUB_TOKEN` нет записи, комментарий не опубликуется;
  решение — отдельный workflow на `workflow_run` с артефактом. Описать в
  документации.
- Прецеденты: Infection `--logger-github` (включается сам в Actions),
  cargo-mutants (по `$GITHUB_ACTION`); в ядре Stryker аннотаций нет.

## Состояние на main

Не сделано. На 3c8aeb7 `git grep -i "sarif\|::warning\|GITHUB_STEP_SUMMARY"`
по `cli core types adapters` находит только `GITHUB_STEP_SUMMARY` в
`core/cache/ci-run-variables.ts:23` (исключение из ключа кэша, bb95a55);
`git log -S sarif` пуст. Флага `--format` нет. Документация переехала в
репозиторий сайта (c45174c), страница CLI и рецепт CI правятся там.

## Что сделать

1. Ввести `--format <json|text|github|…>` (или отдельные флаги — см. решения)
   и расширить `ReportFormat`; компилятор сам потребует форматтер для
   каждого значения (`format-run-report.ts:9-11`).
2. Формат `github` (из прототипа, но от слим-модели, а не от JSON-текста):
   аннотации только для `Survived` и `NoCoverage` с лимитом (по умолчанию
   10 на тип, остальное в сводку); `title=Mootant: <mutator>`, тело — было →
   стало, тестовый файл для теста, покрывающий тест, `recheck`; экранирование
   `%`, `\r`, `\n`, а в свойствах ещё `:` и `,`. При заданном
   `$GITHUB_STEP_SUMMARY` дописать в него Markdown-сводку (score,
   счётчики, топ выживших с командами перепроверки).
3. SARIF 2.1.0 в файл (`--sarif <file>`), `ruleId` — мутатор,
   `partialFingerprints` — id мутанта, уровень `warning`.
4. Код выхода и порог — как у текстового формата.
5. Рецепт workflow в документации: `--since origin/${GITHUB_BASE_REF}`,
   `fetch-depth`, upload-sarif, форки через `workflow_run`.

Решения автора:

- Форма флагов: анализ (R6) — `--format github` плюс `--sarif <file>`
  (SARIF — файл для upload, stdout занят аннотациями или текстом). Вариант
  §6.2 — `--annotations github` и автовключение при `GITHUB_ACTIONS=true`;
  рекомендация — без автовключения, чтобы вывод в CI не зависел от
  окружения неявно, либо автовключение только сводки.
- `--format compact` в стиле компилятора (`path:line:col: survived …`) из
  §6.2 п. 3 — отдельно или вместе с FEAT-03; анализ закрывает эту нишу
  `--format agent`.
- Комментарий в PR и rdjson — не встраивать: это шаг workflow (прототип
  остаётся примером в документации).

## Как проверить

- Снапшот-тесты форматтера `github` и SARIF на отчёте с выжившим,
  непокрытым, убитым, мутантом со спецсимволами (`%`, `:`, `,`, перевод
  строки) и с числом выживших больше лимита.
- SARIF проходит схему 2.1.0 (валидатор в тесте или в CI).
- Сравнить вывод с `analysis/ux/ci/annotations.txt` и `mootant.sarif` на той
  же копии `docs/demo` (на main демо — в репозитории сайта).
- Workflow на демо-проекте: одна аннотация на изменённой строке видна в
  «Files changed», SARIF — в code scanning.
- `--json` и текстовый вывод байт-в-байт не меняются.

## Риски и границы

- Шум в PR при большом числе выживших — лимит обязателен; группировка
  выживших (§6.7 `03-competitors.md`) — отдельная задача.
- Формат не должен ломать `--json` и чистоту stdout (BUG-509).
- Не встраивать сетевые вызовы (комментарии через API, токены).

## Связанные промпты

- FEAT-03 (`--format agent`) — тот же флаг `--format` и та же слим-модель;
  делать флаг один раз, кто первый.
- FEAT-04 (baseline): аннотации только для новых выживших — естественная
  связка, когда baseline появится.
- BUG-509 (`bug-prompts/BUG-509.md`) — чужой вывод в stdout.
- BUG-652 (`bug-prompts/BUG-652.md`) — `recheck` без префикса менеджера
  пакетов; в аннотациях та же команда.

## Критерий готовности

- Тесты: снапшоты `github` и SARIF, разбор `--format`/`--sarif` в
  `test/cli`, лимит аннотаций, экранирование, запись в
  `$GITHUB_STEP_SUMMARY` (временный файл).
- Документация: флаги CLI и рецепт GitHub Actions в репозитории сайта;
  changelog.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются: задача только о выводе.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Не ломай публичный API (`exports` в `package.json`, типы в `types/`, формат
  конфига и отчётов) без явной необходимости; `--json` остаётся как есть.
- Сообщения коммитов — Conventional Commits (commitlint).
