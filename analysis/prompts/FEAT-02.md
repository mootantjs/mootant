# FEAT-02 — Показать больше разных строк в десяти предупреждениях GitHub

> Источник — [Конкуренты и фичи](../03-competitors.md), §5 · analysis/2026-12  
> Польза — автор PR увидит проблемы других строк, даже если на одной строке много похожих замен  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — M  
> Что ломает — порядок и состав первых 10 warning при переполнении  
> Тип — реализация

## Контекст

Работай в mootantjs/mootant. В `run --format github` отдельные лимиты для ошибок и предупреждений. Порог и диагностические ошибки идут первыми. Затем `listMutantsToActOn` выбирает мутантов в порядке текстового отчёта (`cli/report/format-github-annotations.ts:16`, `cli/report/format-github-annotations.ts:65`, `cli/report/format-github-annotations.ts:94`). Улучши отбор уже вычисленных предупреждений.

## Доказательства

Подтверждено на Node.js 24.22.3 локально, без загрузки на GitHub. В файле из четырёх строк первая инициализирует массив из 12 чисел. Ещё три строки экспортируют разные числовые параметры. Тест загружает все значения. Выжили 15 мутаций, 10 из 10 команд `::warning` приходятся на первую строку, `::notice` говорит о пяти пропущенных. В step summary все 15. Прогноз — четыре строки в той же квоте помогут найти более разнообразные проверки.

В Bash с Node.js 24 и pnpm из корня проекта подними отдельную временную фикстуру. Все дальнейшие команды используют ту же оболочку.

```sh
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/03-competitors.md
pnpm install --frozen-lockfile
pnpm build
tmp=$(mktemp -d)
ln -s "$PWD/bin" "$PWD/dist" "$PWD/node_modules" "$tmp/"
git show FETCH_HEAD:analysis/tools/compare-verdicts.mjs > "$tmp/check.mjs"
git show FETCH_HEAD:analysis/architecture/verdicts.sh > "$tmp/check.sh"
bash "$tmp/check.sh" "$tmp/before"
git show FETCH_HEAD:analysis/experiments/feat-annotations.diff > "$tmp/input.diff"
(cd "$tmp" && git init -q && git apply input.diff)
(cd "$tmp" && bash review/annotations/run.sh)
grep -c '<details>' "$tmp/review/annotations/summary.md"
```

## Состояние на main

На `219ac2d3c560f8e768cada9262455506baf9ded0` `take` выдаёт квоту в порядке обхода (`cli/report/format-github-annotations.ts:57`), тесты закрепляют предел и ленивое построение тела (`test/cli/report/format-github-annotations.test.ts:202`, `test/cli/report/format-github-annotations.test.ts:240`). Перед правкой повтори пример на текущем main и проверь, осталась ли задача.

## Что сделать

1. Только при переполнении предупреждений выбери первые в стабильном порядке разные пары «файл, начальная строка изменения» до 10. Если осталось место, дозаполни отложенными повторами. Порядок публикации выбранных записей оставь исходным. Заголовок, относительный путь и диапазон получай из тех же данных, что при построении команды (`cli/report/format-github-annotations.ts:172`, `cli/report/get-changed-region.ts:43`). Учитывай `focus` и перевод позиций в строки Git. Обработай случай без видимой позиции.
2. Сохрани приоритет ошибок, точный суммарный `left` и одно уведомление о пропусках (`cli/report/format-github-annotations.ts:110`). Строй тела только для показанных команд. Не создавай словарь всех строк большого репозитория, достаточно помнить выбранные ключи и первые запасные элементы в пределах лимита.
3. Не добавляй флаги и конфиг. Измени описание порядка в JSDoc и тесты. Укажи для отдельного обновления сайта, что при избытке предупреждений выбирается первая замена каждой новой строки.

## Как проверить

После пересборки повтори `(cd "$tmp" && bash review/annotations/run.sh)`. Из `github.log` возьми строки `::warning`. Должно быть 10, из них семь на первой строке и по одной на остальных, `::notice` оставляет пять. В сводке всё ещё 15 подробностей с теми же id. Проверь 0, 9, 10 и 11 записей, один длинный массив, два файла с одинаковой строкой, отсутствие пути, смешанные `Error`, `Survived` и `NoCoverage`, CRLF, U+2028, удаление элемента с запятой на предшествующей строке.

Пересобери и повтори прогон на четырёх адаптерах. Сравни по полному id, статусу и файлу убийства. Ожидается ноль расхождений.

```sh
pnpm build
bash "$tmp/check.sh" "$tmp/after"
for runner in vitest jest mocha node-test; do
  node "$tmp/check.mjs" "$tmp/before/$runner.json" "$tmp/after/$runner.json" || exit 1
done
pnpm exec vitest run test/cli/report/format-github-{annotations,summary}.test.ts
pnpm exec vitest run test/adapters/{vitest,jest,mocha,node-test}/index.contract.test.ts
pnpm test
```

## Риски и границы

Без переполнения сохраняй последовательность побайтно. Не меняй отбор мутантов, текст лога, SARIF, summary, JSON и коды выхода. Приоритет по расположению не гарантирует ценности теста. Не скрывай остальные результаты полностью.

## Связанные промпты

Независимо от [FEAT-05](FEAT-05.md). Ошибка пустого отбора должна участвовать в обычной квоте ошибок.

## Критерий готовности

Четыре строки вместо одной на контрольной фикстуре. Объём вывода ограничен. Без переполнения вывод прежний. Тесты ошибок, экранирования и числа вызовов форматирования зелёные. Требуется зелёный `pnpm test` целиком, включая 100% покрытия там, где это требует проект.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR в проекте. Предложи Conventional Commit с `!` для breaking change.
