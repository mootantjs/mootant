# FEAT-02: `--format github` (аннотации и сводка) и SARIF

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> mootantjs/mootant. Источник: `analysis/03-competitors.md` §6.2,
> `analysis/06-ux-and-agents.md` §6.2 («Аннотации, сводка, комментарий») и
> §6.7 (R6) (ветка `analysis/2026-11`). Польза: выжившие мутанты видны в PR
> рядом с кодом, без конвертера в workflow пользователя. Риск для вердиктов:
> нет. Трудоёмкость: M (S–M по §6.2). Тип: реализация; основа — прототип
> `analysis/ux/mootant-github.mjs`. Код сверен с `main` на cd01085.

## Контекст

`--since` и `--threshold` уже дают сценарий для PR, но результат остаётся в
логе CI. Форматов вывода два: `ReportFormat = 'json' | 'text'`
(`cli/report/format-report.ts:10`), тип общий у `list` и `run`; таблицы
форматтеров — `cli/report/format-report.ts:15-22` и
`cli/report/format-run-report.ts:11-18`, выбор — по `--json`
(`cli/run-list.ts:42`, `cli/run-mutation.ts:86-95`; флаг —
`cli/parse-arguments.ts:30`, `:86`). Флага `--format` нет. Слим-модель —
`cli/report/slim-run-report.ts:27`; конца диапазона мутанта (`endLine`,
`endColumn`) в ней нет, он есть в полном `RunReport`, который форматтеры и
так получают (`cli/report/slim-list-mutant.ts:7-12`). Пути в отчёте — от
корня проекта, то есть каталога конфига или cwd
(`core/config/prepare-run.ts:138`, `core/files/expand-paths.ts:307-313`).
Переменные GitHub Actions на main есть только в списке исключений из ключа
кэша (`core/cache/ci-run-variables.ts:10-33`).

## Что нашёл анализ

- В `cli/`, `core/`, `adapters/`, `types/` нет `::warning`, `::error`,
  `sarif`, `GITHUB_STEP_SUMMARY`, `reviewdog`, `junit` (§6.2 обоих файлов).
- Прототип `analysis/ux/mootant-github.mjs` (145 строк) делает из `--json`:
  - аннотации `::warning file=…,line=…,col=…,endLine=…,title=…::<дифф,
    Extend, Covering test, Re-check>` для `Survived` и `NoCoverage`,
    `::error` для `Error`; до 10 на уровень (`:35`, `:56-64`), остальное —
    одной `::notice` и в сводку: GitHub показывает 10 предупреждений и 10
    ошибок на шаг и 50 аннотаций на задачу (по документации actions/toolkit,
    не измерено);
  - Markdown для `$GITHUB_STEP_SUMMARY` и липкого комментария (счётчики и
    `<details>` с диффом, тестом и перепроверкой на каждого мутанта, без
    лимита);
  - SARIF 2.1.0 для `github/codeql-action/upload-sarif` (`partialFingerprints`
    по id мутанта; `informationUri` — старый адрес `azat-io/mootant`, `:121`);
  - rdjson для reviewdog.
- Результат — `analysis/ux/ci/` (`annotations.txt`, `comment.md`,
  `mootant.sarif`, `mootant.rdjson`), вход прототипа — `pr-since-mootant.json`
  там же (`run src --since origin/main --threshold 80 --json`, версия схемы
  отчёта 3). Проект — не `docs/demo`, а проект первого запуска (06 §6.1,
  `analysis/ux/first-run/create-project.sh`); PR меняет `getDiscount` в
  `src/price.ts` (`analysis/ux/ci-since-check.txt:1-2`). Workflow —
  `analysis/ux/mootant-workflow.yml`: проверены `actionlint` и локальный
  прогон, на GitHub не запускался (§6.8). Если прогон не дошёл до отчёта,
  stdout пуст (06 §6.2), и черновик печатает `::error` сам
  (`mootant-workflow.yml:86-91`).
- PR из форков: у `GITHUB_TOKEN` нет записи, комментарий не опубликуется;
  решение — отдельный workflow на `workflow_run`, который берёт артефакт.
  Текст и JSON сейчас — два прогона; R7 (`run.json` / `--json-file <path>`,
  06 §6.7, S) дал бы JSON в файл рядом с другим выводом.
- Прецеденты: Infection `--logger-github` (включается сам в Actions),
  cargo-mutants (по `$GITHUB_ACTION`); в ядре Stryker аннотаций нет.

Файлы анализа лежат только в ветке `analysis/2026-11`. У неё нет общей истории
с `main`, поэтому не сливай и не перебазируй её, а читай файлы так:

```bash
git fetch origin analysis/2026-11
git show origin/analysis/2026-11:analysis/06-ux-and-agents.md
git archive origin/analysis/2026-11 analysis/ux | tar -x -C <tmp>
```

## Состояние на main

