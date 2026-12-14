# FEAT-03: `--format agent` — построчный отчёт для LLM

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> mootantjs/mootant. Источник: `analysis/06-ux-and-agents.md` §6.4
> («Предлагаемый компактный формат») и §6.7 (R8) (ветка `analysis/2026-11`);
> в сводке — `analysis/README.md` §3, п. 9. Польза: отчёт для агента на
> 55–62 % короче `--json` по токенам (на отчёте из трёх выживших — на 44 %),
> одна строка на мутант. Риск для вердиктов: нет. Трудоёмкость: M. Тип:
> реализация по прототипу (`analysis/ux/tokens/`); откуда форматтер берёт
> точные тексты изменения — решение автора. Код сверен с `main` на cd01085.

## Контекст

Агент читает `--json`: слим-отчёт `cli/report/slim-run-report.ts:27`
(`run`) и `cli/report/slim-list-report.ts:18` (`list`); полный печатает
`--json --verbose`. В слим-модели нет точных `original`/`replacement` мутанта
(`cli/report/slim-list-mutant.ts:10-12`; `focus` с текстами есть не у всех) и
версии раннера (`runnerVersion` — только в полном отчёте,
`types/report/run-report.d.ts:255`). Форматы вывода — `'json' | 'text'`
(`cli/report/format-report.ts:10`), тип общий у `list` и `run`; таблицы
форматтеров — `cli/report/format-run-report.ts:11-18` и
`cli/report/format-report.ts:15-22`. Форматтеры получают полный отчёт, а
мутантов к действию отбирает раньше `buildRunReport`
(`cli/report/build-run-report.ts:89`). Выбор формата — по `--json`
(`cli/run-mutation.ts:86-95`, `cli/run-list.ts:42`). Флага `--format` нет;
`--all` и `list --verbose` требуют `--json` (`cli/parse-arguments.ts:352-357`,
`:412-417`), а `run --verbose` и без `--json` печатает в stderr вывод тестов
(`:59-62`). Skill `skills/mootant/SKILL.md` на main разбирает `--json` через
`node -e` (`:76-88`).

## Что нашёл анализ

Замер (§6.4; токенизаторы `o200k_base`/`cl100k_base` из `js-tiktoken` как
приближение к токенизатору Claude, расхождение между ними ≤ 3 %):

| Формат | first-run | demo | core/text | list core |
| --- | ---: | ---: | ---: | ---: |
| `--json` | 6 816 | 4 173 | 842 | 1 401 715 |
| TOON от `--json` | +20 % | +20 % | +14 % | +19 % |
| текстовый отчёт | −59 % | −58 % | — | −67 % |
| **`--format agent` (v2)** | **−60 %** | **−55 %** | **−44 %** | **−62 %** |

Наборы: first-run — проект §6.1 (50 мутантов к действию), demo — копия
`docs/demo` на 170ec52 (32), core/text — прогон 9 файлов `core/text` самого
Mootant (3 выживших), list core — `list` по всему `core` (16 279 мутантов).

- `--json` стоит 130–136 токенов на мутант к действию (`run`) и 86 (`list`);
  `list core` (1,4 млн токенов) не помещается ни в один контекст.
- TOON отвергнут: мутанты неоднородны, и даже после «сплющивания»
  TOON-таблица на отчётах из десятков мутантов длиннее v2 (v2 короче её на
  17–47 %).
- Текстовый отчёт почти так же короток, но в нём короткие id, нет строки и
  имени покрывающего теста и есть выравнивание пробелами.
- Образцы: `analysis/ux/tokens/sample-compact-v2-first-run.txt`,
  `sample-compact-v2-demo.txt`, `sample-compact-v2-list-core.txt`; генератор
  — `analysis/ux/tokens/formats.mjs` (`compactRun2`, `compactList2`). Числа v2
  сняты с точными `original`/`replacement` из `--verbose`, у `run` — и с
  версией раннера (`measure-run.mjs:24`). `measure-run.mjs` меряет прототип,
  а не CLI; v2 для list core (`measure-list3.mjs`) в `*-measure.json` не
  сохранён — он только в таблице §6.4.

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

1. Шапка одной строкой; затем `recheck:` — шаблон один раз (в прототипе
   следом `legend:`); затем диагностики, по строке на каждую.
