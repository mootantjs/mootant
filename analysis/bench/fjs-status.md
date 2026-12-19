# Нестабильные статусы Stryker на fast-json-stringify

В [трёх холодных прогонах](../data/bench/cells.json) StrykerJS 10.2.0 на одном наборе из 394 замен Killed вырос с 336 до 338, Survived снизился с 57 до 55, Timeout остался один. Score по сопоставимому определению изменился с 85,53% до 86,04%. Разница в итоговых числах не показывает, какие именно вердикты расходятся.

[Снимок fast-json-stringify](https://github.com/fastify/fast-json-stringify/blob/ac1723c7073ab4e0ceca074ad214af742fa439fa/lib/validator.js#L7-L31), [условия стенда](README.md), Node 24.22.3, Linux x64. Для каждого нестабильного id в validator.js сверены текст файла, диапазон, мутатор и замена между отчётами. Нумерация в первом столбце относится к отчётам StrykerJS. В третьем прогоне №314 снова выжил.

| ID | Изменение | Первый | Второй | Третий |
|---|---|---|---|---|
| 295 | `{ proto: true }` → `{}` на строке 7 | Survived | Survived | Killed |
| 303 | `'dependencies'` → `""` на строке 18 | Survived | Survived | Killed |
| 314 | `false` → `true` на строке 31 | Survived | Killed | Survived |

Статус Killed сопровождается именами из одного файла. Для №295 это [inline validators with if/then/else](https://github.com/fastify/fast-json-stringify/blob/ac1723c7073ab4e0ceca074ad214af742fa439fa/test/standalone-mode.test.js#L222), для двух остальных — [activate standalone mode](https://github.com/fastify/fast-json-stringify/blob/ac1723c7073ab4e0ceca074ad214af742fa439fa/test/standalone-mode.test.js#L23-L39).

После физического применения каждой замены в отдельной копии проекта все [обычные запуски](../data/verification/fjs-native.jsonl) `node --test` прошли, по 622 успешных проверки у исходника и трёх вариантов. С тем же [шаблоном файлов](harness/projects/fast-json-stringify/stryker.json), что у Stryker, [повтор](../data/verification/fjs-pattern.jsonl) дал по 620 успешных проверок во всех четырёх случаях. Отдельные окна 19 декабря 2026 с 17:38:00 по 17:38:20 и с 17:44:57 по 17:45:17 UTC. По одному запуску на сочетание кода и способа отбора, сравнение времени не проводилось. В первой записи опыта без шаблона дополнительного поля patterns ещё нет.

Результат важен для чтения сравнительной таблицы. Медианы трёх запусков CLI можно сопоставлять при одних настройках, но итоговый процент сам по себе скрывает смену статусов. В [обычной команде](harness/projects/fast-json-stringify/project.sh) нет явного шаблона, в TAP указан `test/**/*.test.js`. Явные `*.test.js` общие, а счётчики нативного раннера различаются. Есть также отличие в учёте у Mootant. В его `totalTests` попадают тесты из результата (`cli/report/build-run-report.ts:165`), где Node Test может отбросить целый файл без связи с изменяемым набором (`adapters/node-test/run-dry.ts:136–153`). Ни совпадение всех файлов запуска, ни происхождение каждого нестабильного убийства отсюда не следуют. По этим наблюдениям неизвестно, почему возникло расхождение. Оно не доказывает дефект отдельного инструмента.

## Воспроизведение

Нужен [подготовленный стенд](README.md) с `fast-json-stringify` и тремя полными запусками `s-cold`, переменная BENCH содержит абсолютный путь к стенду. Путь к проекту включает тот же симлинк на собственный пакет, что и в исходном checkout. В отдельном чистом дереве Mootant из корня выполни в Bash следующие команды.

```bash
set -euo pipefail
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/fjs-compare-native.diff | git apply -
project="$BENCH/projects/fast-json-stringify"
mkdir sample
git -C "$project" archive bench/base | tar -x -C sample
cp -a "$project/node_modules" sample/
cd sample
test "$(readlink node_modules/fast-json-stringify)" = ..
node ../review/native.ts "$BENCH/runs"
node ../review/native.ts "$BENCH/runs" 'test/**/*.test.js'
```

[Скрипт](../experiments/fjs-compare-native.diff) проверяет контрольный исходник, затем на диске устанавливает каждую замену, чей статус в validator.js менялся между тремя переданными отчётами. Перед каждой попыткой исходник восстанавливается. Условия наблюдения относятся к документированным трём прогонам. При повторе список нестабильных id может измениться или оказаться пустым.
