# REL-02 — Решить, стоит ли поддержать Vitest 4.1

> Источник — [совместимость](../07-compat-and-release.md), параграф 7.1, и [пять шагов эксперимента](../bugs/package-managers.md) · analysis/2026-12  
> Польза — команды на Vitest 4.1 смогут проверить проект до миграции на 5.x, если удастся сохранить точность вердиктов  
> Приоритет — medium  
> Риск для вердиктов — high  
> Трудоёмкость — L  
> Что ломает — ничего  
> Тип — прототип с критерием «делать / не делать»

## Контекст

Работай в mootantjs/mootant. Нужна проверяемая рекомендация автору. Публичную
поддержку пока не объявляй. В `package.json:148`, `package.json:169` и
`adapters/vitest/detect-vitest.ts:56` допущена только ветка 5.x.
Явный отказ в `adapters/vitest/start-vitest-session.ts:68–72` соответствует
`website/content/guide/compatibility.mdx:83–84` в mootantjs/website.

Прототип ограничь 4.1.12 и общими для 4 и 5 конфигурациями. Не обещай все
4.x или Node 20. Любая нижняя граница, которую предложишь автору, должна
быть проверена. Условие — те же правила доверия к вердиктам, что у 5.x.

## Доказательства

За 12–18 декабря 2026 в [срезе npm](../data/release/npm/vitest.json)
210 677 823 загрузки `vitest`. На 4.x приходится 81 048 165, из них
77 431 324 у префикса `4.1.`, включая предрелизы. Это 95,5% ветки 4.x
и 36,8% всего объёма. У одной 4.1.12 — 38 545 654, у 5.x — 88 561 346.
CI и транзитивные установки тоже считаются. Сколько команд готовы
поставить Mootant, эти числа не показывают. Обнови срез через
[versions/vitest/last-week](https://api.npmjs.org/versions/vitest/last-week)
и подпиши дату и точный фильтр.

Подтверждено на Linux, Node 24.22.3, npm 11.19.1, Vite 8.4.3,
Mootant 0.5.0. Обычный npm сообщает ERESOLVE. При обходе peer-проверки
лишь для опыта CLI отказывает с кодом 1 на версии. После изменения допуска
последовательно потребовались аргумент `'test'` в `createVitest`
(`adapters/vitest/start-vitest-session.ts:114`), обработка отсутствующего
`resolvedProjects` (`adapters/vitest/add-plugin-to-projects.ts:21`),
сохранение `this` у `onCleanupWorkerContext`
(`adapters/vitest/runner.ts:548–563`) и временный пропуск отсутствующего
`getSnapshotFiles` (`adapters/vitest/worker/list-dependencies.ts:43`).
На одном тесте без кэша [два убийства и один выживший](../data/package-managers/vitest4/withoutSnapshots.jsonl)
совпали с физическими заменами. [С `--fast`](../data/package-managers/vitest4/batch.json)
все три решения получены в isolated, [на 5.1.2](../data/package-managers/vitest5/batch.json)
два получены в batch. [Дочерний проект](../data/package-managers/vitest4/full.log)
по-прежнему недоступен плагину. Это результат пробного изменения пакета.

Потеря `getSnapshotFiles` не обязательно оставляет устаревший кэш.
В [контроле с `toMatchFileSnapshot`](../experiments/package-managers/snapshot.diff)
обе версии переиспользовали Survived до изменения файла и пересчитали
Killed после правки только снимка. Обычные чтения файлов попадают также
в `adapters/vitest/runner.ts:1314–1321`.

Получить материалы и повторить опыт можно из корня чистой рабочей копии
в одной сессии Bash с GNU coreutils. `stages.sh` временно меняет только
установленный пакет в каталоге эксперимента и восстанавливает его при выходе.

```sh
set -euo pipefail
repo=$PWD
checks=$(mktemp -d)
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/bugs/package-managers.md
git show FETCH_HEAD:analysis/data/package-managers/vitest4/full.log
git show FETCH_HEAD:analysis/data/release/npm/vitest.json > "$checks/downloads.json"
git show FETCH_HEAD:analysis/architecture/verdicts.sh > "$checks/check.sh"
git show FETCH_HEAD:analysis/tools/compare-verdicts.mjs > "$checks/compare.mjs"
git show FETCH_HEAD:analysis/tools/check-physical-compat.ts > "$checks/physical.ts"
git archive FETCH_HEAD analysis/experiments/package-managers | tar -x -C "$checks"
for major in 4 5; do
  (
    fixture="$checks/analysis/experiments/package-managers/vitest$major"
    mkdir "$checks/v$major"
    cd "$checks/v$major"
    git apply "$fixture/fixture.diff"
    cp "$checks/physical.ts" check-physical.ts
    cp "$fixture/package.json" "$fixture/package-lock.json" probe/
    cd probe
    if [[ $major == 4 ]]; then
      npm ci --ignore-scripts --legacy-peer-deps --no-audit --no-fund
      bash stages.sh
    else
      npm ci --ignore-scripts --no-audit --no-fund
      bash run.sh
    fi
  )
done
node "$checks/compare.mjs" "$checks/v5/results/single.json" \
  "$checks/v4/results/withoutSnapshots.json" --strict
(
  materials="$checks/analysis/experiments/package-managers"
  mkdir "$checks/snapshot"
  cd "$checks/snapshot"
  git apply "$materials/snapshot.diff"
  bash snapshot.sh "$materials"
)
pnpm install --frozen-lockfile
pnpm build
bash "$checks/check.sh" "$checks/before"
```

## Состояние на main

Снимок `219ac2d3c560f8e768cada9262455506baf9ded0`. Сначала проверь
`git grep -nE 'resolvedProjects|onCleanupWorkerContext|getSnapshotFiles|createVitest\(' -- adapters/vitest`
и текущий peer. Если поддержка уже появилась, сверь её границы с контролями
ниже и оставь только расхождения. Общий тест регистрирует текущее окружение
Vitest в `test/adapters/vitest/index.contract.test.ts:8–15`.
Плагин настраивает каждый проект в
`adapters/vitest/create-mootant-plugin.ts:57–68`, проверка на пропущенный
проект в `adapters/vitest/check-projects-reached.ts:20–28` обязательна.

## Что сделать

1. Отведи прототипу максимум пять инженерных дней. Проверь в начале два
   реально поддерживаемых проекта с зафиксированным 4.1.12 и зелёным
   обычным прогоном. Запиши URL, SHA, lockfile, команды, версию Node и
   причины, по которым такие проекты ещё остаются на 4.1, если они
   опубликованы. Не додумывай причины выбора версии.
2. Изолируй различия вызова Vitest, проекта и воркера в небольшом слое
   адаптера. Сохрани один планировщик, одну модель фактов и одну логику
   вердикта. В прототипе можно явно отклонить неподдерживаемый набор
   проектов до dry run. Для положительного решения добейся работы обоих
   проектов на фикстуре `local` и отдельного `child` на фикстуре `vitest4`.
   Не снимай проверку неполного набора проектов ради зелёного теста.
3. Проверь зависимости снимков. Повтори сценарий `snapshot.sh` на кандидате
   с подстановкой его `dist` вместо правки `package.diff` и добавь вариант
   с пользовательским окружением снимков. Измени только внешний файл
   между прогонами. Обычный запуск с прогретым
   кэшем и `--no-cache` должны одинаково отвергнуть устаревший снимок или
   дать одинаковые новые вердикты. Зафиксируй, что происходит с внешним
   путём и созданием отсутствующего файла. Если надёжное отслеживание
   невозможно, исключи повторное использование затронутых результатов
   и учти цену такого ограничения в решении.
4. Разбери, почему два убийства попали в `doubtful`. Запиши исходы попыток и
   соседних контрольных запусков (`core/run/apply-batch-result.ts:44–61`).
   Сохрани изолированную перепроверку при нехватке доказательств.
   Проверь retry, teardown, необработанную ошибку, остановку зависшего
   воркера и прерывание. Дополнительный планировщик и прямые импорты
   файлов `vitest/dist/chunks/*` исключают положительное решение.

## Как проверить

Для проверки кандидата сохрани прежде полученные эталоны. Собери кандидат
и подставь его в оба установленных пакета. Это обязательно для загрузки
именно своего `mootant/vitest` из конфигурации. При изменившейся структуре
пакета установи локальный tarball и проверь фактический путь импорта.

```sh
cd "$repo"
pnpm build
for major in 4 5; do
  (
    cd "$checks/v$major/probe"
    mv node_modules/mootant/dist ../published-dist
    cp -R "$repo/dist" node_modules/mootant/dist
    ./node_modules/.bin/mootant run src --no-cache --json --all --verbose \
      --concurrency 1 > ../candidate.json
    node ../check-physical.ts ../candidate.json ./node_modules/.bin/vitest run
    node "$checks/compare.mjs" "$checks/v5/results/single.json" ../candidate.json --strict
    ./node_modules/.bin/mootant run src --no-cache --json --all --verbose \
      --concurrency 1 --config multiple.config.js > ../child.json
    node "$checks/compare.mjs" "$checks/v5/results/projects.json" ../child.json --strict
    ./node_modules/.bin/mootant run src --no-cache --json --all --verbose \
      --concurrency 1 --fast > ../fast.json
    node "$checks/compare.mjs" "$checks/v5/results/batch.json" ../fast.json --strict
  )
done
bash "$checks/check.sh" "$checks/after"
for runner in node-test vitest jest mocha; do
  node "$checks/compare.mjs" "$checks/before/$runner.json" "$checks/after/$runner.json" --strict
done
pnpm exec vitest run test/adapters/*/index.contract.test.ts
pnpm test
```

Для `local` возьми тот же `fixture.diff` из
`$checks/analysis/experiments/package-managers/local`, приложенные
`package.json` и `pnpm-lock.yaml`. В отдельной копии сначала прогони
с 5.1.2, затем замени только Vitest на 4.1.12 с обновлением lock.
В обоих случаях запускай собранный `node "$repo/bin/mootant.js" run
packages/app/src packages/audit/src --json --verbose --all --no-cache
--concurrency 1` из `probe`. Ожидаются 6 одинаковых id, 4 Killed и 2
Survived. Внешний CLI по умолчанию определяет Vitest проекта
(`adapters/vitest/score-vitest.ts:22–27`, `adapters/vitest/detect-vitest.ts:47`).

## Риски и границы

Прогноз — стоимость сопровождения может превысить пользу, если команды
уже уходят на 5.x или нужна собственная реализация запуска тестов.
Не подменяй точные статусы одним score. `test/helpers/classify-verdict.ts:14`
объединяет NoCoverage и Survived для простого сравнения. Для предлагаемой
поддержки проверь ещё полный статус, файл убийства и причину. В контрольном
проекте без Vitest сохрани прежний отказ. Не расширяй peer и документацию
в прототипе.

## Связанные промпты

[TEST-01](TEST-01.md) усиливает контроль отбора второго теста,
[BUG-936](BUG-936.md) касается прерывания пула. Прототип можно начать отдельно.

## Критерий готовности

Подготовь таблицу и решение автора. Предлагаемые границы приёмки следующие.

- **Делать** при одновременном выполнении условий. В свежем недельном срезе
  доля 4.1 остаётся не ниже 20% всех загрузок Vitest. Два реальных проекта
  дают по 20 и более различных физически проверенных мутантов, включая
  хотя бы одно убийство и одного выжившего на каждом. Ноль расхождений с
  физическим применением в обычном режиме. На 4.1.12 и 5.1.2 зелёны
  общий контракт, два проекта с одинаковыми алиасами, `child` и проверки
  снимков. У `--fast` каждый принятый Killed подтверждается контрольными
  попытками, причины всех переходов на isolated объяснены. Четыре
  действующих адаптера сохранили id, вердикты и файлы убийства.
- **Не делать сейчас**, если хотя бы одно условие не выполнено в пределах
  пяти дней. Запиши первый блокирующий пример и оставь явный отказ для 4.x.
  Порог 20% и лимит времени — предложения автору, их можно пересмотреть
  при новых данных о пользователях.
- При положительном результате предложи отдельный выпуск с ограниченным
  проверенным peer, проверкой установки без `--legacy-peer-deps` и
  обновлением mootantjs/website. Для команд на 5.x миграции нет.
  Условия для обеих рекомендаций — зелёный `pnpm test` целиком и 100%
  покрытия там, где это требует проект. Если прототип отклонён, это
  проверяется после возврата его изменений.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в
`test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в
mootantjs/website. Не правь changelog вручную. Не создавай коммитов,
веток и PR. Предложи Conventional Commit с `!` для breaking change.