2. Пустая строка и путь файла от корня.
3. `<строка>|<исходная строка>` — один раз на строку кода с мутантами,
   длинная обрезана вокруг изменения с `…`, как `before` сейчас.
4. Мутант: `<полный id> :<столбец> <мутатор> <статус> [tests=N]
   <original> → <replacement>`; пустой текст — `∅`, перевод строки — `⏎`;
   длинный текст обрезается посередине (в прототипе длиннее 120 символов →
   57 + `…` + 57, `formats.mjs:155-156`).
5. С отступом: `extend:` (если отличается от предыдущего мутанта), `near:`,
   `! <сообщение>` для `Error`.
6. С `--all` убитые — одной строкой: `<id> <строка>:<столбец> <мутатор>
   killed by <файл>`.
7. Порядок — как в JSON.

Файлы анализа лежат только в ветке `analysis/2026-11`. У неё нет общей истории
с `main`, поэтому не сливай и не перебазируй её, а читай файлы так:

```bash
git fetch origin analysis/2026-11
git show origin/analysis/2026-11:analysis/06-ux-and-agents.md  # §6.4, §6.7 R8
git archive origin/analysis/2026-11 analysis/ux/tokens analysis/ux/first-run | tar -x -C <tmp>
```

## Состояние на main

Не сделано: на cd01085 `git grep -n "format agent\|'agent'"` по `cli core
types` пусто, `git log -S "format agent"` пуст, `ReportFormat` — только
`json` и `text`. С 170ec52 (в переписанной истории `main` его нет, он есть
только в ветке анализа):

- появились skill (`skills/mootant/`), `--parallel-units`, `schemaVersion` 4;
  выпущены 0.1.0–0.4.0 (`changelog.md`). Skill по readme ставится с GitHub
  (`npx skills add mootantjs/mootant`, `skills/readme.md:8`), то есть с
  `main`, независимо от версии пакета у пользователя;
- BUG-509 исправлен (a7901fb): при `--json` чужой вывод уходит в stderr
  (`cli/terminal/redirect-stdout.ts`), мимо перехвата идут только записи не
  через `process.stdout.write` (`:5-6`). BUG-652 открыт: `recheck` без
  префикса менеджера пакетов (`cli/report/format-command.ts:83`);
- документация и демо переехали в репозиторий сайта `mootantjs/website`
  (c45174c), папки `docs/` на `main` нет; `docs/demo` в последний раз есть в
  `c45174c^` и там совпадает с 170ec52;
- cd01085 (после 3c8aeb7) — Vitest и вычисляемые импорты, задачу не задевает.

## Что сделать

1. Флаг `--format <json|text|agent>` (общий с FEAT-02; `--json` — синоним
   `--format json`, вместе с другим `--format` — ошибка; можно и убрать
   `--json`, см. «Решения автора») и строка в справке
   (`cli/parse-arguments.ts:30-33`). `--all` разрешить и с `agent` (правило
   6). `format`, как `json`, в прогон не передавать
   (`cli/run-mutation.ts:47`). `--verbose` и `list --skipped` при `agent` —
   в «Решениях автора».
2. Форматтеры `run` и `list`. Набор полей мутанта держать как в слим-модели
   (`slimRunReport`, `slimListReport`), чтобы форматы не разошлись. Но
   точных `original`/`replacement` и `runnerVersion` в ней нет (см.
   «Контекст»), а прототип и числа §6.4 сняты с ними: без них `fmtChange`
   сравнивает строки (`formats.mjs:150-153`) и печатает `== → <` вместо
   `count === 1 → count <= 1`, а из шапки пропадает версия раннера. Откуда
   их брать — в «Решениях автора»; добавить их в сам `--json` теперь можно
   (вариант (в)). Логику `compactRun2`/`compactList2` перенести в TypeScript
   по стилю проекта.
3. Чистый stdout, как у `--json`: `redirectStdout` включить и для `agent`
   (`cli/run-mutation.ts:55`, `cli/run-list.ts:23`), `printDiagnostics` в
   stderr не печатать (`cli/run-mutation.ts:83-85`, `cli/run-list.ts:38-40`):
   диагностики уже в шапке.
