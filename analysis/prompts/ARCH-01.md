# ARCH-01 — Связать возможность batch с типом и проверкой сессии

> Источник — [раздел 1](../01-architecture.md), § «Контракт нового адаптера» · analysis/2026-12  
> Польза — автор адаптера может начать с изоляции, а ошибку объявления batch увидит до запуска тестов  
> Приоритет — medium  
> Риск для вердиктов — medium  
> Трудоёмкость — M  
> Что ломает — TypeScript API для потребителей без проверки batch и фабрик с неуточнённым boolean  
> Тип — реализация

## Контекст

В mootantjs/mootant `TestAdapter.batch` решает, можно ли запускать план batch (`types/adapter/test-adapter.d.ts:36`, `core/run-mutants.ts:382`). `start` всегда обещает один и тот же тип, а `AdapterSession.runBatch` обязателен даже при `batch: false` (`types/adapter/test-adapter.d.ts:17`, `types/adapter/adapter-session.d.ts:34`). Только Vitest исполняет метод (`adapters/vitest/start-vitest-session.ts:212`). Остальные адаптеры вынуждены отказывать (`adapters/jest/start-jest-session.ts:305`, `adapters/mocha/start-mocha-session.ts:227`, `adapters/node-test/start-node-test-session.ts:245`).

## Доказательства

Подтверждено на внешнем адаптере. Для одного теста и отдельных Worker хватает публичных экспортов, но пришлось вернуть заглушку. Для полей `cacheInputs`, `inputs` и `diagnostics` есть типы `CacheInputs`, `RunInputs`, `Diagnostic` (`types/adapter/adapter-session.d.ts:48`, `types/adapter/isolated-result.d.ts:17`, `types/adapter/adapter-session.d.ts:54`). Их имён нет среди публичных экспортов (`core/index.ts:1`, `package.json:25`). Упрощение разработки нового раннера — прогноз.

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
sed -i '/runBatch: /d' review-adapter/mootant.config.ts
pnpm exec tsc --ignoreConfig --strict --noEmit --module nodenext --target es2023 \
  --types node --allowImportingTsExtensions review-adapter/*.ts
```

На исходном типе ожидается ошибка об отсутствующем `runBatch`. Это временный потребитель, перенеси только минимальные проверки в штатные тесты и убери свой каталог `review-adapter` перед полным прогоном.

## Состояние на main

База `219ac2d3c560f8e768cada9262455506baf9ded0`. `core/run/validate-adapter.ts:39` проверяет объявление, у обёртки метод появится всегда (`core/run/guard-session.ts:59`). Сначала проверь актуальный код через `git grep -wn runBatch -- types adapters core test`. На базе `git grep -wl runBatch -- test` даёт 12 файлов.

## Что сделать

1. Свяжи `batch` и результат `start`, например объединением по неизменяемому полю `batch`. У варианта `true` требуй метод. У `false` принимай сессию без метода и старую с заглушкой. Одной опциональности в общем интерфейсе недостаточно. Сохрани публичные имена и литеральные типы фабрик. Добавь три недостающих реэкспорта типов в корень без новых исполняемых зависимостей.
2. Сразу после `adapter.start` проверь исходную сессию при `batch: true` до обёртки. При отсутствии вызываемого метода дай ошибку с именем адаптера и поля. Обеспечь один вызов `close` для уже открытой сессии даже при отказе проверки (`core/run-mutants.ts:491`, `core/run-mutants.ts:519`, `core/run-mutants.ts:524`). Обёртка должна сохранить отсутствие метода, привязку `this`, геттеры и отмену. Сузь тип на входе batch-фазы (`core/run/run-batch-phases.ts:83`).
3. Убери три лишние заглушки, поправь прокси `test/helpers/record-adapter.ts:92`. Синтетическую сессию снимка оставь явно запрещающей исполнение (`core/cache/create-snapshot-session.ts:36`). Укажи миграцию для сторонних фабрик. Сохраняй литерал `batch` через `satisfies` или отдельные ветки возврата, проверяй поддержку перед вызовом метода. Для JS и конфига с корректным объявлением ничего менять не надо.

## Как проверить

Повтори команду `tsc` выше после сборки. При `false` она должна пройти без заглушки, при замене на `true` должна упасть. Установи `false` обратно и проверь `(cd review-adapter && node ../bin/mootant.js run price.js --no-cache --all --json)`, ожидается 33.33. Добавь отдельную проверку недействительного JS-адаптера, у которого `batch: true` и нет метода. Убедись в отказе до dry run и единственном вызове `close`. Замени проверки заглушек в `test/adapters/jest/start-jest-session.test.ts:817`, `test/adapters/mocha/start-mocha-session.test.ts:314`, `test/adapters/node-test/start-node-test-session.test.ts:222`. Проверь `pnpm exec vitest run test/core/run/guard-session.test.ts test/core/run-mutants.test.ts test/core/cache/create-snapshot-session.test.ts`.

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

Обязательно проверь настоящий batch Vitest, а также понижение fast до isolated на адаптере без batch (`test/helpers/describe-adapter-contract.ts:223`, `core/run-mutants.ts:383`). Не публикуй внутренний пул и не меняй семантику кэша, времени ожидания и отмены. Версия адаптера остаётся частью ключа (`types/adapter/test-adapter.d.ts:30`).

## Связанные промпты

[BUG-946](BUG-946.md) лучше выполнить первым, сохрани его поле настроек в обеих ветках типа. [ARCH-02](ARCH-02.md) проверяет результаты отдельно.

## Критерий готовности

Оба варианта контракта проверены снаружи собранного пакета. Встроенные адаптеры сохраняют вердикты. Зелёный `pnpm test` целиком, включая 100% покрытия по требованиям проекта.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit с `!` для breaking change.