Не сделано. На cd01085 `git grep -i "sarif\|::warning\|GITHUB_STEP_SUMMARY"`
по `cli core types adapters` находит только `core/cache/ci-run-variables.ts:23`
(исключение из ключа кэша, bb95a55); `git log -S sarif` пуст; флага
`--format` нет. Со времени анализа:

- BUG-509 исправлен (a7901fb), но перехват чужого вывода (`redirectStdout`)
  включается только при `json` (`cli/run-mutation.ts:55`, `cli/run-list.ts:23`).
- BUG-652 открыт: `recheck` — без префикса менеджера пакетов
  (`cli/report/format-command.ts:83`).
- Репозиторий — `mootantjs/mootant` (`package.json:21`, 6e0af8b). Документация
  и демо — в репозитории сайта `mootantjs/website` (c45174c;
  `contributing.md:63-64`, `readme.md:35`), папки `docs/` нет. Про CI здесь —
  раздел «Check changes in CI» (`readme.md:118-129`).

## Что сделать

1. `--format <json|text|github>` (форма — см. решения). `github` в общем
   `ReportFormat` потребует форматтер и для `list`, поэтому у `run` — свой
   тип форматов, `list --format github` — ошибка разбора, `--sarif` — в
   `runOnlyOptions` (`cli/parse-arguments.ts:93-103`). `--json` — синоним
   `--format json` (как в FEAT-03), вместе с другим `--format` — ошибка;
   можно и убрать `--json` (см. решения). `--all` — только с JSON
   (`cli/parse-arguments.ts:352-357`).
2. Формат `github` — по прототипу, но от отчёта, а не от JSON-текста: общие
   с `--json` поля — из `slimRunReport`, `endLine`/`endColumn` — из
   `RunReport`.
   - `Survived` и `NoCoverage` — `::warning`, `Error` — `::error` с
     `message` (из-за них `passed: false`,
     `cli/report/build-run-report.ts:151-156`); прочие статусы — без
     аннотаций. Лимит — по уровню, не по статусу: по умолчанию 10
     `::warning` (выжившие и непокрытые вместе) и 10 `::error`, остальные —
     одной `::notice` и в сводку.
   - `title=Mootant: <mutator>`, тело — было → стало, тестовый файл,
     покрывающий тест, `recheck`; экранирование `%`, `\r`, `\n`, а в
     свойствах ещё `:` и `,`.
   - `file=` — от корня git-репозитория (`core/git/find-git-root.ts:14-25`,
     её ошибки пока про `--since`): иначе в монорепозитории аннотации не
     привяжутся к файлам PR (вывод по коду; в эксперименте корни совпадали).
   - Если задан `$GITHUB_STEP_SUMMARY`, дописать Markdown: score, счётчики,
     первые N мутантов к действию (N — настройка) с командами перепроверки,
     остальные — «и ещё K». Предел размера сводки сверить с документацией
     GitHub.
   - Чужой вывод — из stdout в stderr (`redirectStdout`), как при JSON.
3. `--sarif <file>`: SARIF 2.1.0, `ruleId` — мутатор, `partialFingerprints` —
   id мутанта, уровень `warning` (`error` для `Error`), `region` с концом
   диапазона, `artifactLocation.uri` — как `file=` в п. 2. `informationUri`
   — из `package.json` (`repository`, `homepage`), не из прототипа;
   `helpUri` — `https://mootant.org/mutators/<id>`
   (`skills/mootant/references/mutators.md:5`).
4. Код выхода и порог — как у текста. Прогон, не дошедший до отчёта
   (`cli/run-mutation.ts:106-119`), при `github` печатает
   `::error title=Mootant::<сообщение>`, как черновик workflow.
5. В `readme.md:118-129` («Check changes in CI») — новые флаги.

Отдельно, в репозитории сайта `mootantjs/website`: флаги на странице CLI и
рецепт GitHub Actions (`--since origin/${GITHUB_BASE_REF}`, `fetch-depth`,
upload-sarif с правами `security-events: write`, форки через `workflow_run`).

Решения автора:

- Форма флагов. Варианты: только явные `--format github` и `--sarif <file>`
  (R6); аннотации сами при `GITHUB_ACTIONS=true` или по `--annotations
  github` (03 §6.2 п. 1, как у Infection и cargo-mutants); при
  `GITHUB_ACTIONS=true` сама включается только сводка. 06 §6.2: «`--format
  github` (аннотации и сводка, когда `GITHUB_ACTIONS=true`)». Довод против
  автовключения (вывод в Actions неявно сменится) — от составителя промпта,
  не из анализа.
- `--json`: оставить синонимом `--format json` (п. 1, как в FEAT-03) или
  убрать в пользу `--format json`. Убрать — ломающее изменение CLI (вызовы с
  `--json` у пользователей перестанут работать), зато не нужно правило
  «`--json` вместе с другим `--format` — ошибка». Решить один раз для FEAT-02
  и FEAT-03, кто первый делает флаг. Вариант «убрать» — от составителя
  промпта.
