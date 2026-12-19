# 2. Доверие к вердикту

Ошибки уровня high меняют сам результат в обычном режиме. Во втором круге BUG-961 показал влияние переменной окружения Vitest на обнаружение тестов ещё до запуска воркеров. Для BUG-906 и BUG-907 уже выбор тестов или история процесса меняют результат. BUG-916 возникает даже с единственным активным мутантом и без кэша. В BUG-926 и BUG-946 корректная исходная проверка не гарантирует актуальности повторного результата. Сравнение процента само по себе пропускает часть ошибок. В отдельных примерах ложные убийство и выживание взаимно компенсируются.

Уровень high означает воспроизводимую ошибку в результате для поддерживаемого сценария с риском ложного прохождения порога или неправильного теста. Medium — зависимость от более узких условий, потеря проверяемой замены или ресурса. Low — узкое ограничение, неясная диагностика или текст. Подтверждение не означает, что случай частый. Частоту по целевым контрпримерам оценить невозможно.

## Реестр

База, машина и версия сайта — [раздел 0](00-baseline.md). Номера продолжают ноябрьский реестр, разрывы — зарезервированные группы поиска. У medium и high название id ведёт к самостоятельному заданию. Воспроизведения рассчитаны на чистую сборку в одноразовом рабочем дереве, каждый независимый diff применять отдельно. Все команды ниже выполняются из корня такого дерева, если не указан переход.

