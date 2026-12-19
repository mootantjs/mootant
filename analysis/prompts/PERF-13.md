# PERF-13 — Отменять оставшийся таймер после закрытия тестового процесса

> Источник — [выход CLI и очередь node:test](../performance/node-run.md), § «Ожидание вывода» · analysis/2026-12  
> Польза — сократить задержку выхода CLI у node:test и Mocha  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — S  
> Что ломает — ничего  
> Тип — реализация

## Контекст

Работай в mootantjs/mootant. После exit дочернего процесса адаптер даёт выводу ещё 300 мс (`adapters/shared/run-test-process.ts:24`, `adapters/shared/run-test-process.ts:207–218`). Если процесс успел закрыться сам, обработчик close завершает работу. Функция `finish` очищает интервал чтения файла, но оставляет таймер в очереди событий (`adapters/shared/run-test-process.ts:180–188`). Он способен удерживать CLI после готовности последнего вердикта.

## Доказательства

Подтверждено в [пяти парах на каждый адаптер](../data/node-run/PERF-13.jsonl) на одном тесте и трёх мутантах. На Linux x64 с Node 24.22.3 wall node:test сократился с 1 455 [1 101–1 863] до 1 274 [913–1 578] мс, выигрыш в 3 парах из 5. На Mocha 12.0.3 с 1 877 [1 833–2 198] до 1 718 [1 519–1 933] мс, выигрыш в 5 парах из 5. В каждой паре разница между временем процесса и внутренним таймером ядра уменьшилась. Диапазоны wall пересекаются. Проценты с маленькой фикстуры на долгую команду переносить нельзя. Расхождений по строгой сверке не было.

Из корня чистого временного дерева в одной сессии Bash под Node 24.22.3 получи [прототип](../experiments/PERF-13.diff) и измеритель. Используй новую директорию без предшествующих каталогов опыта.

```bash
git fetch origin analysis/2026-12
lab=$(mktemp -d)
git show FETCH_HEAD:analysis/experiments/PERF-13.diff > "$lab/change.diff"
git show FETCH_HEAD:analysis/bench/harness/node-timing.sh > "$lab/node-timing.sh"
git show FETCH_HEAD:analysis/bench/harness/lib/measure.ts > "$lab/measure.ts"
git show FETCH_HEAD:analysis/bench/harness/lib/summarize-node.ts > "$lab/summarize-node.ts"
git show FETCH_HEAD:analysis/tools/compare-verdicts.mjs > "$lab/compare-verdicts.mjs"
git show FETCH_HEAD:analysis/architecture/verdicts.sh > "$lab/verdicts.sh"
pnpm install --frozen-lockfile
pnpm build
bash "$lab/verdicts.sh" "$lab/before"
test ! -e baseline && test ! -e variant && test ! -e measure-PERF-13 || exit 1
mv dist baseline
```

## Состояние на main

Снимок `219ac2d3c560f8e768cada9262455506baf9ded0`. Сначала проверь `git log -- adapters/shared/run-test-process.ts` и логику закрытия. Если таймер остался активным, примени `git apply "$lab/change.diff"` или доработай функцию с учётом текущего кода.

## Что сделать

1. Сохрани дескриптор таймера и отмени его при завершении чтения. Не заводи новый таймер после уже завершившейся обработки ошибки.
2. Сохрани полные 300 мс при наследовании вывода отделённым процессом. Событие exit ещё не гарантирует, что получены все данные. Не меняй момент остановки оставшихся процессов группы и обработку тайм-аутов юнита.
3. Добавь регрессионный тест на отмену таймера обычным close. Проверь также ошибку старта процесса, однократное завершение и вызов резервного обработчика, когда потомок удерживает вывод (`test/adapters/shared/run-test-process.test.ts:113`). В юнит-тесте проверяй отмену таймера без порога времени запуска всей команды.

## Как проверить

После изменений выполни пять пар CLI в отдельном окне без параллельных нагрузок. Сохрани медиану и диапазон wall из `pairs.jsonl`. Проверяй фактический выход процесса отдельно от `summary.duration.total`. Сравни полные id, статусы, тесты и причины на двух сериях и на контроле четырёх адаптеров.

```bash
pnpm build
mv dist variant
bash "$lab/node-timing.sh" PERF-13
node "$lab/summarize-node.ts" measure-PERF-13 > "$lab/pairs.jsonl" || exit 1
mv variant dist
mv baseline measure-PERF-13 "$lab/"
pnpm exec vitest run test/adapters/shared/run-test-process.test.ts test/adapters/shared/run-test-file.test.ts
bash "$lab/verdicts.sh" "$lab/after"
for runner in node-test vitest jest mocha; do
  node "$lab/compare-verdicts.mjs" --strict "$lab/before/$runner.json" "$lab/after/$runner.json" || exit 1
done
pnpm test
```

## Риски и границы

Потерять последние записи или закрыть поток до истечения льготного срока особенно опасно при ошибке. Если освободить обработчик безусловно уже на exit, могут потеряться данные. Результат относится к выходу CLI, ускорения вычисления каждого мутанта не ожидается. Кэш и протокол воркеров остаются прежними.

## Связанные промпты

[PERF-15](PERF-15.md) меняет очередь задач. Измеряй отдельно.

## Критерий готовности

Обычный close отменяет таймер, зависший вывод по-прежнему ограничен прежним сроком. Медиана CLI ниже для node:test и Mocha, большинство пар каждого адаптера быстрее. Ноль расхождений вердиктов, включая 12 из 12 в общей проверке. Зелёный `pnpm test` целиком с требуемыми 100% покрытия.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip и cspell. Не меняй changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit.