4. Skill: мутанты читать из `--format agent`, полные id брать из него. В
   выпущенных 0.1.0–0.4.0 флага нет, а разбор строгий
   (`cli/parse-arguments.ts:264`), так что `--format` там — ошибка. Поэтому
   на CLI без флага (узнать по версии — её skill уже читает, `SKILL.md:130`)
   skill идёт нынешним путём через `--json`. Один прогон даёт один формат:
   второй прогон ради формата не добавлять.

Пп. 1–3 — одно изменение CLI: по отдельности они не работают. П. 4 (skill)
от них зависит, но автор может закоммитить его отдельно, следом. В итоге
предложи два сообщения коммита: для CLI и для skill.

Отдельно, в репозитории сайта `mootantjs/website`: `--format agent` на
странице CLI, описание формата и оговорка, что скрипты читают `--json`.

Решения автора:

- Откуда форматтер берёт точные тексты и `runnerVersion` (п. 2): (а) из
  полного `RunReport`/`ListReport`, который форматтеры и так получают
  (`cli/report/format-run-report.ts:15-17`), а набор полей мутанта — у
  функции, общей со `slimRunReport`; (б) из внутренней модели «слим +
  `original`/`replacement` + `runnerVersion`»; (в) вернуть
  `original`/`replacement` в сам `--json`, как предлагает таблица «чего не
  хватает» §6.4 (`runnerVersion` — туда же или из полного отчёта). Анализ
  советует «генерировать из той же слим-модели» (§6.4, R8), хотя мерил
  прототип с текстами из `--verbose`; это расхождение он не разбирает, а
  вариант (в) его снимает: форматтер берёт точные тексты из той же
  слим-модели, что и `--json`. Цена (в) — изменение формата `--json`: оно
  допустимо, но перечисли его в итоге; `--json` станет длиннее (см. замер в
  «Как проверить»).
- Имя: `agent` (анализ) или нейтральное (`compact`, `lines`). `--format
  compact` из `03-competitors.md` §6.2 п. 3 (`path:line:col: survived …` для
  problem matchers и редакторов) анализ с `agent` не сводил, и `agent` его не
  заменяет: путь и строка в v2 вынесены в заголовки групп. Делать ли его
  отдельно — вне этой задачи.
- `--json`: оставить синонимом `--format json` (п. 1, как в FEAT-02) или
  убрать в пользу `--format json`. Убрать — ломающее изменение CLI (вызовы с
  `--json` у пользователей перестанут работать), зато не нужно правило
  «`--json` вместе с другим `--format` — ошибка»; skill тогда на CLI с
  `--format` зовёт `--format json` там, где сейчас `--json` (п. 4). Решить
  один раз для FEAT-02 и FEAT-03, кто первый делает флаг. Вариант «убрать» —
  от составителя промпта.
- Строка `legend:`: оставить или убрать, если формат описан в skill. Анализ:
  шапку с легендой (~100 токенов) «можно убрать, если формат описан в skill»
  (§6.4); в прототипе легенда есть. Довод «формат должен читаться без skill» —
  не из анализа, решает автор.
- Стабильность: зафиксировать формат как версионируемый (`v1` в шапке) или
  объявить нестабильным до 1.0.
- `--verbose` при `agent`: у `run` он печатает вывод тестов в stderr, поэтому
  либо отчёт тот же, а `--verbose` влияет только на stderr, либо ошибка (и
  вывод тестов при `agent` не увидеть). `list --skipped`: v2 пропуски не
  печатает (`formats.mjs:160-172`), v1 печатал (`:40-48`) — печатать или
  ошибка.
- Сверка статусов по id в конце цикла skill (`SKILL.md:86-88`, «Done when»
  `:241-251`): оставить на `--json --all` или перевести на `grep` по
  `--format agent --all`.

## Как проверить

- Снапшот-тесты `run` и `list` на отчёте с выжившим, непокрытым, `Error`,
  `Ignored`, пустой заменой, многострочной заменой, длинной строкой, длинным
  `original` (обрезка посередине), с `--all`. Тесты — по зеркальным путям
  новых файлов, как у текстовых форматтеров:
  `cli/report/format-run-text-report.ts` →
  `test/cli/report/format-run-text-report.test.ts`.
