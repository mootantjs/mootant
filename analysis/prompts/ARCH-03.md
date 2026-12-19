# ARCH-03 — Опубликовать проверяемую JSON Schema для отчётов v5

> Источник — [раздел 1](../01-architecture.md), § «Публичные границы» · analysis/2026-12  
> Польза — интеграции и агенты смогут проверять отчёты без ручной копии интерфейсов  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — L  
> Что ломает — ничего  
> Тип — реализация

## Контекст

В mootantjs/mootant четыре формы JSON с одной версией 5. Их описывают `types/report/list-report.d.ts:56`, `types/report/slim-list-report.d.ts:44`, `types/report/run-report.d.ts:310`, `types/report/slim-run-report.d.ts:147`. Флаг `--verbose` выбирает полноту полей, `--all` в run — набор статусов. `listed` бывает `actionable` и `all`. Отбор не уменьшает счётчики summary (`cli/report/build-run-report.ts:79`, `cli/report/build-run-report.ts:180`, `cli/report/format-run-report.ts:16`). Дополнительные поля совместимы с версией по документации `website/content/reports/json.mdx:179` в mootantjs/website.

## Доказательства

Подтверждено. Исполнимой схемы v5 в `package.json:25` нет. В `git ls-files '*schema*.json'` есть схема SARIF. Её уже проверяют через Ajv (`test/cli/report/format-sarif-report.test.ts:309`, `package.json:111`). Прогноз — независимая проверка сериализованных данных поймает изменения обязательности и типов, пропущенные при синхронном редактировании TypeScript и сборщика отчёта.

Из корня mootantjs/mootant в одной сессии Bash сохрани результаты до правок для четырёх раннеров. Используй Node 24 и чистое рабочее дерево.

```sh
pnpm install --frozen-lockfile
pnpm build
git fetch origin analysis/2026-12
checks=$(mktemp -d)
git show FETCH_HEAD:analysis/architecture/verdicts.sh > "$checks/check.sh"
git show FETCH_HEAD:analysis/tools/compare-verdicts.mjs > "$checks/compare.mjs"
bash "$checks/check.sh" "$checks/before"
node bin/mootant.js list core/compare-code-units.ts --json --skipped > "$checks/list.json"
node bin/mootant.js list core/compare-code-units.ts --json --verbose > "$checks/full-list.json"
```

## Состояние на main

На `219ac2d3c560f8e768cada9262455506baf9ded0` сборщики задают версию сами (`cli/report/build-list-report.ts:121`, `cli/report/build-run-report.ts:191`). Проверь `git grep -n schemaVersion -- cli/report types/report` и текущие экспорты. Если версия уже изменилась, сопоставь поля, прежде чем фиксировать контракт текущей версии. Старые данные не обозначай новой версией.

## Что сделать

1. Опиши v5 в одном самодостаточном JSON с именованными ссылками на четыре формы. Выбери диалект, который поддерживает установленный Ajv, укажи `$schema`. Потребитель должен иметь возможность проверить конкретную ожидаемую форму отдельно и получить общий валидатор. В общем варианте разделяй по `command` и признаку полного отчёта, например присутствию `files` или `mutators`. В полной ветке требуй оба поля. Для пустого массива мутантов тоже должен работать однозначный выбор. Не полагайся на голый `oneOf` из пересекающихся открытых объектов.
2. Оставляй неизвестные дополнительные поля допустимыми. Различай пропуск и `null`, включая `since`, `summary.score` и позиции диагностики. Учти `focus`, `skipped`, `parallelUnits?: true`, статус CompileError и краткие записи Killed и Timeout (`cli/report/slim-run-report.ts:28`, `cli/report/slim-run-report.ts:52`, `types/report/slim-run-report.d.ts:166`). Не отождествляй `listed` с заполненностью массива. Не меняй выдачу CLI для удобства схемы.
3. Добавь в следующем независимом изменении экспорт `mootant/report.schema.json` и проверь содержимое пакета. Учти список включённых файлов (`package.json:59`) и поиск деклараций в `vite.config.ts:318`, где для обычного JSON сейчас возможна ошибка. Сделай узкое исключение для схемы, сохранив контроль неверных путей скриптов. Не вводи runtime-зависимость от Ajv. Дай пример чтения из установленного пакета.

## Как проверить

- `pnpm exec vitest run test/cli/report`. Добавь тесты через установленный Ajv на выходе сериализаторов и настоящем stdout. Для list проверь compact и full с `--skipped` и без. Для run проверь все четыре сочетания `--all` и `--verbose`. Отдельно проверь пустой список, `--since`, неизвестное дополнительное поле, ошибки и проигнорированные записи. Установи в копиях неверную версию, недопустимый статус, строку вместо счётчика или убери обязательное поле. Валидация должна отказать. Проверь точные подтипы отдельно, например полный отчёт с пропущенным полем.
- `pnpm build && pnpm pack --pack-destination "$checks"`. Распакуй архив в новый каталог потребителя, проверь `require.resolve('mootant/report.schema.json')` из него и прогони собранную схему по `$checks/list.json`, `$checks/full-list.json` и `$checks/before/*.json`. Сравни неизменённые JSON листинга побайтно при тех же флагах. У run исключи изменчивые времена.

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

У v5 нет отдельного поля полноты. Если из полного отчёта удалить все отличительные поля, общий валидатор может увидеть допустимый краткий отчёт. Покажи клиенту, как явно запросить проверку full. Не делай обязательным новое поле. Проверку смысла id и сумм оставь тестам сериализатора.

## Связанные промпты

[BUG-988](BUG-988.md) устраняет пропуск обязательного поля `killedBy` при вычисляемом имени. Добавь эту фикстуру к проверке полного run и дождись исправления до публикации. В образцах сторонних клиентов учитывай реальное поведение предыдущей версии.

[SKILL-02](SKILL-02.md) использует валидные входы v5 как первый шаг миграции к v6. Не меняй генератор в рамках ARCH-03. Закрепи разные формы v5 для последующей проверки читателей.

[ARCH-06](ARCH-06.md) касается регистрации форматов. Эти работы независимы. Политика смены версий затрагивает [REL-03](REL-03.md).

## Критерий готовности

Потребитель пакета валидирует четыре формы, положительные и отрицательные примеры защищены CI, CLI сохранил поведение. Зелёный `pnpm test` целиком с требуемыми 100% покрытия.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit с `!` для breaking change.
