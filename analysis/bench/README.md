# Повтор стенда

Linux, Node 24.22.3, npm 11.19.1, pnpm 11.25.0. Рабочее дерево одноразовое, внутри него создаются шесть отдельных вложенных репозиториев с локальной веткой bench/base. Ничего не публикуется. Оставь запас диска для исходников, node_modules и снимков кэша.

```sh
git fetch origin analysis/2026-12
report=$(git rev-parse FETCH_HEAD)
git worktree add -b experiment/bench-repeat ../bench-repeat 219ac2d3c560f8e768cada9262455506baf9ded0
cd ../bench-repeat
SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
pnpm build
npm pack --ignore-scripts
git archive "$report" analysis/bench analysis/experiments/bench | tar -x
mv mootant-0.5.0.tgz analysis/bench/
cd analysis/bench
sha512sum mootant-0.5.0.tgz
for p in sprintf ms path-to-regexp cheerio fast-json-stringify perfectionist; do
  bash harness/prepare.sh "$p" || exit 1
done
bash queue.sh | tee window.log
for p in sprintf ms path-to-regexp fast-json-stringify; do
  bash harness/profile.sh "$p"
done
```

Локальный архив получен дважды, SHA-512 `a368865e138c6b78d794730a039b80e0c31cc3816751448b3c309f75e720ac26dc9d1dc14dd14bb0069b5b3657a4f4ed5e593c501a48dfdaba99835683fc1b00`. Содержимое корня опубликованной версии подготовлено иначе. Не подставляй архив из npm. При отличающейся платформе сборки проверь dist и сформируй новые lockfile в отдельной копии стенда без каталога experiments/bench, зафиксируй расхождения до сравнения. Установка тестового окружения в примере использует [манифесты и lockfile](../experiments/bench/) первых успешных запусков, абсолютный specifier tarball в pnpm заменён на эквивалентный относительный. В каждом setup.diff лежит суммарный diff к upstream без lockfile, для сверки. Не накладывай его поверх prepare.

В fast-json-stringify при первой установке использован срез npm на 3 ноября для исходных зависимостей, затем для пакетов измерителя и при их повторе в этом checkout снят семидневный min-release-age. В perfectionist сделано исключение для @stryker-mutator/* в pnpm-workspace.yaml. Иначе пакет 10.2.0 от 18 декабря не проходил возрастной фильтр. Скрипты установки зависимостей отключены. Не переноси эти исключения в обычный проект.

Сценарий очереди сериализует команды через flock. Для повтора одной точки используй `bash window.sh ms:m-cold` из каталога bench. Успешную точку с файлом .time он пропускает, неуспешная оставляет .partial и stderr. Соблюдай порядок cold → warm и cold → edit-inc, при перезапуске критично сохранить снимок холодного кэша первой попытки. Временные каталоги старого кэша под runs/old-* не участвуют в обходе дерева тестового проекта. Не запускай параллельно две копии window.

Ноябрьские файлы env.sh, project.sh, конфигурации, поправки к Vitest и Node Test, генератор Stryker и классификатор CPU взяты из [старой ветки](https://github.com/mootantjs/mootant/tree/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/bench). Исторические комментарии в patch.sh описывают причины исключений в ноябрьском стенде. Новые абсолютные времена из этих комментариев не выводятся. Выборка текущего сравнения и ограничения приведены в [разделе 4](../04-performance.md).
