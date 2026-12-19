# PERF-14 — Проверить приоритет длинных очередей одного файла в node:test

> Источник — [очередь node:test](../performance/node-run.md), § «Первыми запускать самые длинные очереди файлов» · analysis/2026-12  
> Польза — меньше простаивающих слотов при прежнем числе тестов и без одновременных запусков одного файла  
> Приоритет — low  
> Риск для вердиктов — medium  
> Трудоёмкость — M  
> Что ломает — ничего  
> Тип — прототип с критерием «делать / не делать»

## Контекст

Работай в mootantjs/mootant. При трёх слотах и заданиях A, B, C, D, D, D на четыре разных файла слот под D появится только по завершении одного из первых трёх заданий. Все три D идут последовательно. Если начать с D, A, B, последнее D может завершиться раньше. Порядок одного файла менять нельзя (`types/adapter/adapter-session.d.ts:14–20`). Гипотеза касается только node:test с несколькими слотами и без `--parallel-units`.

## Доказательства

На fast-json-stringify в [трёх парах](../data/node-run/PERF-14.jsonl) медиана времени CLI с диапазоном в мс составила 32 937 [32 660–33 984] → 32 032 [31 731–32 681], фазы isolated 25 947 [25 862–26 865] → 25 283 [24 859–25 674]. Все пары быстрее, 16 из 316 id выбраны до запуска. Сверены статусы, причины и убившие тесты, 574 теста, 173 запроса в семи раундах и score 56,25. Гипотеза о переносе 2,75% на полный проект требует отдельного замера.

Для повтора на Linux с Bash, Node 24.22.3, npm 11.19.1 и pnpm 11.25.0 используй чистую копию, в которой есть базовый коммит. Нужен доступ к GitHub и npm. Команды последовательно выполняются в одной сессии. Вложенный стенд привязан к локальному архиву 0.5.0, при несовпадении байтов посмотри bench/README.md и укажи, что изменилось.

```bash
set -euo pipefail
lab=$(mktemp -d)
base=219ac2d3c560f8e768cada9262455506baf9ded0
git fetch origin analysis/2026-12
git archive FETCH_HEAD analysis/bench analysis/experiments/bench/fast-json-stringify | tar -x -C "$lab"
git show FETCH_HEAD:analysis/experiments/PERF-14.diff > "$lab/change.diff"
git show FETCH_HEAD:analysis/experiments/perf-node-plan.diff > "$lab/plan.diff"
git show FETCH_HEAD:analysis/architecture/verdicts.sh > "$lab/verdicts.sh"
git show FETCH_HEAD:analysis/tools/compare-verdicts.mjs > "$lab/compare-verdicts.mjs"
git show FETCH_HEAD:analysis/bench/harness/node-timing.sh > "$lab/node-timing.sh"
git show FETCH_HEAD:analysis/bench/harness/lib/measure.ts > "$lab/measure.ts"
git show FETCH_HEAD:analysis/bench/harness/lib/summarize-node.ts > "$lab/summarize-node.ts"
git worktree add --detach "$lab/trial" "$base"
(
  cd "$lab/trial"
  SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
  pnpm build
  npm pack --ignore-scripts
  mv mootant-0.5.0.tgz "$lab/analysis/bench/"
)
(cd "$lab/analysis/bench" && bash harness/prepare.sh fast-json-stringify)
FJS="$lab/analysis/bench/projects/fast-json-stringify"
cd "$lab/trial"
git apply "$lab/plan.diff"
pnpm build
bash "$lab/verdicts.sh" "$lab/before"
mv dist baseline
git apply "$lab/change.diff"
pnpm build
mv dist variant
bash "$lab/node-timing.sh" PERF-14 "$FJS"
node "$lab/summarize-node.ts" measure-PERF-14 > "$lab/pairs.jsonl"
mv variant dist
mv baseline measure-PERF-14 "$lab/"
```

## Состояние на main

На `219ac2d3c560f8e768cada9262455506baf9ded0` очередь берёт первое задание со свободным ключом (`adapters/shared/run-in-pool.ts:46–54`). В адаптере ключом служит файл, пока нет явного разрешения на параллельные запуски одного файла (`adapters/node-test/run-isolated.ts:65–76`). Сверь актуальный main перед переносом.

## Что сделать

1. Проверь предоставленный прототип. Во временном дереве на актуальном main адаптируй при необходимости патчи обеих сборок. В обеих включай одинаковую запись плана в stderr, затем повтори без неё.
2. Упорядочивай только задания одного раунда, по убыванию числа оставшихся запусков их файла с сохранением порядка при равенстве. Не меняй очередь при одном слоте и с явным разрешением параллельных юнитов. Резервный процесс получает позицию в новой очереди (`adapters/node-test/run-isolated.ts:115`), а результат и уведомление — исходный индекс (`adapters/node-test/run-isolated.ts:126–148`). Возвращай факты в порядке исходного плана.
3. Добавь тесты для нескольких файлов, одинаковой длины очередей, пустого результата, отказа старта и повторов после todo. Сохрани обход резервного процесса после зависшего теста и повторную изоляцию. Не меняй пользовательские тайм-ауты и число подтверждений.

## Как проверить

```bash
bash "$lab/verdicts.sh" "$lab/after"
for runner in node-test vitest jest mocha; do
  node "$lab/compare-verdicts.mjs" --strict "$lab/before/$runner.json" "$lab/after/$runner.json"
done
pnpm exec vitest run test/adapters/node-test/run-isolated.test.ts test/adapters/shared/create-spare-processes.test.ts
```

На полном наборе в копии скрипта node-timing.sh убери отбор id от `mapfile` до `for id` включительно, поставь пять пар AB / BA, а в копии summarize-node.ts замени ожидаемые 16 на число Pending из list. Проверь, что подаются все 316 на исходной ревизии. Повтори на другом проекте node:test, адаптировав пути и число мутантов. Для контроля с записью запросов требуй одинаковых планов. Для контрольной серии без записи сними только условие обязательного присутствия PLAN в скрипте. Сохрани UTC, медиану, диапазон до выхода CLI и по отдельным фазам. Удали экспериментальный вывод из финальной реализации, выполни `pnpm test`.

## Риски и границы

Среди коротких очередей может оказаться самый дорогой тест. Изменение порядка разных файлов выявит зависимость от общего ресурса или иное поведение на границе тайм-аута. Нельзя объединять данные разных запусков при смене состава тестов, кода завершения или диагностики.

## Связанные промпты

[PERF-15](PERF-15.md) изменяет общую очередь, [PERF-13](PERF-13.md) затрагивает выход CLI. Измеряй отдельно.

## Критерий готовности

Продолжать только при сокращении медианы полного запуска fast-json-stringify хотя бы на 2%, победе в четырёх из пяти пар и отсутствии регрессии свыше 2% на втором проекте. Полное совпадение проверенных полей вердиктов и планов, включая все четыре адаптера в контрольной фикстуре. Иначе оставь результаты измерений без изменения планировщика. Обязателен зелёный `pnpm test` с полным покрытием.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip и cspell. Не меняй changelog вручную. Не создавай веток, коммитов и PR. Предложи Conventional Commit.