- Замер токенов реального вывода, а не прототипа (`measure-run.mjs` считает
  `compactRun2`, нового форматтера не видит): на одном проекте подряд снять
  `--json` и `--format agent`, сверить счётчики шапки с `summary` JSON и
  посчитать оба файла `count.mjs` из `analysis/ux/tokens` во временном
  каталоге вне репозитория (`npm i js-tiktoken@1.0.21`, затем
  `node count.mjs <run.json> <run.agent.txt>`). Мутаторы с 170ec52 менялись —
  сравнивать доли, а не абсолютные числа. В варианте (в) `--json`
  удлиняется, поэтому доли считать от `--json` сборки с main, без новых
  полей, иначе они занижены.
  - first-run (`analysis/ux/first-run/create-project.sh <dir> <tgz>`, tgz —
    `pnpm build && pnpm pack`): критерий R8 — ≤ 45 % от `--json` (у
    прототипа 40 %).
  - demo (`git archive c45174c^ docs/demo | tar -x -C <dir>`, в копии
    поставить `vitest@5` и tgz) и list core (`node bin/mootant.js list core`
    на самом репозитории после `pnpm build`): порога R8 нет, сравнить с
    прототипом (−55 % и −62 %); у demo прототип на самой границе 45 %.
  - core/text — подмножество, снятое вне репозитория (§6.4); не
    воспроизводить.
- Агент со skill проходит цикл «найти выжившего → тест → перепроверка» на
  first-run, читая мутанты из `--format agent`; на 0.4.0 (без флага) skill
  идёт прежним путём через `--json`.
- Текст байт-в-байт не меняется, `--json` — тоже, если не выбран вариант (в):
  `test/cli/report/format-run-report.test.ts`,
  `test/cli/report/format-report.test.ts` и `test/cli/report/slim-*.test.ts`
  проходят без изменений. В варианте (в) в них меняются только ожидания с
  новыми полями; это изменение перечисли в итоге.

## Риски и границы

- Второй формат надо держать в синхроне с JSON — поэтому общий с JSON набор
  полей мутанта и снапшоты.
- Полей меньше, чем в JSON: скрипты должны и дальше читать `--json`; это
  сказать в документации на сайте.
- `--json` меняется только по «Решениям автора»: новые поля (вариант (в)) и
  отказ от флага `--json` (ломающее изменение CLI). Такие изменения
  перечисли в итоге.
- Skill и CLI разных версий: skill с `main` не должен требовать флаг, которого
  нет в установленной версии (п. 4).
- Не делать TOON (§6.4 — отвергнут) и MCP-сервер (§6.5 — отложен до 1.0 и
  быстрой перепроверки R11).

## Связанные промпты

- FEAT-02 — тот же флаг `--format` и то же решение о `--json`; делать их
  один раз, кто первый.
- BUG-652 (`analysis/bug-prompts/BUG-652.md`) — открыт: префикс менеджера
  пакетов в `recheck:`.
- BUG-509 (`analysis/bug-prompts/BUG-509.md`) — исправлен на main (a7901fb);
  для `agent` включить тот же перехват.
- FEAT-01 — новый статус проверки типов печатать рядом с `Ignored` (вне score
  и вне мутантов к действию), но под своим именем.

## Критерий готовности

- Тесты: снапшоты обоих форматтеров по зеркальным путям их файлов в
  `test/cli/report/`; разбор `--format` в `test/cli/parse-arguments.test.ts`
  (`--all` с `agent`, `--json` с другим `--format`, если `--json` остаётся,
  несовместимые сочетания); чистый stdout при `agent` в
  `test/cli/run-mutation.test.ts` и `test/cli/run-list.test.ts`.
- Skill (`skills/mootant/SKILL.md`) читает новый формат и работает с
  версиями без `--format`.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются: задача только о выводе.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Ломающие изменения публичного API (`exports` в `package.json`, типы в
  `types/`, формат конфига и отчётов) допустимы: проект в активной разработке.
  Если они есть, перечисли их в итоге и пометь сообщение коммита `!`.
- Тесты лежат по зеркальному пути: структура `test/` повторяет корневую, тест
  для `path/to/file.ts` — `test/path/to/file.test.ts`. Фикстуры — в
  `test/fixtures/`.
- Не создавай коммиты, ветки и pull request. В конце предложи сообщение
  коммита в формате Conventional Commits (commitlint), с `!` для ломающих
  изменений; если шаги независимы — по сообщению на шаг. `changelog.md`
  руками не правь: его собирает changelogen из коммитов при релизе
  (`release:version` в `package.json`).
