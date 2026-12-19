# 03. Какие пробелы в тестах показывать разработчику

База Mootant — [0.5.0, декабрь](00-baseline.md), база сравнения — [ноябрьский раздел 3](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/03-competitors.md). Версия StrykerJS в npm на 19 декабря — [10.2.0](https://registry.npmjs.org/@stryker-mutator/core/10.2.0), [тег](https://github.com/stryker-mutator/stryker-js/tree/1e0289ad6735bfdcc353e1ab4e89077b178eec0d). Все ссылки на StrykerJS ниже привязаны к этому релизу.

**Главное решение.** Разделить три вопроса. Что именно проверено, какая часть результата полезна автору PR и на какой вход написать тест. За ноябрь и декабрь Mootant получил проверку типов выживших, два новых адаптера, вывод для агента, GitHub и SARIF. Самый дешёвый следующий шаг для доверия к результату — показать неполную проверку типов и дать CI явный выбор для пустого diff. Ни единый формат со Stryker, ни новая служба для хранения отчётов для этого не нужны.

**Что подтвердил стенд.** На ms и sprintf.js обычные тесты подтвердили все 75 Survived Mootant и 74 из 84 Survived StrykerJS. Для 30 записей Stryker найден явный пропуск в Mootant. Шесть из этих пропусков подсказывают содержательную проверку, но во всех шести случаях тот же вход отличает и другие выжившие мутации Mootant. Есть также полезные проверки, на которые указывает только один инструмент. Подробности и границы вывода в §8.

## 1. Что изменилось после ноября

Со стороны StrykerJS [релиз 18 декабря](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/CHANGELOG.md#L6-L17) добавил бинарные побитовые операторы и стандартные декораторы. Исправлены предварительная обработка tsconfig для TS 7, разрешение настроек Jest и загрузка CLI Mocha до v12. Поддержка Vitest 5 и диагностика длительности появились [раньше](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/CHANGELOG.md#L32-L39) и уже были в ноябрьском сравнении. Прежний аргумент об уникальности бинарных побитовых мутаций Mootant устарел.

У Mootant поменялся сам путь от отчёта до теста. В [ноябре](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/03-competitors.md#L47-L58) не хватало проверки типов, Jest, интеграции с PR. Сегодня CLI обнаруживает Vitest, Jest, Mocha, Node Test, и каждый экспортируется из пакета (`cli/get-built-in-adapters.ts:24`, `package.json:25`). Появились параллельные юниты и повторное использование dry run (`changelog.md:104`, `changelog.md:109`), Mocha (`changelog.md:61`), UI, расширения для авторов плагинов, проверка типов и новые форматы (`changelog.md:9`). Практическое сравнение режимов приведено в [разделе 4](04-performance.md).

### Что именно мутируется

В [реестре StrykerJS](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/mutate.ts#L21-L40) 18 элементов, у Mootant в `recommended` 20 (`core/presets/recommended.ts:10`). Единица счёта здесь — правило. У правил разные границы, потому сравнивать число правил как оценку полноты нельзя.

| Вопрос к тесту | StrykerJS 10.2.0 | Mootant 0.5.0 |
| --- | --- | --- |
| Проверяется ли граница сравнения? | Для `<` есть [`<=` и `>=`](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/equality-operator-mutator.ts#L7-L16), отдельно [булевы константы](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/conditional-expression-mutator.ts#L23-L57). | Базовый план `<=`, `!=`, `false`. Контекст может заменить константу сдвигом литерала или убрать кандидат (`core/mutators/shared/get-comparison-plan.ts:114`, `core/mutators/shared/get-comparison-plan.ts:277`). |
| Что происходит на `0`, пустой строке и `null`? | [Замена связок](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/logical-operator-mutator.ts#L5-L9), в том числе `??` на `&&`. | Отбрасывает операнд и меняет `??` на логическое ИЛИ и обратно с учётом различимых значений (`core/mutators/logical-operator.ts:26`). |
| Важен ли один элемент? | Обнуляет [весь объект](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/object-literal-mutator.ts#L7-L13), [массив](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/array-declaration-mutator.ts#L10-L31) или [блок](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/block-statement-mutator.ts#L8-L22). | Удаляет одно свойство или один элемент, уступая более мелкой мутации внутри. У массива с пропусками правило не срабатывает (`core/mutators/object-property.ts:6`, `core/mutators/array-element.ts:17`). |
| Проверены ли биты и приведение к int32? | Новый [BitwiseOperator](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/bitwise-operator-mutator.ts#L5-L23) меняет XOR на AND. Для `x XOR 0` это обнуление. | XOR заменяется на OR. При нулевом операнде замена пропускается, а у `x OR 0` проверяется потеря усечения (`core/mutators/bitwise-operator.ts:11`, `core/mutators/bitwise-operator.ts:44`, `core/mutators/bitwise-operator.ts:84`). |
| Важны ли форма регулярного выражения и регистр? | [weapon-regex уровня 1](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/regex-mutator.ts#L31-L45) меняет шаблон литерала, сохраняя флаги. | Есть отдельный мутатор флагов и правила отсечения для шаблонов. Изменения квантификаторов и удаление элементов класса входят в `strict` (`core/mutators/regex-flag.ts:17`, `core/mutators/regex-pattern.ts:27`, `core/presets/strict.ts:12`). |
| Что ещё различимо? | Нет отдельных правил для сдвига числового литерала, пропавшего `await` и значений Promise в [этом списке](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/mutators/mutate.ts#L21-L40). | `number-literal` делает в том числе `99 → 100`, `missing-await` моделирует работу с обещанием до разрешения, `return-value` знает варианты значения для Promise (`core/mutators/number-literal.ts:34`, `core/mutators/missing-await.ts:53`, `core/mutators/return-value.ts:80`). |

**Вывод для автора плагина.** При предметной ошибке, например перепутанных единицах времени, можно начать с одного mutator и отдельного пресета. У Mootant публичны правила пропуска и тестовый вход (`types/config/plugin.d.ts:9`, `core/testing/index.ts:10`, `package.json:47`). У StrykerJS предусмотрены иные [виды плагинов](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/api/src/plugin/plugin-kind.ts#L4-L9) — Checker, TestRunner, Reporter, Ignore. Этим стоит обосновывать выбор модели расширения, даже когда оба инструмента поддерживают тестовый раннер проекта.

### Повтор ноябрьской статической проверки

Взяты те же пять каталогов `core/{text,regex,git,cache,run}`, но уже на декабрьском коммите. [Тот же скрипт генерации Stryker и сопоставления](tools/competitor-static.sh), [ноябрьские цифры](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/03-competitors.md#L255-L265), [новый результат по правилам](data/competitors/static.txt).

| Срез | Файлов | StrykerJS | Mootant recommended | Mootant strict | Пропуски recommended | Общие замены |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ноябрь, 10.1.1 | 117 | 5 168 | 4 048 | 5 348 | 3 248 | 1 722 |
| Декабрь, 10.2.0 | 148 | 6 535 | 5 530 | 6 879 | 3 717 | 2 225 |

Здесь совпадение — одинаковые файл, диапазон и текст замены после удаления пробелов, различий в кавычках и внешних скобок. Такое приближение может, например, склеить разные строки. Оба инструмента поменялись вместе с исходниками. Поэтому рост общего числа ничего не говорит о полноте нового правила. Важнее масштаб различия. В декабре совпало 34,0% замен Stryker и 40,2% recommended. У Mootant 1 156 удалений элементов и свойств, 392 числа, 91 пропущенный `await` без пары. У Stryker 844 обнуления блока без пары. В журнале Mootant 1 265 из 3 717 пропусков помечены как эвристические. Проверять качество нужно на реальных тестах, с раздельным учётом явных пропусков и других операторов.

Для воспроизведения в собранном worktree базы получить [скрипт](tools/competitor-static.sh) и выполнить команды. `STRYKER_ROOT` — абсолютный путь к подготовленному проекту sprintf стенда с `@stryker-mutator/instrumenter@10.2.0`. Зависимости самого Mootant не меняются.

```sh
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/tools/competitor-static.sh > static.sh
git fetch origin analysis/2026-11
STRYKER_ROOT=/absolute/path/to/projects/sprintf bash static.sh
```

### Где расходятся вердикты и стоимость

| Этап | StrykerJS | Mootant и практическая граница |
| --- | --- | --- |
| Покрытие | [По умолчанию perTest](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/docs/configuration.md#L147-L167), доступны all и off. Для обычной мутации [фильтр покрывающих тестов](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/core/src/mutants/mutant-test-planner.ts#L100-L130). Для срабатывающей при импорте по умолчанию весь выбранный набор и [перезагрузка](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/core/src/mutants/mutant-test-planner.ts#L189-L217). | Учитываются попадания при загрузке, стабильность и повторяемость. В изолированном режиме запускается тестовый файл целиком (`core/run/classify-mutants.ts:44`, `core/run/plan-isolated.ts:7`). Пакетный `--fast` есть только у Vitest (`adapters/vitest/index.ts:22`, `adapters/mocha/index.ts:24`, `adapters/jest/index.ts:24`, `adapters/node-test/index.ts:25`). В остальных CLI сообщает о переходе к изоляции (`core/run-mutants.ts:382`). |
| Повтор | [Incremental](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/docs/incremental.md#L22-L62) сравнивает код и тесты с сохранённым JSON, допускает продолжение прерванного прогона и требует dry run. Обновления окружения или сторонних файлов могут остаться незамеченными. | Обычный кэш включён, режим `--incremental` ослабляет условия совпадения до области декларации (`types/config/run-config.d.ts:56`, `types/config/run-config.d.ts:94`). Для полного запуска без fast, `--mutant` и `--since` возможен пропуск dry run. Проверяются сохранённые переменные, файлы и дерево проекта (`core/run-mutants.ts:445`, `core/cache/check-dry-snapshot.ts:36`). Границы этой гарантии важнее числа попаданий в кэш. |
| TypeScript | [Дополнительный пакет](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/docs/typescript-checker.md#L9-L62) поддерживает project references для обычного компилятора. Планы группируются для проверки [до выполнения мутации](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/core/src/process/4-mutation-test-executor.ts#L227-L252). [Экспериментальная ветка TS 7](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/typescript-checker/src/typescript-checker.ts#L49-L68) пока [не поддерживает references](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/typescript-checker/src/ts-native/native-typescript-compiler.ts#L170-L179). | По умолчанию проверяются только выжившие TS/TSX после сохранения результатов тестов. У отключённого checker, файла вне корневой программы, файла с ошибками или неоднозначной замены возможен тот же `Survived`. При недоступном API TS, в том числе TS 7, есть предупреждение (`types/config/run-config.d.ts:70`, `core/typecheck/check-survivor-types.ts:110`, `core/typecheck/check-survivor-types.ts:206`, `core/typecheck/check-survivor-types.ts:315`). `CompileError` исключается из score (`core/run/compute-score.ts:5`). |
| Раннеры | [Vitest, Jest, Mocha, Jasmine, Karma, CucumberJS, TAP и command](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/docs/incremental.md#L65-L85). Для `node:test` есть [TAP](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/docs/tap-runner.md#L8-L19), в command нет данных о покрытии. | Vitest 5, Jest 29.7/30, Mocha 10–12 и собственный Node Test (`readme.md:78`, `cli/get-built-in-adapters.ts:24`). Для Vitest 4 см. оценку в [разделе 7](07-compat-and-release.md). |
| Отчёты | [HTML, JSON, консоль, события, dashboard](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/docs/configuration.md#L492-L505). Dashboard может получить [целый результат или только score](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/core/src/reporters/dashboard-reporter/dashboard-reporter.ts#L56-L95) с проектом, версией и модулем. | Локальный HTML с исходниками, UI, текст, GitHub, SARIF, агент и JSON версии 5. В полном JSON есть конкретный тест, файлы для добавления теста, команда перепроверки (`readme.md:138`, `cli/parse-arguments.ts:32`, `cli/parse-arguments.ts:66`, `cli/report/build-run-report.ts:83`, `cli/report/build-run-report.ts:191`). Перед выгрузкой полного отчёта проверить права читателей. |
| CI | [Порог break](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/docs/configuration.md#L575-L586) и [явные диапазоны mutate](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/docs/incremental.md#L87-L105). | `--since` считает строки от merge base и добавляет обосновывающих мутантов для пропусков (`core/git/read-changed-lines.ts:55`, `core/files/select-changed-mutants.ts:11`). Есть порог, аннотации по 10 на уровень и сводка до 50, SARIF ограничен 5000 результатами (`cli/report/build-run-report.ts:145`, `cli/report/format-github-annotations.ts:16`, `cli/report/format-github-summary.ts:19`, `cli/report/format-sarif-report.ts:20`). |

## 2. Три контрольных примера для CI и агента

Примеры воспроизведены на Node.js 24.22.3, `node:test`, Mootant 0.5.0, в первом TypeScript 6.0.3. [Результаты по полному id](data/competitors/controls.json) получены из `--all --json --verbose --no-cache`. Все три сценария укладываются в действующий контракт.

1. **Где сработал TypeScript.** В [фикстуре с двумя файлами](experiments/feat-typecheck-scope.diff) тест вызывает обе функции. Изменяется только `include` корневого tsconfig. При включении одной цены `true → false` в функции с типом `true` остаётся `Survived`. При включении флага, отдельно или с ценой, тот же `dexhx5nram99` становится `CompileError`. Диагностик во всех трёх случаях ноль. При `include` только для флага и для обоих файлов цена выглядит одинаково, хотя во втором случае проверена. Вывод `Survived` нельзя автоматически трактовать как «TypeScript принял мутацию».
2. **Что проверил PR только с тестами.** В [фикстуре с ценой](experiments/feat-empty-since.diff) заменяю точное сравнение с 99 проверкой типа числа. Полный прогон до правки убивает `99 → 100`. `--since HEAD --threshold 100` после правки возвращает `score: null`, `passed: true` и ноль тестов. Полный прогон после правки даёт `Survived` тому же `c6qhbfeyxqv0`, 0% и код 1. Точка выхода — `core/run-mutants.ts:396`, порог при пустом знаменателе пропускается в `cli/report/build-run-report.ts:148`. Для изменений только в тестах skill уже советует полный запуск по затронутым модулям (`skills/mootant/SKILL.md:51`).

3. **Что увидит автор в GitHub.** В [фикстуре с четырьмя строками](experiments/feat-annotations.diff) импортирую 15 чисел без проверки значений. Запускаю с `--format github` и локальным `GITHUB_STEP_SUMMARY`. Все 15 выживают, все 10 [команд warning](data/competitors/annotations.txt) относятся к строке 1, ещё пять предупреждений пропущены. В сводке 15 подробностей. Это наблюдение формата команд из CLI, без публикации в GitHub. В тех же 10 местах можно указать четыре разные строки.

Для повторения взять три отдельных чистых worktree базы с установленными зависимостями и `pnpm build`. Применять по одному diff на каждое дерево. Вторая фикстура меняет собственный тест, поэтому перед ней выполнить локальный коммит исключительно в экспериментальной ветке.

```sh
# Первое дерево
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/feat-typecheck-scope.diff | git apply
bash review/check/run.sh

# Второе дерево
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/feat-empty-since.diff | git apply
git add review/scope
git commit -m "test: freeze price fixture for changed tests" -- review/scope
bash review/scope/run.sh

# Третье дерево
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/feat-annotations.diff | git apply
bash review/annotations/run.sh
grep -c '<details>' review/annotations/summary.md
```

## 3. Что стоит взять из других экосистем

Проверены исходники, release notes и журналы default branch после 4 ноября. Таблица отделяет опубликованные версии от более свежих коммитов. Эти инструменты на проектах JS не запускались.

| Проект | Наблюдение | Что перенести или отвергнуть |
| --- | --- | --- |
| PIT | [1.31.0](https://github.com/hcoles/pitest/releases/tag/1.31.0), 14 декабря. Появились [фабрика генераторов покрытия](https://github.com/hcoles/pitest/commit/302d838a66d769d1c2e50363c0788b01e782fd53) и [фильтр защитных копий](https://github.com/hcoles/pitest/commit/fb47578249b42a6c6dc1983f7b45aa4a50f3235e). | Для JS нужны проверки на изменение общего состояния. Безусловно отбрасывать копии массива опасно, наблюдаемое изменение исходного объекта может быть именно ошибкой. |
| cargo-mutants | В проверенном [v27.1.0](https://github.com/sourcefrog/cargo-mutants/releases/tag/v27.1.0) есть [`--iterate`](https://github.com/sourcefrog/cargo-mutants/blob/v27.1.0/book/src/iterate.md#L11-L29) с прямым советом завершать полным прогоном. [Описание `--in-diff`](https://github.com/sourcefrog/cargo-mutants/blob/v27.1.0/book/src/in-diff.md#L18-L22) отдельно называет правку тестов. Нового релиза после ноября при проверке не обнаружено. | Точечная перепроверка удобна в цикле агента. В финале сравнивать весь изначальный объём. Показывать нулевой результат отбора отдельно от успешной проверки. |
| mutmut | В [снимке 14 декабря](https://github.com/boxed/mutmut/blob/551a736487ee0b6ae724b6c4ce589154e0904d61/README.rst#L260-L274) `record_all_killers` записывает все упавшие покрывающие тесты. В тот же день исправлены [пропуски убивающих тестов](https://github.com/boxed/mutmut/commit/ce1e6218a94d60d3a4a767d37325be8ccf7172f4). | Проверять цену полного списка только на выбранных мутантах. По первому упавшему тесту нельзя судить, что он единственный нужный. |
| Cosmic Ray | В ноябре добавили [валидацию схемы сессии](https://github.com/sixty-north/cosmic-ray/commit/6c490ce16443d0c6c11edd6e6d36c34b153c8607), позже — [передачу опций операторов по HTTP](https://github.com/sixty-north/cosmic-ray/commit/900a21b11109f88480f04ed1f64a56d519711ba0) и [контроль дерева Windows-процессов](https://github.com/sixty-north/cosmic-ray/commit/be11371def3d7c9509ebead581cf04ee5dd044e6). | В тесте контракта важен хотя бы один нестандартный параметр плагина. Два стандартных прогона никогда не обнаружат потерю настройки при передаче. |
| Infection | [0.35.16](https://github.com/infection/infection/releases/tag/0.35.16) сохраняет скобки операндов. [Изменение 17 декабря](https://github.com/infection/infection/commit/ff1152ad55e474f5d63c13ea2865efcf278fa973) разделяет время работы проверок и прошедшее время с ожиданием. | При оптимизации считать отдельно время от постановки в очередь до ответа и сумму длительностей попыток. Даже истинное сокращение второй метрики может не ускорить CI. |
| Mull | [Повтор выживших после пересборки](https://github.com/mull-project/mull/commit/506c814d1aeb32ca10d0a9c526af4b4eba457f15) появился в ноябре. [0.39.2](https://github.com/mull-project/mull/releases/tag/0.39.2) исправил [ложные Not Covered внутри switch](https://github.com/mull-project/mull/commit/08417d588ddb0256b2e966f879f2b9acce924659). | Тестировать вложенные участки с мёртвыми соседями. Результат о достижимости целого блока не гарантирует достижимость каждой ветви. |
| go-mutesting | В [v2.3.1](https://github.com/avito-tech/go-mutesting/releases/tag/v2.3.1) расширен пропуск аргументов `make`. [Пример фильтра](https://github.com/avito-tech/go-mutesting/blob/v2.3.1/README.md#L188-L209) иллюстрирует мотив «обычно не проверяют». Свежего релиза после ноября не найдено. | Слабость тестов сама по себе не доказывает эквивалентность. Например, в JS у `Array(n)` свойство `length` наблюдаемо. Такие случаи маркировать как гипотезу о шуме и периодически перепроверять. |

## 4. Исследования и границы переноса

**Отбор и ревью.** В этом заходе доступны полные тексты [Petrović и др., Google, §VII](https://arxiv.org/html/2102.11378v2#S7) и [Foster и др., Meta, §§3–4](https://arxiv.org/html/2501.12862v1#S3). У Google продуктивность по отзывам разработчиков выросла с 15% до 89% за шесть лет. Это общий эффект отбора по изменённым покрытым строкам, ограничения числа мутантов, эвристик и накопленных отзывов. Нельзя приписать его одному правилу «один на строку». Для Mootant безопаснее проверить разнообразие уже вычисленных предупреждений в рамках существующих 10 мест. Генерация и score от этого не зависят.

**Принятие теста и достижение цели.** У Meta из 9 095 собравшихся и прошедших тесты мутаций осталось 4 660 кандидатов после отбора, построен 571 тест. В [таблице 4](https://arxiv.org/html/2501.12862v1#S4.SS2) разработчики приняли **140 из 191** просмотренного теста. К исходной цели приватности отнесли **63 из 175** оценённых по этому критерию. Цифры 73% и 36% имеют разные знаменатели. Для агента Mootant тоже нужны три отдельных числа — сколько исходных выживших действительно убито, сколько добавленных тестов оставил бы мейнтейнер и сколько из них проверяет обещанное публичное поведение.

**Subsumption.** Для данного набора тестов обозначим через `K(a)` множество тестов, убивающих a. Если `K(a)` непусто и входит в `K(b)`, каждый найденный способ убить a убивает и b. Это наблюдение относится к данному набору. В частности, два выживших с пустыми множествами нельзя на этом основании объединять. См. [Mutant Subsumption Graphs](https://doi.org/10.1109/ICSTW.2014.20), [Optimizing Mutation Testing by Discovering Dynamic Mutant Subsumption Relations](https://doi.org/10.1109/ICST46399.2020.00029). В Mootant для убитого мутанта записан один `killedBy`, а `coveredBy` для него равен null (`types/report/run-report.d.ts:48`, `cli/report/build-run-report.ts:97`). Этого недостаточно для восстановления матрицы. Практический выход — измерять, сколько ранее выживших убивает один принятый новый тест. Не удалять остальных до его запуска.

**Предсказание.** [WITNESS, §5.6](https://arxiv.org/html/2511.11999v1#S5.SS6) оценивает предсказание на уровне «мутант × тест» и приоритизацию на Java. [PRIMG](https://arxiv.org/abs/2505.05584v1) сочетает ранжирование выживших по данным о поглощении с генерацией и доработкой тестов для Solidity. Для последнего использована аннотация. В JS сначала сравнить порядок уже известных тестовых файлов и исторический порядок успеха на отложенных коммитах, разделив проекты для обучения и контроля. Считать время до первого настоящего падения и неожиданные смены статуса. Без выигрыша оставлять детерминированный порядок. Прогноз модели не должен попадать в поле вердикта.

### Работы 2026 года

Это препринты. Их результаты описывают свои экспериментальные выборки. Они дают проверяемые идеи для стенда Mootant.

- [Otterson, июль, §§3.10 и 4.7](https://arxiv.org/html/2607.23002v1#Sx1.SSx5.SSSx7). В четырёх Python-проектах при пяти повторениях с общей исходной версией тестов дополнительный цикл агента в среднем убил 78,3% оставшихся мутантов, интервал 59,2–93,5%. В [§4.4](https://arxiv.org/html/2607.23002v1#Sx1.SSx5.SSSx4) автор разбирает ложный эффект из-за обрезанных ответов. Практика для оценки skill — одинаковые исходные тесты и id в обеих группах, пропущенные ответы и прерванные запуски в отдельной графе.
- [Beyond Coverage and Kill Scores, июнь](https://arxiv.org/html/2606.10417v1#S5). На десяти Java-библиотеках авторы оценили минимум в 17,5% долю извлечённых ожидаемых поведений без теста. Для нового теста записывать источник ожидания. Проверка логики самого мутанта может повысить score, даже когда подписанный продуктовый контракт остаётся непроверенным.
- [Gorzynski и Donaldson, 8 декабря, §§III и VI](https://arxiv.org/html/2612.14035v1#S3). В WebGPU сначала оценивают достижимость, затем для выбранных пробелов ищут различающий вход и минимизируют его. Ожидаемый ответ берут из стандарта. Подход применим к парсерам и форматированию. Сначала найти короткий пример, затем сверить его со спецификацией. При выборке самых дешёвых мутантов сохранять пометку о неполном запуске.
- [Pinto, 14 декабря, таблица 2](https://arxiv.org/html/2612.22284v1#S4). Среди восьми проектов с агентами у одного Python-проекта 30,1% тестов отнесены к слабым проверкам. Автор классифицирует тест по сильнейшему утверждению. Это не доля плохих AI-тестов вообще. Проверка наличия значения иногда ровно то, что нужно. Важен конкретный контрпример, который подтверждает независимое ожидание.
- [Large Language Models for Multi-Lingual Equivalent Mutant Detection, июль, v3](https://arxiv.org/abs/2607.00511v3), по аннотации, сравнивает методы на 3 302 парах Java и 1 088 парах C. Данных JS в этой выборке нет. До проверки на JS/TS даже уверенную оценку эквивалентности от модели можно учитывать лишь при ручном разборе.

## 5. Что добавить

Стоимость — оценка одного PR или ограниченного прототипа. M занимает до дня, L — несколько дней, XL — больше недели. Must обозначает условие доверия к результату в CI и при работе с агентом. Это предложения, у них нет статуса багов. Сначала закрыть подтверждённые ошибки из [раздела 2](02-bugs.md).

| Порядок | Фича | Важность | Цена | Зачем |
| ---: | --- | --- | --- | --- |
| 1 | [FEAT-01. Границы проверки типов](prompts/FEAT-01.md) | must | M | Две одинаковые строки Survived при разных условиях проверки в §2 |
| 2 | [FEAT-05. Политика пустого отбора](prompts/FEAT-05.md) | must | M | PR только с тестами проходит порог, хотя полный запуск показывает регрессию |
| 3 | [FEAT-02. Разные строки в GitHub](prompts/FEAT-02.md) | should | M | На контрольном примере три доступные строки не попали в аннотации |
| 4 | [FEAT-03. Сравнение полных отчётов](prompts/FEAT-03.md) | should | L | Перепроверка id в skill делается вручную. Потерю цели легко спутать с успехом |
| 5 | [FEAT-04. Выборочный аудит пропусков](prompts/FEAT-04.md) | should, прототип | L | Есть физические контрпримеры к эвристикам даже при всех показанных Killed |
| 6 | Полный список тестов, убивающих указанный id | nice | L | Для разбора избыточности. Взвесить цену отключения раннего выхода и отдельно проверить статус при ошибках |
| 7 | Чтение патча от CI без локальной истории | nice | L | Для неглубокого клона. Нужны точное соответствие ревизии, пути и позиции. Пока безопаснее получить базовый коммит |

### Пять эскизов

**1. Видимость проверки TS.** Сохранить `run.typecheck` и `--no-typecheck`. В `mootant run src --all --json --verbose` добавить к изначальному TS-выжившему, включая переведённый в CompileError, поле `"typecheck":{"state":"skipped","reason":"outside-project"}`. Возможны также `checked` и `inconclusive`. В сводке — знаменатель и три числа. Решение принимается внутри текущей попытки. Для файла вне программы или с исходными ошибками причины разные (`core/typecheck/check-survivor-types.ts:206`). Неоднозначные случаи разбора (`core/typecheck/check-survivor-types.ts:315`, `core/typecheck/check-survivor-types.ts:358`) не засчитывать в checked. Новые поля допустимы в v5 (`types/report/run-report.d.ts:307`). Проверка на трёх конфигурациях §2 должна дать 1/1/0, 1/1/0 и 2/0/0 при прежних вердиктах и score. Риск — агент всё ещё может принять локальную проверку замены за сборку проекта. Явно описать границу.

**2. Пустой diff.** `mootant run src --since HEAD --threshold 100 --on-empty fail`. В конфиге `run.onEmpty`, CLI главнее. `pass` оставляет прежнее поведение. `fail` при нуле отобранных мутантов выдаёт `empty-selection`, код 1 и `passed: false`. `run-all` проверяет все исходные явно заданные пути из CLI или `run.paths` ровно один раз, сообщает об этом в JSON вместе с исходным ref и base. Если и там пусто, код 1. Файлы уже перечислены перед фильтрацией (`core/run-mutants.ts:328`, `core/run-mutants.ts:350`). Не расширять область при ошибке Git, неверном id, диагностике ошибки, для UI и при одном выбранном Ignored. Риск — неожиданная стоимость проверки документации. Поэтому выбор явный. При `run-all` в §2 обязателен тот же результат, что и при обычном `run src`. Потери части строк при непустом diff остаются отдельной проблемой, см. [BUG-928](prompts/BUG-928.md).

**3. Десять мест в PR.** Оставить `run --format github` без нового конфига. Если предупреждений больше десяти, сначала выбрать одну замену на каждую новую пару «файл, начальная строка» в существующем порядке, дозаполнить из пропущенных повторов до предела. Сохранить исходный порядок отображения отобранных команд и нынешний приоритет ошибок. Координаты вычислять после преобразования `focus` в позиции Git (`cli/report/format-github-annotations.ts:176`). В §2 ожидаются семь предупреждений на первой строке, по одному на остальных, notice о пяти и прежняя сводка. Меняется состав первых десяти. Для потребителя, которому нужны все id, подходит `--json --all`. Не вычислять тела остальных аннотаций, это проверено тестом `test/cli/report/format-github-annotations.test.ts:240`.

**4. Переходы между отчётами.** `mootant compare before.json after.json --json` без загрузки конфигурации проекта. Входы — полные `run --json --all --verbose`. В выходе `comparisonVersion: 1`, `comparable`, причины несопоставимости, id только до или только после, неоднозначные совпадения, переходы статусов. Совпадение id при одинаковых текстах в одном scope зависит от порядкового номера (`core/identity/create-mutant-id.ts:51`), а `listed: all` не исключает сужения `--mutant` (`cli/report/build-run-report.ts:180`, `core/run-mutants.ts:350`). Отсутствующий id, повтор с иным контекстом или смена области не подтверждает убийства. При совпавших входах §2 ожидается один переход Killed → Survived, при сравнении с отфильтрованным результатом — `comparable: false`. Это локальная проверка представленных отчётов. Для доказательства равенства окружения и исходников полей недостаточно. Сохранить текущий компактный путь skill (`skills/mootant/SKILL.md:95`).

**5. Проверка эвристик.** [Физическое сравнение](data/instrument/skips.json) на специально подобранных фикстурах даёт 11 Killed и ни одного показанного выжившего. Удаление `renew(key)` в `lookup.js` переживает исходные тесты, падает при проверке факта обновления и пропущено даже в strict. Удаление второго слова в `keys.ts` пропускается только в recommended. Подробно в [разборе пропусков](bugs/instrument.md). Прототип `mootant audit src --rule solitary --seed 20261219 --limit 20 --json` сначала оформить как внутреннюю команду, без настроек рабочего прогона. Формат `auditVersion: 1` с причиной, всеми разрешимыми `ownerIds` и результатами отдельной проверки. Выбирать только допустимые эвристические случаи с известным способом установки. В публичном `skipped` нет `kind` (`types/report/list-report-skipped.d.ts:8`), текстовая подстановка по одному отчёту ненадёжна. Исключить ignored, timeout, invalid и неконтролируемые правила плагинов. Обязательные условия выхода в CLI — согласие с обычным запуском минимум на 20 из 20 корректно применённых замен и хотя бы один новый полезный пропуск за пределами strict на реальном проекте. Иначе оставить проверку мейнтейнеру.

**Что не включать в ближайший план.** Собственный SaaS потребует политики хранения исходников и дополнительной инфраструктуры. Для локального сравнения отчёты уже дают историю двух точек. Автоматическое объединение выживших по предсказанию эквивалентности не имеет проверки на JS/TS в рассмотренных работах. Предпочтение — ручной оценке и маленьким экспериментам с физической проверкой.

## 6. Размер установки поверх Vitest

Независимо перепроверены [три установки](experiments/install-size/measure.log) из [раздела 7](07-compat-and-release.md). Используется опубликованный `mootant@0.5.0`, [core](https://registry.npmjs.org/@stryker-mutator/core/10.2.0) и [vitest-runner](https://registry.npmjs.org/@stryker-mutator/vitest-runner/10.2.0) StrykerJS 10.2.0 без дополнительного TS checker. Во всех трёх проектах одна версия Vitest 5.1.2. На Linux x64 с Node.js 24.22.3, npm 11.19.1 выполнен `npm ci --ignore-scripts` по отдельным lockfile. Это измерение размера. Время установки не сравниваю.

| Установка | Пути пакетов | На диске, МиБ | По длинам файлов, МиБ | Добавка на диске |
| --- | ---: | ---: | ---: | ---: |
| [Vitest](experiments/install-size/vitest/package.json) | 35 | 44,26 | 42,41 | — |
| [С Mootant](experiments/install-size/mootant/package.json) | 40 | 55,41 | 50,20 | 5 пакетов, 11,15 МиБ |
| [Со StrykerJS](experiments/install-size/stryker/package.json) | 223 | 108,42 | 78,39 | 188 пакетов, 64,16 МиБ |

Сравнил ключи `packages` и версии в трёх `node_modules/.package-lock.json`. Все 35 исходных путей с теми же версиями остались на месте в обоих случаях. У Mootant новые пути соответствуют самому инструменту, `@eslint-community/regexpp`, `lilconfig`, `oxc-parser` и бинарной сборке этого парсера под glibc. Получается **в 5,75 раза меньше дополнительного места**. Для другой ОС и пакетного менеджера коэффициент может измениться.

В [ноябре](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/data/install-size.md#L48-L60) было +5 и +168 путей. Число добавленных путей выросло только в установке со Stryker. Сменились npm, платформенные ветви разрешения, Vitest и метод подсчёта блоков. Поэтому нельзя отнести все 20 дополнительных путей на счёт релиза 10.2.0.

## 7. В чём Mootant уже сильнее

- **Объяснение, чего не запускали.** В `list --skipped --json --verbose` у кандидата есть причина, правило, признак гипотезы, иногда конкретная замена, на которую возложена проверка (`types/report/list-report-skipped.d.ts:8`). У StrykerJS [фильтр mutator](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/instrumenter/src/transformers/babel-transformer.ts#L117-L153) может снять вариант ещё до отчёта. В первом примере после установки стоит показать одну пару «пропуск → оставленная проверка» и контрпример, который уже требует strict. Это делает обещание малого шума проверяемым.
- **Более короткий путь от результата до теста.** Показывать фрагмент кода, `testFiles` и точную команду `recheck` из вывода (`cli/report/build-run-report.ts:83`), затем один независимый пример поведения и повтор исходной области. Важно показать и стоп-сигнал — статус пропал либо стал CompileError. За компактным путём skill сохраняется подробный отчёт для разбирательств. Сравнение реальной работы агента в [разделе 6](06-ux-and-agents.md).
- **Меньше зависимостей для проверенной конфигурации и свой Node Test.** В инструкции для Vitest привести измеренную добавку из §6 с оговоркой об ОС. Рядом дать самостоятельный сценарий для node:test (`package.json:38`, `adapters/node-test/index.ts:25`). Для автора доменного правила рядом с примером нового мутатора показать его тест через публичный вход (`core/testing/index.ts:10`).

Сильное утверждение для позиционирования — инструмент умеет объяснить пропуск и указать место для теста. Тезис «генерирует меньше, поэтому сигнал лучше» требует разбора реальных выживших.

## 8. Какие мутации действительно пережили тесты

[Инструкция, версии и повтор](data/competitors/empirical/README.md) · [Сводка трёх прогонов](data/competitors/empirical/summary.json) · [Выборка](data/competitors/empirical/sample.csv) · [Ручные решения по id с фрагментами кода](data/competitors/empirical/review.csv)

### 8.1. Постановка

Два проекта добавлены к [стенду](bench/README.md) для проверки новых адаптеров. Они малы, зато можно физически применить каждую выжившую мутацию. В обоих случаях версия Mootant из базового коммита, StrykerJS 10.2.0 с `coverageAnalysis: perTest`, конкурентность 3. Обоим инструментам передан один и тот же файл. У StrykerJS дополнительный checker не устанавливался, у Mootant оставлена штатная фильтрация по типам. Сравнение штатных режимов не уравнивает разные правила исключения из score. Новые проекты не дают сопоставимой точки времени в ноябре.

| Проект | Файл | Условия | Подготовка |
| --- | --- | --- | --- |
| [vercel/ms](https://github.com/vercel/ms/tree/4ff48cec099f0514c3e9bbca18706c9c21122bfb) | [src/index.ts](https://github.com/vercel/ms/blob/4ff48cec099f0514c3e9bbca18706c9c21122bfb/src/index.ts) | Jest 30.0.5, ts-jest 29.4.0, TypeScript 5.8.3. Убран сбор покрытия самого Jest, оставлено окружение node. 167 тестов | [Сценарий](bench/harness/projects/ms/project.sh), [настройки Stryker](bench/harness/projects/ms/stryker.json), [lockfile](experiments/bench/ms/package-lock.json) |
| [alexei/sprintf.js](https://github.com/alexei/sprintf.js/tree/3a0d8c26d291b5bd9f1974877ecc50739921d6f5) | [src/sprintf.js](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js) | Mocha 12.0.3 вместо исторических dev-зависимостей. Оба штатных тестовых файла, 28 тестов | [Сценарий](bench/harness/projects/sprintf/project.sh), [настройки Stryker](bench/harness/projects/sprintf/stryker.json), [lockfile](experiments/bench/sprintf/package-lock.json) |

| Проект и инструмент | Выдано | Killed | Survived | NoCoverage | Timeout | RuntimeError |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| ms, Mootant | 144 | 131 | 12 | 1 | 0 | 0 |
| ms, StrykerJS | 227 | 194 | 31 | 2 | 0 | 0 |
| sprintf.js, Mootant | 296 | 214 | 63 | 19 | 0 | 0 |
| sprintf.js, StrykerJS | 290 | 171 | 53 | 25 | 1 | 40 |

У Mootant нет ни Error, ни CompileError в этих двух запусках recommended. На ms есть предупреждение о том, что проверка ts-jest отключена (`adapters/jest/start-jest-session.ts:269`). Оно не отменяет последующую проверку выживших самим Mootant (`core/run-mutants.ts:473`). У Mootant во всех трёх холодных повторах на каждом из двух проектов для каждого id совпали статус и `killedIn`. У StrykerJS при тех же статусах на ms [список файлов убивших тестов](data/bench/stryker-check.json) изменился у 80 и 89 мутантов относительно первого запуска. На sprintf.js Mootant даёт **больше** мутантов, чем StrykerJS. Преимущество за счёт меньшего числа мутаций не универсально.

**Знаменатель.** Для вопроса о доле отсеянных выживших беру только статус `Survived` в первом холодном запуске. `NoCoverage` учитывается отдельно. В [разделе 4](04-performance.md) временем на потенциально полезную мутацию называется стоимость одной записи для разбора, куда могут входить оба статуса. Здесь «полезная» означает конкретный обоснованный тест. Состояния и сами замены у StrykerJS совпали во всех трёх повторах для всех 517 записей. На sprintf.js 40 `RuntimeError` и один `Timeout`. Для примера, в тестах вызов `sprintf` есть уже при регистрации набора ([test_validation.js, строки 44–48](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/test/test_validation.js#L44-L48)), и в пяти результатах мутаций указан `TypeError: sprintf is not a function`. Такие записи нельзя автоматически относить к убитым или выжившим.

### 8.2. Что означает «отсеял»

Сравниваю с `recommended`. Сначала нахожу одинаковые замены, затем отдельно проверяю, можно ли написать один и тот же содержательный тест к **разным** заменам. Иначе смена оператора преувеличивает и потерю сигнала, и преимущество по числу «своих» пробелов.

Для каждого выжившего Stryker беру исходник из его отчёта и применяю изменение в позиции UTF-16. Сопоставляю со всеми предложенными и явно пропущенными кандидатами из `mootant list --skipped --verbose --json`. Как в ноябре, сравниваются путь, охватывающая инструкция верхнего уровня и её дерево после правки. Oxc 0.163.0 разбирает JS/TS, нормализация убирает координаты, группирующие скобки, пустые инструкции, комментарии и различия кавычек. Шаблон без выражений считается строкой. Приблизительные преобразования из ноября отключены. Например, `{ f() } → {}` и `f() → ;` внутри этого блока дают одно дерево. Хеши деревьев не доказывают эквивалентность всех наблюдаемых эффектов. Когда одна и та же правка и предложена, и пропущена другой ветвью, считаю её предложенной.

| Выжившие Stryker | В списке Mootant, a | Только в явных пропусках, b | Другая замена, c | Всего |
| --- | ---: | ---: | ---: | ---: |
| ms | 12 | 16 (51,6%) | 3 | 31 |
| sprintf.js | 21 | 14 (26,4%) | 18 | 53 |
| Оба | 33 | **30 (35,7%)** | 21 | 84 |

Таким образом, у 51 из 84 предложений Stryker нет точной пары среди выданных recommended, но только 30 соответствуют **явному пропуску**. Это всё множество b, его разобрал вручную целиком. В c могут попасть, например, другие варианты регулярных выражений. Ещё один масштаб для сравнения — из всех 517 предложений Stryker, включая убитые и ошибки, 191 совпало с выданными заменами и 127 только с пропущенными.

[Независимая проверка без разбора AST](data/competitors/empirical/edits.json) повторяет расчёт по файлу, диапазону и тексту замены. Дословно совпадают 32 выданных и 6 пропущенных. Ещё 21 пропущенный совпадает после поправки на кавычки пустой строки. Сопоставление деревьев добавляет одну пару с разными пробелами в выражении `k+1` (sprintf.js №88) и три пропуска, где удаление единственной инструкции равносильно очистке блока (№216, 247, 260).

### 8.3. Типы меняют вывод о ценности пропуска

Самое частое правило среди b — 17 `case-label`. В `recommended` строковые метки switch не мутируются (`core/mutators/string-literal.ts:191`). В `strict` параметр `caseTests` включён (`core/presets/strict.ts:28`). В отдельной копии обоих проектов нашёл по диапазону и тексту все 17 замен в строгом пресете и запустил по полным id. [Сценарий](experiments/competitor-strict.diff) и [результат](data/competitors/empirical/strict.json).

- **ms.** Все 14 вернулись как `CompileError TS2678`. Повтор на тех же id с `--no-typecheck` дал 14 Survived, как и обычный Jest. Для [полного перечня допустимых единиц](https://github.com/vercel/ms/blob/4ff48cec099f0514c3e9bbca18706c9c21122bfb/README.md#L46-L65) есть [типизация поля и исчерпывающий switch](https://github.com/vercel/ms/blob/4ff48cec099f0514c3e9bbca18706c9c21122bfb/src/index.ts#L95-L144). Метка `case ''` не принадлежит `Unit`. Отсечь эти конкретные подмены разумно. Но приём любых из 14 строк, включая `yr` и `yrs`, обещан пользователю. Для проверки поведения стоит взять эти входы из README и написать одну параметризованную проверку конвертации. У разработчика, доверяющего типовому контракту, нет причины добиваться убийства всех 14 искусственных замен.
- **sprintf.js.** Все три вернулись как `Survived`. Десятичные спецификаторы d и i проверяются на входе `2`, который и без преобразования даёт `"2"` ([тесты](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/test/test.js#L12-L19), [документация](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/README.md#L62-L76)). Проверка дробного числа действительно различает варианты. Для v важна проверка результата вызова `valueOf` с точностью для полученной строки. Сопоставление с другими предупреждениями ниже.

Есть важная оговорка к перепроверке через компилятор. В тестовом окружении ms обычный `tsc --noEmit` ещё **до применения замен** нашёл [TS2344](data/competitors/empirical/ms-tsc-libs.log) в поставляемых декларациях Babel. Это мешает трактовать код выхода полного tsc как признак ошибки в мутации. Повтор с `--skipLibCheck` на исходном варианте чист. Все 14 физических замен дали [по две диагностики](data/competitors/empirical/ms-tsc-mutants.log) — TS2678 на самой метке и TS1360 на проверке исчерпывающего разбора. Ни один из 14 добавленных путей с ошибками не использовался при прогоне Jest.

### 8.4. Физическая проверка всех выживших

В [сценарии физической проверки](experiments/competitor-witness.diff) делаю для каждого варианта отдельную копию исходников и тестов, применяю одну замену в источнике, затем запускаю обычные Jest и Mocha. Никакого инструмента мутационного тестирования в этом запуске нет. В каждой группе есть неизменённый контроль. Для экономии времени копии одного проекта собраны в один процесс его раннера с разными путями модулей. Это проверяет реальные файлы, но не гарантирует изоляции глобального состояния между копиями. Для двух важных расхождений есть [повтор отдельными процессами](data/verification/sprintf.log).

| Проект и источник мутаций | Контроль | Обычные тесты прошли | Упал хотя бы один тест |
| --- | ---: | ---: | ---: |
| ms, Mootant | 167/167 | 12 из 12 | 0 |
| ms, StrykerJS | 167/167 | 31 из 31 | 0 |
| sprintf.js, Mootant | 28/28 | 63 из 63 | 0 |
| sprintf.js, StrykerJS | 28/28 | 43 из 53 | **10** |

[Все 75 проверок Mootant](data/competitors/empirical/mootant-ordinary.json) подтвердили исходные Survived. Это контроль одного статуса. Он не проверяет корректность всех Killed, NoCoverage и ошибок. В физических заменах Mootant способ установки зависит от kind (`types/report/list-report-mutant.d.ts:52`). В №0 Stryker для sprintf.js выражение с анонимной функцией в начале инструкции заключено в скобки, чтобы после снятия `!` оно оставалось выражением. Это же уточнение применено при сопоставлении деревьев.

В [результатах с именами тестов](data/competitors/empirical/stryker-ordinary.json) у sprintf.js расходятся №216, 217, 237, 238, 240, 241, 242, 244, 245, 246. Всего 19 упавших тестов. Например, [удаление сохранения текста](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L151-L153) в №216 превращает `Polly wants a cracker` в `Pollywantscracker`. №241 не продвигается при [чтении составного имени](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L161-L177), что даёт SyntaxError даже на допустимом формате. При отдельной ручной подстановке оба убиты, у каждого по три падения из 28. Таким образом, **повторяемость статусов три раза не гарантирует правильность**.

Проверил, связано ли это с повторным использованием окружения. В [исходнике sprintf.js](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L142-L149) есть кэш разобранного формата на уровне модуля. В [адаптере Mocha StrykerJS](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/packages/mocha-runner/src/mocha-test-runner.ts#L164-L176) файлы загружаются однократно на экземпляр. На том же проекте сузил область до [строк 145–186](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L145-L186). В двух отдельных копиях менял только [maxTestRunnerReuse](https://github.com/stryker-mutator/stryker-js/blob/v10.2.0/docs/configuration.md#L412-L418), 0 и 1. Точное соответствие устанавливал по исходнику, диапазону, правилу и тексту замены. [Сценарий](experiments/competitor-reuse.diff), [все 55 результатов](data/competitors/empirical/reuse.json).

При 0 все 55 совпадают с полной областью. При 1 у девяти из десяти физически убитых статус поменялся на Killed. №216 остался Survived. Ещё три изменения идут в другую сторону — №231, 233 и 259. [Обычные тесты](data/competitors/empirical/reuse-ordinary.json) после каждой из этих трёх замен проходят 28/28. Следовательно, здесь есть ошибки и в сторону Killed.

**Контроль механизма.** В отдельной копии при исходном reuse=0 убрал только [запись в кэш в конце парсера](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L206). Сама правка за пределами сравниваемых 55 мутаций. Прошли все 28 тестов. [Сценарий](experiments/competitor-no-cache.diff) и [результат](data/competitors/empirical/no-cache.json) — все 10 ложных Survived перешли в Killed, а три разобранных ложных Killed — в Survived. Ещё №209 стал NoCoverage, что ожидаемо для [чтения уже разобранной записи](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L145-L147). Состояние между запусками объясняет наблюдаемую группу расхождений существенно лучше, чем одна лишь разница наборов тестов. Перезапуск раннера после каждого мутанта убрал не все ошибки. Для этой библиотеки важно отдельно проверять изоляцию кэша, который пользовательский код хранит на уровне модуля.

### 8.5. Прав ли фильтр в этих 30 случаях

[Ручная разметка](data/competitors/empirical/review.json) — экспертная оценка одного рецензента. Единица учёта — запись Stryker. Два разных способа убрать один вызов могут соответствовать одному пробелу. Приоритет отдаю воспроизводимому поведению из публичных примеров. Несовпадение сообщения без обещания его формулировки не является достаточной причиной писать новый тест.

| Решение | Сколько | Конкретные случаи |
| --- | ---: | --- |
| Отсев оправдан типами | 14 | Метки ms из §8.3. Тесты на входные единицы всё ещё имеют смысл |
| Обычные тесты уже убивают | 4 | sprintf.js №216, 217, 238, 241. Здесь оценка по сырым статусам Stryker ввела бы в заблуждение |
| Эквивалентность в заявленной области | 1 | ms №217. [Number.isFinite](https://tc39.es/ecma262/2026/multipage/numbers-and-dates.html#sec-number.isfinite) и так отвергает нечисловые типы без приведения. Предполагаю неизменённый встроенный метод |
| Шум | 2 | ms №223 и sprintf.js №110. Меняется текст ошибки, отказ уже проверен ([ms](https://github.com/vercel/ms/blob/4ff48cec099f0514c3e9bbca18706c9c21122bfb/src/format.test.ts#L217-L260), [sprintf.js](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/test/test_validation.js#L45-L50)) |
| Нужна позиция автора библиотеки | 3 | sprintf.js №105, 107 на NaN и №260 на смеси именованных и позиционных аргументов. [Смешанный формат исключён](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/README.md#L91-L109), конкретный отказ не обещан |
| Есть содержательный тест | 6 | sprintf.js №122, 124, 154 — преобразование и точность, №247 и 248 — одно удаление части пути, №277 — доступность формата в обычном браузерном скрипте |

**Итого.** Для 21 из 30 нет оснований восстанавливать именно эту замену. Для трёх решение зависит от контракта. Шесть дают полезные проверки, но это ещё не шесть потерянных пробелов. Если предварительно исключить 10 ложных Survived по обычным тестам, видим **26 из 74 (35,1%)** явных пропусков среди настоящих выживших этих же двух наборов. В этом знаменателе сохранены варианты, которые не устраивают TypeScript. При оценке по исполнению и после проверки типов отвечаем на разные вопросы.

Минимальный содержательный пример для вложенного имени — `sprintf('%(x.y)s', { x: { y: 'ok' } }) === 'ok'`. Публичный [пример вложенности](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/README.md#L100-L107) даёт независимое ожидание, а [существующий тест](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/test/test_validation.js#L61-L63) довольствуется отсутствием исключения. В обратную сторону, найденное Mootant заполнение `field_match` начальным `[undefined]` вместо `[]` в [парсере](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L160-L162) не оправдывает нового теста. Первое чтение уже видит результат `exec`. Уникальный id сам по себе пользы не подтверждает.

### 8.6. Что видит только один инструмент

В первой таблице учитываю совпадение **самой замены**. Обе стороны должны назвать её Survived. Числа приведены до исправления по физическим тестам.

| Проект | Выжили у обоих | Только StrykerJS | Только Mootant |
| --- | ---: | ---: | ---: |
| [ms, Mootant](data/competitors/empirical/ms-mootant.csv) / [Stryker](data/competitors/empirical/ms-stryker.csv) | 12 | 19 | 0 |
| [sprintf.js, Mootant](data/competitors/empirical/sprintf-mootant.csv) / [Stryker](data/competitors/empirical/sprintf-stryker.csv) | 19 | 34 | 44 |
| Всего | **31** | **53** | **44** |

[Три расхождения на одинаковых заменах](data/competitors/empirical/verdict-disagreements.csv) объясняют разницу с таблицей §8.2. В sprintf.js №244 и 245 у Stryker выжили, у Mootant убиты как `b73z9j6199gn` и `fvek0nd33dpc`. №231 у Stryker убит, у Mootant выжил как `d9wmw1agm4jn`. Все три обычных запуска подтверждают Mootant. В итоге из 53 специфичных для Stryker результатов 10 опровергнуты штатными тестами, а 43 подтверждены. Из 44 специфичных для Mootant 43 вообще не имеют пар у Stryker и ещё один — №231. См. [все выжившие Stryker по группам](data/competitors/empirical/stryker-useful.csv) и [43 выжившие замены Mootant без пары у Stryker](data/competitors/empirical/mootant-only-useful.csv).

**Теперь сравниваю по входам.** Взял 21 пример для ms и 31 для sprintf.js, включая одну модель браузерного окна без CommonJS в `node:vm`. Вызвал каждый из них на исходной версии и физических заменах. В таблице только пережившие обычные тесты. Один пример с запрещённой смесью форматов исключил из счёта, оставив в данных. У остальных 51 проверяю различимость — есть ли хотя бы один выживший этого инструмента, который даёт другой ответ на этом входе. В [результатах Mootant](data/competitors/empirical/mootant-examples.json) и [StrykerJS](data/competitors/empirical/stryker-examples.json) записаны отклонения. [Таблица по каждому входу](data/competitors/empirical/inputs.json) показывает ожидаемое значение и все различимые id обоих инструментов. Примеры намеренно подобраны по выжившим, поэтому это сравнение конкретных тестов. Оно не оценивает общую вероятность найти полезную ошибку.

| Проект | Входов | Различают обоих | Только StrykerJS | Только Mootant | Ни одного |
| --- | ---: | ---: | ---: | ---: | ---: |
| ms | 21 | 10 | 8 | 0 | 3 |
| sprintf.js | 30 | 12 | 3 | 5 | 10 |

- **Только StrykerJS.** В ms №42 меняет [квантификатор дробной части](https://github.com/vercel/ms/blob/4ff48cec099f0514c3e9bbca18706c9c21122bfb/src/index.ts#L77-L83). `ms('1.25h')` даёт NaN вместо 4 500 000. Ещё семь различающих входов относятся к `yrs`, `months`, `hrs`, `minutes`, `mins`, `seconds` и `secs`. В этой выборке они выявляют лишь отклонённые TypeScript метки. У sprintf.js №20 обнаруживает потерю второй цифры в `%10$s`, №31 — в `%.10s`, №38 — потерю цифрового суффикса в `%(x1)s` ([разбор](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L17-L19), [формат](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/README.md#L53-L76)).
- **Только Mootant.** У sprintf.js проверка `sprintf('%b', 10) === '1010'` ловит `5ke50x50zzss` с ответом 1011, а `sprintf('%o', 10) === '12'` — `ybdg6xzh7qe9` с ответом 13. Меняется [основание разбора входного целого](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L69-L95). Проверка `%.2e` на 1234 ловит `cqap8wjwr4br`, изменяя число значащих цифр в ответе с `1.23e+3` на `1.234e+3`. Ещё два входа — два именованных поля подряд (`24nmyy9eabbh`) и имя с заглавной буквы (`df80dq05pghb`). Это удобнее для демонстрации плагина и правил чисел, чем сводный score.
- **Один тест ловит разные замены.** Для каждой из шести содержательных записей b нашлась другая замена Mootant, которую обнаруживает тот же тест. Проверки дробных d и i убивают одно удаление `f09v1spcv2ns`. Точность для v ловит в том числе `skj79by7dhas`. Вложенное поле различает №247, 248 и `a8br0snte0yx`. В модели браузера №277 и `1x0estge57qq` оба падают без exports. Проверка окна имитирует только способ загрузки, полноценный браузер не запускался.

Из шести дополнительно рассмотренных вручную выживших только Mootant четыре допускают проверку поведения и два выглядят эквивалентными в публичной области. Например, у `g8c39t2hpp4c` меняется [вызов vsprintf](https://github.com/alexei/sprintf.js/blob/3a0d8c26d291b5bd9f1974877ecc50739921d6f5/src/sprintf.js#L29-L31). Для массива ветвь всегда исходная. Если аргумент пропущен, добавление одного undefined вместо отсутствующего элемента не меняет чтение значения форматтером. Из этой маленькой выборки нельзя выводить точность всего пресета.

**Вывод для продукта.** Оставить рекомендованный набор компактным и показывать примеры на уровне поведения. На этих двух проектах массовый возврат всех case-label добавил бы 14 ошибок типов и три сигнала, которые уже получены другими правилами. Для проверки цены пропуска в [FEAT-04](prompts/FEAT-04.md) учитывать различающий вход и сравнивать его с выданными выжившими. Для контроля изоляции раннера особенно полезна пара тестов, где первый вызов сохраняет разбор, а второй возвращает его из памяти.
