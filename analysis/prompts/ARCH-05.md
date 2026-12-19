# ARCH-05 — Объединить выбор запасного процесса в Mocha и node:test

> Источник — [раздел 1](../01-architecture.md), § «Что действительно общее» · analysis/2026-12  
> Польза — исправление повторного запуска после зависшего процесса не разойдётся у двух адаптеров  
> Приоритет — low  
> Риск для вердиктов — medium  
> Трудоёмкость — M  
> Что ломает — ничего  
> Тип — реализация

## Контекст

В mootantjs/mootant уже общие пул и создание запасных процессов (`adapters/shared/run-in-pool.ts:33`, `adapters/shared/create-spare-processes.ts:30`). Политика их выбора осталась в двух местах. Обе реализации назначают ключи, ведут набор файлов и счётчик `lingering`, выбирают свежий процесс и повторяют запуск после отсутствия записи `start`. После работы останавливают невостребованные процессы в `finally`.

## Доказательства

Подтверждено чтением `adapters/node-test/run-isolated.ts:65`, `adapters/node-test/run-isolated.ts:104`, `adapters/node-test/run-isolated.ts:155`, `adapters/mocha/run-isolated.ts:84`, `adapters/mocha/run-isolated.ts:98`, `adapters/mocha/run-isolated.ts:141`, `adapters/mocha/run-isolated.ts:195`. Тесты отдельно фиксируют последовательности `take` на разных входах (`test/adapters/node-test/run-isolated.test.ts:587`, `test/adapters/mocha/run-isolated.test.ts:393`). Прогноз — изменение правила пропуска запасного процесса после зависания потребует правки одного модуля вместо двух. Расхождения в вердиктах здесь не доказаны.

Из корня mootantjs/mootant в одной сессии Bash сохрани результаты до правок для четырёх раннеров. Используй Node 24 и чистое рабочее дерево.

```sh
pnpm install --frozen-lockfile
pnpm build
git fetch origin analysis/2026-12
checks=$(mktemp -d)
git show FETCH_HEAD:analysis/architecture/verdicts.sh > "$checks/check.sh"
git show FETCH_HEAD:analysis/tools/compare-verdicts.mjs > "$checks/compare.mjs"
bash "$checks/check.sh" "$checks/before"
git grep -nE 'lingering|spares\.|parallelUnits' -- adapters/node-test/run-isolated.ts adapters/mocha/run-isolated.ts
```

## Состояние на main

База `219ac2d3c560f8e768cada9262455506baf9ded0`. Если общей функции ещё нет, проверь изменившиеся условия в обоих файлах. У Node есть повтор после todo без bail (`adapters/node-test/run-isolated.ts:123`). У Mocha важны фактическое использование запасного процесса в последней попытке и собственный срок после `done` (`adapters/mocha/run-isolated.ts:107`, `adapters/mocha/run-isolated.ts:178`).

## Что сделать

1. Сначала выпиши ожидаемые последовательности запуска для обоих наборов тестов. Добавь случай с зависанием повторной попытки, сигналом отмены и исключением из задания. Подтверди исходное поведение до изменения.
2. Вынеси в приватную функцию `adapters/shared` только общий жизненный цикл изолированных заданий. Ключ равен пути файла или индексу при разрешённых параллельных юнитах. Счётчик расходуется при старте задания. Каждая физическая попытка, включая повтор Node после todo, обновляет состояние `lingering`. При отсутствии `start` у запасного процесса повтори без него. В конце освобождай запасные процессы, включая путь ошибки. Возвращай данные в порядке плана.
3. Адаптеру оставь запуск и разбор собственных событий, bail, расчёт локальных сроков, сбор зависимостей и преобразование результата в факты. Для Mocha сообщи, использовала ли последняя попытка запасной процесс. Не выноси типы записей отдельных раннеров в общее ядро. Не меняй число вызовов `onUnitEnd` на логическую единицу.
4. Перенеси проверки внутренней последовательности `take` в общий тест, сохрани обе исходные трассы. На уровне адаптеров проверь физические запуски, `startup`, незавершённость и повтор todo (`test/adapters/mocha/run-isolated.test.ts:415`, `test/adapters/node-test/run-isolated.test.ts:594`). Не добавляй переключатель по имени адаптера.

## Как проверить

```sh
pnpm exec vitest run test/adapters/shared test/adapters/node-test/run-isolated.test.ts test/adapters/mocha/run-isolated.test.ts
```

Обязательны случаи с нулём запасных процессов, отсутствием `start`, несколькими юнитами одного файла при обоих значениях `parallelUnits`, исключением задания и отменой. Для отмены не запускай дополнительных процессов. Не полагайся на равенство длительностей. На реальных раннерах проверь сценарии блокировки файла, зависания и прерывания. Контракт блокировки закреплён в `test/helpers/describe-adapter-contract.ts:247`.

После правок в том же дереве повтори прогон и сравни каждый полный id, статус и `killedIn`. На каждом из четырёх раннеров ожидаются два Survived и один Killed, ноль отличий.

```sh
pnpm build
bash "$checks/check.sh" "$checks/after"
for runner in node-test vitest jest mocha; do
  node "$checks/compare.mjs" "$checks/before/$runner.json" "$checks/after/$runner.json" || exit 1
done
pnpm exec vitest run test/adapters/*/index.contract.test.ts
```

## Риски и границы

Порядок физических попыток влияет на изоляцию. Не меняй политику дедлайнов и кэша и не переноси на эту схему Jest и Vitest. Если для объединения нужна имитация внутреннего протокола каждого раннера, сократи объём до выбора и учёта запасного процесса.

## Связанные промпты

Независимо от [ARCH-01](ARCH-01.md). Выполняй после исправлений корректности в тех же адаптерах и сохрани их регрессии.

## Критерий готовности

В обоих адаптерах один источник решения о свежем процессе. Прежние попытки, факты, итоговые вердикты и очистка подтверждены. Зелёный `pnpm test` целиком, включая 100% покрытия по требованиям проекта.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit с `!` для breaking change.
