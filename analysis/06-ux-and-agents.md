# 6. От установки до проверенного теста

## 6.1. Первый запуск

Два независимых проекта из пустых каталогов, Node 24.22.3 и npm 11.19.1. В Vitest 5.1.2 — ESM, в Jest 30.5.2 — CommonJS. Установлен опубликованный Mootant 0.5.0 командой `npm install -D mootant`. Прошёл маршрут из `website/content/guide/getting-started.mdx:46`, `website/content/guide/getting-started.mdx:82` и `readme.md:88`. Перед `run` дополнительно вызвал `npx mootant list src --json`, после — HTML и SARIF. [Создание проектов](ux/tutorial/start.sh), [последовательность команд](ux/tutorial/run.sh), [точные зависимости](ux/tutorial/locks/). Запускай в свежем worktree, перенеся каталог `ux/tutorial` вместе с родителем. Создай соседний каталог `logs`, из `tutorial` выполни `bash start.sh`, затем `bash run.sh vitest` и `bash run.sh jest`. Для точного повтора установок после start замени оба package-файла из locks и выполни `npm ci` в каждом проекте.

Код даёт скидку 10 для суммы от 100 или участника программы. Два исходных теста для 80 и 150 зелёные. Тест для ровно 100 с ожидаемыми 10 проверяет правило, не повторяя условие. Менялся только файл теста. Один и тот же дефект нашёлся в обоих проектах. Разница числа мутантов включает разные формы экспорта. Сравнивать здесь качество Jest с Vitest по проценту нельзя.

| Проект | Первый run | После теста | Перепроверка из отчёта |
|---|---|---|---|
| Vitest | [3 из 6 убиты, 50%](data/ux/vitest.before.json) | [4 из 6, 66,67%](data/ux/vitest.after.json) | [2vh1qxt36z4f Killed](data/ux/vitest.recheck) |
| Jest | [4 из 7 убиты, 57,14%](data/ux/jest.before.json) | [5 из 7, 71,43%](data/ux/jest.after.json) | [v58ba298x1by Killed](data/ux/jest.recheck) |

В [первом выводе Vitest](data/ux/vitest.first) первой предлагается проверка удаления `member`, в [выводе Jest](data/ux/jest.first) тоже. Для учебного примера пришлось выбрать именно строку `> 100`. Проверка суммы 100 ничего не говорит о скидке для участника или сумме 99. Они по-прежнему видны в отчётах. Идентификатор из документации принадлежит примеру. Команда перепроверки предполагает доступный в PATH бинарник, в обычной оболочке понадобился `npx` (`website/content/reports/json.mdx:208`, продолжение ноябрьского BUG-652). Пакет из npm и оба адаптера установились. При установке для Jest npm сообщил о неразрешённом install-скрипте @parcel/watcher. Включать его для опыта не потребовалось.

HTML на шести мутантах занимает 352 229 байт, на семи 352 519. Оба файла видны в `git status -uall` при игнорировании только node_modules. Указание добавить `.mootant` в .gitignore уже есть в `website/content/reports/html.mdx:38`. SARIF в корне надо исключать отдельно или сохранять вне checkout. Для этой фикстуры агент не должен принимать изменения отчётов за изменения тестов.

## 6.2. CLI и CI

Проверено с перенаправленными потоками без TTY. [Сценарий с проверкой BUG-947](experiments/BUG-947.diff) создаёт вложенный Git-проект. [Результат](data/ux/cli.jsonl) содержит exit, успешность разбора stdout, статус и длину в байтах.

| Событие | Что получает вызывающий | Опора |
|---|---|---|
| Ошибка порога в аргументах, нет файла, неизвестен id или ref, падает исходный тест | 1, 0 байт в stdout, объяснение в stderr | `cli/index.ts:17`, `cli/run-list.ts:56`, `cli/run-mutation.ts:229` |
| Ошибка синтаксиса читаемого файла | 1, валидный JSON с parse-error | `cli/run-list.ts:44`, `cli/run-list.ts:53` |
| Score ниже порога | 1, JSON с passed=false | `website/content/reports/json.mdx:33`, строка clean в журнале |
| Запись SARIF в существующий каталог | 1, ранее напечатан валидный JSON с passed=true | `cli/run-mutation.ts:197`, `cli/run-mutation.ts:273` |
| Pipe, затем --color, затем NO_COLOR=1 вместе с --color | Вывод 157 / 225 / 157 байт, ANSI только во втором случае | `cli/terminal/create-colors.ts:121`, `website/content/guide/cli.mdx:132` |

