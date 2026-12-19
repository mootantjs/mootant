# Повтор на тех же тестах и повтор после правки

Дополнение к [основному стенду](../04-performance.md). Разработчик ждёт ответа на следующую правку, поэтому одного сравнения холодных запусков мало. Для сравнения берём полную команду на неизменённой программе, затем на той же программе с одной правкой. В обоих случаях возвращается отчёт по всему прежнему набору файлов. `--since` решает другую задачу и в это сравнение не входит.

## Условия

[Общий стенд](../bench/README.md), [машина](../00-baseline.md) Linux x86-64, AMD EPYC 7763, квота 4 CPU, 16 GiB. Node 24.22.3, StrykerJS и плагины 10.2.0, Mootant 0.5.0 (`219ac2d3c560f8e768cada9262455506baf9ded0`). Один файловый охват, конкурентность 3. У Stryker `coverageAnalysis: perTest`, единственный репортёр JSON и нет дополнительного checker. У Mootant `--all --json --verbose` и штатная проверка типов выживших в TS. В ms это дополнительная работа. Испытания разделяет общий flock для нагрузочных задач. Порядок серий фиксирован, файловый кэш ОС не сбрасывался.

| Проект | Стенд | Вход | Изменение |
|---|---|---|---|
| [ms](https://github.com/vercel/ms/tree/4ff48cec099f0514c3e9bbca18706c9c21122bfb) | [Jest 30.0.5, ts-jest 29.4.0](../bench/harness/projects/ms/project.sh), TypeScript 5.8.3 | [src/index.ts](../bench/harness/projects/ms/stryker.json), 167 тестов | [Разделитель разрядов](../bench/harness/projects/ms/edit.patch), `1000` → `1_000` в верхнеуровневой константе |
| [sprintf-js](https://github.com/alexei/sprintf.js/tree/3a0d8c26d291b5bd9f1974877ecc50739921d6f5) | [Mocha 12.0.3](../bench/harness/projects/sprintf/project.sh) | [src/sprintf.js](../bench/harness/projects/sprintf/stryker.json), 28 тестов | [Лишняя пара скобок](../bench/harness/projects/sprintf/edit.patch) вокруг `argv \|\| []` в `vsprintf` |

Правки выбраны для сравнения стратегий инвалидации. Обе сохраняют арифметику и ветвление, меняя запись программы. Такой опыт мало говорит об изменении бизнес-логики или ожидаемых значений в тестах. Нельзя переносить относительную скорость на каждый рабочий diff.

### Воспроизведение

Из [подготовленного стенда](../bench/README.md) нужны `projects/` с установленными пакетами, все три исходных `s-cold`, `m-cold`, `m-warm` и `m-edit-inc` в `runs/`. [Сценарий](../bench/harness/stryker-incremental.sh) копирует для каждого проекта ветку `bench/base` и её node_modules в отдельное дерево. Оба инструмента используют тот же [таймер](../bench/harness/lib/measure.ts) до полного выхода Node. Логи, патчи, копирование отчётов, восстановление снимков и подготовка зависимостей во время команд не входят. При замерах установлен `BENCH_HARDLINK=1` для неизменяемых пакетов на одной файловой системе. Каталоги кэшей и отчётов у каждого запуска свои. По умолчанию сценарий копирует все пакеты обычным способом.

```sh
# Из клона ветки анализа. BENCH указывает на каталог с projects и runs.
set -eu
home=$PWD/analysis/bench
lab=$(mktemp -d)
mkdir "$lab/data"
for project in ms sprintf; do
  git worktree add -b "experiment/stryker-incremental-$project" "$lab/$project" 219ac2d
  (cd "$lab/$project" && bash "$home/harness/stryker-incremental.sh" "$BENCH" "$project")
  (cd "$lab/$project" && bash "$home/harness/mootant-edit-fresh.sh" "$BENCH" "$project")
  python3 "$home/report/stryker-incremental.py" "$lab/$project/runs" "$lab/data/$project.json"
done
python3 "$home/report/development.py" "$BENCH/runs" "$lab/data"
```

- **Cold.** Три опубликованных измерения стандартного [сценария](../bench/harness/point.sh). В него не подмешивается подготовка отдельного снимка Stryker.
- **Warm.** У Mootant каждой команде передан один и тот же снимок первого холодного запуска. У Stryker отдельная начальная команда `run stryker.bench.json --incremental --incrementalFile reports/bench/incremental.json` должна сначала записать файл для reuse. Её результат сохранён как seed. Перед каждым из трёх повторов восстанавливается именно он.
- **Edit.** Применяется один и тот же edit.patch. У Mootant добавлен `--incremental`. У Stryker восстановление прежнего seed и команда те же, что для warm. В конце отдельная свежая команда без incremental на изменённом исходнике проверяет статусы Stryker. Времена одиночных контролей seed и fresh в сравнении скоростей не участвуют.

[Проверка отчётов](../bench/report/stryker-incremental.py) сопоставляет id по каждой паре запусков одного инструмента. В [коде Stryker 10.2.0](https://unpkg.com/@stryker-mutator/core@10.2.0/dist/src/mutants/incremental-differ.js) строки 16–29 описывают локальность id в рамках одного отчёта. Поэтому для равного исходника дополнительно проверяются файл, диапазон, мутатор и замена. Тесты из killedBy разрешаются через testFiles в том же JSON и сверяются по файлу, имени и координатам, если они есть. Неразрешённая ссылка учитывается отдельно. Число повторно использованных результатов берётся из отчёта самого Stryker в stdout, строки 160–167 того же модуля. [Сборка таблицы](../bench/report/development.py) для Mootant отдельно сравнивает полный id, статус, killedIn, cause и killedBy внутри каждой тройки. Дополнительно в [отдельном сценарии](../bench/harness/mootant-edit-fresh.sh) для Mootant на том же изменённом исходнике выполняется один `--no-cache`, сохраняется отчёт и применяется [строгое сравнение](../tools/compare-verdicts.mjs) с каждым из трёх m-edit-inc. Для m-warm сверка идёт с m-cold.1. Результаты этих сравнений сохраняются как mootantControls. Время одиночного `--no-cache` в оценке скорости не используется.
