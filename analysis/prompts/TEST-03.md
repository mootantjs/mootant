# TEST-03 — Различать завершившийся и работающий процесс в проверках адаптеров

> Источник — [тесты проекта](../05-tests.md), §5.5 · analysis/2026-12  
> Польза — пять тестов обнаруживают живых потомков даже в контейнере без init и проходят, когда потомки завершились  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — M  
> Что ломает — ничего  
> Тип — реализация

## Контекст

Работай в mootantjs/mootant. После смерти родителя процесс должен завершиться. На Linux между завершением и вызовом `wait` принимающим родителем сохраняется запись `Z`. В это время `process.kill(pid, 0)` может вернуть успех. Для запасного процесса node:test дополнительно важен выход до загрузки пользовательского модуля при закрытии канала (`adapters/shared/preload/read-unit.ts:35`, `test/adapters/node-test/index.test.ts:1411`). Меняй только тесты.

## Доказательства

Подтверждено на Linux 6.18.64, Node 24.22.3, Vitest 5.1.2. В исходном контейнере с `tail` в PID 1 упали все пять проверок. Наблюдатель на Python 3 временно принимает осиротевших потомков теста. В режиме `delayed` он забирает статус целевого PID после выхода Vitest, в `immediate` сразу при появлении `Z`. В обоих случаях дочерний процесс уже завершился. Задача — получить зелёный результат в обоих режимах, сохранив падение для живого потомка.

Из корня чистой копии с доступом к `ps`, procfs и `PR_SET_CHILD_SUBREAPER` выполни в одной сессии оболочки

```sh
git fetch origin analysis/2026-12
review=$(git rev-parse FETCH_HEAD)
out=$(mktemp -d)
git show "$review":analysis/data/tests/reaper/baseline.jsonl
git show "$review":analysis/data/tests/reaper/guard.jsonl
git show "$review":analysis/data/tests/reaper/live.jsonl
git show "$review":analysis/experiments/TEST-03/observe.diff > "$out/observe.diff"
git show "$review":analysis/experiments/TEST-03/live.diff > "$out/live.diff"
git show "$review":analysis/experiments/TEST-03/guard.diff
(cd "$out" && git apply --no-index observe.diff)
pnpm install --frozen-lockfile
pnpm build
for fixture in node-test vitest jest-host jest-worker jest-exit; do
  for mode in delayed immediate; do
    python3 "$out/probes/observe-spare.py" "$mode" "$fixture"
  done
done
```

Проверяй поле `vitest` в JSON. Код завершения наблюдателя относится к сбору данных. До правки с отложенным сбором `vitest = 1`, `stateWhenTestExited = Z`, `killZero = true`. Ранний сбор даёт `vitest = 0` и `gone`. Поле `killZero` находится в `transitions`. В node:test проверяй также `waitExit = 0` и `observedLoad = false`.

## Состояние на main

Снимок `219ac2d3c560f8e768cada9262455506baf9ded0`. Сначала сверь по заголовкам тестов из наблюдателя, не изменились ли проверки. Цели — `test/adapters/node-test/index.test.ts:1410`, `test/adapters/vitest/create-forks-pool.test.ts:654`, `test/adapters/jest/start-jest-host.test.ts:281`, `test/adapters/jest/start-worker.test.ts:393`, `test/adapters/jest/wait-for-jest-exit.test.ts:95`.

## Что сделать

1. Введи одну общую проверку для положительного PID потомка. На Linux распознавай `Z` так же, как `test/helpers/interrupt-hung-unit.ts:294` с `test/helpers/list-processes.ts:15`. После снимка процессов проверь исчезновение PID. Ошибки доступа и ошибки вызова `ps` не доказывают завершение. Сохрани поведение на других ОС.
2. Примени проверку только в пяти сценариях до и после завершения родителя. Сохрани ожидания, маркер загрузки в node:test, проверку живого процесса до сигнала и вызовы остановки групп. Убедись, что при падении теста временные файлы и собственные живые процессы будут убраны. Учти, что сейчас очистка каталога идёт после двух проверок (`test/adapters/node-test/index.test.ts:1413`).
3. Проверь переход от `Z` к отсутствующему PID между двумя чтениями. В первой версии прототипа сигнал 0 предшествовал вызову `ps`. Если до снимка процесс уже собран, отсутствие строки после удачного сигнала ошибочно даёт «жив». Не увеличивай глобальные таймауты и не пропускай тесты в контейнере.

## Как проверить

Повтори цикл для пяти сценариев. В прототипе прошли все десять сочетаний и два дополнительных повтора `vitest` с `immediate`. Для отрицательного контроля во временной копии с исправлением примени `git apply "$out/live.diff"`, затем `python3 "$out/probes/observe-spare.py" delayed node-test`. Вместо preload запущен процесс с таймером на четыре секунды. Он переживёт двухсекундный предел (`test/adapters/node-test/index.test.ts:1396`). Ожидается `vitest = 1` и состояние живого процесса при выходе Vitest. Проверь, что наблюдатель дождался завершения ребёнка. Сними контрольную замену через `git apply -R "$out/live.diff"` до запуска всего набора.

```sh
pnpm exec vitest run test/adapters/*/index.contract.test.ts
pnpm test
```

До и после сравни на всех четырёх адаптерах полные id, статусы и файлы убивших тестов на неизменных общих фикстурах. Расхождений быть не должно.

## Риски и границы

Случаи проверки всей группы с отрицательным PID, например `test/adapters/jest/start-jest-host.test.ts:170`, сохраняй. Не делай вывод о собственной утечке по системному счётчику зомби. Не вводи зависимость проекта от Python. Наблюдатель нужен только для воспроизведения.

## Связанные промпты

[TEST-04](TEST-04.md) устраняет независимое падение из-за umask 0077. [BUG-936](BUG-936.md) касается действительно живого потомка в Vitest. Он должен по-прежнему обнаруживаться. В [ARCH-05](ARCH-05.md) не ослабляй проверку конца запасного процесса.

## Критерий готовности

Пять тестов проходят с обоими вариантами сбора статусов. Живой контроль обнаруживается, маркер загрузки отсутствует в штатном случае. В штатной среде полный `pnpm test` зелёный, включая 100% покрытия (`vitest.config.ts:56`). Код продукта и вердикты не изменились.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Не меняй сайт и changelog. Не создавай коммиты, ветки и PR. Предложи сообщение Conventional Commits.
