# REL-01: Windows — запасной путь в stopProcessGroup и smoke-джоб CI

> Самодостаточный промпт для отдельной сессии Claude Code в репозитории
> azat-io/mootant. Источник: `analysis/07-compat-and-release.md` §7.4.6, п. 2
> (ветка `analysis/2026-11`); id в анализе: R2, W1, W6. Польза: зависший тест
> на Windows не подвешивает прогон, а поддержка Windows и macOS проверяется в
> CI, а не обещается молча. Риск для вердиктов: низкий (меняется только
> остановка процессов на `win32`). Трудоёмкость: S (код) + M (CI). Тип:
> реализация; если CI покажет, что Windows не взлетает, — решение автора
> «чинить или явно заявить „не поддерживается“». Код сверен с `main` на
> 3c8aeb7.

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
Mocha — `adapters/mocha/start-mocha-session.ts:114`. С той же
предпосылкой написан `isGroupAlive` (`adapters/shared/is-group-alive.ts:8-15`):
`process.kill(-pid, 0)`, «жива», если код не `ESRCH`.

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
  `NODE_OPTIONS` по пробелам, W5 регистр буквы диска); в эту задачу не входит,
  но smoke-джоб их тоже покажет.

Проверка гипотезы, предложенная анализом (на Windows):

```bash
node -e "const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1e3)'],{detached:true});setTimeout(()=>{try{process.kill(-c.pid,'SIGKILL')}catch(e){console.log(e.code)}},300)"
```

Ожидается `ESRCH` и живой процесс.

## Состояние на main

- Не сделано: в `stop-process-group.ts` и `is-group-alive.ts` нет ветки
  `win32`, `git grep -n "taskkill" -- adapters core cli` пуст. Функция
  переехала из `adapters/node-test/` (170ec52) в `adapters/shared/` и теперь
  нужна ещё Jest и Mocha — цена ошибки выросла.
- Windows в коде учтён точечно: `pipe` юнита только вне `win32`
  (`start-node-test-session.ts:189`, `adapters/mocha/start-mocha-session.ts:173`),
  запасные процессы на Windows выключены (JSDoc
  `start-node-test-session.ts:65`), `stopHungWorker` Vitest пропускает проверку
  родителя на `win32` (`adapters/vitest/stop-hung-worker.ts:36`).
- CI: все джобы `.github/workflows/test.yml` и `release.yml` —
  `runs-on: ubuntu-latest`; матрица `unit` (`test.yml:169-252`) меняет только
  фильтр и версию Node. Smoke собранного пакета нет.
- Документация переехала в репозиторий сайта (c45174c), в `readme.md` про ОС
  ни слова. История main переписана (корень cd68c2d), 170ec52 в ней нет.

## Что сделать

1. **PR 1, код (S).** В `stopProcessGroup` на `process.platform === 'win32'`
   не трогать `-pid`: убить дерево `taskkill /T /F /PID <pid>`
   (`execFileSync` или `spawnSync` с `windowsHide: true`, ошибки «процесса нет»
   глотать), запасной вариант — `process.kill(pid, 'SIGKILL')`. Вне Windows
   поведение не менять. Так же поправить `isGroupAlive`: на `win32` —
   `process.kill(pid, 0)`. Обновить JSDoc обеих функций.
2. Юнит-тесты: подменить `process.platform` на `win32` и проверить, что
   `-pid` не сигналится, вызывается `taskkill` с `/T /F /PID`, а при его
   ошибке — `process.kill(pid)`; тест с `EINVAL` оставить для прочих ОС.
3. **PR 2, CI (M).** Джоб `smoke` с матрицей `windows-latest` и
   `macos-latest`: собрать пакет, поставить tarball в маленькую фикстуру
   node:test и Vitest и прогнать `mootant run` с проверкой вердиктов
   (`--json`) и кода выхода. Обязательно сценарий с зависшим тестом (фикстура
   уровня M14 из `analysis/data/compat-experiments.md`): прогон должен
   закончиться с Timeout за разумное время (`timeout-minutes` у джоба).
   Harden Runner и pinned actions — как в соседних джобах.
4. Если на Windows всплывает больше, чем чинится за S–M, — не тянуть: вынести
   на решение автора «явно заявить „Windows не поддерживается“» в `readme.md`
   и на сайте, а джоб Windows оставить с `continue-on-error`.

## Как проверить

- Юнит-тесты PR 1 на Linux; на Windows — команда из «Что нашёл анализ» до и
  после правки (после — процесс мёртв).
- Smoke-джоб зелёный на обеих ОС, зависший тест даёт Timeout, а не висит.

## Риски и границы

- `taskkill` — внешний процесс: медленнее сигнала и может не найтись в `PATH`
  урезанных окружений; запасной `process.kill(pid)` обязателен.
- Не трогать путь Linux и macOS: там группы работают, вердикты не меняются.
- W3–W5 и PnP, Bun — не здесь.

## Связанные промпты

- REL-02 (мелочи перед 1.0) — независим.
- §7.4.6 п. 1 (зависший воркер Vitest без `ps`) — соседняя тема: на main
  `stopHungWorker` уже читает `/proc` до `ps`; в эту задачу не входит.
- Контрактные тесты адаптеров (ARCH-00, если заведён) — сценарий «зависший
  тест» стоит гонять и в smoke.

## Критерий готовности

- Юнит-тесты `stopProcessGroup` и `isGroupAlive` с веткой `win32`.
- Джоб `smoke` на `windows-latest` и `macos-latest` в `test.yml`, зелёный, со
  сценарием зависшего теста.
- `readme.md` (и страница совместимости на сайте) называет проверяемые ОС.
- `pnpm test` полностью зелёный (включая 100% coverage, `test:js`,
  `test:types`, `test:usage`, `test:spelling`).

## Ограничения

- Вердикты не меняются, если задача не про них: любое неожиданное
  расхождение вердиктов с базой — блокер.
- Соблюдай стиль проекта: TypeScript, ESM, «одна функция — один файл», JSDoc
  на каждую функцию, `let` вместо `const` там, где так принято в проекте,
  строгий ESLint (`@azat-io/eslint-config`), cspell, knip.
- Не ломай публичный API (`exports` в `package.json`, типы в `types/`, формат
  конфига и отчётов) без явной необходимости; если без этого нельзя — опиши
  компромисс.
- Сообщения коммитов — Conventional Commits (commitlint).
