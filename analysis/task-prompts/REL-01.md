# REL-01: Windows — запасной путь в stopProcessGroup и smoke-джоб CI

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> mootantjs/mootant. Источник: `analysis/07-compat-and-release.md` §7.4.6, п. 2
> (ветка `analysis/2026-11`); id в анализе: R2, W1, W6. Польза: зависший тест
> на Windows не подвешивает прогон, а поддержка Windows и macOS проверяется в
> CI, а не обещается молча. Риск для вердиктов: низкий (меняется только
> остановка процессов на `win32`). Трудоёмкость: S (код) + M (CI). Тип:
> реализация; если CI покажет, что Windows не взлетает, — решение автора (см.
> «Решения автора»). Код сверен с `main` на cd01085.

## Контекст

Тестовые процессы node:test, Mocha и Jest стартуют `detached`, лидерами своей
группы (`adapters/shared/start-test-process.ts:8`, `:45`;
`adapters/jest/start-worker.ts:63`). Остановить процесс со всем, что запустили
тесты, — `stopProcessGroup` (`adapters/shared/stop-process-group.ts:9-19`):

```ts
try {
  process.kill(-pid, 'SIGKILL')
} catch (error) {
  if (error.code !== 'ESRCH') {
    try { process.kill(pid, 'SIGKILL') } catch {}
  }
}
```

JSDoc обещает: «Where process groups cannot be signalled, as on Windows, the
process alone». Запасной путь срабатывает только на коде, отличном от `ESRCH`.

Через эту функцию идёт сторож по дедлайну (`adapters/shared/run-test-process.ts:165-171`),
добивание после `exit` (`:205-208`), остановка сессии node:test
(`adapters/node-test/start-node-test-session.ts:235`), запасные процессы
(`adapters/shared/create-spare-processes.ts:151`), остановка живых групп
(`adapters/shared/stop-live-process-groups.ts:10`) и весь адаптер Jest
(`adapters/jest/create-worker-pool.ts:76`, `run-on-worker.ts:133`,
`start-jest-host.ts:119`, `start-worker.ts:70`, `wait-for-jest-exit.ts:32`);
Mocha — `adapters/mocha/start-mocha-session.ts:114`. Добивание после `exit`
(`run-test-process.ts:208`, `adapters/jest/wait-for-jest-exit.ts:31-32`) идёт,
когда лидер уже вышел: на Linux оно останавливает оставшихся в группе, а
дескриптор процесса Node закрывает ещё до события `exit`. С той же
предпосылкой написан `isGroupAlive`
(`adapters/shared/is-group-alive.ts:8-15`): `process.kill(-pid, 0)`, «жива»,
если код не `ESRCH`. Его зовут только после `exit` (`run-test-process.ts:207`),
а результат (`lingering`) лишь отключает запасные процессы
(`adapters/node-test/run-isolated.ts:104-114`,
`adapters/mocha/run-isolated.ts:195-199`).

Vitest сюда не относится: зависший воркер останавливает пул через его
`ChildProcess` (`adapters/vitest/stop-hung-worker.ts:26`,
`adapters/vitest/create-forks-pool.ts:340-346`), `stopProcessGroup` в
`adapters/vitest` не вызывается.

## Что нашёл анализ

Статический разбор, запустить на Windows было не на чем (§7.1.4, W1; гипотеза,
серьёзность high):

- На Windows `process.kill(-pid)` почти наверняка бросает `ESRCH`, а не
  `EINVAL`: libuv делает `OpenProcess` по PID, приведённому к DWORD, получает
  `ERROR_INVALID_PARAMETER`, а это `UV_ESRCH`. Код принимает `ESRCH` за «группы
  уже нет» и `process.kill(pid)` не вызывает.
- Следствие: сторож по дедлайну ничего не убивает, `exit` не наступает, прогон
  висит на первом же зависшем тесте.
- Юнит-тест моделирует Windows кодом `EINVAL`
  (`test/adapters/shared/stop-process-group.test.ts:36-57`), поэтому зелёный CI
  на Linux этого не ловит.
