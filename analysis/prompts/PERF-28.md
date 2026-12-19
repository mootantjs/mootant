# PERF-28 — Сократить форматирование стека Jest для активного мутанта

> Источник — [стоимость форматирования ошибок Jest](../bench/jest-parallel.md), отдельный эксперимент · analysis/2026-12  
> Польза — меньше времени на форматирование промежуточных сообщений Jest на проектах с большим числом убийств  
> Приоритет — low  
> Риск для вердиктов — medium  
> Трудоёмкость — M  
> Что ломает — ничего при сохранении диагностик и входов кэша  
> Тип — прототип с критерием «делать / не делать»

## Контекст

Работай в mootantjs/mootant. При активном мутанте сохраняются факты попыток. Стек итогового сообщения файла нужен для вывода пробного и контрольного запусков (`adapters/jest/run-dry.ts:441`, `adapters/jest/check-repeatable.ts:128`). [Jest 30.0.5](https://unpkg.com/jest-circus@30.0.5/build/jestAdapterInit.js) на строке 1958 после выполнения тестов вызывает `formatResultsErrors`. [jest-message-util 30.0.5](https://unpkg.com/jest-message-util@30.0.5/build/index.js) на строке 292 позволяет пропустить форматирование стека через `noStackTrace`.

## Доказательства

На Linux с 4 CPU, Node 24.22.3, Jest 30.0.5, ts-jest 29.4.0 и TypeScript 5.8.3 измерен полный холодный запуск `ms`. Три повтора каждой сборки с разным порядком. Медиана CLI 22,76 [22,61–22,94] → 21,80 [21,77–22,06] с, экономия 4,19%. Во всех парах 144 совпадения из 144 по id, месту, причине и статусу, в массиве мутантов менялась только длительность. На четырёх адаптерах 12 из 12 совпадений. В исходной серии обе сборки включали исследовательский PERF-23 с тремя слотами. Для обычного последовательного режима и исправленной изоляции результат пока гипотеза.

В одной сессии Bash из корня чистого main сохрани исходную сборку. Нужны Linux, Node 24, npm 11, pnpm 11. Стенд создаёт служебную ветку и коммит только в одноразовом клоне ms.

```bash
set -euo pipefail
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
lab=$(mktemp -d)
git archive "$report" analysis/bench/README.md analysis/bench/harness analysis/experiments/bench/ms analysis/tools/compare-verdicts.mjs analysis/architecture/verdicts.sh | tar -x -C "$lab"
git show "$report:analysis/experiments/bench/PERF-28.diff" > "$lab/probe.diff"
git show "$report:analysis/bench/jest-parallel.md"
bench="$lab/analysis/bench"
cat "$bench/README.md"
mkdir "$lab/package"
git archive 219ac2d3c560f8e768cada9262455506baf9ded0 | tar -x -C "$lab/package"
(cd "$lab/package" && SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile && pnpm build && npm pack --ignore-scripts --pack-destination "$bench")
(cd "$bench" && bash harness/prepare.sh ms)
pnpm install --frozen-lockfile
pnpm build
cp -a dist "$lab/original"
bash "$lab/analysis/architecture/verdicts.sh" "$lab/before"
```

Изучи `$lab/probe.diff`. Для проверки исходного патча вне основной рабочей копии подойдёт `(cd "$lab/package" && git apply "$lab/probe.diff" && pnpm build)`. Задача ниже — подготовить независимую проверку при неизменном порядке заданий.

## Состояние на main

Снимок `219ac2d3c560f8e768cada9262455506baf9ded0`. Обёртка получает функцию запуска и конфигурацию (`adapters/jest/worker/create-test-runner.ts:145`), а затем вызывает её с исходными параметрами (`adapters/jest/worker/create-test-runner.ts:266`). Наличие `failureMessage` влияет на очистку резолвера (`adapters/jest/worker/run-unit.ts:214`). Уровень файла отдельно использует стек `testExecError` (`adapters/jest/worker/read-jest-result.ts:31`). Перепроверь после изменений в main и обновления Jest.

## Что сделать

1. Испытай копию глобальных настроек строго перед вызовом штатного фреймворка для активного мутанта. Не меняй конфигурацию проекта, создание окружения, трансформации, окружения со своим обработчиком событий, пользовательские раннеры, dry run и контроли. Путь по регулярному выражению в патче недостаточен как гарантия подлинности раннера. При неопределённости сохраняй старый путь.
2. Сохрани события circus, строки и сообщения. В PERF-20 отключение `testLocationInResults` дало два ложных убийства на обработчике окружения. Не меняй эту настройку или состояние circus. Измерь количество применений оптимизации и число полных запусков без неё для каждой версии.
3. Проверь входы кэша, в частности чтение исходников через source maps при форматировании ошибок. Включи повторное использование снимка, изменение одного файла, позднее падение хука и стек с пользовательским форматированием. Если безопасного условия нет, отвергни оптимизацию.

## Как проверить

Добавь тесты для Jest 29 и 30 с обычными утверждениями, снимками, ошибкой вне теста, ошибкой окружения, обработчиком события запроса строки и исходным `--noStackTrace`. Выполни после правки в отдельном окне без тяжёлых задач.

```bash
pnpm exec vitest run test/adapters/jest
pnpm build
bash "$lab/analysis/architecture/verdicts.sh" "$lab/after"
for r in node-test mocha jest vitest; do
  node "$lab/analysis/tools/compare-verdicts.mjs" "$lab/before/$r.json" "$lab/after/$r.json" --strict
done
PERF_COMPARE_SERIAL=yes bash "$bench/harness/perf-jest-pair.sh" "$bench" "$lab/original" "$PWD/dist" "$lab/pairs"
mv "$lab/pairs/before-1.build" "$lab/pairs/base-1.build"
bash "$bench/harness/perf-jest-control.sh" "$lab/pairs" base after
node "$lab/analysis/tools/compare-verdicts.mjs" "$lab/pairs/control-base.json" "$lab/pairs/control-after.json" --strict
pnpm test
```

Четыре пары, порядок чередуется. В обоих вариантах отключена параллельность заданий одного файла, три слота Jest сохранены. В наборе `ms` ожидаются 144 совпадения при неизменных правилах, в контроле события — четыре совпадения, score 50. Для каждого сравнения проверь также `message` по полному id. Временный стенд заменяет dist установленного пакета. Если после снимка поменялись зависимости или запуск, установи обе актуальные сборки целиком и зафиксируй эту поправку.

## Риски и границы

Небольшая разница зависит от числа ошибок и версий внутренних библиотек Jest. Проверить на втором независимом проекте и на режиме с чистыми процессами. Не менять критерий подтверждения и количество попыток ради экономии.

## Связанные промпты

[PERF-23](PERF-23.md) и [BUG-907](BUG-907.md) могут изменить распределение затрат, но для этой проверки делить очередь файла не требуется.

## Критерий готовности

Внедрять лишь при отсутствии расхождений в вердиктах, наблюдаемых диагностических сообщениях и кэше. Требуется минимум 3% экономии полного времени на двух проектах как минимум в трёх парах из четырёх и по медианам. Иначе сохранить результаты и отказаться от изменения. Полный `pnpm test` зелёный с требуемым 100% coverage.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные тесты в `test/`, строгие ESLint, knip и cspell. Сайт отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR в основном репозитории. Предложи Conventional Commit с `!` при ломающей правке.
