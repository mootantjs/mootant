# FEAT-03: `--format agent` — построчный отчёт для LLM

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> azat-io/mootant. Источник: `analysis/06-ux-and-agents.md` §6.4
> («Предлагаемый компактный формат») и §6.7 (R8) (ветка `analysis/2026-11`);
> в сводке — `analysis/README.md` §3, п. 9. Польза: отчёт для агента на
> 55–62 % короче `--json` по токенам, одна строка на мутант. Риск для
> вердиктов: нет. Трудоёмкость: M. Тип: реализация; образцы и генератор
> готовы в `analysis/ux/tokens/`. Код сверен с `main` на 3c8aeb7.

## Контекст

Агент читает `--json`: слим-отчёт `cli/report/slim-run-report.ts:27`
(`run`) и `cli/report/slim-list-report.ts` (`list`). Форматы вывода —
`'json' | 'text'` (`cli/report/format-report.ts:10`), таблицы форматтеров —
`cli/report/format-run-report.ts:11-18` и `cli/report/format-report.ts:15-22`;
выбор — по `--json` (`cli/run-mutation.ts:86-94`, `cli/run-list.ts:42`).
Флага `--format` нет. Skill `skills/mootant/SKILL.md` на main разбирает
`--json` через `node -e` (`:76-88`).

## Что нашёл анализ

Замер (§6.4; токенизаторы `o200k_base`/`cl100k_base` из `js-tiktoken` как
приближение к токенизатору Claude, расхождение между ними ≤ 3 %):

| Формат | first-run | demo | core/text | list core |
| --- | ---: | ---: | ---: | ---: |
| `--json` | 6 816 | 4 173 | 842 | 1 401 715 |
| TOON от `--json` | +20 % | +20 % | +14 % | +19 % |
| текстовый отчёт | −59 % | −58 % | — | −67 % |
| **`--format agent` (v2)** | **−60 %** | **−55 %** | **−44 %** | **−62 %** |

- `--json` стоит 130–136 токенов на мутант к действию (`run`) и 86 (`list`);
  `list core` (1,4 млн токенов) не помещается ни в один контекст.
- TOON отвергнут: мутанты неоднородны; после «сплющивания» он всё равно
  длиннее v2 на 17–47 % на отчётах из десятков мутантов.
- Текстовый отчёт почти так же короток, но в нём короткие id, нет строки и
  имени покрывающего теста и есть выравнивание пробелами.
- Образцы: `analysis/ux/tokens/sample-compact-v2-first-run.txt`,
  `sample-compact-v2-demo.txt`, `sample-compact-v2-list-core.txt`; генератор
  — `analysis/ux/tokens/formats.mjs` (`compactRun2`, `compactList2`); замер —
  `measure-run.mjs`, результаты — `*-measure.json`.

Формат (правила §6.4):

```text
mootant run · vitest 5.1.0 · recommended · mode isolated · score 36.71% (covered 43.28%) · killed 29 timeout 0 survived 38 nocov 12 errors 0 · passed true
recheck: npx mootant run src --mutant <id>
legend: id :col mutator status [tests=N]  original → replacement; extend = test files to add a test to; near = covering test to start from

src/price.ts
10|  if (total >= 100) {
  x223xjw7z7bp :7 comparison-operator survived tests=4  total >= 100 → total >= 99
    extend: test/price.test.ts
    near: test/price.test.ts:6 "getDiscount > gives large orders 10% off"
```

1. Шапка одной строкой; затем `recheck:` — шаблон один раз; затем
   диагностики, по строке на каждую.
2. Пустая строка и путь файла от корня.
3. `<строка>|<исходная строка>` — один раз на строку кода с мутантами,
   длинная обрезана вокруг изменения с `…`, как `before` сейчас.
4. Мутант: `<полный id> :<столбец> <мутатор> <статус> [tests=N]
   <original> → <replacement>`; пустой текст — `∅`, перевод строки — `⏎`.
5. С отступом: `extend:` (если отличается от предыдущего мутанта), `near:`,
   `! <сообщение>` для `Error`.
6. С `--all` убитые — одной строкой: `<id> <строка>:<столбец> <мутатор>
   killed by <файл>`.
7. Порядок — как в JSON.

## Состояние на main

Не сделано: на 3c8aeb7 `git grep -n "format agent\|'agent'"` по `cli core
types` пусто, `git log -S "format agent"` пуст, `ReportFormat` — только
`json` и `text`. Со 170ec52 появились skill (`skills/mootant/`) и
`--parallel-units`; `schemaVersion` — 4. Документация переехала в
репозиторий сайта (c45174c).

## Что сделать

1. Флаг `--format agent` (общий с FEAT-02; `--json` остаётся синонимом
   `--format json`). Совместимость с `--all` и `--verbose` — как у JSON или
   явная ошибка для `--verbose`.
2. Форматтеры `run` и `list`, построенные **из той же слим-модели**, что и
   JSON (`slimRunReport`, `slimListReport`), а не из полного отчёта, —
   чтобы поля не разошлись. Перенести логику `compactRun2`/`compactList2` из
   `formats.mjs` в TypeScript по стилю проекта.
3. Чистый stdout, как у `--json`: при нём чужой вывод уходит из stdout
   (`redirectStdout` в `cli/run-list.ts:23` и `cli/run-mutation.ts:55`); то
   же для `agent`.
4. Обновить skill: читать `--format agent`, полные id брать из него.

Решения автора:

- Имя: `agent` (анализ) или нейтральное (`compact`, `lines`); анализ — `agent`
  и не делать отдельно `--format compact` из `03-competitors.md` §6.2.
- Шапка с `legend:`: оставить (≈100 токенов) или убрать, если формат описан
  в skill; анализ — оставить, формат должен читаться без skill.
- Стабильность: зафиксировать формат как версионируемый (`v1` в шапке) или
  объявить нестабильным до 1.0.

## Как проверить

- Снапшот-тесты `run` и `list` на отчёте с выжившим, непокрытым, `Error`,
  `Ignored`, пустой заменой, многострочной заменой, длинной строкой, с `--all`.
- Повторить замер §6.4 скриптом `analysis/ux/tokens/measure-run.mjs` на тех
  же наборах (или хотя бы на demo и first-run): размер ≤ 45 % от `--json`.
- Агент со skill проходит цикл «найти выжившего → тест → перепроверка»,
  читая только этот формат.
- `--json` и текст байт-в-байт не меняются.

## Риски и границы

- Второй формат надо держать в синхроне с JSON — поэтому генерация из слим-
  модели и снапшоты.
- Полей меньше, чем в JSON: скрипты должны и дальше читать `--json`; это
  сказать в документации.
- Не делать TOON и MCP-сервер (§6.4, §6.5 — отвергнуты).

## Связанные промпты

- FEAT-02 — тот же флаг `--format`; делать его один раз.
- BUG-652 (`bug-prompts/BUG-652.md`) — префикс менеджера пакетов в
  `recheck:`.
- BUG-509 (`bug-prompts/BUG-509.md`) — чужой вывод в stdout.
- FEAT-01 — новый статус проверки типов должен печататься как `Ignored`.

## Критерий готовности

- Тесты: снапшоты обоих форматтеров, разбор `--format` в `test/cli`,
  несовместимые сочетания флагов.
- Документация: флаг и описание формата в репозитории сайта; skill
  обновлён; changelog.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются: задача только о выводе.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Не ломай публичный API (`exports` в `package.json`, типы в `types/`, формат
  конфига и отчётов) без явной необходимости; `--json` остаётся как есть.
- Сообщения коммитов — Conventional Commits (commitlint).
