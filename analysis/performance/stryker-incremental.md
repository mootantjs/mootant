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

## Стабильность отчётов Stryker

### ms

[Результаты и идентификаторы](../data/iteration/ms.json). Снимок, повторы, правка и свежая проверка выполнены с 14:17:56 до 14:19:03 UTC 19 декабря 2026. На всех входах 227 мутантов, из них 194 Killed, 31 Survived и два NoCoverage. И на тёплом повторе, и на изменённом файле Stryker сообщил о повторе **227 из 227**. Повторялись результаты мутаций. Исходные 167 тестов всё равно прошли в каждом запуске. SHA-256 текста исходника из JSON совпадает внутри групп seed и fresh и различается между ними. Изменённая строка 1 не содержит мутанта Stryker, уже следующий оператор `s * 60` на строке 2 остаётся на том же месте. Об изменении исходного файла нельзя судить по строке журнала `Mutants: 0 files changed`.

| Серия, три повтора | Контроль | Различий id, формы и статуса в каждом | Различий файла, имени или позиции теста по повторам |
|---|---|---:|---:|
| cold | seed | 0 | 89 / 69 / 68 |
| warm | seed | 0 | 0 / 0 / 0 |
| edit | fresh | 0 | 89 / 89 / 89 |

Например, id `0` с заменой на `s / 60` в edit остаётся убит тестом `parseStrict(string) should convert from m to ms` из `src/parse-strict.test.ts`. В свежем запуске на том же изменённом коде убийца — `parse(string) should convert from m to ms` из `src/parse.test.ts`. Обе ссылки разрешены. Разные убийцы наблюдаются и при двух новых запусках без изменения кода, поэтому число 89 нельзя истолковать как число неверных вердиктов после правки. Равенство статусов во всех строках установлено. Полного равенства свидетельств об убийстве между edit и fresh нет.

## Отклонённый способ ускорить повтор после правки

В ms изменение `1000` на `1_000` сохраняет число. В ядре Mootant хеш области учитывает точную исходную запись (`core/generate/get-mutant-regions.ts:103`). Хеш участвует в ключе incremental (`core/cache/create-run-cache.ts:243`, `core/cache/create-run-cache.ts:272`). [Пробный патч](../experiments/perf-reject-number.diff) убирает из такого хеша только разделители разрядов в числовых литералах, распознанных парсером. Реальные байты файла, сами мутанты, комментарии и строки не меняются.

[Сценарий](../bench/generation/probe-number.sh) на node:test с двумя входами выполнен 19 декабря 2026, 14:21:34–14:22:06 UTC. В функции diff есть локальная константа marker со значением 1000. Тест проверяет `diff(10, fee) === 10 - fee`. При постоянной комиссии 1 разница между вычитанием и сложением заметна. Во втором тесте комиссия становится нулевой, если `Function.prototype.toString.call(diff)` содержит `1_000`. В обоих случаях программа до мутации проходит проверку.

[Результаты](../data/iteration/number.jsonl) для арифметической замены на `a + b`, id `qk511mt01mcq`. Перед правкой в обоих случаях Killed. Столбец «Физически» показывает выход `node --test` после внесения замены в файл без инструмента.

| После правки | База с incremental | Опыт с incremental | Без кэша | Физически |
|---|---|---|---|---:|
| Постоянная комиссия | Killed, пересчёт | Killed из кэша | Killed | 1 |
| Тест читает исходник | Survived, пересчёт | **Killed из кэша** | Survived | 0 |

[Строгое сравнение](../tools/compare-verdicts.mjs) подтвердило одну ошибку статуса, файла, теста и причины во втором сценарии у патча. Изменился текст самой функции, а вызовы и тесты остались прежними. Отождествлять записи даже одного числового литерала во всех проектах небезопасно. Ускорение отклонено до замеров времени. Этот контрпример относится к экспериментальной правке Mootant. Вывода о поведении Stryker на нём нет.

Для повтора из клона ветки анализа запусти команды в выделенном каталоге.

```sh
set -eu
review=$PWD/analysis
lab=$(mktemp -d)
for variant in base number; do
  git worktree add --quiet -b "experiment/recheck-number-$variant" "$lab/$variant" 219ac2d
  (
    cd "$lab/$variant"
    if [ "$variant" = number ]; then git apply "$review/experiments/perf-reject-number.diff"; fi
    SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
    pnpm build
  )
done
(cd "$lab/base" && bash "$review/bench/generation/probe-number.sh" . "$lab/number" "$lab/out")
```
