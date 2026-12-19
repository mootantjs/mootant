# DOCS-06 — Показать тест мутатора через mootant/testing на сайте

> Источник — [опыт автора плагина](../architecture/plugin.md), § «Контроль по примеру из документации» · analysis/2026-12  
> Польза — автор плагина проверит правила, пропуски и позиции без отдельного процесса и ручных типов JSON  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — S  
> Что ломает — ничего  
> Тип — реализация

## Контекст

Работай в **mootantjs/website**. В разделе Check the mutator (`website/content/advanced/custom-mutators.mdx:506`) пример запускает `npx` из теста, разбирает JSON и заново объявляет интерфейс результата. Сайт уже зависит от Mootant 0.5.0 (`website/package.json:36`). Публичный модуль из mootantjs/mootant (`package.json:47`, `core/testing/index.ts:10`) даёт асинхронный `listMutants` прямо в процессе теста.

## Доказательства

Подтверждено на Node 24.22.3. У `dates/date-setter` с включённой опцией `getters` совпали результаты CLI и API на коде руководства. Строки 12 и 19 меняют `setHours` на `setMinutes`, 27 меняет `getHours` на `getMinutes`, 32 отмечена `dates/not-a-date`. Строка 23 не мутируется. При отсутствии пресетов CLI подразумевает `recommended`, функция — пустой список (`types/testing/list-mutants-options.d.ts:31`). Этот нюанс нужен автору теста.

Временный пример извлеки в отдельную папку внутри рабочего дерева сайта с установленными зависимостями. Ветка анализа находится в другом репозитории, поэтому fetch выполняется по URL. В этом примере сайт уже содержит нужный SHA документации. В shallow-клоне при необходимости сначала получи его с origin сайта.

```sh
git fetch origin b85def1dddaaab90d61013bb5b148f882faf1905
git fetch https://github.com/mootantjs/mootant.git analysis/2026-12
git show FETCH_HEAD:analysis/experiments/plugin-guide.diff | git apply
bash review-docs/verify.sh
(cd review-docs && ../node_modules/.bin/mootant list mootant/cases.ts --skipped --json)
```

## Состояние на main

Снимки Mootant `219ac2d3c560f8e768cada9262455506baf9ded0` и сайта `b85def1dddaaab90d61013bb5b148f882faf1905`. Поиск `git grep -inE 'mootant/testing|listMutants' -- content` нашёл только дерево файлов (`website/content/community/contributing.md:133`, `website/content/community/contributing.md:150`). Перепроверь перед изменением. Префикс `website/` в ссылках обозначает корень этого репозитория.

## Что сделать

1. Добавь в `content/advanced/custom-mutators.mdx` короткий пример на Vitest с `import { listMutants } from 'mootant/testing'`, локальным плагином и `await`. Сохранить текущий вариант как интеграционную проверку CLI.
2. Используй прежний пример с `filename`, `code`, `skipped: true` и явным `extends: ['recommended']`. Покажи, что `ignored` и `skipped` различаются, а ошибка отклоняет Promise (`types/testing/list-mutants-result.d.ts:26`, `core/testing/list-mutants.ts:20`).
3. Не меняй генерацию сайта и синхронизируемый `contributing.md`. Оставь в итоговом изменении только MDX, убери созданные для проверки временные файлы.

## Как проверить

Повтори тест из нового блока на исходном примере и сопоставь с CLI четыре строки и отсутствие строки 23. Убедись, что выключение `getters` убирает строку 27. Запусти `pnpm test` и `pnpm build` сайта. Код раннеров не меняется, проверяется эквивалентность выдачи мутаторов.

## Риски и границы

Относительный импорт зависит от местоположения файла теста. Укажи его в тексте и сохрани суффикс `.ts`. Не обещай полного совпадения объектов CLI и API или наличия ключа `skipped` без запроса.

## Связанные промпты

[ARCH-04](ARCH-04.md) касается проверки опций в основном репозитории. Публикация руководства от него не зависит.

## Критерий готовности

Пример самодостаточен рядом с плагином, даёт описанные четыре изменения, `pnpm test` сайта целиком и `pnpm build` проходят.

## Ограничения

Пиши по-английски в тоне сайта. TypeScript, ESM, `let`, JSDoc для функций, строгий ESLint, cspell и knip. Не правь changelog вручную. Не создавай веток, коммитов или PR. Предложи Conventional Commit.
