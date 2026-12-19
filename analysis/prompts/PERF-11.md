# PERF-11 — Повторно использовать ширины столбцов внутри одного HTML-отчёта

> Источник — [измерения HTML](../performance/report.md), § «Выбор изменений» · analysis/2026-12  
> Польза — сократить работу при каждом вводе в фильтр Mutants  
> Приоритет — low  
> Риск для вердиктов — low  
> Трудоёмкость — M  
> Что ломает — ничего  
> Тип — прототип с критерием «делать / не делать»

## Контекст

Работай в mootantjs/mootant. Клиент создаёт индекс отчёта в `cli/html/client/start-report.ts:69`. Запросы обновляют таблицу (`cli/html/client/start-report.ts:642`), которая ограничивает строки, но шесть раз перебирает все мутации для стабильной ширины (`cli/html/client/render-mutants-table.ts:68`, `cli/html/client/render-mutants-table.ts:94`, `cli/html/client/render-mutants-table.ts:128`). Ширина определяется даже строками за пределами видимой выборки.

## Доказательства

Подтверждено [парными измерениями](../data/html/PERF-11.json) функции клиента под Node 24.22.3, Vitest 5.1.2. Первый показ таблицы и девять префиксов `cart-0001` на 15 000 мутаций занимают в сумме 73,770 [69,492–214,611] мс на базе и 44,236 [41,087–73,421] мс на прототипе, быстрее в 8 из 8 пар. На 300 мутаций отдельно первый показ шумный, медиана ухудшилась с 8,724 до 9,938 мс. Цифры относятся к функциям до вставки разметки в DOM. Выигрыш во времени отклика браузера не измерен.

Из корня чистого временного дерева mootantjs/mootant в одной сессии Bash, Node 24.22.3. Сначала проверь базу, затем примени прототип или реализуй изменение сам.

```bash
git fetch origin analysis/2026-12
lab=$(mktemp -d)
git archive FETCH_HEAD analysis/experiments/html-scale.diff analysis/experiments/html-profile.diff analysis/experiments/PERF-11.diff analysis/architecture/verdicts.sh analysis/tools/compare-verdicts.mjs | tar -x -C "$lab"
patches="$lab/analysis/experiments"
pnpm install --frozen-lockfile
pnpm build
bash "$lab/analysis/architecture/verdicts.sh" "$lab/before"
for name in render-tree render-mutants-table find-search-results; do
  cp "cli/html/client/$name.ts" "cli/html/client/$name.reference.ts"
done
git apply --include=test/helpers/create-html-scale.ts "$patches/html-scale.diff"
git apply "$patches/html-profile.diff"
```

## Состояние на main

Снимок `219ac2d3c560f8e768cada9262455506baf9ded0`. Проверь `git grep -nE "indexReport\\(|renderMutantsTable\\(" -- cli/html/client`. Перечисли места, в которых индекс может обновляться. Если таблица уже не пересчитывает общую раскладку, повтори контроль и закончи. Перед применением прототипа проверь контекст патча. Для повтора после сверки выполни `git apply "$patches/PERF-11.diff"` в той же сессии. Временные копии исходных функций делай до любых правок.

## Что сделать

1. Сохрани общий расчёт ширин по всем строкам. Лениво получай результат для конкретного индекса, например через WeakMap. Не используй строку поиска, активный фильтр или первый видимый экран как источник ширины.
2. Проверь, что новый отчёт получает новый индекс. При обновлениях на месте ограничь срок жизни сохранённых значений одной неизменяемой версией данных. Кэшировать HTML строк не нужно.
3. Добавь регрессии на чередование двух отчётов с разными самыми длинными путями и именами мутаторов, отсутствие совпадений, переключение статуса, набор текста и Show more. Контролируй положение столбцов в результате `getTableLayout` (`cli/html/client/get-table-layout.ts:14`).

## Как проверить

В изолированном окне без конкурирующих задач выполни восемь пар после двух разогревочных. Сохрани сырые серии, медиану, минимум, максимум и UTC. Проверка сравнивает результаты каждого варианта и сохранность полного отчёта. После успешного прогона убери только вспомогательные файлы этого опыта, затем сравни сборки на четырёх раннерах.

```bash
HTML_REVIEW=11 pnpm exec vitest run --project unit --maxWorkers=1 test/cli/html/client/{html-profile.review,render-tree,render-mutants-table,find-search-results,start-report}.test.ts
mv html-perf-11.json "$lab/"
git apply -R "$patches/html-profile.diff"
git apply -R --include=test/helpers/create-html-scale.ts "$patches/html-scale.diff"
for name in render-tree render-mutants-table find-search-results; do
  mv "cli/html/client/$name.reference.ts" "$lab/"
done
pnpm build
bash "$lab/analysis/architecture/verdicts.sh" "$lab/after"
for runner in node-test vitest jest mocha; do
  node "$lab/analysis/tools/compare-verdicts.mjs" --strict "$lab/before/$runner.json" "$lab/after/$runner.json" || exit 1
done
```

## Риски и границы

Несвоевременное повторное использование ширин обрежет данные. Сопоставляй `first-*` с `typing-*`. Если получишь устойчивую потерю на первом открытии либо индекс изменяется на месте без безопасного сброса, оставь исходную схему. Сохрани все вердикты, `killedIn`, настройки и формат отчёта. Кэш исполнения и адаптеры менять не нужно.

## Связанные промпты

[PERF-10](PERF-10.md) и [PERF-12](PERF-12.md) независимы. Общее состояние отчёта важно сохранить при переходе на [SKILL-02](SKILL-02.md).

## Критерий готовности

Принять, если табличная разметка совпадает при всех фильтрах, на `typing-5000` медиана ниже в повторном опыте и большинство пар быстрее, а новая загрузка не наследует ширины предыдущей. Дополнительно открой HTML в браузере для 5 000 файлов. Не менее трёх пар для первого открытия и ввода девяти префиксов пути, измеряй до отрисовки, сообщи медиану и диапазон. Проверь совпадение DOM и размеров столбцов, отсутствие устойчивого замедления. Если хотя бы одно условие не выполнено, опиши причину отказа и сними прототип. На четырёх адаптерах 12 из 12 совпадений по полному id, статусу, тесту и причине. В итоговом варианте зелёный `pnpm test` целиком с требуемыми 100% покрытия.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip и cspell. Не меняй changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit.
