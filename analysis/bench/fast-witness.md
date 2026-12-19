# Если Vitest называет другой тест

## Четыре разных ответа на один вопрос

В [сравнении холодного и быстрого прогона](../data/bench/comparisons.json) на path-to-regexp полные списки из 346 идентификаторов совпали, как и все статусы, причины и имена файлов. У 139, 124 и 137 мутантов в трёх быстрых прогонах отличается имя теста от обычного. У 81, 67 и 80 из них отличается и строка. Всего затронуто 165 разных id. Проверять только score недостаточно. Агент может взять имя из отчёта и попытаться воспроизвести ошибку одним тестом.

Взял все id, у которых холодная команда и три `--fast` указали **четыре разных имени**. Этот критерий оставил 49 мутантов. Для каждого я записал одну замену на диск и запустил обычный Vitest по всем 425 тестам. В выводе JSON сопоставил массивы ancestorTitles и title с полным именем. У каждого из 196 сочетаний мутанта и теста нашёлся ровно один результат, всегда failed. Оригинал прошёл все тесты. Число падений на одной замене варьировалось от 8 до 386. [Все имена, количество тестов и коды выхода](../data/bench/fast-witness.json), окно 21:08:09–21:09:21 UTC, один запуск на замену для проверки корректности.

Показательный случай — [функция NOOP_VALUE](https://github.com/pillarjs/path-to-regexp/blob/32292b9d13239c7fa3ed23e89c59c10264f9fe20/src/index.ts#L2). При возврате пустой строки вместо аргумента (`dfjk26rygfd8`) падают 304 теста. В числе прочих и [проверка parse](https://github.com/pillarjs/path-to-regexp/blob/32292b9d13239c7fa3ed23e89c59c10264f9fe20/src/index.spec.ts#L235-L238), и [проверка match](https://github.com/pillarjs/path-to-regexp/blob/32292b9d13239c7fa3ed23e89c59c10264f9fe20/src/index.spec.ts#L297-L303), на которые указывают две разные команды.

Для выбранных 49 объяснение простое. Оба режима предъявляют действительные примеры ошибки. Наименование неустойчиво, но ложных указаний здесь не обнаружено. Эта проверка относится к полному набору Vitest. Она не гарантирует результат запуска отдельного теста без остальных, уникальность имён в других проектах или корректность батчей при общем состоянии. При сравнении оптимизаций сохранять два счётчика расхождений, отдельно для статусов с причинами и для указаний на тесты. Исследовать обе группы до принятия решения.

## Как повторить

Нужен [подготовленный стенд](README.md). Задай BENCH как абсолютный путь к его каталогу, содержащему projects. Используй чистое временное дерево на той же файловой системе. Скрипт [физических замен](../experiments/fast-witness.diff) создаёт независимый клон bench/base и подключает установленные зависимости жёсткими ссылками. Генерируемые кэши не копируются.

```bash
set -euo pipefail
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
git worktree add -b experiment/fast-witness-repeat ../fast-witness-repeat 219ac2d3c560f8e768cada9262455506baf9ded0
cd ../fast-witness-repeat
git show "$report:analysis/experiments/fast-witness.diff" | git apply -
git show "$report:analysis/data/bench/comparisons.json" > inputs.json
bash review/witness.sh "$BENCH" inputs.json > witness.json
```

Используй сохранённый inputs.json для повтора того же набора id. Новая серия m-fast вправе найти другой набор свидетелей.

## Разные причины на одной замене у cheerio

В [третьем m-fast](../data/bench/comparisons.json) исход `2pagajpamh39` изменился с Timeout (hit-limit) на Killed (assertion). В трёх обычных запусках и двух предыдущих быстрых отмечен Timeout. При этом в исходнике [цикл удаления классов](https://github.com/cheeriojs/cheerio/blob/40d4365fc025ebc053e6c886c1dac3cf29a4bc61/src/api/attributes.ts#L1065-L1078) ведёт себя по-разному для разных входов. Мутант заменяет `index !== -1` на `index !== 1`. Если больше нет совпадения, index равен −1. Ветка продолжает выполняться даже на пустом массиве. Декремент j компенсирует шаг цикла. Если следующее совпадение находится на позиции 1, обработка прекращается слишком рано.

Проверил оба указания на тест в [независимой копии](../experiments/cheerio-fast.diff). Обычный Vitest без Mootant, один тест за раз по имени, пул threads с одним воркером и внешний лимит 8 с для прерывания синхронного цикла. Проверял результат, время до лимита не использовал как замер быстродействия. [Журнал 12 запусков](../data/bench/cheerio-fast.log), 21:57:48–21:58:19 UTC.

| Тест | Оригинал | Физическая замена |
|---|---|---|
| [should check multiple classes](https://github.com/cheeriojs/cheerio/blob/40d4365fc025ebc053e6c886c1dac3cf29a4bc61/src/api/attributes.spec.ts#L912-L921) | 3 из 3 прошли | 3 из 3 прерваны внешним лимитом, код 124 |
| [should remove all occurrences of a class name](https://github.com/cheeriojs/cheerio/blob/40d4365fc025ebc053e6c886c1dac3cf29a4bc61/src/api/attributes.spec.ts#L1089-L1092) | 3 из 3 прошли | 3 из 3 получили AssertionError на строке 1091. Из «x x y x z» остался «y x z» |

Каждое состояние по отдельности объяснимо и подтверждается физической проверкой. Это наблюдаемое расхождение вердикта между прогонами. Для пользователя важна причина и команда воспроизведения, хотя вклад в score одинаков. Делать из этого примера вывод, что один из тестов ложно убивает мутанта, оснований нет. Отдельный [пример со множеством seen](../02-bugs.md) действительно даёт ложный успех CI.

Для повтора задай BENCH как выше и выполни в ещё одном чистом дереве.

```bash
set -euo pipefail
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
git worktree add -b experiment/cheerio-fast-repeat ../cheerio-fast-repeat 219ac2d3c560f8e768cada9262455506baf9ded0
cd ../cheerio-fast-repeat
git show "$report:analysis/experiments/cheerio-fast.diff" | git apply -
bash review/class.sh "$BENCH"
```

## Почему имени и строки иногда недостаточно даже без fast

В обычном [прогоне path-to-regexp](../data/bench/cells.json) 425 тестов, из которых 23 имеют одно из пяти повторяющихся полных имён. В [таблице stringify](https://github.com/pillarjs/path-to-regexp/blob/32292b9d13239c7fa3ed23e89c59c10264f9fe20/src/index.spec.ts#L242-L249) все 15 случаев получают один заголовок и строку 245. В [таблице compile](https://github.com/pillarjs/path-to-regexp/blob/32292b9d13239c7fa3ed23e89c59c10264f9fe20/src/index.spec.ts#L279-L284) повторяются ещё четыре пары. Публичный тип RunReportTest содержит только файл, строку и имя (`types/report/run-report.d.ts:339`). В отчёте `killedBy` берётся из карты тестов, а `recheck` строится с id мутанта (`cli/report/build-run-report.ts:91`, `cli/report/build-run-report.ts:97`).

В первом холодном отчёте у 36 из 311 Killed имя встречается несколько раз. В [проверке на диске](../data/bench/test-names.json) на каждом из этих 36 id выполнен весь набор из 425 тестов. Оригинал прошёл, все 36 замен обнаружены. Во всех 36 случаях хотя бы один одноимённый тест упал. Для 31 из 36 в одной группе были и успешные тесты, и упавшие. Например, при замене `ID_CONTINUE.test(first)` на `true` (pznpqp0vk182) упал только двенадцатый из 15 тестов с названием «path-to-regexp > stringify undefined with undefined > should stringify the path». Порядковый номер наблюдался в этом прогоне, его стабильность не установлена. Окно 22:49:57–22:50:25 UTC, по одному полному прогону на замену.

У StrykerJS 10.2.0 число исполненных тестов в [журнале](https://unpkg.com/@stryker-mutator/core@10.2.0/dist/src/process/3-dry-run-executor.js) берётся из tests.length (строка 131). [Vitest runner](https://unpkg.com/@stryker-mutator/vitest-runner@10.2.0/dist/src/test-helpers.js) строит id из пути и объединённого названия без индекса (строки 19–22). Далее [карта по id](https://unpkg.com/@stryker-mutator/core@10.2.0/dist/src/mutants/test-coverage.js) (строка 51) и [построение отчёта](https://unpkg.com/@stryker-mutator/core@10.2.0/dist/src/reporters/mutation-test-report-helper.js) (строки 192–199) оставляют 407 записей. В эксперименте после trim множество имён из обычного Vitest в точности совпало с этими 407 именами. Разница с 425 объяснима группировкой. Эти данные не доказывают пропуск 18 тестов.

[Сценарий](../experiments/test-names.diff) использует первые полные отчёты обоих инструментов из [основного стенда](README.md), работает в новой копии исходников, сохраняет все результаты Vitest. Передай тот же абсолютный BENCH, что в предыдущих примерах.

```bash
set -euo pipefail
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
git worktree add -b experiment/test-names-repeat ../test-names-repeat 219ac2d3c560f8e768cada9262455506baf9ded0
cd ../test-names-repeat
git show "$report:analysis/experiments/test-names.diff" | git apply -
bash review/names.sh "$BENCH" > cases.json
```
