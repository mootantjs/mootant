# PERF-23 — Распределить задания одного файла Jest между исполнителями

> Источник — [параллельные задания Jest](../bench/jest-parallel.md), § PERF-23 · analysis/2026-12  
> Польза — уменьшить время холодного запуска, когда большая часть мутантов проверяется одним тестовым файлом  
> Приоритет — high  
> Риск для вердиктов — high  
> Трудоёмкость — L  
> Что ломает — действие прежней настройки parallelUnits для Jest, повторное использование кэша в этом режиме  
> Тип — прототип с критерием «делать / не делать»

## Контекст

Работай в mootantjs/mootant. У Jest цепочки строятся по абсолютному пути тестового файла (`adapters/jest/run-isolated.ts:105`), одна цепочка занимает один слот (`adapters/jest/run-isolated.ts:240`). Даже свободные исполнители не берут второе задание того же файла. Контракт `types/adapter/adapter-context.d.ts:43` разрешает это только при явном включении. Уже есть флаг `--parallel-units`, поддержка адаптера проверяется в `core/run-mutants.ts:389`. Сохранить последовательное исполнение по умолчанию.

## Доказательства

Подтверждено на Linux с 4 CPU, Node 24.22.3, `ms` на коммите `4ff48cec099f0514c3e9bbca18706c9c21122bfb`, Jest 30.0.5, ts-jest 29.4.0, TypeScript 5.8.3. Один файл дал 127 из 131 убийства. При трёх слотах и четырёх холодных запусках каждой сборки полное время в секундах сократилось с 39,31 [37,54–41,98] до 22,91 [22,38–23,31]. В обоих случаях один dry run, 167 тестов, 295 заданий в трёх раундах, 144 одинаковых вердикта вплоть до места убийства и причины. Проверены реальные замены каждого из 144 мутантов через Jest. Это оценка для прогретых процессов внутри одного запуска. На версии с безопасной изоляцией тот же процент экономии пока гипотеза.

В чистом main до разработки выполни команды из корня в одной сессии Bash. Они сохраняют исходную сборку, загружают материалы без слияния и готовят одноразовый проект с прежними зависимостями. Для стенда нужны Linux, Node 24, npm 11 и pnpm 11. Служебная ветка и коммит создаются скриптом только во временном клоне ms.

```bash
set -euo pipefail
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
lab=$(mktemp -d)
git archive "$report" analysis/bench/README.md analysis/bench/harness analysis/experiments/bench/ms analysis/tools/compare-verdicts.mjs analysis/tools/adapter-oracle analysis/architecture/verdicts.sh | tar -x -C "$lab"
git show "$report:analysis/experiments/bench/PERF-23.diff" > "$lab/probe.diff"
git show "$report:analysis/bench/jest-parallel.md"
git show "$report:analysis/prompts/BUG-907.md"
tools="$lab/analysis/tools"
bench="$lab/analysis/bench"
cat "$bench/README.md"
pnpm install --frozen-lockfile
pnpm build
cp -a dist "$lab/original"
bash "$lab/analysis/architecture/verdicts.sh" "$lab/before"
mkdir "$lab/package"
git archive 219ac2d3c560f8e768cada9262455506baf9ded0 | tar -x -C "$lab/package"
(cd "$lab/package" && SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile && pnpm build && npm pack --ignore-scripts --pack-destination "$bench")
(cd "$bench" && bash harness/prepare.sh ms)
```

Патч в `$lab/probe.diff` — образец начального прототипа. На исходном коммите его можно попробовать через `git apply "$lab/probe.diff"` в отдельной одноразовой копии. Для принятия решения используй собственную реализацию поверх исправленной изоляции. После исправления BUG-907 создай новый lab и заново сохрани исходную сборку с этим исправлением, без PERF-23. Прежние отчёты, кэш и сборку с прогретыми процессами как эталон не используй. В парном замере у установленного пакета меняется dist. При изменении набора зависимостей или точки входа после 0.5.0 установи две актуальные сборки целиком в одинаковых условиях и зафиксируй отклонение от этого сценария.

## Состояние на main

Снимок `219ac2d3c560f8e768cada9262455506baf9ded0`. Адаптер `adapters/jest/index.ts:20` не объявляет поддержку. Проверки `test/adapters/jest/index.test.ts:141` и `test/adapters/jest/index.test.ts:546` закрепляют это ограничение. Ключи снимка и обычного кэша уже учитывают режим (`core/cache/get-dry-snapshot-key.ts:69`, `core/cache/get-environment-key.ts:93`). Проверь изменения после снимка и статус BUG-907 до начала правки.

## Что сделать