| ID | Описание | Серьёзность | Статус | Место в коде | Воспроизведение |
|---|---|---|---|---|---|
| [BUG-906](prompts/BUG-906.md) | Node Test незаметно сужает и расширяет набор тестов в зависимости от формы шаблона | high | подтверждён | `adapters/node-test/resolve-command.ts:81`, `adapters/node-test/list-node-test-files.ts:40` | [select.sh](tools/adapter-oracle/select.sh) с `extglob` и `unquoted`, [падающие тесты](experiments/BUG-906.diff) |
| [BUG-907](prompts/BUG-907.md) | Jest принимает след другого мутанта за эффект текущего, подтверждает и кэширует ошибку в обе стороны | high | подтверждён | `adapters/jest/run-isolated.ts:238`, `adapters/jest/worker/create-state-guard.ts:133` | [workers.sh](tools/adapter-oracle/workers.sh) с `kill` и `mask`, [тест для Jest 29 и 30](experiments/BUG-907.diff) |
| [BUG-908](prompts/BUG-908.md) | В другом файле мутант достигнут вне теста, и ошибка до импорта в первом файле превращается в Killed | medium | подтверждён | `core/run/classify-mutants.ts:47`, `core/run/read-isolated-unit.ts:108` | [lab.sh](tools/adapter-oracle/lab.sh) с `node-test mixed` и `node-test dynamic`, [тест](experiments/BUG-908.diff) |
| [BUG-916](prompts/BUG-916.md) | Теряется `this` у метода, оставшегося после удаления операнда. Есть ложные Killed и Survived | high | подтверждён | `core/mutators/logical-operator.ts:51`, `core/syntax/is-value-position.ts:143`, `core/instrument/render-mutant-range.ts:142` | [diff](experiments/BUG-916.diff), `cd receiver && node compare.mjs --check` |
| [BUG-917](prompts/BUG-917.md) | Пропуск удаления `await` не учитывает закрытие итератора при раннем возврате | medium | подтверждён | `core/mutators/missing-await.ts:272` | [diff](experiments/skips-physical.diff), `cd counterexamples && node compare.mjs --check`, три файла с `await use()` |
| [BUG-918](prompts/BUG-918.md) | `O19` скрывает удаление вызова при читающем с эффектом условии, в том числе в strict | medium | подтверждён | `core/mutators/shared/get-forced-test-justifier.ts:58`, `core/syntax/is-effect-free.ts:33` | [diff](experiments/skips-physical.diff), тот же скрипт, `lookup.js` и `access.js` |
| BUG-919 | `solitary` пропускает удаление строкового элемента под `as const` | low | подтверждён | `core/generate/apply-solitary-rule.ts:205` | [diff](experiments/skips-physical.diff), тот же скрипт, `keys.ts` |
| [BUG-920](prompts/BUG-920.md) | Необязательный `length` лишается проверки значения по умолчанию | medium | подтверждён | `core/hints/infer-member-type.ts:83`, `core/syntax/get-value-bound.ts:271`, `core/mutators/shared/get-canonical-falsy-default.ts:52` | [diff](experiments/BUG-920.diff), `cd numeric && node compare.mjs --check` |
| BUG-921 | Изменение разбора TS без активного мутанта | low | подтверждён | `core/instrument/find-type-argument-ends.ts:29` | [diff](experiments/BUG-921.diff), `cd ts-list && node inspect.mjs` |
| BUG-922 | Два mutator-error на логическом выражении под delete | low | подтверждён | `core/syntax/is-value-position.ts:151`, `core/generate/collect-candidates.ts:589` | [diff](experiments/BUG-922.diff), `cd delete-expression && node check.mjs` |
| [BUG-926](prompts/BUG-926.md) | Копия окружения скрывает новую попытку CI. При свежем dry run кэш возвращает старый Killed или Survived | high | подтверждён | `adapters/shared/create-environment-proxy.ts:98`, `adapters/shared/index-environment-hashes.ts:32` | [Фикстура](experiments/BUG-926-927.diff), `spread node` и `spread node reverse` |
| [BUG-927](prompts/BUG-927.md) | После chmod 0644 → 0755 или смены цели ссылки тест видит другое значение, кэш повторяет Killed | medium | подтверждён | `adapters/shared/track-file-reads.ts:15`, `core/cache/hash-files.ts:76` | Та же [фикстура](experiments/BUG-926-927.diff), `mode node` и `link node` |
| [BUG-928](prompts/BUG-928.md) | `--since` теряет файл при замене символьной ссылки обычным файлом. Смежный случай из BUG-401 теряет строку при совпадении реальных путей | medium | подтверждён | `core/git/read-changed-lines.ts:30`, `core/git/read-changed-lines.ts:51`, `core/git/read-changed-lines.ts:84` | [Сценарии Git](experiments/BUG-928.diff), `type` и `alias` против `control` |
| [BUG-936](prompts/BUG-936.md) | При SIGTERM только CLI обычный дочерний процесс теста в Vitest переживает принудительную остановку воркера | medium | подтверждён | `adapters/vitest/start-vitest-session.ts:105`, `adapters/vitest/create-forks-pool.ts:353` | [Diff](experiments/BUG-936.diff), `python3 check-process.py vitest SIGTERM` |
| BUG-937 | Документы для разработчиков указывают другой основной Node в CI. Менять в mootant и website | low | подтверждён | `contributing.md:35`, `website/content/community/contributing.md:35`, `.github/actions/install-tools/action.yml:14` | [Сравнить два текста с action и исключением Mocha](07-compat-and-release.md) |
| [BUG-946](prompts/BUG-946.md) | Смена опций адаптера при том же дереве файлов оставляет score 100 вместо 33,33 | high | подтверждён | `core/cache/get-dry-snapshot-key.ts:64`, `core/run-mutants.ts:478` | [Diff](experiments/BUG-946.diff), `bash test/repros/BUG-946.sh` |
| [BUG-947](prompts/BUG-947.md) | Повторная команда из отчёта теряет запрет чтения устаревших вердиктов | medium | подтверждён | `cli/format-recheck-command.ts:13`, `cli/report/format-command.ts:84` | [Diff](experiments/BUG-947.diff), `bash review/BUG-947.sh` |
| BUG-951 | totalFiles включает файлы без мутаций, уточнить сайт и типы | low | подтверждён | `website/content/reports/json.mdx:313`, `types/report/run-report.d.ts:233` | [Каталог с пустым модулем](bugs/documentation.md) |
| BUG-952 | Формула лимита не упоминает хуки и округление, правка website | low | подтверждён | `website/content/guide/configuration.mdx:632`, `core/run/read-dry-run.ts:45` | [Дробные длительности и beforeAll](bugs/documentation.md) |
| BUG-953 | Приоритет --color, пустого и непустого NO_COLOR описан неточно, правка CLI и website | low | подтверждён | `website/content/guide/cli.mdx:132`, `cli/parse-arguments.ts:40` | [Перенаправление stdout](bugs/documentation.md) |
| BUG-954 | При уже заданном .mootant/.gitignore дневник может попасть в Git, правка skill и website | low | подтверждён | `website/content/agent-skill.mdx:121`, `skills/mootant/SKILL.md:83` | [Два состояния .gitignore](bugs/documentation.md) |
| BUG-955 | Верхняя граница Jest различается в README и на сайте, уточнить website и JSDoc | low | подтверждён | `package.json:143`, `readme.md:81`, `website/content/guide/compatibility.mdx:143` | [Сопоставление заявлений и проверки версии](bugs/documentation.md) |
| BUG-956 | Видимый разделитель имени теста не работает в поиске HTML | low | подтверждён | `cli/html/client/render-test-name.ts:17`, `cli/html/client/find-search-results.ts:82` | [Diff](experiments/BUG-956.diff), `pnpm exec vitest run test/cli/html/client/search-name.review.test.ts` |
| [BUG-960](prompts/BUG-960.md) | При импорте JS с ?instance=fresh Vitest тестирует две разные версии кода. Ложные Killed и Survived | medium | подтверждён | `adapters/vitest/get-switchable-path.ts:16` | [Сверка](bugs/runners-round2.md), [diff](experiments/BUG-960.diff), `bash test/repros/BUG-960-match.sh` |
| [BUG-961](prompts/BUG-961.md) | Окружение Vitest до чтения конфига и в воркере меняет выбор файлов и аргументы проверки. Ложные Killed и Survived | high | подтверждён | `adapters/vitest/start-vitest-session.ts:114` | [Сверка](bugs/runners-round2.md), [diff](experiments/BUG-961.diff), `bash test/repros/BUG-961.sh` |
| [BUG-962](prompts/BUG-962.md) | При перестановке целей двух алиасов Vitest тот же список входов скрывает изменение результата. Старый Killed проходит порог | high | подтверждён | `adapters/vitest/get-cache-inputs.ts:90` | [Сверка](bugs/runners-round2.md), [diff](experiments/BUG-962.diff), `bash test/repros/BUG-962.sh forward` |
| [BUG-963](prompts/BUG-963.md) | Vitest и createRequire одновременно получают ESM с заменой и без неё. Ложные Killed и Survived | medium | подтверждён | `adapters/vitest/create-mootant-plugin.ts:36` | [Сверка](bugs/runners-round2.md), [diff](experiments/BUG-963.diff), `bash test/repros/BUG-963-match.sh` |
| [BUG-964](prompts/BUG-964.md) | Vitest пропускает прямой vi.importActual с путём из переменной. Ложный Survived | medium | подтверждён | `adapters/vitest/find-computed-imports.ts:26` | [Сверка](bugs/runners-round2.md), [diff](experiments/BUG-964.diff), `bash test/repros/BUG-964.sh` |
| [BUG-965](prompts/BUG-965.md) | При preserveSymlinks Vitest теряет проверку через ссылку. Ложный Survived | medium | подтверждён | `adapters/vitest/run-dry.ts:305` | [Сверка](bugs/runners-round2.md), [diff](experiments/BUG-965.diff), `bash test/repros/BUG-965.sh` |
| [BUG-966](prompts/BUG-966.md) | Node Test и Jest теряют аргументы npm run или вторую команду после &&. Порог 100 проходит ошибочно | high | подтверждён | `adapters/shared/read-test-scripts.ts:143`, `adapters/shared/find-script-command.ts:48` | [Сверка](bugs/runners-round2.md), [diff](experiments/BUG-966.diff), `bash test/repros/BUG-966.sh node-test forward` |
| [BUG-967](prompts/BUG-967.md) | Jest получает нераскрытый шаблон после --runTestsByPath и выходит с ENOENT | medium | подтверждён | `adapters/jest/find-jest-command.ts:80`, `adapters/shared/remove-shell-words.ts:32` | [Сверка](bugs/runners-round2.md), [diff](experiments/BUG-967.diff), `bash test/repros/BUG-967-exact.sh` |
| [BUG-970](prompts/BUG-970.md) | Инверсия явно типизированного флага const остаётся Survived при ошибке TS2322 | medium | подтверждён | `core/typecheck/find-constant-places.ts:106` | [Проверка tsc и физической замены](bugs/typecheck.md), [diff](experiments/BUG-970.diff), `cd typed && bash verify.sh` |
| [BUG-981](prompts/BUG-981.md) | Попытка записи скрывает зависимость от существующего файла. Старый вердикт сохраняется даже при повторном dry run | high | подтверждён | `adapters/shared/track-file-reads.ts:299`, `adapters/shared/track-file-inputs.ts:60` | [Четыре раннера](bugs/cache-round2.md), [diff](experiments/BUG-981.diff), `node test/repros/BUG-981.ts exclusive node` |
| [BUG-982](prompts/BUG-982.md) | С GIT_DIFF_OPTS контекст попадает в выборку --since, следующий изменённый файл может выпасть. Порог ошибается в обе стороны | medium | подтверждён | `core/git/run-git.ts:48`, `core/git/parse-unified-diff.ts:47` | [Опыт](bugs/cache-round2.md), [патч](experiments/BUG-982.diff), `bash test/repros/BUG-982.sh pass` |
| [BUG-983](prompts/BUG-983.md) | Смена декларации, читаемой через реэкспорт в том же файле, теряется в --incremental | medium | подтверждён | `core/generate/get-mutant-regions.ts:157`, `core/cache/create-run-cache.ts:271` | [Сверка](bugs/cache-round2.md), [diff](experiments/BUG-983.diff), `node test/repros/BUG-983.ts barrel` |
| [BUG-984](prompts/BUG-984.md) | После переноса проекта с кэшем зависимость от абсолютного пути приводит к старому вердикту | medium | подтверждён | `core/cache/get-environment-key.ts:78`, `core/cache/create-run-cache.ts:236` | [Сверка](bugs/cache-round2.md), [diff](experiments/BUG-984.diff), `node test/repros/BUG-984.ts cwd node reverse` |
| [BUG-985](prompts/BUG-985.md) | Добавление более близкой копии пакета сохраняет старый граф и вердикт в тёплом запуске | medium | подтверждён | `core/cache/hash-project-tree.ts:80`, `core/cache/check-dry-snapshot.ts:43` | [Опыт](bugs/cache-round2.md), [патч](experiments/BUG-985.diff), `node test/repros/BUG-985.ts shadow node` |
| [BUG-986](prompts/BUG-986.md) | Трекер не замечает чтение правил в exclude у globSync и filter у cpSync. Для glob подтверждён старый вердикт | medium | подтверждён | `adapters/shared/track-file-reads.ts:324`, `adapters/shared/track-file-reads.ts:770` | [Контроли](bugs/cache-round2.md), [общий diff](experiments/BUG-981.diff), `node test/repros/BUG-981.ts glob node` |
| [BUG-987](prompts/BUG-987.md) | Чтение файла через openAsBlob не инвалидирует кэш | low | подтверждён | `adapters/shared/track-file-reads.ts:15`, `adapters/shared/track-file-reads.ts:230` | [Проверка входов](bugs/cache-round2.md), [общий diff](experiments/BUG-981.diff), `node test/repros/BUG-981.ts blob node` |
| [BUG-988](prompts/BUG-988.md) | В полном JSON исчезает обязательный ключ killedBy, если активный мутант меняет имя теста. Подтверждено в node:test, Mocha и Jest | medium | подтверждён | `cli/report/build-run-report.ts:98`, `types/report/run-report.d.ts:57` | [Сверка](performance/dynamic-test.md), [diff](experiments/BUG-988.diff), `node test/repros/BUG-988.ts mocha` |

