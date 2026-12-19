# PERF-01 — Загружать обработчик только после выбора команды CLI

> Источник — [Прототип lazy](../04-performance.md), §§4.2–4.3 · analysis/2026-12  
> Польза — сократить ожидание короткого list и справки без изменения отчётов  
> Приоритет — medium  
> Риск для вердиктов — low  
> Трудоёмкость — S  
> Что ломает — ничего  
> Тип — реализация

## Контекст

В mootantjs/mootant модули run и list загружаются при запуске до выбора команды. Для помощи и ошибки параметров оба лишние. Нужна маленькая правка только входа CLI. Смотри собранный пакет, импорты TS сами по себе не измеряют результат.

## Доказательства

Подтверждено на Node 24.22.3 Linux. Сборка с динамическими импортами сократила медиану help с 311,8 [293,9–375,4] до 43,7 [43,2–55,1] мс, n=3. На реальном list core/git с 420,4 [415,3–649,5] до 328,9 [323,0–329,4] мс, n=5. На 5 000 файлах выигрыша нет. На четырёх адаптерах 12/12 совпадений по полному ключу. Получи патч и стенд из ветки анализа.

Выполняй блоки в одной сессии Bash, для прямого запуска файлов .ts используй Node 24.22.3.

```bash
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/perf-lazy.diff
git show FETCH_HEAD:analysis/data/bench/real.json
lab=$(mktemp -d)
git archive FETCH_HEAD analysis/architecture/verdicts.sh analysis/tools/compare-verdicts.mjs analysis/bench/harness/lib/measure.ts | tar -x -C "$lab"
pnpm install --frozen-lockfile
pnpm build
bash "$lab/analysis/architecture/verdicts.sh" "$lab/before"
for i in 1 2 3 4 5; do
  for x in help small big; do
    case "$x" in help) args=(--help) ;; small) args=(list core/git --json) ;; big) args=(list core --json) ;; esac
    node "$lab/analysis/bench/harness/lib/measure.ts" "$lab/before-$x-$i" node bin/mootant.js "${args[@]}"
  done
done
```

## Состояние на main

Проверено на `219ac2d3c560f8e768cada9262455506baf9ded0`. Сверь `cli/index.ts:3`, `cli/index.ts:5`, `cli/index.ts:15` и `cli/index.ts:24`. Проверь дерево dist после сборки и не изменилось ли устройство bin.

## Что сделать

Сделай run асинхронной, перенеси импорт runMutation и runList в соответствующую ветку. Сохрани контракт Promise<void>, обработку parse error, help, версию, ensureExit и прежние необнулённые коды. Не меняй библиотечные экспорты, кэш или условия выбора тестов. Патч — исходная гипотеза для порта с учётом нового main.

## Как проверить

Повтори блок от `pnpm build` с именами after вместо before. Для каждой пары help и list проверь cmp файлов .out и stderr. По .partial проверь exit, медиану ms и полный размах. При шуме повтори в перемежающемся порядке. Для runner из node-test, jest, mocha, vitest выполни `node "$lab/analysis/tools/compare-verdicts.mjs" "$lab/before/$runner.json" "$lab/after/$runner.json" --strict`. Проверь ошибку неизвестного параметра, запуск из npm-архива и разрешение динамического импорта из dist.

## Риски и границы

Дополнительный импорт может изменить момент отказа загрузки или закрытия процесса. Сравни cold run и большой list, не экстраполируй выигрыш help на мутационные запуски. Если слияние модулей сборщиком уже устранило эффект, оставь только протокол измерения.

## Связанные промпты

[ARCH-06](ARCH-06.md) затрагивает диспетчеризацию, но не нужен для этой правки.

## Критерий готовности

На той же машине медиана короткого list лучше минимум на 10% при n≥5, help минимум вдвое быстрее, нет устойчивого замедления большого list или обычного run более 5% при повторе. Байт, exit и вердикты совпадают. Полный `pnpm test` зелёный.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, let, зеркальные тесты, строгие ESLint, knip и cspell. Не меняй changelog вручную. Правки сайта отдельно в mootantjs/website. Не создавай коммиты, ветки или PR. Предложи Conventional Commit, при ломающей правке с !.
