# PERF-12 — Остановить поиск HTML-отчёта после заполнения выдачи

> Источник — [измерения HTML](../performance/report.md), § «Выбор изменений» · analysis/2026-12  
> Польза — не строить недоступные пользователю результаты при каждом вводе в поиск  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — S  
> Что ломает — ничего  
> Тип — реализация

## Контекст

Работай в mootantjs/mootant. Общий поиск выдаёт до 30 результатов. Сначала идут совпавшие файлы, затем мутанты по рангу статуса и тесты. Сейчас срез выполняется после построения трёх списков (`cli/html/client/find-search-results.ts:35`, `cli/html/client/find-search-results.ts:58`, `cli/html/client/find-search-results.ts:88`). Любой введённый символ повторяет вызов (`cli/html/client/start-report.ts:634`).

## Доказательства

Подтверждено [парными измерениями](../data/html/PERF-12.json) функции клиента под Node 24.22.3, Vitest 5.1.2. На 5 000 файлов, 15 000 мутаций и 603 теста ввод девяти префиксов пути `cart-0001` занимает суммарно 89,340 [87,902–180,931] мс на базе и 10,321 [8,396–13,380] мс на прототипе. Быстрее в 8 из 8 пар. У файлов общий префикс. На точном id выигрыш не подтверждён, 4,296 → 4,249 мс. Цифры относятся к функциям до вставки разметки в DOM. Выигрыш во времени отклика браузера не измерен.

Из корня чистого временного дерева mootantjs/mootant в одной сессии Bash, Node 24.22.3. Сначала проверь базу, затем примени прототип или реализуй изменение сам.

```bash
git fetch origin analysis/2026-12
lab=$(mktemp -d)
git archive FETCH_HEAD analysis/experiments/html-scale.diff analysis/experiments/html-profile.diff analysis/experiments/PERF-12.diff analysis/architecture/verdicts.sh analysis/tools/compare-verdicts.mjs | tar -x -C "$lab"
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

Снимок `219ac2d3c560f8e768cada9262455506baf9ded0`. Проверь `git grep -nE "MAX_RESULTS|findSearchResults" -- cli/html`. Если приоритет файлов уже изменён, пересмотри условие остановки перед правкой. Перед применением прототипа проверь контекст патча. Для повтора после сверки выполни `git apply "$patches/PERF-12.diff"` в той же сессии. Временные копии исходных функций делай до любых правок.

## Что сделать

1. Выходи сразу после заполнения доступных мест файлами, сохраняя исходный порядок и способ построения ссылок. При отсутствии запроса сохрани особую выдачу мутантов, требующих внимания (`cli/html/client/find-search-results.ts:53`).
2. При оставшихся местах сначала найди и отсортируй все совпадения по статусу с сохранением порядка внутри одинакового ранга. Описывай только нужный префикс. Переходи к тестам при наличии свободных мест.
3. Защити случаи 0, 29, 30, 31 совпавших файлов, позднюю приоритетную мутацию, одинаковый ранг, неточный регистр, путь с пробелами, полный id, совпадение только в тесте, пустую выдачу. Сверь клавиши и активный результат (`test/cli/html/client/start-report.test.ts:749`).

## Как проверить

В изолированном окне без конкурирующих задач выполни восемь пар после двух разогревочных. Сохрани сырые серии, медиану, минимум, максимум и UTC. Проверка сравнивает результаты каждого варианта и сохранность полного отчёта. После успешного прогона убери только вспомогательные файлы этого опыта, затем сравни сборки на четырёх раннерах.

```bash
HTML_REVIEW=12 pnpm exec vitest run --project unit --maxWorkers=1 test/cli/html/client/{html-profile.review,render-tree,render-mutants-table,find-search-results,start-report}.test.ts
mv html-perf-12.json "$lab/"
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

Прежняя политика иногда отдаёт все 30 мест файлам. Не меняй её в этой задаче. Преждевременная отсечка до сортировки мутантов потеряет важные результаты. При ином ранжировании условие остановки потребуется пересмотреть. Сохрани все вердикты, `killedIn`, настройки и формат отчёта. Кэш исполнения и адаптеры менять не нужно.

## Связанные промпты

[PERF-10](PERF-10.md) и [PERF-11](PERF-11.md) используют общий стенд. Отдельно учти [BUG-956](../ux/html.md) в том же файле, сохраняй результаты ранее исправленной версии.

## Критерий готовности

Данные выдачи и порядок на всех проверках совпадают. В повторном контроле по пути медиана меньше и большинство пар быстрее. Покажи также случай поиска точного id без ожидаемого ускорения. На четырёх адаптерах 12 из 12 совпадений по полному id, статусу, тесту и причине. В итоговом варианте зелёный `pnpm test` целиком с требуемыми 100% покрытия.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip и cspell. Не меняй changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit.