- stdout при `github`: только команды, как у прототипа, или ещё и текстовый
  отчёт, чтобы лог CI остался читаемым. В анализе не разобрано.
- JSON рядом с `github` (артефакт, вход `workflow_run` у форков): R7 вместе с
  этой задачей или второй прогон с `--json` в рецепте (вердикты из кэша, но
  старт и dry run повторятся, 06 §6.2).
- `--format compact` (`path:line:col: survived …`, 03 §6.2 п. 3, §4.5) для
  problem matchers и редакторов — делать отдельно или нет. Анализ не
  утверждает, что его заменяет `--format agent`: в формате FEAT-03 путь,
  строка и столбец стоят в разных строках вывода, а problem matcher и
  редактор ждут `path:line:col` в одной.
- Комментарий в PR и rdjson не встраивать: 06 §6.2 предлагает встроить
  только `--format github` и `--sarif`; прототип — пример для документации.

## Как проверить

- Снапшоты `github` и SARIF на отчёте с выжившим, непокрытым, `Error`,
  `Ignored`, убитым, мутантом со спецсимволами (`%`, `:`, `,`, перевод
  строки) и с числом выживших больше лимита.
- SARIF проходит схему 2.1.0: схема — фикстура в `test/fixtures/`, тест
  без сети (валидатора JSON Schema в `devDependencies` нет; новая
  зависимость — с согласия автора).
- Сверка с прототипом: отчёт с теми же четырьмя мутантами (3 `Survived`, 1
  `NoCoverage` в `src/price.ts:13-14`, поля из `pr-since-mootant.json`) даёт
  то же, что `analysis/ux/ci/annotations.txt` и `mootant.sarif`, кроме
  `title`, префикса `npx` в `recheck` (BUG-652), конца диапазона и адреса
  репозитория в SARIF.
- Проект в подкаталоге git-репозитория: пути — от корня репозитория.
- `test/cli/run-mutation.test.ts`: прогон без отчёта при `github` печатает
  `::error`.
- `test/cli/report/format-run-report.test.ts` и
  `test/cli/report/format-report.test.ts` проходят без изменений (`json` и
  `text` на том же отчёте — байт в байт). Если их вывод меняешь намеренно,
  перечисли изменения в итоге.
- Вручную, автором, в репозитории с Actions: аннотация на изменённой строке
  видна в «Files changed», SARIF — в code scanning (доступность для
  приватных репозиториев и PR из форков сверить с документацией GitHub).

## Риски и границы

- Шум в PR при большом числе выживших — лимит обязателен; группировка
  выживших (§6.7 `03-competitors.md`) — отдельная задача.
- Новый формат не должен ломать чистоту stdout при JSON. Сам `--json` менять
  можно только намеренно (например, убрать флаг в пользу `--format json`, см.
  решения) — перечисли такие изменения в итоге.
- Не встраивать сетевые вызовы (комментарии через API, токены).

## Связанные промпты

- FEAT-03 (`--format agent`) — тот же флаг `--format` и та же слим-модель;
  делать флаг один раз, кто первый.
- FEAT-04 (baseline): аннотации только для новых выживших.
- FEAT-01 — новый статус проверки типов не аннотировать и не класть в SARIF,
  как `Ignored`.
- BUG-509 (`analysis/bug-prompts/BUG-509.md`) — исправлен; запись прямо в
  дескриптор 1 не перехватывается (`cli/terminal/redirect-stdout.ts:5-6`).
- BUG-652 (`analysis/bug-prompts/BUG-652.md`) — `recheck` без префикса
  менеджера пакетов; в аннотациях та же команда.

## Критерий готовности

- Тесты: снапшоты `github` и SARIF; разбор `--format`/`--sarif` в
  `test/cli/parse-arguments.test.ts` (и `list --format github`, и `--json` с
  другим `--format`, если `--json` остаётся); лимит по уровню, экранирование,
  запись в `$GITHUB_STEP_SUMMARY` (временный файл), пути от корня
  git-репозитория, `::error` при прогоне без отчёта.
- `readme.md` называет новые флаги.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются: задача только о выводе.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Ломающие изменения публичного API (`exports` в `package.json`, типы в
  `types/`, формат конфига и отчётов) допустимы: проект в активной разработке.
  Если они есть, перечисли их в итоге и пометь сообщение коммита `!`.
- Тесты лежат по зеркальному пути: структура `test/` повторяет корневую, тест
  для `path/to/file.ts` — `test/path/to/file.test.ts`. Фикстуры — в
  `test/fixtures/`.
- Не создавай коммиты, ветки и pull request. В конце предложи сообщение
  коммита в формате Conventional Commits (commitlint), с `!` для ломающих
  изменений; если шаги независимы — по сообщению на шаг.
