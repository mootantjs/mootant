# ARCH-02 — Отвергать неоднозначные индексы юнитов до подсчёта вердиктов

> Источник — [раздел 1](../01-architecture.md), § «Контракт нового адаптера» и [внешний адаптер](../architecture/adapter.md) · analysis/2026-12  
> Польза — ошибочный адаптер не сможет изменить score одной перестановкой ответов  
> Приоритет — medium  
> Риск для вердиктов — medium  
> Трудоёмкость — S  
> Что ломает — только ошибочные адаптеры, отдающие дубли или неверные индексы  
> Тип — реализация

## Контекст

В mootantjs/mootant `IsolatedFacts.unit` указывает индекс в текущем плане. Записи могут прийти в любом порядке (`types/adapter/isolated-result.d.ts:73`, `types/adapter/isolated-result.d.ts:84`). Сейчас при совпадении индексов побеждает последняя запись в `Map` (`core/run/apply-isolated-result.ts:67`).

## Доказательства

Подтверждено на искусственно некорректном стороннем адаптере. Тест `isFree(200)` на выражении `price >= 100` даёт два Survived, один Killed, score 33.33. Добавив для каждого юнита копию с прошедшим тестом, получаем 0. Перевернув записи, получаем 33.33. Для `6y57cezn0qfn` меняется Survived на Killed, диагностики нет. Это отсутствующая гарантия. Нет доказательств, что встроенные адаптеры так делают.

Из корня mootantjs/mootant в одной сессии Bash сохрани результаты до правок для четырёх раннеров. Используй Node 24 и чистое рабочее дерево.

```sh
pnpm install --frozen-lockfile
pnpm build
git fetch origin analysis/2026-12
checks=$(mktemp -d)
git show FETCH_HEAD:analysis/architecture/verdicts.sh > "$checks/check.sh"
git show FETCH_HEAD:analysis/tools/compare-verdicts.mjs > "$checks/compare.mjs"
bash "$checks/check.sh" "$checks/before"
git show FETCH_HEAD:analysis/experiments/author-adapter.diff | git apply
mkdir -p review-adapter/node_modules
ln -s ../.. review-adapter/node_modules/mootant
(cd review-adapter && bash verify.sh)
```

## Состояние на main

На `219ac2d3c560f8e768cada9262455506baf9ded0` запись в состояние начинается с `core/run/apply-isolated-result.ts:79`, в кэш — с `core/run/apply-isolated-result.ts:94`. До правок повтори скрипт и проверь актуальное место индексации. Для нормального и обратного порядка без дублей score одинаков.

## Что сделать

1. Оговори в типе не более одной записи на индекс текущего плана. За один проход собери карту с проверкой `Number.isInteger`, диапазона от нуля до длины плана исключительно и отсутствия повтора. Даже два одинаковых ответа на один индекс отвергай, чтобы ошибки адаптера не скрывались. При обнаружении ошибочного ответа прерви текущий запуск с сообщением о методе, индексе и причине. Не применяй ни одного элемента такого ответа к итоговому состоянию или кэшу.
2. Оставь обработку отсутствующих юнитов и повторов на следующих планах как есть (`core/run/apply-isolated-result.ts:129`). Допустимы одинаковые тесты и мутанты с разными индексами. Учитывай только финальный массив, события `onUnitEnd` нужны для предварительной индикации (`core/run/preview-isolated-unit.ts:9`).
3. Добавь тесты `applyIsolatedResult` с сырыми массивами. Хелпер `test/core/run/apply-isolated-result.test.ts:76` удаляет отрицательные индексы до вызова и годится для проверки пропусков, но скроет часть неверных ответов.

## Как проверить

После `pnpm build` выполни все режимы отдельно. Сценарий `verify.sh` после исправления останавливается на первом отказе.

```sh
for probe in normal reverse duplicate duplicate-reverse; do
  (cd review-adapter && PROBE=$probe node ../bin/mootant.js run price.js --no-cache --json --all)
  echo "$probe exit $?"
done
pnpm exec vitest run test/core/run/apply-isolated-result.test.ts test/core/run-mutants.test.ts
```

Первые два режима дают 33.33 и exit 0. Оба конфликта должны вернуть ошибку протокола и ненулевой код без успешного отчёта. Добавь проверки индексов −1, 0.5, NaN, длины плана, дубля последней записи после правильного начала и перестановок без дублей. В тесте с кэшем проверь отсутствие вызовов `recordUnit` для всей ошибочной порции. Удали только созданную тобой временную фикстуру перед полным прогоном.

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

Не сортируй по времени и не выбирай более сильный вердикт из конфликта. При пропуске без дублей должна сохраниться повторная попытка. Не меняй политику batch, dry run и атрибуции таймаутов.

## Связанные промпты

Независимо от [ARCH-01](ARCH-01.md), использует тот же пример адаптера.

## Критерий готовности

Оба порядка ошибочных ответов отвергаются, правильные ответы дают прежние вердикты. Зелёный `pnpm test` целиком, включая 100% покрытия по требованиям проекта.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit с `!` для breaking change.
