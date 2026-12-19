# Базовая линия · 19 декабря 2026

База всех ссылок на код Mootant — [main на старте](https://github.com/mootantjs/mootant/tree/219ac2d3c560f8e768cada9262455506baf9ded0), полный SHA `219ac2d3c560f8e768cada9262455506baf9ded0`. Ветка отчёта `analysis/2026-12`.
Для ссылок с префиксом `website/` используется [снимок документации](https://github.com/mootantjs/website/tree/b85def1dddaaab90d61013bb5b148f882faf1905) `b85def1dddaaab90d61013bb5b148f882faf1905`. Оба SHA проверены через `git ls-remote` в 11:49 UTC.

## Что именно проверялось

Версия 0.5.0 (`package.json:3`). Четыре встроенных раннера — Jest, Mocha, Node Test и Vitest, проверено по дереву `adapters/`, точкам входа `package.json:30`, `package.json:34`, `package.json:38`, `package.json:51` и сборке. Общий код в `adapters/shared` не отдельный раннер. Сайт читался отдельно. [Ноябрьское резюме](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/README.md) и стенд получены через `git archive` с ветки `analysis/2026-11`. Последний номер прежнего реестра — BUG-905. Декабрьские номера выделены диапазонами по темам, разрывы нормальны.

Проверки запускаются в деревьях `experiment/*` от этого же SHA. Патчи прикладываются к исходникам, временные ветки остаются локальными. Сам отчёт не входит в тестовый checkout. Иначе Markdown на русском и вспомогательные программы меняли бы условия `test:format`, `test:spelling`, `test:usage` (`package.json:78`).

## Машина и подготовка

Linux x86-64 6.18.64, AMD EPYC 7763, видны 5 CPU, cgroup ограничивает до 4 CPU (400000/100000), 16 GiB. Node 24.22.3, npm 11.19.1, pnpm 11.25.0, Vitest 5.1.2, Jest 30.5.2, Mocha 12.0.3, TypeScript 6.0.3, Vite 8.4.3. Отдельные версии внешних проектов указаны в стенде. Ноябрь — Xeon, Node 22.23.4, pnpm 12.16.1. Между месяцами менялись и машина, и инструмент, и часть зависимостей. Разность времени нельзя целиком приписывать коммитам Mootant.

| Команда в experiment/baseline-2026-12 | UTC начала | Одиночный журнал, с | Исход |
|---|---|---:|---|
| `pnpm install --offline --frozen-lockfile` | 11:49:53 | 1,678 | Нет локальных метаданных для проверки политики pnpm, ERR_PNPM_NO_OFFLINE_META |
| `pnpm install --frozen-lockfile` | 11:49:55 | 14,618 | 0, без правок lockfile |
| `pnpm build` | 11:50:10 | 12,731 | 0, получен dist |

Это хронология подготовки, не сравнение производительности. Скрипт установки создал общий для worktree хук commit-msg из `.simple-git-hooks.json:2`. В исходном каталоге его не было. Установленный в эксперименте хук вынесен обратно из общего каталога после того, как pnpm попытался пересоздать node_modules в основном рабочем дереве и отказался без TTY. Для повторов в изолированном дереве достаточно `SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile`.