- W6: все джобы CI — `ubuntu-latest`, ни Windows, ни macOS (§7.5, п. 5: в
  документации про ОС ничего).
- Остальное в §7.1.4 — low (W3 `/node_modules/` после `realpathSync`, W4
  `NODE_OPTIONS` по пробелам, W5 регистр буквы диска) и не здесь.

Проверка гипотезы на Windows — команда анализа, доработанная: исходная (с
`stdio` по умолчанию и без `unref`) при верной гипотезе не завершается и
оставляет живого потомка, эта завершается сама и добивает его:

```bash
node -e "const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1e3)'],{detached:true,stdio:'ignore'});c.unref();setTimeout(()=>{try{process.kill(-c.pid,'SIGKILL');console.log('group signal: ok')}catch(e){console.log('group signal:',e.code)}setTimeout(()=>{let alive=true;try{process.kill(c.pid,0)}catch{alive=false}console.log('alive:',alive);if(alive)process.kill(c.pid,'SIGKILL')},500)},300)"
```

Если гипотеза верна — `group signal: ESRCH` и `alive: true` (на Linux — `ok` и
`false`). Затем, по анализу, — «фикстура из M14 под `node:test`».

Файлы анализа лежат только в ветке `analysis/2026-11`. У неё нет общей истории
с `main`, поэтому не сливай и не перебазируй её, а читай файлы так:

```bash
git fetch origin analysis/2026-11
git show origin/analysis/2026-11:analysis/07-compat-and-release.md
git show origin/analysis/2026-11:analysis/data/compat-experiments.md
git archive origin/analysis/2026-11 analysis/<каталог> | tar -x -C <tmp>
```

## Состояние на main

- Не сделано: в `stop-process-group.ts` и `is-group-alive.ts` нет ветки
  `win32`, `git grep -n "taskkill" -- adapters core cli` пуст. Функция
  переехала из `adapters/node-test/` (170ec52) в `adapters/shared/` и теперь
  нужна ещё Jest и Mocha — цена ошибки выросла.
- Windows в коде учтён точечно: `pipe` юнита только вне `win32`
  (`start-node-test-session.ts:189`, `adapters/mocha/start-mocha-session.ts:173`),
  поэтому запасных процессов на Windows нет
  (`start-node-test-session.ts:213-216`, `start-mocha-session.ts:182`);
  `stopHungWorker` Vitest пропускает проверку родителя на `win32`
  (`adapters/vitest/stop-hung-worker.ts:36`).
- CI: все джобы `.github/workflows/test.yml` и `release.yml` —
  `runs-on: ubuntu-latest`; матрица `unit` (`test.yml:169-252`) меняет только
  фильтр и версию Node. Smoke на других ОС нет; на Linux есть пакетный тест
  Vitest (`test/adapters/vitest/index.package.test.ts:114-154`: сборка во
  временный `node_modules`, `bin run src --all --json`) — образец для smoke.
- W3 и W4 уже исправлены: `includes('/node_modules/')` из
  `adapters/shared/read-tsconfig-extends.ts` убран (`:40-42`), `NODE_OPTIONS`
  разбирается с кавычками (`adapters/shared/read-node-options.ts`). W5
  smoke-джоб покажет только отдельным сценарием (запуск из `cd c:\proj`).
- Документация переехала в репозиторий сайта (c45174c); в `readme.md` про ОС
  ни слова, за ограничениями он отсылает на страницу совместимости сайта
  (`readme.md:85-86`). История main переписана (корень cd68c2d), 170ec52 в ней
  нет.

## Что сделать

