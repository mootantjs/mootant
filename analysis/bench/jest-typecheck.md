# Подготовка TypeScript во время тестов Jest

Цель — перекрыть вычисления, не пропуская проверку типов. На `ms` 12 выживших и медиана времени на последнюю фазу 3,56 с в [холодной серии](../data/bench/measurements.md). В ядре тесты и закрытие сессии происходят до проверки (`core/run-mutants.ts:522`, `core/run-mutants.ts:527`, `core/run-mutants.ts:555`). Типы проверяются только при наличии подходящих выживших и tsconfig. Собственная версия TypeScript проекта загружается в `core/typecheck/check-survivor-types.ts:129`. При создании сервиса `find` строит программу, а проверка исходного файла запускает сбор диагностик (`core/typecheck/create-type-checker.ts:203`, `core/typecheck/check-survivor-types.ts:207`).

## Условия

[Первый прототип](../experiments/bench/PERF-24-ahead.diff) для одного неизменного исходника TS запускает дополнительный поток Node после открытия сессии при явном условии стенда. Поток не исполняет тестов, в тестовом пуле по-прежнему три слота. В распоряжении всей команды те же четыре CPU. Дополнительная занятость процессора и увеличение памяти могут замедлить тесты. Риск для вердиктов high, трудоёмкость L или больше. Более ранняя загрузка кода локального компилятора тоже наблюдаема, в частности при отсутствии выживших в финале.

В потоке строится обычный языковой сервис, проверяется исходный текст и восстанавливается исходник. Только после сохранения результатов исполнения в кэш передаётся фактический набор выживших. Основная функция повторяет проверку исходника и проверяет изменённый текст в обеих формах по штатному правилу (`core/typecheck/check-survivor-types.ts:324`, `core/typecheck/check-survivor-types.ts:326`). Для эксперимента записываются ответы на обращения к файловой системе во время подготовки и чтение компилятора. До и после проверки ответы сопоставляются повторно. При изменении данных, неподдерживаемом разрешении пути или ошибке транспорта остаётся обычный путь. Это узкий опыт с закреплённым компилятором и локальными файлами. Нет доказательства полноты наблюдений за произвольными плагинами, кодом компилятора и конкурентной записью в дерево.

Стенд и версии как в [серии с очередью](jest-parallel.md). `ms`, Node 24.22.3, Jest 30.0.5, ts-jest 29.4.0, TypeScript 5.8.3, StrykerJS 10.2.0, 4 CPU, AMD EPYC 7763, 16 ГиБ, Linux x64, 19 декабря 2026. Все участники обрабатывают `src/index.ts` при конкурентности 3. У Mootant уже применены PERF-23 и PERF-21, явный `--parallel-units`, без `--fast`, с подтверждениями и штатной проверкой типов. У Stryker [конфигурация стенда](harness/projects/ms/stryker.json) с [установленными параметрами](harness/lib/make-stryker-config.mjs), `coverageAnalysis: perTest`, `incremental: false`. Каждый запуск в новой временной папке при пустом `node_modules/.cache`. Запуски последовательные под одной блокировкой. Время полного CLI в секундах, медиана и [минимум–максимум].

## Первая попытка

[Сценарий](harness/perf-jest-ahead.sh), 15:14:59–15:18:19 UTC, три раунда ABC, BCA, CAB. A — [база](../data/bench/profiles/jest-ahead.json) 22,59 [22,29–23,15], B — прототип 22,44 [22,18–23,63], C — [Stryker](../data/bench/profiles/jest-ahead-stryker.json) 20,83 [20,02–21,13]. В шести запусках Mootant все 144 вердикта совпали по полному id, статусу, файлу, имени, строке и причине, 295 заданий и score 90,97. Совпали четыре вердикта на тестовом окружении Jest и 12 на матрице четырёх адаптеров. По отдельной [сверке отчётов Stryker](harness/lib/summarize-race.ts) у всех 227 мутантов одинаковые замены и статусы в трёх запусках. После сопоставления идентификаторов убивших тестов с конкретными файлами и именами их списки отличались от первого запуска у 73 и 60 мутантов соответственно. Это наблюдение о свидетелях внутри Stryker. Множества замен инструментов различаются.

**Что пошло не так.** Ни в одном запуске B не появился [маркер результата потока](../data/bench/profiles/jest-ahead-controls.json). В контроле с изменением декларации появилась метка окончания подготовки. Значит, поток начинал работу, а итоговое решение оставалось за штатной поздней проверкой. Между потоками передавался весь результат, содержащий `mutators` (`types/run/run-result.d.ts:47`, `types/mutator/registered-mutator.d.ts:18`). В них есть методы создания правил (`types/mutator/mutator.d.ts:15`). Проверка после сборки возвращает `DataCloneError`. Время B здесь характеризует попытку с резервным путём и ничего не говорит о цене успешно переданного результата.

```bash
node --input-type=module - <<'JS'
import { MessageChannel } from 'node:worker_threads'
import { booleanLiteral } from './dist/core/mutators/boolean-literal.js'
let { port1, port2 } = new MessageChannel()
try {
  port1.postMessage({ mutators: [{ mutator: booleanLiteral }] })
} catch (error) {
  console.log(error.name)
}
port1.postMessage({ mutators: [] })
port1.close()
port2.close()
JS
```

## Контроль прогретого Jest

Отдельная проверка использует те же изменения в Jest и [фикстуру BUG-907](../tools/adapter-oracle/workers.sh). Jest 30.5.2 в рабочем дереве Mootant, два слота, `--parallel-units`, код на JS без типов. В обоих [отрицательных контролях](../data/bench/profiles/jest-lane-controls.json) один и тот же мутант `zj8tndyv86qs` получил неправильный вердикт и был так же неверно прочитан из кэша. В kill он убит вместо выживания, общий score 100. В mask он выжил вместо убийства, score 50. В свежих процессах score 75 и совпадение с физическими заменами всех четырёх мутантов в обоих случаях. Проверка типа не исправляет перенос состояния. Этот результат ограничивает интерпретацию всех чисел для прогретого Jest. Дефект уже есть в исходной версии, см. [промпт](../prompts/BUG-907.md).

## Повтор

Выполни команды в оболочке из [раздела «Повтор» по очереди Jest](jest-parallel.md), после подготовки дерева `cache`. Вариант с прогревом выполняется с дополнительным потоком только при `MOOTANT_AUDIT_AHEAD=1`. Скрипт включает эту переменную самостоятельно. Путь для синхронизации отрицательного контроля `JEST_TYPE_PROBE_SIGNAL` передаётся только в отдельной фикстуре.

```bash
prepare_jest_trial ahead PERF-23 PERF-21 PERF-24-ahead
(cd "$work/ahead" && flock "$bench/../heavy.lock" bash "$harness/perf-jest-ahead.sh" "$bench" "$work/cache")
(cd "$work/ahead" && flock "$bench/../heavy.lock" bash "$harness/perf-lane-control.sh" "$work/lane-control" 2)
node "$harness/lib/summarize-lane-control.ts" "$work/lane-control" "$work/data/jest-lane-controls.json"
node "$harness/lib/summarize-prototypes.ts" "$work/data" "$work/ahead/ahead-results"
node "$harness/lib/summarize-ahead.ts" "$work/ahead/ahead-results" "$work/data/jest-ahead-controls.json"
node "$harness/lib/summarize-race.ts" "$work/ahead/ahead-results" "$work/data/jest-ahead-stryker.json"
```