Для BUG-951–955 общая команда после применения [сценария](experiments/documentation.diff) — `bash test/repros/documentation.sh /path/to/website`. В [сверке документации](bugs/documentation.md) есть также совпадения. Проверено разрешение 391 статической ссылки, пример отчёта с сайта соответствует запуску после исключения времени.

## Как локализовать причину

1. Сверить, что выполнились правильные тесты. В [матрице адаптеров](bugs/adapters.md) 36 физических замен и 144 сравнения результата обнаружения. У Node Test, Mocha и Jest на этой общей фикстуре по 36 совпадений, у Vitest 31. Отдельная проверка `test/**/*.js` с кавычками и без них смещает результат в обе стороны. Нужна та же оболочка и команда, которой пользуется проект.
2. Устранить состояние между заменами. Для контроля убрать fast, incremental, parallelUnits и кэш. В Jest дополнительно выбрать freshWorkers. Применить одну замену по диапазону из полного JSON в отдельной копии проекта, проверить исходный файл, запустить штатный тест, вернуть исходник. Ожидание — упал именно тест с поведенческой проверкой. Одна ошибка импорта или сбой запуска сами по себе этого не доказывают.
3. Проверить активный и неактивный код. В [синтаксическом исследовании](bugs/instrument.md) сохранены полные исходники генератора и наблюдаемые события. В двух пресетах 13 120 активных замен на 569 программах, 57 и 38 расхождений. Пресеты пересекаются. Прототип меняет границу переключения и на этом наборе даёт ноль расхождений. Для пропущенных замен усиленный тест должен падать только после физического изменения.
4. Для ошибки только на повторе отдельно убрать снимок исходного запуска и сравнить полный холодный результат. В [BUG-946](bugs/runner-options.md) при смене files раннер вовсе не стартовал. В [BUG-926](bugs/cache.md) тесты без мутации запустились заново, но итог конкретной замены остался прежним. Поэтому измерять лишь число стартов недостаточно.
5. Проверить выбор изменённых строк, версию схемы, stderr, статус завершения и состав отчёта. [Git-контроли](bugs/cache.md) включают merge, rename и shallow, [первый запуск и CI](06-ux-and-agents.md) — ошибки и пустую выборку. Достоверность режима без кэша теряется, если следующая команда разрешает кэш.

