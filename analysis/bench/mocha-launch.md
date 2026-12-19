# Стоимость запуска Mocha

На `sprintf.js` 598 заданий на 277 достигнутых мутантов. Каждый раз CLI Mocha заново читает аргументы, даже если файл тестов уже выбран. В [срезе из шести заданий](profiles.md) из 511 мс суммарной длительности работы задания 489 мс заняла загрузка и 11,7 мс тесты с хуками. Это подсказывает проверить упрощённый запуск. Применимость идеи нужно оценивать на полном наборе, поскольку два из трёх мутантов короткой выборки ломали загрузку.

## Где можно сэкономить

[Mocha 12.0.3](https://unpkg.com/mocha@12.0.3/lib/cli/cli.js) загружает CLI и [в последовательном режиме](https://unpkg.com/mocha@12.0.3/lib/cli/run-helpers.cjs) выполняет сбор файлов, `loadFilesAsync()` и `run()`. Mootant уже разбирает конфигурацию (`adapters/mocha/start-mocha-session.ts:120`), подставляет путь CLI (`adapters/mocha/get-unit-command.ts:75`), а для отдельного задания передаёт целевой файл (`adapters/shared/run-test-file.ts:77`). В preload уже загружен класс Mocha, переопределена загрузка конкретного файла и приготовлен репортёр (`adapters/mocha/preload/preload.ts:93`, `adapters/mocha/preload/preload.ts:105`, `adapters/mocha/preload/patch-mocha.ts:42`).

[Первый прототип](../experiments/perf-mocha-direct.diff) заменяет `lib/cli/cli.js` на небольшой CommonJS-файл только в изолированных заданиях (`adapters/mocha/start-mocha-session.ts:230`). Он вызывает Mocha программно. Пробный запуск и инспекция настроек остаются прежними. Отдельно проверен штатный `--parallel-units` (`adapters/mocha/index.ts:22`, `adapters/mocha/run-isolated.ts:85`). При флаге задания одного файла могут выполняться одновременно. Ограничение в три активных задания сохраняется. У обеих версий есть предварительный запуск запасных процессов (`adapters/mocha/start-mocha-session.ts:182`, `adapters/shared/create-spare-processes.ts:81`).

## Первый эксперимент

Локальная сборка `219ac2d3c560f8e768cada9262455506baf9ded0`, Linux x64, AMD EPYC 7763, лимит cgroup в 4 CPU и 16 ГиБ. Node 24.22.3, Mocha 12.0.3. Проект на [стенде](README.md) с SHA `3a0d8c26d291b5bd9f1974877ecc50739921d6f5`, [манифест и lockfile](../experiments/bench/sprintf/). Взяты папки src, test и зависимости. Исходная и экспериментальная сборки в отдельных рабочих деревьях. У каждого варианта три холодных запуска на свободной машине под одной блокировкой. Перед измерениями по одной пробе на первом id. [Сценарий](harness/perf-mocha-direct.sh), [времена всех 12 прогонов и исходный набор для сверки](../data/bench/profiles/mocha-direct.json). Порядок вариантов по раундам BDCA, CADB, ADBC. Время от старта до выхода CLI в секундах, медиана и [минимум–максимум]. Кандидаты — Survived и NoCoverage.

19 декабря 2026 с 14:53:16 до 15:00:33 UTC. Измерена команда `node ../bin/mootant.js run src/sprintf.js --concurrency 3 --json --all --verbose`. В C и D добавлен `--parallel-units`.

| Вариант | CLI, с | isolated, с | мс/мутант | с/кандидат |
|---|---:|---:|---:|---:|
| A, штатный | 51,50 [51,11–52,81] | 50,29 [49,90–51,60] | 174,0 [172,7–178,4] | 0,63 [0,62–0,64] |
| B, прямой запуск | 35,14 [34,88–37,83] | 33,91 [33,51–36,61] | 118,7 [117,8–127,8] | 0,43 [0,43–0,46] |
| C, только флаг | 32,16 [31,80–33,77] | 30,95 [30,63–32,51] | 108,7 [107,4–114,1] | 0,39 [0,39–0,41] |
| D, прямой с флагом | 25,00 [24,50–25,33] | 23,85 [23,12–24,15] | 84,5 [82,8–85,6] | 0,30 [0,30–0,31] |

**Что доступно сегодня.** В этой серии штатный флаг экономит 37,55% по медианам, без изменений исходников. Цена для пользователя — необходимость убедиться в изоляции одновременных запусков одного файла. У B экономия 31,76%, у D 51,46% относительно A и 22,27% относительно C. У текущего StrykerJS 10.2.0 на [этом стенде](../data/bench/measurements.md) 26,21 [25,03–26,22] с на 290 мутантов в другом окне. Диапазоны D и Stryker пересекаются. Изменены пути проекта, у тестов с зависимостью от cwd возможны дополнительные эффекты.

**Полный контроль.** Сборка и проверка результатов вне таймера. В каждом прогоне один dry run, 28 тестов и три изолированных раунда. Ноль предупреждений и ошибок, ноль попаданий в кэш. Совпали 296 из 296 вердиктов с первым полным холодным запуском из исходной серии, включая id, статус, файл, имя и строку теста, причину и текст замены. 214 Killed, 63 Survived, 19 NoCoverage. Риск для вердиктов direct остаётся high. Условия в патче не исключают настройки в package.json и меняют тип точки входа для заданий с активной мутацией.

## Повтор

После [подготовки стенда](README.md) и `bash window.sh sprintf:m-cold` начни из каталога с `projects/`, `runs/` и `harness/`. Команды создают временные рабочие деревья и копии установленного проекта. Перед запуском нужны свободное окно и базовый коммит проекта на стенде. Повтор ограничен одной серией в новом каталоге. В первичном измерении использован тот же сценарий с явными локальными путями, копии проекта были подготовлены до запуска скрипта.

```bash
set -euo pipefail
bench=$PWD
cd "$(git rev-parse --show-toplevel)"
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
work=$(mktemp -d)
ln -s "$bench" "$work/bench"
git archive "$report" analysis/bench/harness analysis/tools/compare-verdicts.mjs analysis/architecture/verdicts.sh | tar -x -C "$work"
harness="$work/analysis/bench/harness"
for name in plain direct; do
  git worktree add -b experiment/mocha-repeat-"$name" "$work/mocha-$name" 219ac2d3c560f8e768cada9262455506baf9ded0
  (cd "$work/mocha-$name" && SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile)
done
git show "$report:analysis/experiments/perf-mocha-direct.diff" | git -C "$work/mocha-direct" apply -
(cd "$work/mocha-plain" && node_modules/.bin/vite build)
(cd "$work" && flock "$bench/../heavy.lock" bash "$harness/perf-mocha-direct.sh")
mkdir "$work/data"
node "$harness/lib/summarize-mocha-direct.ts" "$work/mocha-fast" "$bench/runs/sprintf.m-cold.1.json" "$work/data/mocha-direct.json"
```
