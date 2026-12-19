# 7. Совместимость, надёжность и релиз

Все ссылки на исходники относятся к [снимку 19 декабря](00-baseline.md).
Тестировался Linux x86-64. Наличие сценария в CI и локальный результат различаю.

## 7.1. Где расширять поддержку

**Сначала проверить стоимость Vitest 4.1.12.** За неделю 12–18 декабря npm отдал
81 048 165 скачиваний Vitest 4 (38,5% от 210 677 823 скачиваний `vitest`).
На один 4.1.12 приходится 38 545 654. У 5.x уже 88 561 346 (42,0%).
Формат 4.x исключён явно в `adapters/vitest/detect-vitest.ts:56` и
`package.json:148`. Сравнимые ориентиры за ту же неделю — 28 459 305 у всех
`@vitest/browser`, 386 391 у `@rstest/core`, 65 535 864 у всех Jest и
15 248 981 у Mocha. Последние два семейства уже есть среди экспортов
(`package.json:30`, `package.json:34`). На npm нет сопоставимого счётчика
для встроенного `node:test`.

Это число загрузок пакета, включая CI и транзитивные установки. Доли команд,
дополнительных пользователей или причин выбора из этого не следуют. Пакеты
пересекаются. Даже если каждый запрос `@vitest/browser` отражал бы браузерные
тесты, у одного пакета 4.1.12 запросов больше. Проверить спрос можно пилотом
на проектах 4.1 и повторным срезом перед выпуском. Если придётся поддерживать
другой планировщик, самостоятельный runtime или закрытые API каждой минорной
версии, затраты могут пережить переход пользователей на 5.x.

Источник — [суточные границы и контрольные суммы недельных рядов](data/release/npm/points.jsonl)
из [npm downloads](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/vitest)
и ответы [npm versions](https://api.npmjs.org/versions/vitest/last-week) на
19 декабря. Срез [Vitest](data/release/npm/vitest.json), [browser](data/release/npm/vitest-browser.json),
[Rstest](data/release/npm/rstest-core.json), [Jest](data/release/npm/jest.json),
[Mocha](data/release/npm/mocha.json). Проверка в каталоге данных, включая
предрелизные версии соответствующей ветви:

```sh
node -e 'let d=require("./vitest.json").downloads; for(let k of ["4.","5.","4.1.12",""])console.log(k,Object.entries(d).reduce((n,[v,c])=>n+(v.startsWith(k)?c:0),0))'
```

## 7.2. Управление процессами

| ID | Описание | Серьёзность | Статус | Место в коде | Воспроизведение |
| --- | --- | --- | --- | --- | --- |
| [BUG-936](prompts/BUG-936.md) | При SIGTERM только CLI обычный дочерний процесс теста в Vitest переживает принудительную остановку воркера | medium | подтверждён | `adapters/vitest/start-vitest-session.ts:105`, `adapters/vitest/create-forks-pool.ts:353` | [Diff](experiments/BUG-936.diff), `python3 check-process.py vitest SIGTERM` |

**Что изменилось по сравнению с ноябрём.** Обработчик ловит SIGHUP, SIGINT и
SIGTERM, прерывает работу и даёт пять секунд на выход (`cli/watch-interrupts.ts:9`,
`cli/watch-interrupts.ts:68`). Общий тест прерывания проверяет процессы и файлы
(`test/helpers/describe-adapter-contract.ts:382`). У предыдущего BUG-601 оставался
сам воркер. Здесь воркер завершился, а начатая им работа осталась. В ноябре
уже видели [утечку при явном unref](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bugs/cli-env.md#L308).
Здесь `detached` и `unref` отсутствуют, тест сам убирает процесс в `finally`,
когда воркер может дойти до этого блока.

**Проверка.** В отдельном worktree с `pnpm install --frozen-lockfile` и
`pnpm build` применить `git apply` к diff. В эксперименте использован уже собранный
`dist` базового worktree и зависимости того же lockfile. Для каждого имени в
`node-test mocha jest vitest` вызвать `python3 check-process.py ИМЯ SIGTERM`.
Linux, Node 24.22.3, Vitest 5.1.2, Jest 30.5.2, Mocha 12.0.3. Сценарий
дополняет `test/fixtures/smoke/vitest/test/pause.test.js:6` и его аналоги.
Родитель получает сигнал, когда мутант уже заставил тест зависнуть.
Обычный `sleep 12` моделирует фоновый процесс с ограниченным сроком жизни.

[Журнал четырёх прогонов](data/release/signals.jsonl) фиксирует через две секунды
после выхода CLI равные результаты для самих воркеров и каталогов — у всех
четырёх `workerState=gone`, `temps=0`, завершение по SIGTERM.
У Vitest ребёнок в состоянии S и переподчинён наблюдателю. У остальных
состояние Z — процесс уже закончил работу, наблюдатель аналогично init
явно вызывает `wait` после измерения. Это преднамеренная задержка сбора
статуса в наблюдателе. Она позволяет различить живой процесс и завершившийся.
Воспроизведение завершается ошибкой только для Vitest, после естественного
завершения `sleep`. На обычном Vitest со штатным тестом, без зависания, до
`finally` можно дойти.

**Почему это важно.** Тест может держать порт или процесс сборки между
перезапусками. У Node Test и Mocha процесс запускается в отдельной группе
(`adapters/shared/start-test-process.ts:45`, `adapters/node-test/start-node-test-session.ts:235`,
`adapters/mocha/start-mocha-session.ts:114`), у Jest так же
(`adapters/jest/start-worker.ts:63`, `adapters/jest/wait-for-jest-exit.ts:31`).
В Vitest пул останавливает конкретный `ChildProcess` и при прерывании,
и по запросу сторожа (`adapters/vitest/create-forks-pool.ts:340`).
Сигнал всей группе CLI опасен для соседних задач. Нужна отдельная группа
с подтверждённым владельцем, иначе следует явно ограничить гарантию.
На Windows есть отдельный вызов `taskkill` до выхода лидера
(`adapters/shared/stop-process-group.ts:38`), после его выхода уборка
отключена (`adapters/shared/stop-group-leftovers.ts:13`).
Результат Linux туда не переносится.
