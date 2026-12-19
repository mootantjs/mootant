# Повтор стенда

Linux, Node 24.22.3, npm 11.19.1, pnpm 11.25.0. Рабочее дерево одноразовое, внутри него создаются шесть отдельных вложенных репозиториев с локальными ветками bench/base и bench/since. Ничего не публикуется. Оставь запас диска для исходников, node_modules и снимков кэша.

```sh
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
git worktree add -b experiment/bench-repeat ../bench-repeat 219ac2d3c560f8e768cada9262455506baf9ded0
cd ../bench-repeat
SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
pnpm build
npm pack --ignore-scripts
git archive "$report" analysis/bench analysis/experiments/bench | tar -x
mv mootant-0.5.0.tgz analysis/bench/
cd analysis/bench
sha512sum mootant-0.5.0.tgz
for p in sprintf ms path-to-regexp cheerio fast-json-stringify perfectionist; do
  bash harness/prepare.sh "$p" || exit 1
done
bash queue.sh | tee window.log
for p in sprintf ms path-to-regexp fast-json-stringify; do
  bash harness/profile.sh "$p"
done
```

Локальный архив получен дважды, SHA-512 `a368865e138c6b78d794730a039b80e0c31cc3816751448b3c309f75e720ac26dc9d1dc14dd14bb0069b5b3657a4f4ed5e593c501a48dfdaba99835683fc1b00`. Содержимое корня опубликованной версии подготовлено иначе. Не подставляй архив из npm. При отличающейся платформе сборки проверь dist и сформируй новые lockfile в отдельной копии стенда без каталога experiments/bench, зафиксируй расхождения до сравнения. Установка тестового окружения в примере использует [манифесты и lockfile](../experiments/bench/) первых успешных запусков, абсолютный specifier tarball в pnpm заменён на эквивалентный относительный. В каждом setup.diff лежит суммарный diff к upstream без lockfile, для сверки. Не накладывай его поверх prepare.

В path-to-regexp и cheerio установка с --legacy-peer-deps убрала Vite из дерева. list работал, запуск Vitest завершался ошибкой импорта vite. До измерения этих проектов добавлен явный vite@8.3.4, обновлены оба манифеста и lockfile. После исправления пройдены обычные наборы 425 и 822 тестов соответственно. Первый неудачный профиль path-to-regexp исключён.