1. **Шаг 1, код (S).** В `stopProcessGroup` на `process.platform === 'win32'`
   не трогать `-pid`: убить дерево `taskkill /T /F /PID <pid>` синхронно
   (`spawnSync` с `windowsHide: true`) по абсолютному пути
   (`%SystemRoot%\System32\taskkill.exe`). Если `taskkill` отработал, с любым
   кодом (в том числе «процесс не найден»), больше ничего не делать, вывод не
   разбирать — он локализован; `process.kill(pid, 'SIGKILL')` — только если
   `taskkill` не запустился. Вне Windows поведение не менять. Синхронный
   вызов нужен в обработчиках `exit` и сигналов (`stopLiveProcessGroups`); в
   сторожах он на время `taskkill` блокирует цикл событий CLI.
2. На `win32` останавливать только живой процесс: добивание после `exit`
   (`run-test-process.ts:208`, `adapters/jest/wait-for-jest-exit.ts:32`) там
   пропускать — например, флагом «процесс уже вышел» или отдельной функцией
   для добивания. Потомков вышедшего лидера Windows не найдёт — записать это
   ограничение в JSDoc.
3. `isGroupAlive` на `win32` — сразу `true`, как обещает её JSDoc.
   `process.kill(pid, 0)` не годится: функцию зовут после `exit` лидера, так
   что проверка попадёт в мёртвый или чужой PID. На вердикты это не влияет:
   запасных процессов на Windows нет. Обновить JSDoc обеих функций.
4. Юнит-тесты: подменить `process.platform` на `win32` (как в
   `test/adapters/shared/track-process-group.test.ts:76`) и проверить: `-pid`
   не сигналится; вызывается `taskkill` с `/T /F /PID`; если он не запустился —
   `process.kill(pid)`, если отработал с ошибкой — ничего; добивание после
   `exit` ничего не вызывает. Тест с `EINVAL` оставить для прочих ОС. Тесты —
   по зеркальным путям: `test/adapters/shared/stop-process-group.test.ts` и
   `test/adapters/shared/is-group-alive.test.ts`; тест новой функции
   добивания, если она появится, — по пути её файла
   (`adapters/shared/<имя>.ts` → `test/adapters/shared/<имя>.test.ts`).
5. **Шаг 2, CI (M).** Джоб `smoke` с матрицей `windows-latest`, `macos-latest`
   и `ubuntu-latest` (контроль). Пакет собрать и упаковать один раз на
   `ubuntu-latest` (`./.github/actions/build-package`, затем `npm pack`) и
   передать tarball артефактом: все ОС проверяют один файл и не ставят
   devDependencies репозитория. Поставить tarball в маленькие фикстуры в
   `test/fixtures/` — node:test и Vitest (лучше и Jest, Mocha), прогнать
   `mootant run src --all --json` (без `--all` JSON не перечисляет убитых и
   `Timeout`, `cli/parse-arguments.ts:33`) и проверить статусы мутантов и код
   выхода. Обязательно сценарий с зависшим мутантом под node:test, лучше и под
   Jest и Mocha: только они останавливают процессы через `stopProcessGroup`,
   зависание под Vitest (как в M14) W1 не проверяет. Образец — `src/pause.js`
   и `test/pause.test.js` из `test/fixtures/node-test/basic` (мутант даёт
   `Timeout` с причиной `hang`, `test/adapters/node-test/index.test.ts:885`;
   для Jest — `test/fixtures/jest/basic/src/pause.js`) или код M14
   (`Atomics.wait`) в тесте node:test. `timeout-minutes` у джоба — заметно
   меньше 60 (см. «Риски и границы»). Pinned actions — как в соседних джобах.
   Harden Runner на Windows и macOS, судя по документации StepSecurity,
   доступен только в платном тарифе: проверить по логу первого прогона, что
   шаг не падает, и не рассчитывать там на allowlist.
6. **В репозитории сайта** (mootantjs/website), отдельным шагом, не в
   критерии этой задачи: на странице `guide/compatibility` назвать ОС, которые
   проверяет CI, — или «Windows не поддерживается», если так решит автор.

Шаг 1 (пп. 1–4) и шаг 2 (п. 5) независимы: автор может закоммитить их
отдельно. В итоге предложи по сообщению коммита на шаг, например
`fix: stop hung tests on windows` и `ci: run smoke tests on windows and macos`.

Решения автора:

