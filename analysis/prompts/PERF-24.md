# PERF-24 — Готовить TypeScript параллельно с тестами Jest

> Источник — [подготовка TypeScript](../bench/jest-typecheck.md), § Вторая попытка · analysis/2026-12  
> Польза — сократить ожидание после тестов на неизменных проектах TypeScript  
> Приоритет — low  
> Риск для вердиктов — high  
> Трудоёмкость — L  
> Что ломает — ничего при сохранении штатного пути и отдельной активации в эксперименте  
> Тип — прототип с критерием «делать / не делать»

## Контекст

Работай в mootantjs/mootant. После запуска тестов и закрытия сессии ядро сохраняет снимок, затем проверяет типы выживших (`core/run-mutants.ts:527`, `core/run-mutants.ts:532`, `core/run-mutants.ts:555`). На TypeScript-проекте с запасом CPU часть времени на построение программы можно совместить с работой раннера. Раннее чтение файлов и запуск кода пакета TypeScript могут изменить поведение проекта. Проверить возможность на ограниченном классе входов.

## Доказательства

На Linux с 4 CPU, Node 24.22.3, Jest 30.0.5, ts-jest 29.4.0 и TypeScript 5.8.3 на ms выполнены четыре холодных запуска каждой сборки. Три слота Jest в обоих случаях, у опытной сборки есть дополнительный поток для компилятора. На фоне PERF-23 и кэша компиляции внутри команды медиана CLI 22,20 [22,00–22,40] → 21,59 [20,90–22,27] с. Снижение на 2,71%, три пары быстрее. Ожидание после тестов 3,55 → 2,10 с. В каждом отчёте совпали все 144 вердикта и места обнаружения. В отдельном контроле изменённой декларации поток отказался от повторного использования и вернулся к старой проверке. Гарантий для произвольного проекта нет. Эффект в 5% на полное время ещё предстоит получить. В опыте нарушен момент выдачи события прогресса.

Начни из чистого main в одной оболочке Bash. Нужны Linux, Node 24, npm 11 и pnpm 11. В первой части команды сохраняют сборку и готовят копию стенда. Служебные ветка и коммит создаются только в одноразовом клоне ms.

```bash
set -euo pipefail
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
lab=$(mktemp -d)
git archive "$report" analysis/bench/README.md analysis/bench/harness analysis/experiments/bench/ms analysis/tools/compare-verdicts.mjs analysis/architecture/verdicts.sh | tar -x -C "$lab"
git show "$report:analysis/experiments/bench/PERF-24-transfer.diff" > "$lab/probe.diff"
git show "$report:analysis/bench/jest-typecheck.md"
git archive "$report" analysis/bench/jest-parallel.md analysis/experiments/bench/PERF-21.diff analysis/experiments/bench/PERF-23.diff analysis/experiments/bench/PERF-28.diff | tar -x -C "$lab"
bench="$lab/analysis/bench"
cat "$bench/README.md"
mkdir "$lab/package" "$lab/original"
git archive 219ac2d3c560f8e768cada9262455506baf9ded0 | tar -x -C "$lab/package"
(cd "$lab/package" && SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile && pnpm build && npm pack --ignore-scripts --pack-destination "$bench")
(cd "$bench" && bash harness/prepare.sh ms)
pnpm install --frozen-lockfile
pnpm build
cp -a dist "$lab/original/dist"
bash "$lab/analysis/architecture/verdicts.sh" "$lab/before"
```

Исторический патч в `$lab/probe.diff` требует поддержки параллельного Jest. Изучи его отдельно. Для принятия решения нужна новая реализация поверх исправленной изоляции. Когда будут готовы BUG-907 и PERF-23, повтори подготовку в новом каталоге без старых результатов и кэша. Если входная точка или зависимости изменились со времени 0.5.0, устанавливай обе сборки целиком вместо подмены dist. Укажи отличие от протокола.

## Состояние на main

Снимок `219ac2d3c560f8e768cada9262455506baf9ded0`. У текущего пути нет ранней загрузки компилятора. Проверяются только выжившие .ts и .tsx при наличии tsconfig (`core/typecheck/check-survivor-types.ts:111`, `core/typecheck/check-survivor-types.ts:122`). Версия TypeScript берётся из проекта (`core/typecheck/check-survivor-types.ts:129`). Программа строится при поиске исходника, текст читается один раз за жизнь сервиса (`core/typecheck/create-type-checker.ts:203`, `core/typecheck/create-type-checker.ts:164`). Проверь состояние после снимка, включая обработку отмены и прогресса.

## Что сделать