В fast-json-stringify при первой установке использован срез npm на 3 ноября для исходных зависимостей, затем для пакетов измерителя и при их повторе в этом checkout снят семидневный min-release-age. В perfectionist сделано исключение для @stryker-mutator/* в pnpm-workspace.yaml. Иначе пакет 10.2.0 от 18 декабря не проходил возрастной фильтр. Скрипты установки зависимостей отключены. Не переноси эти исключения в обычный проект.

Сценарий очереди сериализует команды через flock. Для повтора одной точки используй `bash window.sh ms:m-cold` из каталога bench. Успешную точку с файлом .time он пропускает, неуспешная оставляет .partial и stderr. Соблюдай порядок cold → warm и cold → edit-inc, при перезапуске критично сохранить снимок холодного кэша первой попытки. Временные каталоги старого кэша под runs/old-* не участвуют в обходе дерева тестового проекта. Не запускай параллельно две копии window.

Ноябрьские файлы env.sh, project.sh, конфигурации, поправки к Vitest и Node Test, генератор Stryker и классификатор CPU взяты из [старой ветки](https://github.com/mootantjs/mootant/tree/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bench). Исторические комментарии в patch.sh описывают причины исключений в ноябрьском стенде. Новые абсолютные времена из этих комментариев не выводятся. Выборка текущего сравнения и ограничения приведены в [разделе 4](../04-performance.md).

## Сводка и сравнение с ноябрём

Для отчёта извлеки `analysis/data/bench` и `analysis/data/competitors/lists` ноябрьского коммита в отдельный каталог. Из корня ветки анализа, подставив путь к каталогу runs своего стенда, передай скрипту каталог внутри ноябрьского архива с именем analysis и пустой выходной каталог.

```sh
git fetch origin analysis/2026-11
old=$(mktemp -d)
dest=$(mktemp -d)
git archive 380804aa3b96bcc3bc01e9851e77b35e185bdc3f analysis/data/bench analysis/data/competitors/lists | tar -x -C "$old"
node analysis/bench/report/summarize.ts /path/to/bench/runs "$old/analysis" "$dest"
```

В cells.json сохраняются полные параметры и UTC каждого прогона, счётчики, фазы, объём и изменения строк по id. В verdicts.json базовая строка имеет поля id, status, killedIn, killedBy.name, killedBy.line, cause. У Stryker используется file:id и сопоставляется статус в пределах серии. Внутри режима сравнение с его первым запуском, для m-fast, m-parallel и m-warm — с первым m-cold. Не применять к m-edit-inc сравнение по номеру позиции массива. В нём меняется исходник. Для повторной независимой проверки двух полных JSON можно выполнить `node analysis/tools/compare-verdicts.mjs base.json after.json --strict`.

Полный файл измерен напрямую. Для оценки размера компактного run по умолчанию оставлены только ACTIONABLE_STATUSES и listed=actionable из `cli/report/build-run-report.ts:79`, `cli/report/build-run-report.ts:180` и вызван настоящий slimRunReport из установленного пакета (`cli/report/format-run-report.ts:16`). Добавлен LF. Эта проекция не входит в таймер и позволяет получить размер при тех же временах и вердиктах.

## Масштаб и два прототипа

В одной родительской папке нужны каталог bench с harness/lib/measure.ts из этого стенда и отдельные чистые checkout scale, lazy, hash на временных ветках от базового SHA. В scale примени [scale.diff](../experiments/scale.diff), в lazy — [lazy](../experiments/perf-lazy.diff), в hash — [hash](../experiments/perf-hash.diff). В каждом установи зависимости и собери dist. Из родителя запусти скрипт [variants.sh](variants.sh) по его пути в ветке анализа, затем `bash scale/review/scale.sh` без других тяжёлых задач. Для таблицы используй `node /path/to/analysis/bench/report/summarize-scale.ts scale-data scale.json`. Расширение .partial в этом отдельном опыте — запись таймера, проверяй exit внутри. Дополнительное измерение с меняющимся числом выбранных файлов — [tree-footprint.diff](../experiments/tree-footprint.diff) в новом дереве и `bash review/footprint.sh /path/to/measure.ts`, затем `node /path/to/analysis/bench/report/summarize-footprint.ts footprint footprint.json`.

Для [пяти повторов на реальном проекте](repeat-real.sh) создай аналогичные собранные деревья real-control, real-lazy и real-hash, но без генератора и его данных. В каждое примени [конфиг догфудинга](../experiments/dogfood.diff). Запускай сценарий из родителя. Для проверки вывода — `node /path/to/analysis/bench/report/summarize-real.ts repeat-real real.json`. Отдельно для полного догфудинга нужен checkout dog с тем же конфигом и папкой dog-runs рядом. Из dog запускай [dogfood.sh](dogfood.sh) с аргументами по одному — json, text, skipped, git, identity, terminal. Затем `node /path/to/analysis/bench/report/summarize-dog.ts ../dog-runs /existing/output/folder`.

Для [повтора со снимком](repeat-cache.sh) собери два дерева replay-control и replay-hash как real-control и real-hash. Из того же родителя выполни сценарий и затем `node /path/to/analysis/bench/report/summarize-real.ts repeat-cache snapshot.json --snapshot`. При включённом кэше скрипт дополнительно сверяет число реальных попаданий и dry run.

## Цена различимой замены

После выполнения сценариев из [разбора выживших](../data/competitors/empirical/README.md) положи выгрузки двух инструментов в папку `analysis/data/competitors/empirical` и таблицы стенда в `analysis/data/bench`. Для пересчёта на уже сохранённых результатах достаточно Node 24 из корня ветки анализа.

```sh
tmp=$(mktemp)
node analysis/bench/report/useful.ts > "$tmp"
cmp "$tmp" analysis/data/bench/useful.json
```

Входы расчёта — cells.json, verdicts.json, inputs.json, strict.json, результаты обычных тестов и всех примеров в парах файлов *-ordinary.json и *-examples.json. До подсчёта проверяются согласованность трёх холодных результатов, успешность оригинала, число тестов после каждой замены и соответствие списка id наблюдаемым отклонениям на выбранных входах. Медиана времени делится отдельно на число отличимых мутантов и на число различающих проверок.

Для ранее исследованных четырёх проектов размеры текущего и подробного списка перепроверены 19 декабря в 15:28:05–15:28:12 UTC. [Размеры в байтах](../data/bench/list-bytes.log) можно получить из каждого подготовленного проекта с тем же массивом файлов MUTATE тремя командами `list --json`, `list --json --skipped` и `list --json --skipped --verbose`. Исходная команда и запись в файл есть в [скрипте точки](harness/point.sh) и [подготовке](harness/prepare.sh). Убедись, что обычный список совпадает по байтам с первым запуском. На всех четырёх проектах это условие выполнено.

## Контроль статусов и свидетелей Stryker

Выполни `node analysis/bench/report/check-stryker.ts /path/to/bench/runs` для [повторной проверки](../data/bench/stryker-check.json) всех 18 запусков. [Скрипт](report/check-stryker.ts) проверяет perTest, лимит трёх слотов, выключенный incremental, идентичность набора замен и принадлежность теста конкретному файлу. Сравнение множества файлов не зависит от локальной нумерации тестов или порядка ответов. Неразрешённые ссылки учтены отдельно. По числу тестов исходного прогона ориентир — Initial test run succeeded в stdout. У path-to-regexp 425 и у perfectionist 5 100, хотя testFiles JSON содержит только 407 и 5 061 уникальный id. У fast-json-stringify Stryker TAP оперирует 62 файлами, Mootant — 574 тестами. Сами по себе эти различия не доказывают пропуск тестов.

В колонке ноября для m-parallel используются [замеры прототипа P1](https://github.com/mootantjs/mootant/tree/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/data/bench) в режиме on, в декабре это штатный явный флаг. Для остальных точек в этой колонке только основные серии из того же архива.

Проверка неизменности самой мутации — `node analysis/bench/report/compare-inputs.ts /path/to/bench/runs "$dest/cells.json"`. [Результаты](../data/bench/comparisons.json) содержат SHA-256 отсортированного массива id с заменами и вердиктами и все расхождения относительно указанного контроля. Для обычной серии это первый m-cold, для повторов с правкой первый m-edit-inc, для m-since соответствующий по номеру m-edit-inc. В cachedInControl попадают те из выбранных id, которые в полном контроле были взяты из кэша. Проверка m-one и m-since требует, чтобы каждый выбранный id с тем же изменением и результатом находился в полном отчёте. Если m-edit-inc ещё нет, m-since сравнивается при следующей сборке таблиц. Это не тест полноты отбора и не независимая проверка применимости кэша. При сверке учитывается даже различие между отсутствующим ключом killedBy и значением null.
