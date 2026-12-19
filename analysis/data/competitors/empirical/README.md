# Повтор сравнения выживших

Окружение и версии указаны в [стенде](../../../bench/README.md) и [разделе 3](../../../03-competitors.md). Все команды ниже выполняются из корня checkout Mootant в одной оболочке Bash. Нужны Git, Node.js 24, GNU sed, pnpm и npm. Большие деревья копий размещай на той же файловой системе, что и стенд. Сценарии используют готовые зависимости через `cp -al` или символьную ссылку (no-cache и witness с `LINK_MODULES=symbolic`). Не устанавливай поверх них пакеты. В корне стенда должны быть каталоги projects и runs. Если нет сохранённых результатов, сначала подними стенд с двумя проектами по [его инструкции](../../../bench/README.md). Для одного этого исследования достаточно двух подготовленных проектов и следующих команд из корня стенда.

```sh
export STRYKER_TELEMETRY_DISABLE=true
bash window.sh sprintf:s-cold ms:s-cold sprintf:m-cold ms:m-cold
```

Стенд запускает каждый инструмент трижды на одном файле с конкурентностью 3. Stryker получает `run stryker.bench.json`. Для Mootant это `run src/index.ts --concurrency 3 --json --all --verbose` или та же команда для `src/sprintf.js`. Предварительный `list` с `--json --skipped --verbose` нужен для обнаружения именно пропущенных замен. Проверь все файлы `*.time` и `*.json` перед анализом.

## Сопоставление

Укажи реальный путь к стенду в переменной bench. Команды выполняются из корня исходного checkout. Исследовательская ветка и ноябрьский скрипт нужны в истории Git. Для частичных клонов проверь наличие ноябрьского коммита отдельно.

```sh
bench=/absolute/path/to/bench
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
git fetch origin analysis/2026-11
git cat-file -e 380804aa3b96bcc3bc01e9851e77b35e185bdc3f:analysis/data/competitors/compare.mjs
base=219ac2d3c560f8e768cada9262455506baf9ded0
lab=$(mktemp -d -p "$(dirname "$PWD")" repeat-XXXXXXXX)
git worktree add -b experiment/replay-compare "$lab/compare" "$base"
git show "$report:analysis/tools/compare-survivors.sh" > "$lab/compare/check.sh"
mkdir "$lab/result"
git show "$report:analysis/data/competitors/empirical/review.json" > "$lab/result/review.json"
(
  cd "$lab/compare"
  SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
  bash check.sh "$bench/runs" "$lab/result" ms sprintf
)
```

В ноябрьской программе названия полей `Useful` и файлов `*-useful.csv` означали оба статуса Survived и NoCoverage. В данной версии [обёртка](../../../tools/compare-survivors.sh) оставляет только Survived и отключает неточные преобразования. Этим же определяется колонка `gapVisible` по пересечению диапазонов и отсылкам к другим мутациям. Это подсказка для ручного разбора. Разные мутации в одном месте могут проверять разные свойства.

Срез `sample.csv` для Stryker включает все 30 записей b. Формальный лимит задан после подсчёта объёма b, генератор здесь влияет только на порядок строк. Для дополнительной проверки в обратном направлении скрипт берёт шесть не имеющих пары выживших Mootant, по очереди из разных операторов. Seed равен 20261219, для второй выборки 20261220. У ms нет кандидатов во второй группе. Вручную заполненная разметка находится в [review.json](review.json). Сопоставление размеченных записей с конкретными заменами требует неизменных версий и тех же id. Если id поменялись, сверяй конкретные диапазоны, операторы и тексты.

## Проверка обычными тестами

Для серии тестов важны файлы исходной версии. Не выполняй одновременно режимы стенда, меняющие файлы по патчу. В отдельных worktree установку не повторяй. Используются готовые проекты стенда.

```sh
for kind in witness strict reuse no-cache; do
  git worktree add -b "experiment/replay-$kind" "$lab/$kind" "$base"
  git show "$report:analysis/experiments/competitor-$kind.diff" |
    (cd "$lab/$kind" && git apply)
done
(
  cd "$lab/witness"
  set -eo pipefail
  bash review/witness/test.sh "$bench" stryker | tee stryker.log
  LINK_MODULES=symbolic bash review/witness/test.sh "$bench" mootant | tee mootant.log
  node review/witness/compare.ts "$(head -1 stryker.log)" "$(head -1 mootant.log)" > inputs.json
)
(
  cd "$lab/strict"
  bash review/strict/run.sh "$bench"
  bash review/strict/control.sh "$bench" "$(realpath strict-*)"
)
(
  cd "$lab/reuse"
  bash review/reuse/run.sh "$bench"
)
(
  cd "$lab/no-cache"
  bash review/no-cache/run.sh "$bench"
)
```

У каждой серии первая строка stdout указывает каталог результатов. Для witness внутри лежат `ordinary.json` с количеством и названиями упавших тестов и `examples.json` с наблюдаемыми отклонениями от ожидаемых ответов. Входы и эталонные ответы находятся в `review/witness/examples.ts` из [diff](../../../experiments/competitor-witness.diff), модель браузера — в probe.ts. Пустой объект означает, что ни одна проверка из этого небольшого списка не нашла различия. Он не доказывает эквивалентность. В [inputs.json](inputs.json) для каждого примера указаны ожидаемый ответ и все id, на которых получен другой ответ при зелёных исходных тестах. Числа в totals соответствуют §8.6. Случай mixed оставлен для разбора как excluded.

Ветка strict запускает только найденные по координатам и текстам 17 меток, затем те же 14 id ms без проверки типов. Компилятор запускается независимо на физически изменённых файлах, в отдельных модулях одной программы. Ветка reuse сравнивает тот же диапазон строк при разных политиках перезапуска Mocha. Ветка no-cache меняет только возврат в конце парсера, отключая запись в кэш шаблонов.
