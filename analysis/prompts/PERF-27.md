# PERF-27 — Проверить прямой запуск Mocha в изолированных процессах

> Источник — [стоимость запуска Mocha](../bench/mocha-launch.md) · analysis/2026-12  
> Польза — сократить повторный разбор командной строки при сотнях коротких запусков  
> Приоритет — medium  
> Риск для вердиктов — high  
> Трудоёмкость — L  
> Что ломает — ничего при явном согласии пользователя и сохранении обычного пути по умолчанию  
> Тип — прототип с критерием «делать / не делать»

## Контекст

Работай в mootantjs/mootant. Прототип для простого вызова Mocha 12.0.3 в отдельном процессе на каждое задание. Сохрани штатную команду при инспекции и пробном запуске. Для отдельного задания уже известен файл (`adapters/shared/run-test-file.ts:77`), preload загружает локальную Mocha, ставит обёртки на методы и предоставляет репортёр (`adapters/mocha/preload/preload.ts:93`, `adapters/mocha/preload/preload.ts:105`, `adapters/mocha/preload/patch-mocha.ts:42`). [Обычная Mocha 12.0.3](https://unpkg.com/mocha@12.0.3/lib/cli/run-helpers.cjs) перед `run` собирает файлы и вызывает `loadFilesAsync`. Проверь, можно ли использовать уже полученные настройки и сохранить все наблюдаемые эффекты.

## Доказательства

Подтверждено на Linux с 4 CPU, Node 24.22.3 и `sprintf.js` на `3a0d8c26d291b5bd9f1974877ecc50739921d6f5`. Три запуска на вариант при трёх слотах. Штатный запуск 51,50 [51,11–52,81] с, со штатным `--parallel-units` 32,16 [31,80–33,77] с. Первая попытка прямого запуска через CommonJS с тем же флагом 25,00 [24,50–25,33] с, 296 совпадений из 296 на этом проекте, 598 заданий. В отрицательном контроле этого оказалось недостаточно. Явное обращение к `require.main` даёт два ложных убийства, а `mocha.ui: tdd` в package.json — три Error при загрузке. Во второй серии прямой запуск через ESM с более узким условием дал 25,62 [25,61–26,93] с против 33,33 [32,30–33,40] с у штатного CLI с тем же флагом. В обоих отрицательных контролях все четыре совпадения, у TDD за счёт возврата к штатному CLI. Три полных сравнения с StrykerJS 10.2.0 в том же окне дали у него 26,92 [26,74–28,04] с. Наборы мутаций различаются, универсальное преимущество не доказано.

В корне чистого main выполни в одной сессии Bash. Нужны Linux, Node 24, npm 11, pnpm 11. Скрипт стенда создаёт служебную ветку и коммит только в одноразовом клоне sprintf.js.

```bash
set -euo pipefail
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
lab=$(mktemp -d)
git archive "$report" analysis/bench/README.md analysis/bench/harness analysis/experiments/bench/sprintf analysis/tools/compare-verdicts.mjs analysis/architecture/verdicts.sh | tar -x -C "$lab"
git show "$report:analysis/bench/mocha-launch.md"
git show "$report:analysis/experiments/perf-mocha-direct.diff" > "$lab/first.diff"
git show "$report:analysis/experiments/bench/PERF-27.diff" > "$lab/second.diff"
bench="$lab/analysis/bench"
cat "$bench/README.md"
mkdir "$lab/package"
git archive 219ac2d3c560f8e768cada9262455506baf9ded0 | tar -x -C "$lab/package"
(cd "$lab/package" && SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile && pnpm build && npm pack --ignore-scripts --pack-destination "$bench")
(cd "$bench" && bash harness/prepare.sh sprintf)
(cd "$lab/package" && git apply "$lab/first.diff" && pnpm build)
pnpm install --frozen-lockfile
pnpm build
cp -a dist "$lab/original"
bash "$lab/analysis/architecture/verdicts.sh" "$lab/before"
```

Используй `$lab/second.diff` для изучения. Применяй через `git apply "$lab/second.diff"` только на одноразовой копии той же версии. Служебную переменную и запись в stderr не добавляй в релиз. В будущей реализации выбор прямого пути должен быть явным и попадать в ключи кэша.

## Состояние на main

Проверь изменения с `219ac2d3c560f8e768cada9262455506baf9ded0`. CLI добавляется в `adapters/mocha/get-unit-command.ts:75`. Сессия отдаёт один набор аргументов для dry run и изоляции (`adapters/mocha/start-mocha-session.ts:186`, `adapters/mocha/start-mocha-session.ts:230`). Режим параллельных заданий уже есть (`adapters/mocha/index.ts:22`, `adapters/mocha/run-isolated.ts:85`). Для этого ускорения не нужно снимать ограничение числа активных заданий или менять настройку по умолчанию.

## Что сделать

1. Ограничь эксперимент проверенной версией, пустыми параметрами окружения Mocha и простым вызовом без флагов, загрузчиков, настроек, плагинов, глобальной подготовки и нестандартных интерфейсов. При сомнениях верни обычный CLI, в том числе для неподдерживаемых версий. Учитывай настройки package.json и родительских каталогов, JS-конфиги и переменные, которые читает `adapters/mocha/inspect-mocha.ts:65`.
2. Не меняй точку входа на CommonJS, если она была ESM. Сохрани порядок подключения окружения и тестов, параметры репортёра, обработку исключений, статусы загрузки, лимиты и поведение завершения процесса. Не переноси состояние между мутантами. Все проверки обработки файлов из `adapters/mocha/run-isolated.ts:100` и зависимостей из `adapters/mocha/run-isolated.ts:122` должны остаться.
3. Убедись, что кэш пригоден для повторного запуска, а временный файл запуска не заставляет инвалидировать всё. Проверь смену режима и конфигурации между запусками. Учти `adapters/mocha/start-mocha-session.ts:198`. При новом флаге предложи схему документации и обратного перехода на CLI. Переключатель допускается только после решения автора.

## Как проверить

Добавь тесты на обычные ESM и CommonJS тестовые файлы, TDD из package.json, переменную MOCHA_OPTIONS, config, require, хуки, тайм-аут, ошибку загрузки, отмену, позднее исключение и неразрешённый файл. Для старых поддерживаемых версий проверь фактический переход на обычный CLI. В прототипе на время измерения сохрани переключатель `MOOTANT_AUDIT_MOCHA=1` и отметку `AUDIT-MOCHA: ESM` либо обнови их в одноразовом сценарии после выбора интерфейса.

```bash
pnpm exec vitest run test/adapters/mocha
pnpm build
bash "$lab/analysis/architecture/verdicts.sh" "$lab/after"
for r in node-test mocha jest vitest; do
  node "$lab/analysis/tools/compare-verdicts.mjs" "$lab/before/$r.json" "$lab/after/$r.json" --strict
done
installed="$bench/projects/sprintf/node_modules/mootant"
mv "$installed/dist" "$lab/stock"
cp -a "$lab/original" "$installed/dist"
bash "$bench/harness/perf-mocha-esm.sh" "$bench" "$lab/package"
mv mocha-results "$lab/"
node "$bench/harness/lib/summarize-prototypes.ts" "$lab/data" "$lab/mocha-results"
node "$bench/harness/lib/summarize-mocha-control.ts" "$lab/mocha-results" "$lab/data/controls.json"
node "$bench/harness/lib/summarize-race.ts" "$lab/mocha-results" "$lab/data/stryker.json"
for file in "$lab/mocha-results"/{base,esm}-?.json; do
  node "$lab/analysis/tools/compare-verdicts.mjs" "$lab/mocha-results/base-1.json" "$file" --strict
done
for name in entry tdd; do
  node "$lab/analysis/tools/compare-verdicts.mjs" "$lab/mocha-results/$name-base.json" "$lab/mocha-results/$name-esm.json" --strict
done
node --input-type=module - "$lab/data/controls.json" <<'JS'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
let { controls, matrix, esm } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
assert.deepEqual(esm, [true, true, true])
for (let name of ['entry', 'tdd']) {
  let trial = controls.find(row => row.name === name && row.variant === 'esm')
  assert.equal(trial.usesESM, name === 'entry')
  assert.deepEqual(trial.differences, [])
}
let trials = matrix.filter(row => row.variant === 'esm')
assert.deepEqual(trials.map(row => row.runner).sort(), ['jest', 'mocha', 'node-test', 'vitest'])
for (let trial of trials) assert.deepEqual(trial.differences, [])
JS
pnpm test
```

Сравнение учитывает весь id, статус, место убийства и причину. Проверяй также сообщения об ошибках загрузки и отсутствие лишних предупреждений. В `entry` и `tdd` сверяй новую сборку esm с base. У первого ошибочного прототипа cjs допускаются расхождения как у отрицательного контроля. Для каждого эксперимента нужен отдельный временный каталог. В стенде меняется dist пакета 0.5.0. При изменениях зависимостей и входов после этого снимка подготовь две полные установки соответственно и отметь отличие в отчёте.

## Риски и границы

Собственная реализация разбора конфигурации Mocha легко расходится с конкретной версией. Не дублируй её. Начни с отказа от оптимизации для всех неподтверждённых случаев. Одинаковый score не гарантирует, что запущены правильные тесты. Сопоставь полный список и убивающие тесты.

## Связанные промпты

[BUG-906](BUG-906.md) защищает выбор файлов. [PERF-15](PERF-15.md) касается диспетчера. Не объединяй изменения с экспериментом.

## Критерий готовности

Делать только при нулевых расхождениях по вердиктам и не менее 10% выигрыша по медиане CLI на двух проектах с одинаковой конкурентностью и одинаковым флагом параллельности до и после. Проверь второй независимый проект с короткими тестами и не менее трёх холодных запусков каждой версии. Иначе отклони прототип и оставь данные для автора. Полный `pnpm test` зелёный с требуемым 100% coverage.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные тесты в `test/`, строгие ESLint, knip и cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR в основном репозитории. Предложи Conventional Commit с `!` при ломающей правке.
