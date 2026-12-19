# PERF-10 — Собирать файлы дерева без повторного копирования групп

> Источник — [измерения HTML](../performance/report.md), § «Выбор изменений» · analysis/2026-12  
> Польза — уменьшение задержки при открытии дерева с тысячами файлов в одном каталоге  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — S  
> Что ломает — ничего  
> Тип — реализация

## Контекст

Работай в mootantjs/mootant. Открытие файла и фильтрация дерева HTML-отчёта вызывают один рендерер (`cli/html/client/render-files-view.ts:103`, `cli/html/client/start-report.ts:640`). В `cli/html/client/render-tree.ts:26` каждый добавляемый файл заставляет заново копировать предыдущие файлы каталога. Имя запроса тоже многократно приводится к нижнему регистру.

## Доказательства

Подтверждено [парными измерениями](../data/html/PERF-10.json) функции клиента под Node 24.22.3, Vitest 5.1.2. В одном каталоге на 5 000 файлов медиана построения разметки упала с 35,522 [34,888–58,357] до 10,929 [10,314–12,764] мс, быстрее в 8 из 8 пар. В 50 каталогах по 100 файлов выигрыш меньше, 12,674 → 11,811 мс. Для 50 каталогов по два файла медиана хуже на 0,029 мс. Цифры относятся к функциям до вставки разметки в DOM. Выигрыш во времени отклика браузера не измерен.

Из корня чистого временного дерева mootantjs/mootant в одной сессии Bash, Node 24.22.3. Сначала проверь базу, затем примени прототип или реализуй изменение сам.

```bash
git fetch origin analysis/2026-12
lab=$(mktemp -d)
git archive FETCH_HEAD analysis/experiments/html-scale.diff analysis/experiments/html-profile.diff analysis/experiments/PERF-10.diff analysis/architecture/verdicts.sh analysis/tools/compare-verdicts.mjs | tar -x -C "$lab"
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

Снимок `219ac2d3c560f8e768cada9262455506baf9ded0`. Проверь `git grep -n "directories" -- cli/html/client/render-tree.ts`. Если группы уже пополняются на месте, проверь, осталась ли повторная работа, и не применяй патч механически. Перед применением прототипа проверь контекст патча. Для повтора после сверки выполни `git apply "$patches/PERF-10.diff"` в той же сессии. Временные копии исходных функций делай до любых правок.

## Что сделать

1. Нормализуй регистр запроса один раз. Для каждой директории заведи один локальный массив совпавших файлов. Добавляй очередную ссылку к уже найденным. Массивы исходного индекса должны оставаться неизменными.
2. Оставь сортировку, порядок корневых файлов, текущую страницу, подписи статусов, экранирование ссылок и текст отсутствия результатов (`cli/html/client/render-tree.ts:32`, `cli/html/client/render-tree.ts:43`, `cli/html/client/render-tree.ts:71`).
3. Добавь тесты для файлов корня и подкаталогов, разного регистра, пробелов, символов # и :, активного файла и пустой выборки. Проверь повторную фильтрацию с тем же индексом.

## Как проверить

В изолированном окне без конкурирующих задач выполни восемь пар после двух разогревочных. Сохрани сырые серии, медиану, минимум, максимум и UTC. Проверка сравнивает результаты каждого варианта и сохранность полного отчёта. После успешного прогона убери только вспомогательные файлы этого опыта, затем сравни сборки на четырёх раннерах.

```bash
HTML_REVIEW=10 pnpm exec vitest run --project unit --maxWorkers=1 test/cli/html/client/{html-profile.review,render-tree,render-mutants-table,find-search-results,start-report}.test.ts
mv html-perf-10.json "$lab/"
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

В браузере к стоимости добавится замена DOM. На множестве маленьких каталогов эффект может потеряться в шуме. Проверь `flat-5000`, `spread-5000` и оба малых контроля. Не смешивай с изменением объёма выдачи. Сохрани все вердикты, `killedIn`, настройки и формат отчёта. Кэш исполнения и адаптеры менять не нужно.

## Связанные промпты

[PERF-11](PERF-11.md) и [PERF-12](PERF-12.md) затрагивают соседние функции. Выполнять независимо.

## Критерий готовности

Прежняя разметка совпадает побайтно на проверенных входах. Для одного большого каталога медиана ниже и большинство пар быстрее. На малых входах опиши отрицательные результаты. На четырёх адаптерах 12 из 12 совпадений по полному id, статусу, тесту и причине. В итоговом варианте зелёный `pnpm test` целиком с требуемыми 100% покрытия.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip и cspell. Не меняй changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit.
