# Пакетные менеджеры, монорепозиторий и Vitest 4

На проверенных конфигурациях **нет расхождений с физическими мутациями**.
Два ноябрьских симптома — сплошное NoCoverage у Node Test под PnP и отказ
`test.projects` в Vitest — в этих примерах не повторились. С Vitest 4.1.12
Mootant 0.5.0 отказывает согласно документации. Пять экспериментальных
изменений позволили проверить один проект без кэша. Для общего выпуска
поддержки 4.x этого недостаточно.

## Что проверено

[База и машина](../00-baseline.md), 19 декабря 2026, Linux x86-64,
Node 24.22.3, npm и npx 11.19.1, pnpm 11.25.0, Yarn 4.19.0. Во всех
опытах установлен опубликованный `mootant@0.5.0`. У проверок Vitest
зафиксирован Vite 8.4.3. Выполнены `run --json --verbose --all --no-cache
--concurrency 1` и обычные тесты. Числа времени в JSON и журналах
оставлены как часть первичных данных. Выводов о скорости по ним нет.

| Условия | Killed / Survived / NoCoverage | Что с чем сверено |
| --- | ---: | --- |
| Yarn PnP, [Node Test](../data/package-managers/pnp/node.json) | 4 / 1 / 0 | [Физически 5 из 5](../data/package-managers/pnp/node.jsonl) |
| Yarn PnP, [Vitest 5.1.2](../data/package-managers/pnp/vitest.json) | 4 / 1 / 0 | [Физически 5 из 5](../data/package-managers/pnp/vitest.jsonl) |
| Два проекта, TS 6.0.3, Vitest 5.1.2, [pnpm exec](../data/package-managers/local/pnpm.json) | 4 / 2 / 0 | [Физически 6 из 6](../data/package-managers/local/pnpm.jsonl) |
| Та же установка, [npx --no](../data/package-managers/local/npx.json) | 4 / 2 / 0 | С `pnpm exec` по 6 полным id, статусам, файлам, тестам и причинам |
| [npx --package=mootant@0.5.0](../data/package-managers/remote/npx.json), без локального Mootant | 4 / 2 / 0 | Тот же строгий контроль, 6 из 6. [Обычные тесты](../data/package-managers/remote/plain.log) зелёные |

[Проверка физической замены](../tools/check-physical-compat.ts) сверяет текст
по смещениям, меняет ровно один участок, вызывает обычный раннер на всём
проекте и восстанавливает файл в `finally`. Оригинал проходит до первой и
после последней замены. Для Killed требуются код 1, путь теста в журнале
и `AssertionError` либо ожидаемое `add is not a function` при удалении
экспорта CJS. Vitest печатает путь проекта как `|app| test/...`. В
сравнении с `packages/app/test/...` это учтено. Эта проверка предназначена
только для приложенных фикстур с одним возможным падением на мутант.

### PnP

