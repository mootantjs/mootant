# Независимая проверка BUG-981

[Промпт](../../prompts/BUG-981.md) · [дифф](../../experiments/BUG-981.diff) · [входные результаты автора](../cache-round2/file-input.jsonl)

## Рамки проверки

Отдельное дерево `experiment/generation-verify-981-2026-12` из `219ac2d3c560f8e768cada9262455506baf9ded0`, сборка и зависимости той же [базы](../../00-baseline.md), Linux, Node 24.22.3. Оба файла извлечены из диффа коммита `32b2f8e`, проверены их Git blob id `a652e04` и `c972516`. Окно 19 декабря 2026 с 14:17:14 до 14:17:42 UTC. Здесь проверка расхождения, замеров производительности нет.

```sh
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/BUG-981.diff | git apply
SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
pnpm build
node test/repros/BUG-981.ts exclusive node
node test/repros/BUG-981.ts exclusive node reverse
node test/repros/BUG-981.ts direct node
node test/repros/BUG-981.ts append node
node test/repros/BUG-981.ts open node
node test/repros/BUG-981.ts exclusive mocha
node --import tsx test/repros/BUG-981-reads.ts writes
```

Запускать последовательно, продолжая после ожидаемых отказов. CLI внутри сценария сравнивается с `--no-cache` и обычным раннером, сначала на исходнике, затем после физической замены вычитания сложением.

## Что воспроизведено независимо

[Журнал повторных запусков](cache-review.log), по одному процессу на сценарий. Во всех случаях один и тот же id `rvty73fpqf8v`. В таблице показаны статус и код выхода CLI при пороге 100. Последняя колонка — код обычного раннера после физической замены. Исходные тесты после изменения входа всегда прошли с кодом 0.

| Строка журнала | Сценарий | С кэшем после правки | По id немедленно после | Без кэша | Физически |
|---:|---|---|---|---|---:|
| 4 | node:test, wx и EEXIST | Killed 0 | Killed 0 | Survived 1 | 0 |
| 8 | node:test, wx в обратном направлении | Survived 1 | Survived 1 | Killed 0 | 1 |
| 12 | node:test, прямое чтение | Survived 1 | Survived 1 | Survived 1 | 0 |
| 15 | node:test, добавление пустой строки | Killed 0 | Killed 0 | Survived 1 | 0 |
| 19 | node:test, открытие a+ | Killed 0 | Killed 0 | Survived 1 | 0 |
| 23 | Mocha, wx и EEXIST | Killed 0 | Killed 0 | Survived 1 | 0 |

Во всех шести тёплых запусках `dry = 1`, диагностика пуста. Только direct пересчитал результат после правки и затем успешно использовал его по id. У остальных `cached = true` в обоих вызовах после правки. Для Killed файл убийства всегда `test/check.test.js`. Отдельная проверка трекера в строках 26–33 воспроизводит исчезновение чтения при wx и синхронно, и через fs.promises. При добавлении и открытии тот же результат. Оба контроля трекера корректны. При прямом чтении вход зарегистрирован, после полной перезаписи собственный вывод входом не стал.

Независимый прогон охватывает node:test и Mocha. По Vitest и Jest источник — результаты автора. Критерий промпта требует все четыре, что выполнимо тем же воспроизведением. Исправление здесь не применялось.

## Проверка причин и критерия

Вывод о потере входа согласуется с кодом. Записываемые пути `appendFile` и `writeFile` перечислены в `adapters/shared/track-file-reads.ts:35`, а `open` с флагами `a+` классифицируется как запись в `adapters/shared/track-file-reads.ts:609`, `adapters/shared/track-file-reads.ts:835`. Вызов `receiver.write` в `adapters/shared/track-file-reads.ts:300` предшествует `original.apply` в `adapters/shared/track-file-reads.ts:322`. Путь попадает в written ещё до результата операции (`adapters/shared/track-file-inputs.ts:54`), а чтение такого пути уже не добавляет зависимость (`adapters/shared/track-file-inputs.ts:60`). Ключ теста зависит от обнаруженных файлов (`core/cache/get-test-file-keys.ts:47`, `core/cache/get-test-file-keys.ts:65`).

Сайт обещает учитывать изменённые входы (`website/content/guide/configuration.mdx:384`). Тест читает обычный файл внутри проекта, через `readFileSync` и в самом тесте. Это не случай ввода только из дочернего процесса, сети или установленного пакета из перечня ручной инвалидации (`website/content/guide/configuration.mdx:404`). Заново выполненный dry run совместим с обещанием на `website/content/guide/configuration.mdx:397`, но не гарантирует повторного расчёта отдельного вердикта.

Приоритет high оправдан изменением выхода при пороге 100. Достаточно ограничить повтор сомнительных результатов и сменить версию формата ключей по `core/cache/cache-version.ts:1`. Одна лишь отсрочка регистрации до успешного завершения записи закрывает EEXIST, но оставляет успешное открытие без усечения. Для проверки попадания без изменения входа следует смотреть selected сразу после warm в одном запуске direct. Повтор скрипта создаёт новый каталог. Контроль generated должен явно проверять `read=false` и `owned=true`, потому что последняя проверка скрипта относится к пропавшим чтениям, а не к избыточным. Оба уточнения переданы автору и учтены в промпте.
