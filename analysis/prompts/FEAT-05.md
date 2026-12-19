# FEAT-05 — Выбирать поведение CI при пустом результате --since

> Источник — [Конкуренты и фичи](../03-competitors.md), §5 · analysis/2026-12  
> Польза — проверка PR по явному решению команды останавливается либо запускает все мутации в исходной области  
> Приоритет — medium  
> Риск для вердиктов — medium  
> Трудоёмкость — M  
> Что ломает — ничего  
> Тип — реализация

## Контекст

Работай в mootantjs/mootant. В режиме `--since` ранний выход при нуле выбранных мутантов пропускает dry run (`core/run-mutants.ts:396`). Порог пропускается при пустом знаменателе (`cli/report/build-run-report.ts:145`). Это допустимо для большинства PR с правкой документации. При изменении только тестов некоторые команды хотят явную ошибку либо полную проверку затронутого ими каталога.

## Доказательства

Подтверждено на Node.js 24.22.3. В примере до правки теста `99 → 100` убит, порог 100 пройден. Ослабляю проверку с точного числа до типа. С `--since HEAD --threshold 100` ноль мутантов, ноль тестов, `score: null` и `passed: true`. Без `--since` тот же `c6qhbfeyxqv0` выжил, score равен 0, код выхода 1. Это действующее правило. Польза от альтернативной политики — прогноз. Коммит ниже нужен только для HEAD отдельного временного репозитория.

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
git show FETCH_HEAD:analysis/experiments/feat-empty-since.diff > "$tmp/input.diff"
(cd "$tmp" && git init -q && git apply input.diff)
(cd "$tmp" && git add review/scope && git -c user.name=Fixture -c user.email=fixture@example.invalid -c commit.gpgSign=false commit -qm initial && bash review/scope/run.sh)
```

## Состояние на main

На `219ac2d3c560f8e768cada9262455506baf9ded0` пути берутся из CLI или `run.paths` (`core/run-mutants.ts:328`), полный список уже получен до применения фильтра (`core/run-mutants.ts:340`), нет параметра для пустой выборки в `cli/parse-arguments.ts:84` и `core/config/validate-config.ts:17`. Перед правкой повтори пример на текущем main и проверь, осталась ли задача.

## Что сделать

1. Введи `mootant run src --since HEAD --threshold 100 --on-empty fail` и `run.onEmpty`. Допустимые значения — `pass` по умолчанию, `fail` и `run-all`. Приоритет у CLI. Применяй при ровно нуле отобранных `--since` мутантов. Настройка из конфига не действует без `--since`. Явный флаг для list, UI, обычного запуска или `--mutant` отвергай с понятным сообщением. Сохрани действие явного `--mutant` при наличии настройки в конфиге.
2. `pass` оставь как сейчас. `fail` выдаёт диагностику уровня error `empty-selection` с ref и подсказкой, `passed: false`, код 1. В полном JSON сохраняй `score: null`, в slim по-прежнему пропускай пустой score (`cli/report/slim-run-report.ts:28`). Не подделывай результат тестов.
3. `run-all` один раз использует исходные пути из CLI или явного `run.paths`. Без них не запускать. Используй исходный список после всех настроек и исключений, снимая только фильтр строк. Сообщи о расширении до планирования и запуска, сохрани `ref`, `base` и признак фактического полного охвата путей в отчёте, в команде повторения исключи фильтр. При повторно пустом списке верни `empty-selection` с кодом 1. Сверь с прямым полным запуском на том же наборе путей и настройках кэша.
4. Обнови справку, валидацию, типы, тесты выходных кодов и обоих типов JSON. Отдельно опиши стоимость полного запуска и невозможность автоматически вывести все затронутые тестом исходники.

## Как проверить

После пересборки в `$tmp/review/scope` выполни `node ../../bin/mootant.js run src --no-cache --all --json --verbose --since HEAD --threshold 100 --on-empty fail`. Ожидается код 1 с `empty-selection`. Для `pass` — код 0 как раньше. Для `run-all` — код 1 из-за выжившего, полное совпадение с `after.json` по id, статусу и файлу убийства. Повтори с путями только в конфиге, с другим cwd и вторым каталогом вне области. Убедись, что наружу ничего не попало. Проверь непустой diff, только ignored, только CompileError, NoCoverage, ошибочную ревизию, ошибку чтения, `--mutant`, UI.

Пересобери и повтори прогон на четырёх адаптерах. Сравни по полному id, статусу и файлу убийства. Ожидается ноль расхождений.

```sh
pnpm build
bash "$tmp/check.sh" "$tmp/after"
for runner in vitest jest mocha node-test; do
  node "$tmp/check.mjs" "$tmp/before/$runner.json" "$tmp/after/$runner.json" || exit 1
done
pnpm exec vitest run test/cli/parse-arguments.test.ts test/core/run-mutants.test.ts test/core/config/validate-config.test.ts test/cli/report/build-run-report.test.ts
pnpm exec vitest run test/adapters/{vitest,jest,mocha,node-test}/index.contract.test.ts
pnpm test
```

## Риски и границы

Не расширяй запуск при ошибке Git, проблемах перечисления файлов или если есть выбранные мутанты, даже если у всех отсутствует вклад в score. Не запускай повторно через рекурсию. Не трактуй непустую выборку как доказательство правильности diff. Ослабленные тесты в смешанном PR могут остаться незамеченными.

## Связанные промпты

[BUG-928](BUG-928.md) затрагивает потерю отдельных изменений при чтении Git. Исправить отдельно, иначе часть строк может теряться при непустом результате. [FEAT-03](FEAT-03.md) должен отличать фильтр от полного запуска после пустого отбора.

## Критерий готовности

Без явной настройки поведение прежнее. В контрольном PR все три политики дают предписанные результаты. Выборка до выполнения ограничена заявленными путями. JSON корректен и при ошибке. Требуется зелёный `pnpm test` целиком, включая 100% покрытия там, где это требует проект.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR в проекте. Предложи Conventional Commit с `!` для breaking change.