Вывод для автоматизации — сравнивать exit и содержимое. Сначала сохранить stderr и код завершения. Пустой stdout нельзя трактовать как отсутствие выживших. При валидном JSON проверять также `totalErrors`, `totalErrorMutants` и `totalMutants`. Пустая выборка при изменении лишь теста прошла порог 100 в [Vitest](data/ux/vitest.test-only.json) и [Jest](data/ux/jest.test-only.json). Поле score отсутствует. Для изменений только тестов нужен отдельный запуск по затронутым исходникам. См. [контрольный эксперимент](03-competitors.md) и [Git и кэш](bugs/cache.md).

**BUG-947 · medium · подтверждён.** После диагностики с `--no-cache` копирование recheck включает кэш. В [журнале](data/ux/cli.jsonl) строки clean → copy → fixed для одного rvty73fpqf8v дают Survived → Killed (cached=true) → Survived. Нужен ранее сохранённый устаревший результат, здесь его даёт [BUG-926](prompts/BUG-926.md). Потеря флага в `cli/format-recheck-command.ts:13` и `cli/report/format-command.ts:84` воспроизводится и без ошибки кэша. Сайт перечисляет сохраняемые флаги корректно (`website/content/reports/json.mdx:208`). Для повторяемости [изменить генератор и отдельно уточнить сайт](prompts/BUG-947.md). Это также важно для агента, который доверяет последнему успешному запуску.

**Pull request.** На локальном репозитории задал GITHUB_ACTIONS и путь GITHUB_STEP_SUMMARY, получил [аннотации](data/ux/annotations.out), [сводку](data/ux/job.md) и [SARIF](data/ux/log.sarif). Есть ошибка порога и предупреждение по мутанту с диапазоном. Встроенный предел — 10 команд на уровень, SARIF ограничен 5 000 результатами (`cli/report/format-github-annotations.ts:16`, `cli/report/format-sarif-report.ts:20`). Ноябрьский [прототип комментария](ux/tutorial/mootant-github.mjs) с обновлёнными ссылками проверен на schemaVersion 5 через `node ux/tutorial/mootant-github.mjs data/ux/vitest.after.json --comment comment.md`. [Рендер](data/ux/comment.md) сохраняет маркер и оба выживших. Прототип пригоден для локального просмотра. Для реального PR лучше использовать штатный summary, ограничить размер и не публиковать непроверенный текст из форка с правами записи. Внешняя публикация и загрузка SARIF не проводились.

Порог на PR ограничивает абсолютный score выбранных строк (`readme.md:118`), сравнение с baseline требует двух отчётов с одинаковыми версиями, пресетом и областью. Сохранять полный JSON и diff статусов по id. Не вычитать процент всего main из процента строк PR. Для CI использовать историю с merge base и отдельный кэш для каждой ОС, Node, lockfile и версии инструмента. До исправления ложных попаданий кэша контрольный прогон порога выполнять с `--no-cache`. Принудительное отключение `--incremental` само по себе кэш сохраняет (`cli/parse-arguments.ts:92`, `website/content/guide/configuration.mdx:420`).

## 6.3. Установка skill

`npx -y skills add mootantjs/mootant --list` (skills 1.11.0) нашёл mootant. В пустом временном Git-проекте `npx -y skills add mootantjs/mootant --agent codex claude-code --skill mootant -y` установил [одну копию](data/ux/installer.txt) в .agents/skills и ссылку из .claude/skills. `diff -qr` с каталогом из репозитория пустой. Это подтверждает путь установки из `readme.md:106` и `website/content/agent-skill.mdx:31`. Сам факт установки ничего не говорит о выборе навыка конкретным клиентом. Входные сигналы перечислены в `skills/mootant/SKILL.md:3`. Проверки ниже различают применение инструкции и её автоматический выбор.