## Границы гарантий и отрицательные результаты

- Vitest пропускает проверку с динамическим импортом в помощнике, прямой динамический импорт в тесте и прямой vi.importActual прошли контроль. Это оставшаяся документированная граница [ноябрьского BUG-903](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bug-prompts/BUG-903.md) в `website/content/guide/compatibility.mdx:125`. Подтверждено для `wjqd23ne76ch`. В fast у `7kq6qzrd3v6f` очистка множества влияет на следующий запуск и даёт ложный Killed. Без fast он выжил. В сумме 44,44% в обоих случаях у fast и физического эталона. Это разные наборы обнаруженных дефектов. Риск объявлен в `website/content/guide/configuration.mdx:343`. Подробнее в [матрице и проверке отказов](bugs/adapters.md).
- Подтверждённый отказ при изменении соседней функции в incremental имеет предупреждение, следующий обычный запуск пересчитал результат. Это заявленная цена режима (`website/content/guide/configuration.mdx:495`). Она не объясняет BUG-926, BUG-927 и BUG-946, которые получены без incremental. При совпадении реальных путей в Git остаётся случай [BUG-401](https://github.com/mootantjs/mootant/tree/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bug-prompts), см. разбор BUG-928.
- В [моно-репозитории и под Yarn PnP](bugs/package-managers.md) в проверенных сценариях расхождений с физическими заменами нет. Самостоятельный адаптер способен сообщить повторяющиеся индексы с разными результатами. Это нарушение входного контракта, воспроизведённое на искусственном поставщике, см. [ARCH-02](prompts/ARCH-02.md). Оснований объявлять такую ошибку штатных адаптеров нет.
- На Linux при обычной отмене процессы самих раннеров закончились, оставшийся живой дочерний процесс Vitest различим с зомби наблюдателя. [Ресурсы, ОС и матрица](07-compat-and-release.md). Обычное завершение не доказывает корректность при нехватке памяти или после SIGKILL.

## Независимая перепроверка

Падающие сценарии собраны локально на `experiment/bug-repros-2026-12` от той же базы. Для доступа без публикации служебной ветки есть все [diff](experiments/). Получить отдельный сценарий можно так.

```sh
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/BUG-916.diff | git apply -
SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
pnpm build
(cd receiver && node compare.mjs --check)
```

Для последней команды на исходном коде ожидается ошибка проверки. Результат воспроизведения нужен до исправления. Для запуска полного тестового набора используй другое дерево без временных проектов.

| Объект | Сверка и результат |
|---|---|
| BUG-906 | Отдельным исполнителем повторены шесть вариантов отбора. Я повторил [extglob](data/verification/verify-extglob.log), [некавыченный шаблон](data/verification/verify-unquoted.log) и [контроль](data/verification/verify-quoted.log). Совпали оба направления ошибок и исправный контроль |
| BUG-907 | [Независимая рецензия Jest 29 и 30](data/architecture/review.md) и [мой повтор](data/verification/verify-warm.log). Три из четырёх с обычным процессом, в отдельном повторе кэш вернул ложное убийство. Четыре из четырёх с новым процессом |
| BUG-916 | Независимый повтор в двух деревьях, [четыре замены и два расхождения](data/verification/verify-receiver.log). Для [эвристик](data/verification/verify-skips.log) подтверждены шесть нарушений и [один отдельный случай length](data/verification/verify-length.log) |
| BUG-926 и BUG-927 | [Повтор spread, mode и direct](data/verification/verify-cache.log) отличает перечисление среды от точечного чтения. Отдельное [свойство](data/verification/verify-properties.log) воспроизводит 1 485 пропусков на 2 565 изменениях наблюдаемого значения |
| BUG-946 | [Повтор смены параметров](data/verification/verify-options.log) и независимое воспроизведение из чистого дерева. 100 ≠ 33,33. Самостоятельно проверены [команда перепроверки](data/verification/verify-947.log) и [смена типа Git](data/verification/verify-since.log) |
| BUG-961, BUG-962 и BUG-966 | [Независимая проверка](data/verification/runner-review.md) трёх случаев окружения Vitest, двух перестановок целей алиасов и восьми запусков через npm на Node Test и Jest. |
| BUG-981 | [Независимое воспроизведение](data/verification/cache-review.md) на node:test и Mocha, проверка обратного направления и прямого чтения в node:test. |

Для high и ARCH отдельно проверены команды и достижимость критериев. Выявлены и исправлены неполная фикстура внешнего адаптера, смешение ожидаемого процента для одиночного id и полного набора Jest и неверное предположение об общем FETCH_HEAD двух worktree. После исправления [внешний адаптер и 12 контрольных вердиктов](data/architecture/review.md) перепроверены.

## Дополнительная проверка порога после fast

Перенёс пример с множеством seen в [отдельный эксперимент](experiments/threshold-control.diff). После установки и сборки в новом дереве применить diff и выполнить `bash check/run.sh`. Идея — отличить прямую ошибку режима от возможного переноса в обычный кэш. В исходном проекте тест очищает множество и впервые добавляет x. При физическом удалении очистки свежий процесс всё равно начинает с пустого множества. В батче перед очередной попыткой там уже есть x.

| На тех же шести id, threshold 50 | ID 7kq6qzrd3v6f | Обнаружено | Score | Exit |
|---|---|---:|---:|---:|
| Vitest с --fast | Killed в batch | 3 | 50 | 0 |
| Затем --no-fast с тем же кэшем | Survived, пересчитан | 2 | 33,33 | 1 |
| Затем --no-fast --no-cache | Survived | 2 | 33,33 | 1 |
| Шесть физических замен, штатный vitest run | тест прошёл | 2 | 33,33 | по одному коду на замену |

[Все id и коды](data/verification/threshold.jsonl). Опасение, что false Killed из батча сохранится для обычного режима, здесь **не подтвердилось**. Два других статуса были взяты из кэша и верны. В окружении ключа fast отсутствует (`core/cache/get-environment-key.ts:69`), но при хранении различаются слоты для isolated и batch (`core/cache/create-run-cache.ts:240`). Это полезная граница. Непосредственная комбинация флагов даёт ложный успех порога, а предупреждение о риске есть в документации. Поэтому предлагаю [решение о совместимости режимов](prompts/REL-04.md) отдельно от исправлений обычного запуска.

[Мой повтор прерывания](data/verification/verify-process.log) подтвердил BUG-936. В [проверке экспериментального Vitest 4.1](data/verification/verify-4.jsonl) сошлись три простые физические замены, многопроектный сценарий отказал. Область такого пилота ограничена [описанными условиями](bugs/package-managers.md).

## Второй проход и дополнительные контроли

Для BUG-961 в ещё одном checkout при выключенном кэше повторил [исходный случай](data/verification/vitest-default.log), затем [явно установил NODE_ENV=test](data/verification/vitest-test.log) после unset в том же сценарии. Видимый конфигом NODE_ENV изменился с development на test, число тестов с одного на два, 7mhp1g0t6f8c из Survived стал Killed в strong.test.js. Обычный тест падает при физической замене в обоих случаях. VITEST у адаптера остался undefined, поэтому этот локальный обход не исправляет другой случай с алиасом. Там нужен отдельный контроль переменных.

Повторил ещё три high на базовом SHA в отдельных рабочих деревьях. Каждая строка ниже связывает журнал с входом из промпта. Коды 1 при проверке равенства на неисправленной версии ожидаемы.

| Проверка | Что отличает ошибку от сбоя запуска |
|---|---|
| [BUG-962](prompts/BUG-962.md) · [два направления](data/verification/verify-962.log) | Перестановка целей при SWAP=1 возвращает Killed из кэша, без него Survived. Обратный ход даёт ложный Survived. При физической замене тест падает только при SWAP=0 |
| [BUG-966](prompts/BUG-966.md) · [Node Test](data/verification/verify-script.log) | Аргумент после npm run specs ограничивает запуск одним слабым тестом. Mootant называет убийцей второй, сильный тест. Для цепочки из двух вызовов теряется второй и результат меняется в обратную сторону. Явный запуск одного и двух файлов даёт правильные контрольные ответы |
| [BUG-981](prompts/BUG-981.md) · [пять сценариев](data/verification/verify-file-read.log) | Прямое чтение замечает правку. При exclusive в обоих направлениях, при append и open кэш возвращает старый статус даже для явно выбранного id. Пересчёт без кэша совпадает с физической заменой |