1. В экспериментальной сборке выдели поток подготовки только при явном включении и зафиксированном неизменном окружении. Начни с одного файла .ts, трёх тестовых слотов и стандартного компилятора. Объясни, как проверяется неизменность, включая разрешение самого компилятора. Не запускай произвольный код проекта раньше времени. Если условия доказать нельзя, откажись от этого пути.
2. Приготовь сервис, повторно проверь исходный текст перед работой с фактическими выжившими. Сохрани фильтры и обе формы замены по правилам `core/typecheck/check-survivor-types.ts:207`, `core/typecheck/check-survivor-types.ts:317`, `core/typecheck/check-survivor-types.ts:324`, `core/typecheck/check-survivor-types.ts:326`. Не передавай функции мутаторов через postMessage. Первый опыт молча вернулся на обычный путь из-за DataCloneError.
3. Учитывай успешные и неуспешные разрешения путей, конфиги с extends, ссылки на другие проекты, симлинки, package.json, зависимости типов и возможность записи между двумя чтениями. Простого сравнения содержимого в двух точках недостаточно. При неопределённости, сбое или потере связи используй обычную проверку с новым сервисом. На отмене останови обе работы.
4. Не передавай пробные вердикты в прогресс, кэш и отчёт. Сохрани порядок событий, в том числе время уведомления `typecheck-start` и обработку исключений наблюдателя. Отдельно от полного времени CLI измерь длительность подготовки, ожидание ответа, пиковую память и запуски резервного пути. Не суммируй перекрывающиеся интервалы.

## Как проверить

Для локальной проверки сохрани только в тестовой сборке протокол стенда из `$lab/probe.diff`. Переменная `MOOTANT_AUDIT_AHEAD=1` включает опыт. Метка `"mark":"ahead"` появляется в stderr только после успешной передачи ответа. В контроле изменения декларации временный файл из `JEST_TYPE_PROBE_SIGNAL` отмечает завершение подготовки. Удали инструментацию перед итоговым тестом и оформи воспроизводимый исследовательский diff отдельно.

```bash
pnpm exec vitest run test/core/typecheck test/adapters/jest
pnpm build
test ! -e ahead-results
bash "$bench/harness/perf-jest-ahead.sh" "$bench" "$lab/original"
mv ahead-results "$lab/"
out="$lab/ahead-results"
node "$bench/harness/lib/summarize-prototypes.ts" "$lab/data" "$out"
node "$bench/harness/lib/summarize-ahead.ts" "$out" "$lab/data/controls.json"
for file in "$out"/{base,ahead}-?.json; do
  node "$lab/analysis/tools/compare-verdicts.mjs" "$out/base-1.json" "$file" --strict
done
for kind in boolean true changed; do
  node "$lab/analysis/tools/compare-verdicts.mjs" "$out/flag-$kind-base.json" "$out/flag-$kind-ahead.json" --strict
done
```

Проверь `$lab/data/jest-ahead.json` и `$lab/data/controls.json`. В шести запусках Mootant для ms ожидается по 144 совпадения при прежних правилах, у трёх опытных запусков успешный ответ на 12 выживших. Для декларации boolean ожидается Survived, для true и изменения boolean на true — CompileError с одинаковым сообщением. В изменяемой фикстуре нужен сигнал до записи и возврат на резервный путь, отсутствие раннего ответа. Проверь также отсутствие лишнего потока без проверки типов, отмену и повтор из кэша. После удаления средств измерения повтори проверку основного режима на четырёх адаптерах.

```bash
pnpm build
bash "$lab/analysis/architecture/verdicts.sh" "$lab/after"
for r in node-test mocha jest vitest; do
  node "$lab/analysis/tools/compare-verdicts.mjs" "$lab/before/$r.json" "$lab/after/$r.json" --strict
done
pnpm test
```

## Риски и границы

Лишний поток может ухудшить память, отзывчивость, таймауты и время без выживших. Проверь эти случаи и контроль с полностью занятыми ядрами. Не переносить вывод на сторонние плагины, изменяемые каталоги и watch. Публичная настройка, изменение формата отчёта и хранение сервиса между CLI вне этой задачи.

## Связанные промпты

[BUG-907](BUG-907.md) и [PERF-23](PERF-23.md) нужны до повторного замера. [PERF-28](PERF-28.md) в обеих сборках должен быть в одинаковом состоянии. [PERF-25](PERF-25.md) затрагивает повторные запуски. Для замера подготовки при пустом кэше он не требуется.

## Критерий готовности

Рекомендовать дальнейшую разработку только при доказанной неизменности входов, совпадении вердиктов, сообщений и кэша, выигрыше полного времени не менее 5% по медиане и в двух из трёх пар на каждом из двух проектов TypeScript. При росте пикового RSS всей группы более чем на 20% или росте доли таймаутов отказаться. Опиши и отрицательные результаты. Полный `pnpm test` зелёный с требуемым 100% coverage.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR в основном репозитории. Предложи Conventional Commit с `!` при ломающей правке.
