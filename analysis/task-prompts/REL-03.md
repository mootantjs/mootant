# REL-03: срез BOM в `parseJson`

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> mootantjs/mootant. Источник: `analysis/07-compat-and-release.md` §7.4.6,
> п. 12 (ветка `analysis/2026-11`); id в анализе: R10. Польза: загрузка
> конфига не ломается от UTF-8 BOM в `package.json`, который Node и npm
> читают. Риск для вердиктов: нет. Трудоёмкость: S. Тип: реализация. Код
> сверен с `main` на cd01085.

## Контекст

Конфиг ищет lilconfig с загрузчиками Mootant (`core/config/load-config.ts`):
от рабочего каталога вверх до домашнего (вне его — до `/`). `package.json`
(ключ `mootant`), `.mootantrc` и `.mootantrc.json` читает как JSON одна
функция `parseJson` — загрузчик `.json` и `noExt` (`load-config.ts:58-59`), а
она — просто `JSON.parse(text)` (`load-config.ts:145-147`). `package.json`
проекта читают и другие места, без lilconfig (см. шаг 2).

Это подтверждённая мелочь из §7.2.2 (R10, low). До начала проверь, не сделана
ли задача уже. Эксперимент M5 — в `analysis/data/compat-experiments.md`.

## Что нашёл анализ

M5 (воспроизведено): `package.json` с UTF-8 BOM на пути от cwd до `$HOME`
(или `/`) → `Error: Cannot load package.json: Unexpected token …` (токен — сам
BOM). Node и npm такой файл читают; lilconfig свой BOM срезает, а загрузчик
Mootant — нет.

Файлы анализа лежат только в ветке `analysis/2026-11`. У неё нет общей истории
с `main`, поэтому не сливай и не перебазируй её, а читай файлы так:

```bash
git fetch origin analysis/2026-11
git show origin/analysis/2026-11:analysis/07-compat-and-release.md
git show origin/analysis/2026-11:analysis/data/compat-experiments.md
git archive origin/analysis/2026-11 analysis/<каталог> | tar -x -C <tmp>
```

## Состояние на main

Анализ снят на 170ec52 (пакет 0.1.0). На main уже v0.4.0, история переписана
(корень cd68c2d, 170ec52 в ней нет), документация переехала в репозиторий
сайта mootantjs/website (c45174c), папки `docs/` на main нет.

Не сделано: `core/config/load-config.ts:145-147` — `return JSON.parse(text)`,
он же загрузчик `.json` и `noExt` (`load-config.ts:58-59`);
`git grep -n -i "ufeff" -- core cli adapters bin` пуст.

## Что сделать

1. **Шаг 1, `parseJson`.** Срезать ведущий BOM (U+FEFF; в коде — `\uFEFF`,
   не сам невидимый символ) перед `JSON.parse`, как JSON-загрузчик lilconfig.
   Тест — в `test/core/config/load-config.test.ts` на `package.json` и
   `.mootantrc` (его читает `noExt`) с BOM.
2. **Шаг 2, остальные читатели `package.json` проекта.** Вывод по коду, анализ
   это не проверял: после шага 1 `package.json` проекта с BOM дойдёт до
   читателей, которые ошибку разбора глотают, и вместо понятной ошибки
   получится тихо неверный результат:
   - `core/files/read-package-type.ts:16-21` — тип пакета `null`; её зовут
     загрузка TS-конфига, preload тестовых процессов и проверка TS в
     node:test;
   - `adapters/shared/read-test-scripts.ts:206-222` — по скриптам ищутся
     команды node:test, Jest и Mocha;
   - `cli/html/read-project-name.ts:11-21`.

   Срезать и там одной общей функцией, с тестом на каждый вызов. Тесты — по
   зеркальным путям: `test/core/files/read-package-type.test.ts`,
   `test/adapters/shared/read-test-scripts.test.ts`,
   `test/cli/html/read-project-name.test.ts`; у общей функции — по пути её
   файла (`<каталог>/<имя>.ts` → `test/<каталог>/<имя>.test.ts`).
   `core/files/resolve-export.ts:29` читает манифесты установленных пакетов
   (jiti, vitest, svelte, vue), не проекта.

Шаги 1 и 2 независимы: их можно сделать одним изменением или двумя, тогда
автор закоммитит их отдельно. В итоге предложи по сообщению коммита на шаг,
например `fix: strip bom from json configs` и
`fix: strip bom from package.json of the project`.

Решений автора в этой задаче нет.

## Как проверить

- Тесты из «Что сделать».
- M5 из `analysis/data/compat-experiments.md` до и после правки: с BOM в
  `package.json` `mootant list src` больше не падает с `Unexpected token`.
- На фикстурах без BOM вердикты и вывод не меняются.

## Риски и границы

- Если остановиться на шаге 1, проект с BOM в `package.json` получит тихо
  неверный результат вместо ошибки (см. шаг 2).
- Не входит: граница поиска конфига (§7.4.6 п. 3, R3).

## Связанные промпты

- REL-02 (проверка версии Node в bin) и REL-04 (загрузка TS-конфигов и кэш
  jiti) — бывшие подзадачи одного промпта «мелочи перед 1.0»; независимы,
  порядок любой. С REL-04 пересекается `readPackageType` (шаг 2): ею загрузка
  TS-конфига узнаёт тип пакета (`core/config/load-typescript-config.ts:34`).
- REL-01 (Windows) — независим.

## Критерий готовности

- Тесты в `test/core/config/load-config.test.ts`: `package.json` и
  `.mootantrc` с BOM загружаются.
- Тест общей функции и тест на каждый её вызов по зеркальным путям (шаг 2).
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются, если задача не про них: любое неожиданное
  расхождение вердиктов с базой — блокер.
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
  изменений; если шаги независимы — по сообщению на шаг.
