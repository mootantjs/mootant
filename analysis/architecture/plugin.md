# Автор плагина · проверка на суммах возврата

**Итог.** Новый мутатор `money/rounding` удалось написать на публичном API, зарегистрировать в пресете и убить его единственный мутант тестом на возврат денег. При положительной цене 1,25 округления `Math.trunc` и `Math.floor` оба дают 1. При возврате −1,25 нужны −1, а мутант возвращает −2. Такой замены нет в таблице встроенного `method-call` (`core/mutators/method-call.ts:60`, `core/mutators/method-call.ts:89`).

## Что сделал

Шёл по [Custom mutators](https://mootant.org/advanced/custom-mutators) и [Plugins](https://mootant.org/advanced/plugins), снимок сайта из [базовой линии](../00-baseline.md). Рабочая реализация и тесты — [diff](../experiments/author-plugin.diff), сокращённый [журнал](../data/architecture/plugin.log). Сборка 0.5.0 на Node 24.22.3. В новом worktree базового коммита выполни следующие команды. Временная ссылка подключает локальную сборку через публичные `exports`. Зависимости фикстуры дополнительно устанавливать не нужно.

```sh
pnpm install --frozen-lockfile
pnpm build
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/author-plugin.diff | git apply
mkdir -p review-plugin/node_modules
ln -s ../.. review-plugin/node_modules/mootant
pnpm exec tsc --ignoreConfig --strict --noEmit --module nodenext --target es2023 \
  --types node --allowImportingTsExtensions review-plugin/*.ts
(cd review-plugin && bash verify.sh)
```

Строгая проверка TypeScript 6.0.3 проходит без пропуска проверки библиотек.

1. Посетитель берёт целый вызов или корень цепочки, меняет только имя через `editText` и показывает эту часть через `focus`. Подсказка о позиции вызова в `website/content/advanced/custom-mutators.mdx:170` действительно полезна. Для изолированного теста `Math?.trunc(value)` замена сохранила `?.`. Вложенный параметр с именем `Math` пропущен по `getBinding` (`types/source/source-code.d.ts:87`). В коде примера нет защиты от подмены глобального объекта. Поэтому пропуск целочисленного литерала явно помечен как эвристика.
2. В пресете локальное имя `./rounding` переносимо (`website/content/advanced/plugins.mdx:119`, `core/plugins/create-mutator-registry.ts:43`). В CLI плагин зарегистрирован как `money`, в `listMutants` как `cash`. Там проверены идентификаторы `cash/rounding`, `cash/integer`, один пропуск, один `ignored` по комментарию и один обычный мутант. Хранить собственный префикс в плагине не пришлось.
3. Команда `list` вернула `zfwmx37xk07f`, фокус `trunc → floor`. С одним тестом `run --all --json --no-cache` вернул Survived, score 0. После добавления проверки −1,25 обычные тесты прошли, тот же id получил Killed и score 100. Временный тест удаляется при выходе из скрипта.
4. Дополнительный контроль на `Math.round(value)` измеряет опцию `round`. Булево `true` даёт один мутант, `false` — ноль. Строка `'false'` даёт один, опечатка `rounds: true` — ноль, диагностика в обоих случаях пуста. Здесь тип `Mutator<{ round: boolean }>` защищает автора посетителя, а в настройках конечного пользователя остаётся `object` (`types/mutator/mutator-setting.d.ts:5`). Проверка по `defaultOptions` сознательно ограничена встроенными мутаторами (`core/plugins/get-options-problem.ts:28`). Это отсутствие гарантии валидации стороннего плагина. [ARCH-04](../prompts/ARCH-04.md) даёт автору плагина способ проверить ввод до обхода дерева.

## Что замедлило первый опыт

- В руководстве проверка мутатора требует запускать `npx` дочерним процессом, писать файл и объявлять тип результата вручную (`website/content/advanced/custom-mutators.mdx:554`). Путь через `mootant/testing` обнаружился в `package.json:47` и `core/testing/list-mutants.ts:30`. Он проверяет и возможность инструментирования (`core/testing/list-mutants.ts:59`). Это удобный первый тест. Проверку через CLI стоит оставить второй, для поиска конфига и сериализации.
- Нужно явно выбрать `extends`. В `listMutants` без него нет пресета, в конфиге файла действует `recommended` (`types/testing/list-mutants-options.d.ts:31`, `types/config/config.d.ts:28`). Повторить id между CLI и тестом можно, задав одинаковые путь, namespace и код (`types/testing/list-mutants-options.d.ts:49`). При различии namespace сравнивай саму замену.
- Скрипт рассчитан на ESM и нативное удаление типов. Другие пути загрузки, публикация в npm, Vue, Svelte и Astro в этом опыте не проверялись.

## Контроль по примеру из документации

На всём снимке сайта `git grep -inE 'mootant/testing|listMutants'` нашёл только дерево файлов (`website/content/community/contributing.md:133`, `website/content/community/contributing.md:150`). Проверил предлагаемый тест и текущий CLI на самом `date-setter` из руководства (`website/content/advanced/custom-mutators.mdx:403`, `website/content/advanced/custom-mutators.mdx:513`). Оба дали `setHours → setMinutes` на строках 12 и 19, `getHours → getMinutes` на 27 и пропуск `dates/not-a-date` на 32. Первое извлечение через `sed` пропустило закрывающую скобку, после включения строки 501 пример работает без изменений. [Код проверки](../experiments/plugin-guide.diff) и [задача для website](../prompts/DOCS-06.md). Это пробел в документации, текущий пример CLI корректен.
