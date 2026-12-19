# Документация, README и фактический вывод

**Команда из руководства работает.** Сравнил пример компактного JSON в руководстве с реальным отчётом. В демопроекте магазина совпали все поля, вложенные значения и порядок записей, кроме времени. Нашёл пять локальных расхождений. Каждое имеет статус **подтверждён**, серьёзность **low**, исправление **S**. Они не требуют менять вердикты или номер версии отчёта.

Проверка на `219ac2d3c560f8e768cada9262455506baf9ded0`, сайт на `b85def1dddaaab90d61013bb5b148f882faf1905`, Linux, Node 24.22.3. [Сценарий](../experiments/documentation.diff) и [журнал](../data/architecture/documentation.log). В отдельном рабочем дереве Mootant после `pnpm install --frozen-lockfile` и `pnpm build` выполни команды. Сайт можно оставить в любом состоянии с доступным коммитом, сценарий читает его через Git.

```sh
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/documentation.diff | git apply
bash test/repros/documentation.sh /path/to/website
```

## Расхождения

### BUG-951. В totalFiles включаются и файлы без мутаций

Сайт определяет поле как число мутированных файлов (`website/content/reports/json.mdx:313`). Эту же формулировку использует комментарий `types/report/run-report.d.ts:233`. Фикстура для node:test содержит `src/price.js` с тремя мутантами и `src/empty.js` с `export {}`. Команда `run src --all --verbose --json --no-cache --concurrency 1` даёт `totalFiles = 2`, а у второй записи в массиве файлов ноль мутантов. Только один файл действительно пришлось мутировать.

При обычном выборе по каталогу в результат попадают и такие файлы (`core/run-mutants.ts:1025`, `core/run/select-run-files.ts:71`, `core/run-mutants.ts:864`). В JSON берётся длина массива (`cli/report/build-list-report.ts:102`, `cli/report/build-run-report.ts:129`, `cli/report/build-run-report.ts:178`). У события прогресса другой счётчик, в нём как раз отбрасываются файлы с нулём мутантов (`core/run-mutants.ts:373`). Из-за этого интеграция может завысить число файлов, по которым есть результаты мутаций.

**Исправить в mootantjs/website и комментарии mootantjs/mootant.** Для `totalFiles` написать “Number of files in the report, including files with no mutants”. Для подсчёта файлов с мутантами показать фильтр `files.filter(file => file.mutants > 0).length` на полном отчёте. Оставить текущую арифметику.

### BUG-952. Формула timeout не учитывает хуки и округление

В `website/content/guide/configuration.mdx:632` указано `factor × duration + constant` для загрузки и каждого теста. Сценарий передаёт в настоящий `readDryRun` измерения загрузки 10,2 мс и одного теста 1,2 мс. По буквальной формуле получается 534,2 мс. Код возвращает 535 мс. Если прибавить 200 мс к длительности хуков при той же длительности загрузки, получится 1 135 мс. Это детерминированный расчёт по входным числам, длительности не измерялись.

Ядро добавляет `hookDuration` ко времени загрузки, а для теста берёт самую длинную попытку (`core/run/read-dry-run.ts:45`, `core/run/read-dry-run.ts:68`). Во время вне тестов входят также действия после загрузки и teardown (`types/adapter/dry-file.d.ts:31`). Для каждого слагаемого код округляет произведение вверх перед добавлением константы (`core/run/get-try-limits.ts:25`, `core/run/get-test-file-limits.ts:22`, `core/run/get-test-file-limits.ts:36`). Оба решения уже прикрыты тестами (`test/core/run/get-try-limits.test.ts:9`, `test/core/run/read-dry-run.test.ts:109`).

**Исправить в mootantjs/website.** Показать `ceil(factor × duration) + constant`, первой длительностью взять загрузку вместе с работой вне тестов, затем максимум попыток каждого теста. Это важно при разборе медленного `beforeAll`.

### BUG-953. У --color есть исключения

`website/content/guide/cli.mdx:132` связывает запрет цветов с наличием переменной `NO_COLOR`. В краткой справке сказано, что `--color` принудительно включает цвета (`cli/parse-arguments.ts:40`). В перенаправленном выводе `list src --color` при `NO_COLOR=''` ANSI-последовательности есть, при `NO_COLOR=1` их нет. Пустая строка считается отсутствием значения, непустая имеет приоритет над `--color` (`cli/terminal/create-colors.ts:121`, `cli/terminal/create-colors.ts:128`). Проверки закреплены в `test/cli/terminal/create-colors.test.ts:67` и `test/cli/terminal/create-colors.test.ts:95`.

**Исправить в mootantjs/website и CLI mootantjs/mootant.** В таблице и справке дать одно условие “A non-empty NO_COLOR or --no-color overrides --color”. Обновить ожидаемую справку в `test/cli/parse-arguments.test.ts:36`. Проверка через pipe сохраняет обе границы.

### BUG-954. Локальные записи агента могут остаться видимыми Git