- Если на Windows всплывает больше, чем чинится за S–M: чинить дальше или
  явно заявить «Windows не поддерживается». Анализ рекомендует чинить
  (§7.1.6: «починить Windows (W1, S) и добавить smoke-проверку в CI (M)»),
  отказ — запасной вариант (§7.4.6, п. 2). При отказе — строка Windows в
  smoke с `continue-on-error: ${{ matrix.os == 'windows-latest' }}` и запись
  на странице совместимости сайта; трогать ли `readme.md` — тоже решает автор
  (за ограничениями он отсылает на сайт).
- Если проверка до правки покажет не `ESRCH`, W1 не подтвердился: запасной
  `process.kill(pid)` уже останавливает зависший тест, и шаг 1 нужен только
  ради дерева процессов, запущенных тестами (`taskkill /T`). Делать ли его —
  решает автор; smoke нужен в любом случае.

## Как проверить

- Шаг 1: юнит-тесты на Linux. Windows у сессии нет, всё про Windows
  проверяется в CI. До правки — команда из «Что нашёл анализ» одноразовым
  шагом CI на `windows-latest` (до шага 1 или вместе с ним): подтвердить
  гипотезу. После правки — сценарий зависшего мутанта node:test из
  smoke-джоба: команда сама вызывает `process.kill(-pid)` и от правки не
  зависит.
- Smoke: macOS и Ubuntu зелёные; на Windows зависший мутант под node:test (и
  Jest, Mocha, если они в smoke) даёт `Timeout` в пределах `timeout-minutes`,
  а не висит.
- CI запустится, только когда автор закоммитит и запушит изменения; сессия
  его не запускает. Что смотреть в первом прогоне (вывод проверки гипотезы,
  шаг Harden Runner на Windows и macOS, статусы smoke), перечисли в итоге.

## Риски и границы

- `taskkill` — внешний процесс: медленнее сигнала и может не найтись в
  урезанном `PATH`; отсюда абсолютный путь и запасной `process.kill(pid)`.
- Добивание после `exit` на Windows бесполезно и опасно: дерево от вышедшего
  лидера не строится, а его PID может достаться другому процессу, и `/T`
  убьёт чужое дерево. Пропускать.
- Smoke в `test.yml` станет и релизной проверкой (её же просит §7.4.4, п. 3):
  `release.yml:28-52` ждёт успешного Test этого коммита (джоб `checks`,
  `timeout-minutes: 60`, `release.yml:13-16`), от него зависит `publish`
  (`release.yml:54-57`). Красный или висящий smoke остановит публикацию;
  отсюда `timeout-minutes` заметно меньше 60, а строка Windows, пока она не
  зелёная, — только с `continue-on-error`.
- Не трогать путь Linux и macOS: там группы работают, вердикты не меняются.
- W5, PnP, Bun — не здесь.

## Связанные промпты

- REL-02 (проверка версии Node в bin), REL-03 (срез BOM в `parseJson`) и
  REL-04 (загрузка TS-конфигов и кэш jiti) — независимы.
- §7.4.6 п. 1 (зависший воркер Vitest без `ps`) на main по сути сделан:
  воркер останавливается через его `ChildProcess`
  (`adapters/vitest/create-forks-pool.ts:340-346`), `/proc` и `ps` — запасной
  путь; в эту задачу не входит.
- ARCH-00 (контрактные тесты адаптеров) — сценарий «зависший тест» стоит
  гонять и в smoke.

## Критерий готовности

- Юнит-тесты `stopProcessGroup` (и `isGroupAlive`, если её меняли) с веткой
  `win32`, включая пропуск добивания после `exit`.
- Джоб `smoke` в `test.yml` на `windows-latest`, `macos-latest` и
  `ubuntu-latest` со сценарием зависшего мутанта под node:test (и Jest, Mocha,
  если они в smoke): macOS и Ubuntu зелёные; Windows зелёный или, по решению
  автора, с `continue-on-error`; `timeout-minutes` заметно меньше 60.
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