1. Сначала закрепи BUG-907. До подтверждения изоляции на проходящих и падающих попытках результат может быть только исследовательским. Повторное выполнение на прогретом процессе без активного мутанта не обнаруживает все утечки.
2. Объяви поддержку только там, где изоляция проверена. Для неизменных настроек, явного `--no-parallel-units` и одного слота оставь текущий порядок. Для разрешённого режима распредели единицы по доступным слотам без превышения лимита `adapters/jest/start-jest-session.ts:177`. Сохрани индекс, зависимость от проекта, подтверждения, ограничения по времени и вывод прогресса.
3. Для каждого занятого слота проверь все пары проекта и тестового файла без мутанта, включая слоты с одними успешными попытками. Ошибка в чистой попытке должна по-прежнему прервать работу (`adapters/jest/check-repeatable.ts:150`). При недостоверном результате отзывай затронутые данные до записи в кэш. Убедись, что преждевременные сообщения о прогрессе не становятся основанием для вердикта.
4. Проверь отключение параллельности в конфиге и CLI, флаг отчёта `cli/report/build-run-report.ts:188` и команду повторной проверки. Тем, кто раньше передавал общий флаг для разных раннеров, объясни миграцию на `--no-parallel-units` у Jest при наличии разделяемых ресурсов. Отдельно подготовь исправление для сайта (`website/content/guide/cli.mdx:54`, `website/content/guide/configuration.mdx:352`, `website/content/guide/compatibility.mdx:170`).

## Как проверить

Добавь тесты Jest 29 и 30 на реальное пересечение двух заданий одного файла, сохранение порядка без флага, несколько проектов, отмену, отказ процесса, ошибку контроля и чистый повтор. Подтверди отсутствие смешивания кэша, в том числе при переходе между режимами. После правки из той же оболочки выполни команды на свободной машине.

```bash
pnpm exec vitest run test/adapters/jest
pnpm build
bash "$lab/analysis/architecture/verdicts.sh" "$lab/after"
for r in node-test mocha jest vitest; do
  node "$tools/compare-verdicts.mjs" "$lab/before/$r.json" "$lab/after/$r.json" --strict
done
for slots in 1 2 3; do
  bash "$bench/harness/perf-lane-control.sh" "$lab/control-$slots" "$slots"
done
bash "$bench/harness/perf-jest-pair.sh" "$bench" "$lab/original" "$PWD/dist" "$lab/pairs"
node "$tools/adapter-oracle/oracle.mjs" --project "$bench/projects/ms" --report "$lab/pairs/after-1.json" --workers 3 --variant paren --work "$lab/copies" --out "$lab/physical.jsonl" --cmd 'node node_modules/jest/bin/jest.js --runInBand --env node --no-coverage --json --outputFile={json}'
node "$bench/harness/lib/summarize-ms-physical.ts" "$lab/physical.jsonl" "$lab/pairs/after-1.json" "$lab/physical.json"
node -e 'require("node:assert/strict").deepEqual(require(process.argv[1]).mismatches, [])' "$lab/physical.json"
pnpm test
```

Проверь `kill.log` и `mask.log` в `$lab/control-1`, `control-2` и `control-3`. Требуется ноль расхождений с физическими заменами в каждом режиме. Для одного слота запускается исходный workers.sh. Для двух и трёх добавляется флаг параллельности. Случайное разнесение пары по разным процессам может скрыть загрязнение. Полный score в обоих примерах 75. В одиночном и кэшированном запуске целевой мутант должен выживать в kill и быть убит в mask. В парах получаются четыре запуска до и четыре после с чередованием, сверкой всех id, статусов, файлов, имён, строк и причин. Для неизменного набора ожидается 144 совпадения. Повтори на втором проекте с несколькими равномерно загруженными файлами и сравни число стартов.

## Риски и границы

Процессы могут конкурировать за файл, порт или базу данных, а тест может зависеть от JEST_WORKER_ID. Не включай режим по умолчанию и не ослабляй условия подтверждения из `core/run/get-unit-evidence.ts:47`. Не смешивай замер с изменением числа мутантов, кэша, трансформаций, типов или числа исполнителей.

## Связанные промпты

[BUG-907](BUG-907.md) обязателен до решения о выпуске. [PERF-15](PERF-15.md) касается стоимости самого диспетчера. Сравни изменения независимо.

## Критерий готовности

Делать только при отсутствии расхождений с физическим контролем и регрессий в кэше. На безопасной версии медиана CLI для ms должна упасть минимум на 15%, выигрыш нужен как минимум в трёх из четырёх пар. На втором проекте допустимо до 5% замедления. Если хотя бы один критерий не выполнен, отклони изменение и оставь измерения. Нужен зелёный `pnpm test` с требуемым 100% coverage.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные тесты в `test/`, строгие ESLint, knip и cspell. Не правь changelog вручную. Сайт меняется отдельно в mootantjs/website. Не создавай коммитов, веток и PR в основном репозитории. Предложи Conventional Commit с `!` при ломающем изменении.
