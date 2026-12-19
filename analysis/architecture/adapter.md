# Сторонний адаптер · проверка публичной границы

**Работает** без импортов внутренних модулей. [Минимальный раннер](../experiments/author-adapter.diff) загружает одну функцию из переключаемого исходника и проверяет, что большой заказ получает бесплатную доставку. Для каждого юнита создаётся отдельный Worker с новым графом модулей. Конфиг использует `defineConfig`, `TestAdapter`, `IsolatedFacts` и `TryFacts` из `mootant`. Текст выбирается через `resolveSwitchedText`, счётчики и покрытие получает `installMutantRuntime` (`core/index.ts:1`, `core/index.ts:29`, `core/index.ts:38`, `core/index.ts:56`, `core/runtime/index.ts:3`, `types/adapter/mutant-runtime.d.ts:11`).

## Проверка

В новом рабочем дереве базового коммита на Node 24.22.3 выполни команды ниже. Пакет подключён только символьной ссылкой. В [журнале](../data/architecture/adapter.log) оставлены ответы четырёх прогонов, без длительностей.

```sh
pnpm install --frozen-lockfile
pnpm build
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/author-adapter.diff | git apply
mkdir -p review-adapter/node_modules
ln -s ../.. review-adapter/node_modules/mootant
pnpm exec tsc --ignoreConfig --strict --noEmit --module nodenext --target es2023 \
  --types node --allowImportingTsExtensions review-adapter/*.ts
(cd review-adapter && bash verify.sh)
```

Строгая проверка TypeScript 6.0.3 проходит без пропуска проверки библиотек. При удалении одной строки с `runBatch` в копии конфига получена [ошибка TS2322](../data/architecture/missing-batch.log) об обязательном методе. Код выхода 2. Команду для отрицательного контроля даёт [ARCH-01](../prompts/ARCH-01.md).

| Режим примера | Что передал адаптер | Score | Итог для `6y57cezn0qfn` |
|---|---|---|---|
| normal | По одному результату юнита | 33.33 | Killed |
| reverse | Те же результаты в обратном порядке | 33.33 | Killed |
| duplicate | За каждым результатом добавлена его копия с пройденным тестом | 0 | Survived |
| duplicate-reverse | Тот же набор с конфликтом в обратном порядке | 33.33 | Killed |

Обычный и обратный порядок дали два Survived и один Killed на `price >= 100` при проверке 200. Эталон — реальные запуски тех же трёх замен под `node --test` с quick-набором из [BUG-946](../bugs/runner-options.md). Они дают тот же результат и те же id.

Конфликт создан **искусственно**. Это проверка отсутствующей гарантии. Данных о том, что конфликтующие дубликаты шлёт встроенный адаптер, нет. По контракту записи могут приходить в любом порядке (`types/adapter/isolated-result.d.ts:84`). Ядро кладёт их в `Map` без проверки уникальности индекса (`core/run/apply-isolated-result.ts:67`). Побеждает последняя. Во всех четырёх случаях `diagnostics` пуст. У пропущенного юнита, напротив, есть явная ветка повторной попытки и ошибки (`core/run/apply-isolated-result.ts:129`). Практическая защита описана в [ARCH-02](../prompts/ARCH-02.md).

## Чего не доказывает пример

Этот адаптер только для данной синхронной функции и теста. Он отвергает повторный и неинструментированный dry run, не поддерживает трансформации, ввод-вывод проекта, обнаружение наборов, хуки, несколько проектов, кэш, полноценную отмену и таймеры. Нельзя запускать его на произвольных проектах. Путь к поддержке новых раннеров разобран в [разделе 1](../01-architecture.md).

Основные затраты автора начинаются после первого зелёного запуска. Меняющийся список `context.files` приходится читать заново (`types/adapter/adapter-context.d.ts:26`), а обычная сессия без batch обязана иметь отказывающий `runBatch` (`types/adapter/adapter-session.d.ts:34`). Для типизации `cacheInputs` можно взять `Awaited<ReturnType<NonNullable<AdapterSession['cacheInputs']>>>`, но имя `CacheInputs` среди реэкспортов отсутствует (`types/adapter/adapter-session.d.ts:48`, `core/index.ts:1`). Стандартизация именно этой границы полезнее публикации внутреннего пула процессов. См. [ARCH-01](../prompts/ARCH-01.md).