В `website/content/agent-skill.mdx:121` записи в `.mootant/` названы скрытыми от Git. Навык велит вести `.mootant/ledger.md` и создаёт `.mootant/.gitignore` со звёздочкой, только если файла ещё нет (`skills/mootant/SKILL.md:34`, `skills/mootant/SKILL.md:83`). В двух временных репозиториях повторил эту логику. С чистого старта `git status --porcelain -uall -- .mootant/ledger.md` пуст. С ранее созданным `.mootant/.gitignore`, содержащим только `report.html`, выводится `?? .mootant/ledger.md`. Это наблюдение о видимости файла. Передача записей кому-либо не проверялась.

**Исправить в mootantjs/mootant и mootantjs/website.** После подготовки каталога в навыке проверять `git check-ignore -q .mootant/ledger.md` и файлы перенаправления, если проект находится под Git. При отсутствии игнорирования предупредить пользователя и сохранить записи вне рабочего дерева, указав путь. Не перезаписывать пользовательские правила. На сайте добавить оговорку про уже существующий файл. Рекомендация README исключить каталог целиком корректна (`readme.md:146`).

### BUG-955. Версии Jest описаны с разными верхними границами

`website/content/guide/compatibility.mdx:18` и `website/content/guide/compatibility.mdx:143` указывают “Jest 29.7 or later”. В `readme.md:81` указаны 29.7 и 30, а `package.json:143` объявляет диапазон `^29.7.0 || ^30.0.0`. Фабрика и код ранней проверки тоже называют только нижнюю границу (`adapters/jest/index.ts:10`, `adapters/jest/resolve-jest-packages.ts:59`, `adapters/jest/resolve-jest-packages.ts:61`). Таким образом, для условной версии 31.0.0 объявленный диапазон уже ложен, а условие отклонения по версии в рантайме ещё ложно. Подтверждено расхождение формулировок. О работоспособности будущей версии этот пример ничего не говорит.

**Исправить в mootantjs/website и JSDoc mootantjs/mootant.** Обозначить заявленный диапазон как “Jest 29.7.x and later 29.x releases, or Jest 30.x”. Явно отделить его от минимальной версии для старта. Выше верхней границы не обещать поддержку и не вводить новый отказ раннера без отдельного решения. См. также [матрицу релиза](../07-compat-and-release.md).

## Что совпало

| Проверка | Результат |
|---|---|
| Переезд и ссылки | В `readme.md:23`, `readme.md:109`, `website/content/agent-skill.mdx:35` ссылки ведут в mootantjs. Поиск `git grep -nE 'azat-io/mootant|/main/docs/'` в readme.md, skills/mootant и content не дал совпадений. В индексе сайта 41 страница. Из README и текстов страниц проверено 391 вхождение локальных ссылок и ссылок на mootant.org. Все пути и указанные якоря нашлись. |
| Пример из README | `readme.md:35`, `readme.md:60`, `website/demo/src/discount.ts:2`, `website/demo/test/discount.test.ts:6`. Листинг магазина дал 100 записей и единственный префикс `q31p`, полный id `q31p780qv6yk`. Замена `>=` на `>` действительно выживает. |
| JSON и порог | Команда из `website/content/reports/json.mdx:73` вернула 1. После нормализации только `summary.duration.total` весь объект равен образцу из `website/content/reports/json.mdx:85`. Это включает v5, `listed=actionable`, 9 тестов dry run, 6 достигших мутанта, score 0 и `passed=false` (`cli/report/build-run-report.ts:145`, `cli/report/build-run-report.ts:165`, `cli/report/build-run-report.ts:180`, `cli/report/build-run-report.ts:191`). |
| Умолчания | `cache` и `typecheck` включены, `incremental`, `fast`, `parallelUnits` выключены, порог не задан. Лимиты по умолчанию 3 и 250 для времени, 100 и 100 000 для числа вычислений (`core/config/resolve-run-settings.ts:33`, `core/config/resolve-run-settings.ts:41`, `website/content/guide/configuration.mdx:328`, `website/content/guide/configuration.mdx:346`, `website/content/guide/configuration.mdx:352`, `website/content/guide/configuration.mdx:376`, `website/content/guide/configuration.mdx:485`, `website/content/guide/configuration.mdx:500`, `website/content/guide/configuration.mdx:630`, `website/content/guide/configuration.mdx:663`). |
| Версии и навык | Минимум Node для пакета совпадает с `engines`, версии Mocha и Vitest в README входят в объявленные диапазоны (`website/content/guide/compatibility.mdx:34`, `package.json:174`, `readme.md:80`, `readme.md:82`, `package.json:145`, `package.json:148`). Правило о тестах и согласовании ignore совпадает с навыком (`website/content/agent-skill.mdx:98`, `website/content/agent-skill.mdx:106`, `skills/mootant/SKILL.md:23`). |

Границы проверки ссылок — обычные Markdown-ссылки на страницы и заголовки. Из источников ссылок исключён исторический changelog. Нет проверки HTTP-ответов, ссылок, сформированных компонентами Astro, локальных установок разных клиентов навыка или всех комбинаций версий раннеров. Для запуска навыка и проверки пользовательского пути см. [раздел 6](../06-ux-and-agents.md), для плагина из документации — [опыт автора](../architecture/plugin.md). Отдельная неточность о версии Node в CI уже учтена как [BUG-937](../07-compat-and-release.md).