[Один и тот же пример](../experiments/package-managers/pnp/fixture.diff)
загружает ESM статически и CommonJS через `await import('../src/add.cjs')`.
Уцелела граница `value >= 0`, id `st4y8cfe1d89`. На входах 1 и −1 она даёт
тот же результат. Снятие экспорта из CJS и замена суммы на первый аргумент
убиты в обоих раннерах. В Node Test остался `config-overridden` про
`.pnp.loader.mjs`. Он предупреждает об изменении текста загрузчиком
(`adapters/node-test/start-node-test-session.ts:172–182`).
При старом типе загрузчика preload включается специальным модулем
(`adapters/shared/place-test-preload.ts:40–45`). Есть близкий тест с
искусственным загрузчиком (`test/adapters/node-test/index.test.ts:892`).
В [прошлом M10](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/data/compat-experiments.md#L168)
для Yarn 4.10.3 было 12 NoCoverage из 12, BUG-820. Здесь другие фикстура
и версия Yarn. На Node ниже 22.15 вывод не переносится
(`website/content/guide/compatibility.mdx:364`).
Vite вывел [собственное предупреждение о PnP](../data/package-managers/pnp/vitest.stderr).
Прямой `require()` не проверялся этим примером. Mocha исключает PnP явно
(`adapters/mocha/resolve-mocha.ts:29`,
`website/content/guide/compatibility.mdx:220`).

### Одинаковый алиас в разных пакетах

[Монорепозиторий](../experiments/package-managers/local/fixture.diff)
использует `test.projects: ['packages/*']`. У двух проектов собственные
Vite-конфигурации с `resolve.tsconfigPaths: true`. Внутри каждой
`@domain/is-positive` ссылается на свой `src/is-positive.ts`. В корневом
`tsconfig.json` два `references`, в каждом пакете `composite: true`.
Тексты функций совпадают. Тест `app` проверяет 1 и −1, а `audit` проверяет
1 и 0. Поэтому в первом пакете выживает `>= 0`, во втором `!= 0`.
Это различает ошибки выбора теста даже при одинаковом суммарном score.
Выжили именно `3abysy0nn7d9` и `yjgdkmzanzec`. Все четыре убийства
приписаны своему пакету. В трёх прогонах выполнен typecheck выживших без
`typecheck-skipped`.

Для проектов с отдельными серверами плагин попадает в конфигурации проектов
и окружений (`adapters/vitest/create-mootant-plugin.ts:66`,
`adapters/vitest/add-plugin-to-projects.ts:21–29`), охват проектов проверяется
до dry run (`adapters/vitest/start-vitest-session.ts:145`).
[Ноябрьский BUG-508](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bug-prompts/BUG-508.md)
в этой схеме не проявился.

В [отдельной установке](../experiments/package-managers/remote/package.json)
нет зависимости от Mootant и локального `.bin/mootant`. Чистый кэш npx
получил [свой манифест](../experiments/package-managers/remote/npx/package.json)
и [lockfile](../experiments/package-managers/remote/npx/package-lock.json).
В нём отсутствует Vitest. Оба входа для воркера вычисляются от корня
проекта (`adapters/vitest/detect-vitest.ts:47–64`), затем импортируются
по абсолютным путям (`adapters/vitest/worker/import-vitest.ts:33–44`).
[Ошибка разных копий Vitest из M10](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/data/compat-experiments.md#L173)
не повторилась.

Контроль испытательного окружения оказался важен. Vite подхватил
родительский `tsconfig.json` с неустановленным `@azat-io/typescript-config`
(`tsconfig.json:3`). Падали и обычный Vitest, и dry run. Скрипты временно
переименовывают родительский файл только внутри выделенного worktree.
Промежуточный пустой список `files` без `references` давал TS18002
и явную диагностику пропущенной проверки. Оба случая исключены из таблицы.
В одном черновом копировании в новый worktree попала ещё не восстановленная
мутация `> 1`. Контрольный запуск остановился на двух ошибках тестов до
вызова Mootant. Для таблицы взяты исходники после восстановления и
повторный зелёный контроль.

## Что отделяет Vitest 4.1.12 от рабочего адаптера

Отказ документирован (`website/content/guide/compatibility.mdx:83–84`).
Установка даже раньше запуска упирается в `peerOptional vitest@"^5.0.0"`
(`package.json:148`, `package.json:169`). Обычный `npm install --dry-run
--ignore-scripts --no-audit --no-fund --prefer-offline` завершился
[ERESOLVE](../data/package-managers/vitest4/peer.log), [код 1](../data/package-managers/vitest4/peer.code).
Для изучения API только с Vitest 4 использован `--legacy-peer-deps`.

В [ноябре, M11](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/data/compat-experiments.md#L175)
снятие ограничения приводило к ошибке `logger`. Теперь первая ошибка другая.
[Журнал всех шагов](../data/package-managers/vitest4/full.log),
[изменения собранного пакета](../experiments/package-managers/vitest4/package.diff)
и [сценарий с восстановлением файлов](../experiments/package-managers/vitest4/fixture.diff).
Каждая строка добавляет одно изменение к предыдущей. С шага 1 включён также
вывод стека CLI. Оба обычных запуска `vitest run` зелёные, в том числе
с явно названным дочерним проектом.

| Шаг | Изменение | Наблюдение |
| --- | --- | --- |
| 0 | Исходный адаптер | Явный отказ на версии 4.1.12, код 1 (`adapters/vitest/start-vitest-session.ts:68–72`) |
| 1 | Временно принимать 4 вместо 5 (`adapters/vitest/detect-vitest.ts:56`) | Vitest не передал проект плагину, код 1 (`adapters/vitest/check-projects-reached.ts:20–28`) |
| 2 | Передать первым аргументом `createVitest` строку `'test'` (`adapters/vitest/start-vitest-session.ts:114`) | `resolvedProjects.map` на undefined (`adapters/vitest/add-plugin-to-projects.ts:21–22`) |
| 3 | При отсутствии списка считать его пустым | Dry run падает на обращении к `workerState` |
| 4 | Вызвать сохранённый `onCleanupWorkerContext` с его `this` (`adapters/vitest/runner.ts:548–563`) | Dry run доходит до отсутствующего `getSnapshotFiles` (`adapters/vitest/worker/list-dependencies.ts:43`) |
| 5 | Считать список дополнительных snapshot-файлов пустым, только без кэша на тесте без снимков | Одиночный проект даёт результат. При `test.projects` дочерний `child` по-прежнему не доходит до плагина, код 1 |

Сигнатуры доступны в установленных сборках
[4.1.12](https://unpkg.com/vitest@4.1.12/dist/node.d.ts#L125)
и [5.1.2](https://unpkg.com/vitest@5.1.2/dist/node.d.ts#L372).
У 4.1.12 обработчик очистки обращается к `this.workerState`
[в методе](https://unpkg.com/vitest@4.1.12/dist/chunks/test.DNmyFkvJ.js#L4299),
у 5.1.2 — [в стрелочной функции](https://unpkg.com/vitest@5.1.2/dist/chunks/index.D5jWOaqm.js#L8324).
На шаге 5 сам путь обычного snapshot ещё собирается. Перечень
дополнительных путей `toMatchFileSnapshot` из состояния Vitest теряется
(`adapters/vitest/worker/list-dependencies.ts:5–9`,
`adapters/vitest/worker/list-dependencies.ts:42–44`).

| Режим | Vitest 4.1.12 после шага 5 | Vitest 5.1.2 без изменений |
| --- | --- | --- |
| Обычный | [2 Killed и 1 Survived](../data/package-managers/vitest4/withoutSnapshots.json), [физически 3/3](../data/package-managers/vitest4/withoutSnapshots.jsonl) | [Те же три](../data/package-managers/vitest5/single.json), [физически 3/3](../data/package-managers/vitest5/single.jsonl) |
| `--fast` | [0 batch, 3 isolated](../data/package-managers/vitest4/batch.json) | [2 batch, 1 isolated](../data/package-managers/vitest5/batch.json) |
| Дочерний проект | [Код 1](../data/package-managers/vitest4/full.log) | [Три совпадения из трёх](../data/package-managers/vitest5/projects.json) |

Одинаковый score в `--fast` скрывает разные пути. В 4.1.12 оба Killed
перешли в isolated с причиной `doubtful`, один Survived — `batch-survivor`
(`core/run/apply-batch-result.ts:166`, `core/run/run-batch-phases.ts:96`).
Из этого результата нельзя вывести причину сомнительных попыток.
Сам пул смог обслужить такую фикстуру без отдельной реализации.
Сохранение изоляции при тайм-аутах и повторных попытках тут не проверялось.

### Отрицательный результат по внешним снимкам

Потеря перечня дополнительных путей ещё не доказывает ошибку кэша.
В [отдельном опыте](../experiments/package-managers/snapshot.diff)
`toMatchFileSnapshot` читает `test/edge.txt` только при физической или
активной замене `> 0` на `>= 0`, id `st4y8cfe1d89`. При `--mutant`
dry run запускается каждый раз (`website/content/guide/configuration.mdx:399`),
но оригинал до чтения не доходит. После первого прогона с `first`
в кэше есть Survived. Повтор без изменений даёт `cached: true`.
Затем заменён только текст снимка на `other`. В обеих версиях получен Killed
с `cached: false`. Причина, тест и статус совпадают с `--no-cache`.
Вручную изменённый исходник падает на несовпадении снимка с `other` и
проходит после возврата `first`.

| Вариант | Холодный и тёплый | После правки и без кэша | Подтверждение |
| --- | --- | --- | --- |
| 4.1.12, шаг 5 | [Холодный](../data/package-managers/vitest4/snapshot/cold.json), [тёплый](../data/package-managers/vitest4/snapshot/warm.json) | [После правки](../data/package-managers/vitest4/snapshot/edited.json), [без кэша](../data/package-managers/vitest4/snapshot/forced.json) | [Сохранённый путь](../data/package-managers/vitest4/snapshot/run-v9.json), [физический тест](../data/package-managers/vitest4/snapshot/mutant.log) |
| 5.1.2, без изменений | [Холодный](../data/package-managers/vitest5/snapshot/cold.json), [тёплый](../data/package-managers/vitest5/snapshot/warm.json) | [После правки](../data/package-managers/vitest5/snapshot/edited.json), [без кэша](../data/package-managers/vitest5/snapshot/forced.json) | [Сохранённый путь](../data/package-managers/vitest5/snapshot/run-v9.json), [физический тест](../data/package-managers/vitest5/snapshot/mutant.log) |

В обеих записях кэша есть `test/edge.txt`. Раннер отдельно добавляет
прочитанные через файловую систему пути (`adapters/vitest/runner.ts:1314–1321`).
Здесь этого хватило. Другой обработчик снимков, создание отсутствующего
снимка и пути за пределами корня этим примером не проверены.

**Решение для автора.** [REL-02](../prompts/REL-02.md) ограничивает пробу
веткой 4.1, двумя реальными потребителями и общим набором контрактных
проверок. [Масштаб скачиваний](../07-compat-and-release.md) оправдывает
проверку. Польза — подключение проектов, которые пока не могут перейти
на Vitest 5. Если за несколько дней не удаётся доказать точные вердикты
и инвалидацию кэша без второго планировщика, оставить явную границу 5.x.
Публичная миграция при таком решении не нужна.

## Повтор

Из корня ветки анализа в Bash. Каждый вариант получает новое рабочее
дерево. На машине должны быть Node 24.22.3, npm 11.19.1, pnpm 11.25.0,
Yarn 4.19.0 и GNU coreutils. Вместо команды `yarn` можно задать
`PROBE_YARN` с абсолютным путём к `@yarnpkg/cli-dist/bin/yarn.js`.
Для npx с установкой извне интернет нужен даже при наличии локального
Mootant в других каталогах. Версия CLI фиксируется точно, но транзитивные
зависимости внутри кэша npx разрешаются заново. Для сверки приложен lock.

```sh
set -euo pipefail
source_dir=$PWD/analysis
scratch=$(mktemp -d)
base=219ac2d3c560f8e768cada9262455506baf9ded0
for variant in pnp local remote vitest4 vitest5; do
  root="$scratch/$variant"
  fixture="$source_dir/experiments/package-managers/$variant"
  git worktree add --no-track -b "experiment/compat-$variant-$$" "$root" "$base"
  (
    cd "$root"
    git apply "$fixture/fixture.diff"
    cp "$source_dir/tools/check-physical-compat.ts" check-physical.ts
    cp "$fixture/package.json" probe/
    cd probe
    case "$variant" in
      pnp)
        cp "$fixture/yarn.lock" .
        if [[ -n ${PROBE_YARN:-} ]]; then
          node "$PROBE_YARN" install --immutable
        else
          yarn install --immutable
        fi
        ;;
      local|remote)
        cp "$fixture/pnpm-lock.yaml" .
        pnpm install --frozen-lockfile --ignore-scripts
        export npm_config_cache="$root/cache"
        ;;
      vitest4)
        cp "$fixture/package-lock.json" .
        npm ci --legacy-peer-deps --ignore-scripts --no-audit --no-fund
        bash stages.sh
        exit
        ;;
      vitest5)
        cp "$fixture/package-lock.json" .
        npm ci --ignore-scripts --no-audit --no-fund
        ;;
    esac
    bash run.sh
  )
done
materials="$source_dir/experiments/package-managers"
git worktree add --no-track -b "experiment/compat-snapshot-$$" "$scratch/snapshot" "$base"
(
  cd "$scratch/snapshot"
  git apply "$materials/snapshot.diff"
  bash snapshot.sh "$materials"
)
```

[Манифесты, lock-файлы и патчи](../experiments/package-managers/).
Для проверки сохранённых отчётов без повторной установки достаточно
ноябрьского [сравнения вердиктов](../tools/compare-verdicts.mjs).
Проверено на всех шести парах ниже. Для PnP имена тестовых файлов
в двух раннерах намеренно различаются, поэтому между ними сравниваются
только id и статус. Файл убийства каждого проверен своим обычным раннером.

```sh
cd analysis/data/package-managers
compare=../../tools/compare-verdicts.mjs
node "$compare" pnp/node.json pnp/vitest.json --status-only
node "$compare" local/pnpm.json local/npx.json --strict
node "$compare" local/pnpm.json remote/npx.json --strict
node "$compare" vitest5/single.json vitest4/withoutSnapshots.json --strict
node "$compare" vitest5/batch.json vitest4/batch.json --strict
node "$compare" vitest5/single.json vitest5/projects.json --strict
```
