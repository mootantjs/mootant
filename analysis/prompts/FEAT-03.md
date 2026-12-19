# FEAT-03 — Сравнивать полные отчёты по id в локальной команде compare

> Источник — [Конкуренты и фичи](../03-competitors.md), §5 · analysis/2026-12  
> Польза — автор теста видит новые выжившие и точные переходы статусов без ручного обхода JSON  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — L  
> Что ломает — ничего  
> Тип — реализация

## Контекст

Работай в mootantjs/mootant. В `skills/mootant/SKILL.md:95` агент повторяет исходную команду и сопоставляет id через JavaScript. Для проверки одной цели этого достаточно. Полное сравнение должно отличать исчезнувшую замену, ошибку запуска, появление покрытия, изменение множества мутантов и настоящее убийство.

## Доказательства

Подтверждено на Node.js 24.22.3. В фикстуре цена 99 проверяется точно. Замена проверки на сравнение типа даёт переход `Killed → Survived` для того же `c6qhbfeyxqv0`. Отчёт с `--since HEAD` после правки пустой и успешный. При обратной правке только полная пара отчётов подтверждает переход `Survived → Killed`. Прогноз — локальное сравнение снимет часть ручных проверок. Коммит в примере нужен только для HEAD отдельного временного репозитория.

В Bash с Node.js 24 и pnpm из корня проекта подними отдельную временную фикстуру. Все дальнейшие команды используют ту же оболочку.

```sh
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/03-competitors.md
pnpm install --frozen-lockfile
pnpm build
tmp=$(mktemp -d)
ln -s "$PWD/bin" "$PWD/dist" "$PWD/node_modules" "$tmp/"
git show FETCH_HEAD:analysis/tools/compare-verdicts.mjs > "$tmp/check.mjs"
git show FETCH_HEAD:analysis/architecture/verdicts.sh > "$tmp/check.sh"
bash "$tmp/check.sh" "$tmp/before"
git show FETCH_HEAD:analysis/experiments/feat-empty-since.diff > "$tmp/input.diff"
(cd "$tmp" && git init -q && git apply input.diff)
(cd "$tmp" && git add review/scope && git -c user.name=Fixture -c user.email=fixture@example.invalid -c commit.gpgSign=false commit -qm initial && bash review/scope/run.sh)
```

## Состояние на main

На `219ac2d3c560f8e768cada9262455506baf9ded0` команды — `list` и `run` (`cli/parse-arguments.ts:16`). Полный `--all` обозначает все результаты конкретного запуска (`cli/report/build-run-report.ts:180`). Набор мог быть сужен `--mutant` (`core/run-mutants.ts:350`). Стабильный id учитывает повторяемость замены и не содержит номера строки (`core/identity/create-mutant-id.ts:51`, `core/identity/assign-mutant-ids.ts:8`). Перед правкой повтори пример на текущем main и проверь, осталась ли задача.

## Что сделать

1. Введи `mootant compare before.json after.json [--json]` без загрузки конфига, плагинов, раннера, исходников и без сети. В первом выпуске нужны два `run --json --all --verbose` совместимой схемы (`types/report/run-report.d.ts:248`). На slim, `listed: actionable`, неправильные команды, битые файлы, дубли id, несовпадение счётчиков и неизвестные статусы — однозначная ошибка и ненулевой выход. При `--json` ровно один документ.
2. При разных runner, runnerVersion, mode, parallelUnits, preset, наборах правил, since, файлах или множествах id отмечай `comparable: false` с причинами. Так же поступи с пустым отчётом и ошибками инфраструктуры. Выведи отдельно только в первом и только во втором. У совпавших полных id проверь файл, scope, mutator, original, replacement, kind (`types/report/list-report-mutant.d.ts:34`, `types/report/list-report-mutant.d.ts:58`). Помечай двусмысленные повторы и изменённый контекст. По двум отчётам нельзя удостоверить одинаковые исходники и окружение, опиши границу явно.
3. В JSON версии `comparisonVersion: 1` дай `comparable`, `reasons`, `beforeOnly`, `afterOnly`, `ambiguous`, `transitions` с полным id и статусами до/после, изменением `killedIn`. Отдельно перечисли новые проблемные id. Только явный переход `Survived → Killed` сопоставимого однозначного мутанта считается успешным повтором проверки выжившего. Остальные пары сохрани раздельно, включая `NoCoverage`, `Timeout`, `CompileError`, `Ignored`, `Error`. Детерминированно сортируй. В текстовом выводе дай количества и id без копирования исходного кода. Выход сообщает об успешности самого сравнения, без порогов.
4. Обнови help и добавь пример получения двух совместимых файлов. Для исходного skill с компактным `--json` сохрани существующий способ. Не обязывай агента собирать тяжёлые отчёты во всех случаях.

## Как проверить

Пересобери. В `$tmp/review/scope` выполни `node ../../bin/mootant.js compare before.json after.json --json` и команду с переставленными входами. Ожидается один переход в каждую сторону. Сравни `after.json` со `scoped.json` — результат несопоставим, успешных проверок ноль. Проверь дубли, усечённый JSON, новую версию схемы, нарушение счётчика, одинаковый id с разным текстом и две одинаковые по тексту замены внутри одной функции после удаления первой. Конфиг проекта, который бросает исключение при загрузке, не должен мешать сравнению.

Пересобери и повтори прогон на четырёх адаптерах. Сравни по полному id, статусу и файлу убийства. Ожидается ноль расхождений.

```sh
pnpm build
bash "$tmp/check.sh" "$tmp/after"
for runner in vitest jest mocha node-test; do
  node "$tmp/check.mjs" "$tmp/before/$runner.json" "$tmp/after/$runner.json" || exit 1
done
pnpm exec vitest run test/cli/parse-arguments.test.ts test/cli/index.test.ts test/cli/report/build-run-report.test.ts
pnpm exec vitest run test/adapters/{vitest,jest,mocha,node-test}/index.contract.test.ts
pnpm test
```

## Риски и границы

Не подменяй подытог сопоставленных id общей регрессией проекта. Даже два одинаково усечённых `--mutant` могут иметь полностью совпавшие id. Не принимай решение за CI и не подавляй исходные проблемы. Не выполняй команду `recheck` из отчёта.

## Связанные промпты

[FEAT-01](FEAT-01.md) и [FEAT-05](FEAT-05.md) уточняют сведения о составе отчётов. Сохрани чтение существующих полных отчётов без новых полей.

## Критерий готовности

Контрольная пара даёт ровно один ожидаемый переход. Ни один отрицательный контроль не приписывает агенту исправление исчезнувшего мутанта. Обычные list, run и их отчёты не меняются. Требуется зелёный `pnpm test` целиком, включая 100% покрытия там, где это требует проект.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR в проекте. Предложи Conventional Commit с `!` для breaking change.
