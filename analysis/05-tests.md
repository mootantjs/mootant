# 5. Тесты самого проекта

На [базе декабря](00-baseline.md) тестовая инфраструктура уже умеет сопоставлять обычный запуск раннера с физической мутацией на четырёх адаптерах. Самый полезный следующий шаг — проверить случай, когда дефект виден **только второму тестовому файлу**, и отдельно случай повторного прогона **после изменения только теста**. Первый влияет на выбор файлов. Второй проверяет, можно ли доверять сохранённому вердикту. Общий эталон пока берёт один тест на каждый файл исходника и выключает кэш (`test/helpers/observe-contract.ts:320`, `test/helpers/run-both-ways.ts:64`).

## 5.1. Цена сопровождения

[Ноябрьские числа](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/05-tests.md#L63-L68) сопоставлены с декабрём [тем же подсчётом строк](data/tests/line-kinds.txt). Одна завершающая пустая строка входит в счёт каждого файла, который заканчивается LF. Выборка — отслеживаемые `.ts` без деклараций для `core`, `cli`, `adapters` и отдельно тесты без `test/fixtures`. Фикстуры, сгенерированная сборка, CSS и сайт в сравнение не входят.

| Группа | Файлы в ноябре → декабре | Строки в ноябре → декабре | Изменение строк |
|---|---:|---:|---:|
| Реализация | 653 → 955 | 59 924 → 91 678 | +53,0% |
| Тесты `.test.ts` | 637 → 941 | 81 819 → 171 509 | +109,6% |
| Общие хелперы тестов | 59 → 95 | 4 784 → 8 396 | +75,5% |

Тесты с хелперами выросли с 1,45 до 1,96 строки на строку реализации. Из прироста 89 690 строк собственно тестов 40 627 приходятся на файлы Jest и Mocha в нынешней структуре. Это 45,3% разницы, но прямую атрибуцию по коммитам я не делал. Самые большие файлы по строкам относятся к ядру — 5 239 у `test/core/generate/generate-file-mutants.test.ts:1`, 2 925 у `test/core/run-mutants.test.ts:1`, 2 297 у `test/core/run/apply-isolated-result.test.ts:1`. Срез по папкам и первая десятка — [coupling.json](data/tests/coupling.json).

### Что сломается при переносе модулей

[Скрипт графа](tools/tests/test-coupling.ts) сохраняет ноябрьскую идею сопоставления теста с модулем по пути. Для `index.warm-safety-edges.test.ts` он также пробует `index.ts`. Статические импорты и реэкспорты без типов и динамические импорты с литералом разобраны через oxc-parser. Внутренние моки с литералом выделены отдельно и включены в подсчёт связей. Вычисляемые пути и обращения без импорта этим путём не обнаружить. Входом считаю один из 13 файлов сборки (`vite.config.ts:366`). Внутренним считаю файл, который остальная реализация импортирует только в его папке или подпапках. Это характеристика связей по каталогам, без вывода о публичности API npm.

| Класс файла | Файлы реализации | Зеркальные тесты | Их строки | Файлы с моками внутренних модулей |
|---|---:|---:|---:|---:|
| Вход сборки | 13 | 30 | 18 387 | 20 |
| Используется за пределами папки, один импортёр | 136 | 133 | 33 840 | 13 |
| Используется за пределами папки, несколько | 262 | 254 | 29 820 | 12 |
| Внутренний, один импортёр | 316 | 312 | 71 124 | 31 |
| Внутренний, несколько | 228 | 212 | 18 338 | 6 |

У 918 тестовых файлов из 941 есть прямая ссылка на свой модуль. Для 621 файла он даёт единственную прямую связь с реализацией. При переименовании понадобится обновить пути. Для 312 тестов одиночных помощников есть отдельный риск при сокрытии экспортов — 71 124 строки теряют прямую точку вызова. По одному графу нельзя сказать, сколько проверок сохранят силу через внешний API. Массово удалять такие тесты оснований нет.

Напротив, все 20 зеркал самих мутаторов в `test/core/mutators` идут через хелперы. Например, `test/core/mutators/comparison-operator.test.ts:18` проверяет ожидаемые замены на фрагментах кода. `test/helpers/run-mutator.ts:86` генерирует мутанты и парсит результат их применения. Изменение внутреннего расчёта плана при том же наблюдаемом результате эту проверку сохраняет.

[Ноябрьская выборка моков](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/05-tests.md#L138-L144) выросла с 35/637 до [82/941](data/tests/mocks.txt) файлов с `vi.mock` или `vi.doMock` по относительному пути. Это 5,5% → 8,7%. В декабре 172 таких вызова, из них 105 на соседа в той же папке. Часто мок лишь считает вызовы. Например, `test/adapters/jest/index.equivalence.test.ts:22` вызывает подлинный `runOnWorker` через `vi.fn`. Считать все 82 файла проверками подменённой бизнес-логики было бы ошибкой.

Две поправки к старому скрипту действительно понадобились. Ноябрьский `test-coupling.mjs` на текущем дереве насчитал 8 входов и 100 якобы неиспользуемых реализацией файлов. Он включал декларации и пропускал встроенные бандлы (`adapters/jest/write-worker-files.ts:6`, `cli/html/format-html-report.ts:4`, `vite.config.ts:157`). После разбора тех импортов и чтения актуальных точек входа вне графа среди 955 файлов нет ни одного. Динамические импорты с вычисляемым именем всё ещё надо проверять отдельно.

### Связь с архитектурой

| Изменение | Измеримая цена | Что сохранить |
|---|---|---|
| ARCH-01, разделение адаптеров с батчами и без | 20 разных файлов в `test/` с путями двух типов (`types/adapter/test-adapter.d.ts:36`, `types/adapter/adapter-session.d.ts:34`), 12 файлов упоминают `runBatch`, множества пересекаются. Три теста требуют существования и отказа метода для неподдерживаемого режима (`test/adapters/jest/start-jest-session.test.ts:817`, `test/adapters/mocha/start-mocha-session.test.ts:314`, `test/adapters/node-test/start-node-test-session.test.ts:222`). | Менять эти три ожидания вместе с контрактом и обёрткой `test/helpers/record-adapter.ts:92`. После сужения типов проверять доступность метода и выбор обычного режима на неподдерживающем адаптере. |
| ARCH-02, валидация индексов | Один прямой тестовый импорт. `test/core/run/apply-isolated-result.test.ts:38` уже меняет факты по раундам. | Добавить в тот же механизм две перестановки противоречивых фактов. Проверить одинаковый отказ и отсутствие записи в кэш. |
| ARCH-05, общие запасные процессы | У `createSpareProcesses` четыре прямых тестовых импортёра, три с моками (`test/adapters/node-test/index.test.ts:60`, `test/adapters/mocha/run-isolated.test.ts:27`, `test/adapters/node-test/run-isolated.test.ts:23`). | Перенести точную последовательность `take` к общему модулю (`test/adapters/mocha/run-isolated.test.ts:393`, `test/adapters/node-test/run-isolated.test.ts:587`). Сохранить завершение при исключении, перезапуск после зависания и специфический для node:test повтор без bail после todo (`test/adapters/mocha/run-isolated.test.ts:440`, `test/adapters/node-test/run-isolated.test.ts:430`). |

Числа — область ревью. Обязательные правки зависят от конкретной реализации. Смену типов стоит проверять и в `test/helpers`, перенос функции в тот же модуль может лишить мок точки перехвата. Сравнивать до и после стоит по полным id, статусу и файлу, убившему мутант, сохраняя 100% покрытия по всем четырём порогам (`vitest.config.ts:56`).

## 5.2. Что проверяют сразу все адаптеры

Фикстура общая. `test/helpers/copy-contract-fixture.ts:49` копирует `src` и `lib`, затем файлы одного раннера и ссылки на его пакеты. Набор вызывается из `test/adapters/vitest/index.contract.test.ts:8`, `test/adapters/node-test/index.contract.test.ts:94`, `test/adapters/jest/index.contract.test.ts:64` и `test/adapters/mocha/index.contract.test.ts:36`. Для Jest 29/30 и Mocha 10/11/12 это отдельные проекты Vitest (`vitest.config.ts:39`, `vitest.config.ts:47`), CI запускает их отдельными заданиями (`.github/workflows/test.yml:294`, `.github/workflows/test.yml:305`).

Определено 14 сценариев. Они охватывают покрытие, setup, вердикты, fast, parallel units, запрет наложения, ошибки загрузки и хуков, два типа таймаута, зависание, крах, повтор после внешнего сбоя и отмену (`test/helpers/describe-adapter-contract.ts:145`, `test/helpers/describe-adapter-contract.ts:218`, `test/helpers/describe-adapter-contract.ts:246`, `test/helpers/describe-adapter-contract.ts:274`, `test/helpers/describe-adapter-contract.ts:313`, `test/helpers/describe-adapter-contract.ts:343`, `test/helpers/describe-adapter-contract.ts:382`). Применимость проверяется до регистрации (`test/helpers/describe-adapter-contract.ts:444`). Только Vitest объявляет `batch`. Параллельные юниты поддерживают все, кроме Jest (`adapters/vitest/index.ts:20`, `adapters/node-test/index.ts:23`, `adapters/mocha/index.ts:22`, `adapters/jest/index.ts:24`). Отмена исключена на Windows и вне главного потока (`test/helpers/describe-adapter-contract.ts:396`).

В основном сравнении 11 мутаций четырёх файлов. Исходный запуск обязан пройти, состав сверяется по явным описаниям, а статусы допускаются только Killed или Survived (`test/helpers/describe-adapter-contract.ts:107`, `test/helpers/describe-adapter-contract.ts:485`). Это важно, потому что общий классификатор объединяет NoCoverage и Survived (`test/helpers/classify-verdict.ts:14`). Поддерживаемые ускоренные режимы берут те же физические вердикты (`test/helpers/observe-contract.ts:330`, `test/helpers/observe-contract.ts:520`).

**Зелёный общий набор допускает пять известных отклонений** по парам «адаптер × сценарий». Для каждой целевое поведение проверяет `it.fails`, а соседний обычный тест фиксирует нынешний результат. Если адаптер приведут к контракту, первое ожидание перестанет выполняться, тогда надо удалить обе части исключения (`test/helpers/describe-adapter-contract.ts:444`, `test/helpers/describe-adapter-contract.ts:455`, `test/helpers/describe-adapter-contract.ts:466`).

| Адаптер | Что зафиксировано | Целевое ожидание |
|---|---|---|
| Jest | Ошибка `beforeAll` записана как провал первого теста, его же называют при таймауте (`test/adapters/jest/index.contract.test.ts:23`, `test/adapters/jest/index.contract.test.ts:43`). | Не приписывать попытку тесту, который не стартовал. Сообщение и признак таймаута хука передавать отдельно (`test/helpers/describe-adapter-contract.ts:274`, `test/helpers/describe-adapter-contract.ts:294`). |
| node:test | Бюджет собственного таймаута, общее сообщение вместо сообщения хука, Killed при таймауте хука. Последний случай уже помечен BUG-604 (`test/adapters/node-test/index.contract.test.ts:26`, `test/adapters/node-test/index.contract.test.ts:47`, `test/adapters/node-test/index.contract.test.ts:66`). | Учитывать собственный таймаут и различать ошибку и истечение времени (`test/helpers/describe-adapter-contract.ts:313`, `test/helpers/describe-adapter-contract.ts:294`). |

Это уже известные расхождения. Новые BUG-номера им не назначаю.

## 5.3. Проверка границы физического эталона

Есть узкое предположение. `test/helpers/observe-contract.ts:26` оставляет четыре именованных теста, а `test/helpers/observe-contract.ts:320` предлагает физическому эталону лишь одноимённый файл для каждой мутации. Именно этот список получает дочерний процесс (`test/helpers/run-reference.ts:120`). Поэтому при добавлении другого теста, достигающего той же функции, надо отдельно расширить эталон. У штатной фикстуры сейчас на такой второй файл расчёта нет.

**Проверено физической заменой** на Node 24.22.3 и Linux в `experiment/second-consumer-2026-12`. Взял `test/fixtures/contract/src/price.js:2` и `test/fixtures/contract/node-test/test/price.test.js:13`. Добавил второй файл с утверждением `isFree(1) === false`. В копии заменил `price <= 0` на уже ожидаемый мутант `price <= 1` (`test/helpers/describe-adapter-contract.ts:110`). Никакого кода Mootant во время этих четырёх запусков Node нет. [Журнал](data/tests/second-consumer.tsv) и [diff](experiments/second-consumer.diff).

| Версия | Выбор по basename, цены 0 и 5 | Оба файла, добавлена цена 1 |
|---|---|---|
| Исходник | 2 passed, exit 0 | 3 passed, exit 0 |
| Физическая мутация | 2 passed, exit 0 | 2 passed, 1 failed, exit 1 |

Одна дополнительная проверка меняет вердикт. Это контроль полноты эталона для будущей фикстуры. Ошибку рабочего адаптера такой опыт не доказывает. [TEST-01](prompts/TEST-01.md) добавит этот случай отдельно, с эталоном по обоим файлам и контролем без второго читателя. Цена M. Не нужно умножать 11 обычных эталонных запусков на все файлы большого проекта.

**Другая граница — кэш.** У сравнительных запусков явно выставлены `typecheck: false` и `cache: false` (`test/helpers/run-both-ways.ts:63`). У отдельных сценариев кэш также выключен (`test/helpers/observe-contract.ts:301`, `test/helpers/observe-contract.ts:370`, `test/helpers/interrupt-hung-unit.ts:125`). У раннеров есть собственные содержательные проверки, например `test/adapters/jest/index.cache.test.ts:907`, `test/adapters/mocha/index.cache.test.ts:824`, `test/adapters/vitest/index.cache.test.ts:970`, `test/adapters/node-test/index.test.ts:1776`. Общий сценарий нужен для единообразной защиты от старого вердикта после изменения теста. Подтверждённое расхождение всех адаптеров при смене окружения разобрано в [BUG-926](prompts/BUG-926.md).

[TEST-02](prompts/TEST-02.md) предлагает ограниченную проверку на неизменной функции. После повторного использования вердикта изменить только проверяемое число в тесте, затем вернуть. Требовать согласия с физическими прогонами в обе стороны и фактического попадания при неизменных входах. Взять отдельную копию без файлового замка. Исходная фикстура намеренно добавляет 300 мс и пишет `lock.log` (`test/fixtures/contract/lib/hold.js:36`, `test/fixtures/contract/lib/hold.js:44`), а дерево проекта входит в проверку снимка (`core/cache/hash-project-tree.ts:49`). Это мешает отличить повторное использование от нового dry run.

## 5.4. Воспроизведение и время

Статику раздела 5.1 можно повторить в отдельном рабочем дереве по SHA базы с установленными зависимостями. Скрипты `line-kinds` и `mocks` из прошлого анализа отработали без изменений. Старый `test-coupling` заменён в этой ветке.

```sh
git fetch origin analysis/2026-12
review=$(git rev-parse FETCH_HEAD)
out=$(mktemp -d)
git archive "$review" analysis/tools/tests | tar -x -C "$out"
git fetch origin analysis/2026-11
git archive FETCH_HEAD analysis/tools/tests/line-kinds.mjs analysis/tools/tests/mocks.mjs | tar -x -C "$out"
node "$out/analysis/tools/tests/line-kinds.mjs" .
node "$out/analysis/tools/tests/mocks.mjs" .
node "$out/analysis/tools/tests/test-coupling.ts"
git show "$review":analysis/experiments/second-consumer.diff | git apply
bash second-consumer.sh
```

Сценарий замеров запускается в другой, чистой копии. [stages.sh](tools/tests/stages.sh) выполняет каждый из восьми `test:*` по три раза, пишет логи и отчёты на уровень выше рабочего дерева (`package.json:81`). Для запуска нужен Bash с `flock` и пустой каталог для результатов. Выполнить `bash "$out/analysis/tools/tests/stages.sh"`, затем `node "$out/analysis/tools/tests/summarize-runs.ts" ../stages.log ../unit-{1,2,3}.json`. [Агрегатор](tools/tests/summarize-runs.ts) считает медиану и крайние значения. Для случаев с одинаковым названием сохраняется порядковый номер, коллизии выписаны отдельно. Статус missing требует проверки состава запуска, падение одного и того же теста во всех сериях само по себе не доказывает нестабильность.

Длительность Vitest в JSON для файла измеряется от первого до последнего теста. У разных файлов эти отрезки перекрываются. У общих сценариев `once` переиспользует Promise (`test/helpers/observe-contract.ts:668`), поэтому первая проверка покрытия включает и работу для последующих проверок (`test/helpers/observe-contract.ts:425`). Сократить её можно только с учётом всей группы. Общее время `pnpm test` и время одного запуска по этапам надо читать раздельно в [базовой линии](00-baseline.md).

## 5.5. Пять проверок дочерних процессов на Linux

В полном `pnpm test` на [машине декабря](00-baseline.md) упали пять проверок завершения дочернего процесса. В каждой после выхода родителя тест ждёт, что `process.kill(pid, 0)` начнёт бросать исключение. На Linux завершившийся процесс может остаться в таблице процессов со статусом `Z`, пока кто-либо не заберёт его код завершения через `wait`. У него ещё есть PID и проверка сигналом 0 может вернуть успех ([kill(2)](https://man7.org/linux/man-pages/man2/kill.2.html), [waitpid(2)](https://man7.org/linux/man-pages/man2/waitpid.2.html)). В контейнере PID 1 занимает `tail`.

| Тест | Проверка наличия PID | Где ждут завершения |
|---|---|---|
| node:test, запасной процесс | `test/adapters/node-test/index.test.ts:1385` | `test/adapters/node-test/index.test.ts:1410` |
| Vitest, свободный воркер | `test/adapters/vitest/create-forks-pool.test.ts:629` | `test/adapters/vitest/create-forks-pool.test.ts:654` |
| Jest, потомок хоста | `test/adapters/jest/start-jest-host.test.ts:100` | `test/adapters/jest/start-jest-host.test.ts:281` |
| Jest, потомок воркера | `test/adapters/jest/start-worker.test.ts:90` | `test/adapters/jest/start-worker.test.ts:393` |
| Jest, остаток группы | `test/adapters/jest/wait-for-jest-exit.test.ts:40` | `test/adapters/jest/wait-for-jest-exit.test.ts:95` |

Это новые тесты по сравнению с [ноябрьской базой](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/00-baseline.md#L3-L5). Поиск пяти заголовков в `170ec52` пуст. [BUG-601](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bug-prompts/BUG-601.md#L314-L315) различал живой процесс и `Z` при прерывании CLI. Две нынешние проверки прерывания уже фильтруют `Z` через `ps` (`test/cli/index.interrupt.test.ts:205`, `test/helpers/interrupt-hung-unit.ts:294`). Критерий можно переиспользовать.

**Причина подтверждена.** На [той же машине](00-baseline.md) с Python 3.12.14 и procps-ng 4.0.4 сравнил два способа собрать статус потомка. [Наблюдатель](experiments/TEST-03/observe.diff) на Linux принимает осиротевших потомков своего запуска через `PR_SET_CHILD_SUBREAPER`. В варианте `immediate` он делает `waitpid`, когда замечает `Z`, в `delayed` забирает статус после выхода Vitest. Так можно воспроизвести поведение контейнера без собирающего статусы init и не оставлять в нём новые зомби. Первый запуск наблюдателя оборвался из-за отсутствия `/proc/*/task/*/children`. Ниже результаты повторного опыта с PPID из `/proc/*/stat`.

[На исходниках базы](data/tests/reaper/baseline.jsonl) с 12:43:01 до 12:44:15 UTC 19 декабря 2026 года запускал по одному тесту без coverage. Команда для node:test — `pnpm exec vitest run test/adapters/node-test/index.test.ts -t 'ends a spare process'`. При отложенном сборе **7 падений из 7** на тех же пяти строках, при быстром **7 успешных из 7**. В каждом режиме было три повтора node:test и по одному для остальных строк таблицы. В каждой паре менялся только момент сбора статуса. Такое различие воспроизводится по условию окружения и само по себе не доказывает случайной нестабильности тестов.

Например, для PID 236177 известен путь к файлу пробы и переход от сна у родителя 236170 к `Z` у наблюдателя 236041. Сигнал 0 прошёл, после завершения теста процесс ещё в таблице, `wait` вернул код 0. Все шесть процессов node:test вышли с кодом 0 без обнаруженного маркера загрузки. Это согласуется с выходом при закрытии канала (`adapters/shared/preload/read-unit.ts:35`). Маркер важен, поскольку в исходном тесте падающее ожидание стоит **до** проверки загрузки (`test/adapters/node-test/index.test.ts:1410`, `test/adapters/node-test/index.test.ts:1411`). У Jest получен SIGKILL во всех шести случаях. У воркера Vitest получены SIGKILL и код 1. Тест проверяет прекращение работы, конкретного кода для этого воркера не требует (`test/adapters/vitest/create-forks-pool.test.ts:654`).

[Первый вариант](experiments/TEST-03/first.diff) сначала проверял наличие PID сигналом 0, затем фильтровал `Z` в снимке `ps`. [Прошло 9 из 10 проверок](data/tests/reaper/first.jsonl) в окне 12:36:42–12:37:13 UTC. В режиме `immediate` Vitest упал, хотя к его выходу PID исчез. Порядок допускает гонку. Пусть между вызовами `Z` исчезает. Сигнал уже прошёл, в снимке нет строки `Z` и проверка возвращает «жив». Конкретный момент переключения между двумя вызовами не трассировался. [Контроль с живым процессом](data/tests/reaper/first-live.jsonl) сработал.

[Исправленный прототип](experiments/TEST-03/guard.diff) распознаёт `Z` в снимке, затем проверяет исчезновение PID и считает признаком отсутствия только `ESRCH`. [Прошло 12 из 12](data/tests/reaper/guard.jsonl) с 12:49:13 до 12:49:44 UTC. Это обе конфигурации для каждого из пяти тестов и ещё два повтора Vitest с быстрым сбором. [Отрицательный контроль](experiments/TEST-03/live.diff) заменяет preload на четырёхсекундный таймер. При выходе Vitest ребёнок [ещё спал, тест упал](data/tests/reaper/live.jsonl) и затем наблюдатель забрал статус. Увеличивать таймауты не пришлось. Проверены ESLint, Prettier и cspell на изменённых файлах. Полный набор с этим прототипом не запускался.

[TEST-03](prompts/TEST-03.md) содержит команды повторения. Область исправления — эти пять тестов. Снимок `ps` требует внешней программы и дополнительного процесса при каждом вызове, что важно для часто повторяемых проверок. Сам сбор статусов остаётся обязанностью родителя или init. Завершившиеся дети в этих сценариях отличаются от [живого потомка при прерывании Vitest](prompts/BUG-936.md).

## 5.6. umask и тест изоляции Jest

В `test/adapters/jest/worker/create-state-guard.test.ts:417` ожидается изменение маски на 0077. Если родитель уже задал её, значение осталось тем же. Проверка в `adapters/jest/worker/create-state-guard.ts:109` и `adapters/jest/worker/create-state-guard.ts:130` обоснованно не сообщает об изменении. Это детерминированная зависимость теста от окружения. Снижать защиту процесса, чтобы тест стал зелёным, опасно.

| Унаследованная маска | Исходный тест, exit | С [патчем](experiments/umask.diff), exit |
|---|---:|---:|
| 0077 | 1 | 0 |
| 0022 | 0 | 0 |
| 0027 | 0 | 0 |

[Результаты](data/tests/umask.log). Запускать в отдельных subshell, подставляя маску из таблицы — `(umask 0077 && pnpm exec vitest run test/adapters/jest/worker/create-state-guard.test.ts -t 'reads a mask left changed')`. Поправка выбирает отличное значение и гарантирует возврат через finally. Один запуск на комбинацию проверяет поведение, сравнения длительности здесь нет. [TEST-04](prompts/TEST-04.md).
