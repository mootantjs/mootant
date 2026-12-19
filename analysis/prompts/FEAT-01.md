# FEAT-01 — Показывать границы проверки TypeScript у каждого выжившего

> Источник — [Конкуренты и фичи](../03-competitors.md), §5 · analysis/2026-12  
> Польза — агент видит, какие TS-замены уже проверены и где ещё нужно запустить компилятор  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — M  
> Что ломает — ничего  
> Тип — реализация

## Контекст

Работай в mootantjs/mootant. По умолчанию после тестов выживший TS/TSX с новой ошибкой типов переходит в `CompileError` вне score. Есть исключения, включая файлы вне корневого tsconfig и файлы с исходными ошибками (`types/config/run-config.d.ts:70`). Время проверки всего проекта (`cli/report/build-run-report.ts:134`) не отвечает на вопрос, дошла ли она до данного мутанта. Сохрани семантику вердиктов.

## Доказательства

Подтверждено на Node.js 24.22.3 и TS 6.0.3. Фикстура вызывает функции цены и флага без проверки результата. Если `include` содержит только цену, то замена `true → false` при объявленном результате `true` остаётся `Survived`. Если включить флаг, тот же `dexhx5nram99` становится `CompileError`. Когда включён только флаг и когда включены оба файла, результат цены `6zdbdd73q6pe` одинаковый — `Survived` без диагностик, хотя файл цены проверен только во втором случае. Прогноз — явная причина поможет агенту отложить сомнительный тест.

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
git show FETCH_HEAD:analysis/experiments/feat-typecheck-scope.diff > "$tmp/input.diff"
(cd "$tmp" && git init -q && git apply input.diff)
(cd "$tmp" && bash review/check/run.sh)
```

## Состояние на main

На `219ac2d3c560f8e768cada9262455506baf9ded0` отключение в `core/run-mutants.ts:473`, фильтр и отсутствие конфига в `core/typecheck/check-survivor-types.ts:110` и `core/typecheck/check-survivor-types.ts:122`, выход по файлу в `core/typecheck/check-survivor-types.ts:206`. Сохранение статуса при невозможности проверки уже закреплено в `test/core/typecheck/check-survivor-types.test.ts:416`. Перед правкой повтори пример на текущем main и проверь, осталась ли задача.

## Что сделать

1. Раздели отрицательный результат проверки и отсутствие достоверного ответа. Для исходных TS/TSX `Survived` собирай в текущем проходе `typecheck.state` со значениями `checked`, `skipped`, `inconclusive`. Для последних двух указывай `reason` из закрытого перечня. Различи отключение, отсутствие конфига или сервиса, файл вне программы, исходные ошибки, неподдерживаемую замену, сбой и отсутствие разбора. Учитывай повторную проверку показанного текста и частичный сбой (`core/typecheck/check-survivor-types.ts:131`, `core/typecheck/check-survivor-types.ts:315`, `core/typecheck/check-survivor-types.ts:358`).
2. Выводи метаданные в полном `run --json --verbose`, в том числе для получивших `CompileError` при `--all`. В `summary.typecheck` дай знаменатель и три счётчика всех целевых кандидатов независимо от `listed`. Определи `checked` как завершение текущей локальной проверки. Это не эквивалент `tsc -b`. Дополнительные поля допускает `types/report/run-report.d.ts:307`. Обнови типы и проверки отчётов, сохрани компактный формат.
3. Не вводи новый параметр. Сохрани предупреждение `typecheck-skipped`, прежние коды выхода, отмену через сигнал, отсутствие записи результата checker в кэш и действие `--no-typecheck`.

## Как проверить

После пересборки повтори `(cd "$tmp" && bash review/check/run.sh)`. Проверь `review/check/{price,flag,both}.json`. Числа checked/skipped/inconclusive ожидаются 1/1/0, 1/1/0 и 2/0/0. В первом случае у флага причина `outside-project`, во втором та же причина у цены. Исчезновение конфигурации, ошибка загрузки API, исключение после одного успешного кандидата и ошибка разбора должны оставлять объяснение у затронутых id. На JS не загружай TS. На тёплом кэше смени только include и проверь метаданные заново.

Пересобери и повтори прогон на четырёх адаптерах. Сравни по полному id, статусу и файлу убийства. Ожидается ноль расхождений.

```sh
pnpm build
bash "$tmp/check.sh" "$tmp/after"
for runner in vitest jest mocha node-test; do
  node "$tmp/check.mjs" "$tmp/before/$runner.json" "$tmp/after/$runner.json" || exit 1
done
pnpm exec vitest run test/core/typecheck/check-survivor-types.test.ts test/cli/report/{build-run-report,slim-run-report}.test.ts
pnpm exec vitest run test/adapters/{vitest,jest,mocha,node-test}/index.contract.test.ts
pnpm test
```

## Риски и границы

Не пытайся исправлять типы, включать project references или менять шаблоны допустимых замен. Не запускай вторую независимую проверку ради статистики. Не сохраняй исходники и тексты ошибок в новых полях.

## Связанные промпты

Согласуй с [FEAT-03](FEAT-03.md) чтение дополнительных полей и сравнение `CompileError`. Работу можно выполнить отдельно.

## Критерий готовности

Все исходные TS/TSX-выжившие однозначно классифицированы. Сумма трёх полей совпадает со знаменателем. Результаты, score, кэш, компактный JSON и диагностические сообщения прежние. Требуется зелёный `pnpm test` целиком, включая 100% покрытия там, где это требует проект.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR в проекте. Предложи Conventional Commit с `!` для breaking change.
