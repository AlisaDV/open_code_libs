# open-code-visual

CLI и библиотека для быстрого обзора проекта:

- визуализация связей между файлами, классами и скриптами
- визуализация изменений по файлам
- HTML-отчет с Mermaid
- JSON-вывод для автоматического анализа
- получение изменений напрямую из `git`

Подходит как переносимый dev-tool: можно держать в отдельном репозитории, публиковать в npm и вызывать через `npx`.

## Установка

Локально в проект:

```bash
npm install -D open-code-visual
```

Или запуск без установки:

```bash
npx open-code-visual --root . --out visual-report.html
```

Пока пакет не опубликован в npm, можно ставить из GitHub:

```bash
npm install -D github:AlisaDV/open_code_libs
```

## Быстрый старт

Построить HTML-отчет:

```bash
npx open-code-visual --root . --out visual-report.html
```

Построить JSON-отчет:

```bash
npx open-code-visual --root . --json
```

Взять изменения напрямую из текущего git-дерева:

```bash
npx open-code-visual --root . --git-diff --out visual-report.html
```

Взять diff относительно ветки или коммита:

```bash
npx open-code-visual --root . --git-diff main --json
```

Ограничить анализ частью проекта:

```bash
npx open-code-visual --root . --focus src/api,src/core --out visual-report.html
```

Подать изменения из JSON-файла:

```bash
npx open-code-visual --root . --changes demo-changes.json --out visual-report.html
```

## Формат `changes` JSON

```json
[
  { "path": "src/index.js", "type": "modified", "summary": "Updated graph generation" },
  { "path": "src/cli.js", "type": "added", "summary": "New CLI entrypoint" },
  { "path": "legacy/old.js", "type": "deleted", "summary": "Removed legacy script" }
]
```

## CLI options

```text
--root <path>         Project root to analyze
--out <path>          Output file path
--title <text>        Report title
--maxFiles <number>   Maximum files to scan
--changes <file>      JSON file with changes
--git-diff [ref]      Use current git changes or diff against ref
--focus <terms>       Comma-separated path filters
--json                Print or write JSON report instead of HTML
--format <type>       html or json
--help                Show help
```

## Использование как библиотеки

```js
import {
  buildReport,
  getGitChanges,
} from "open-code-visual";

const changes = getGitChanges({ rootDir: ".", ref: "main" });

const report = buildReport({
  rootDir: ".",
  focus: ["src/api", "src/core"],
  changes,
});

console.log(report.diagrams.dependencies);
console.log(report.html);
```

## Что именно строится

- `analyzeProject()` рекурсивно сканирует `js/ts/jsx/tsx/mjs/cjs`
- выделяет `import` и `require`
- выделяет классы и связи `extends`
- пытается резолвить локальные импорты в реальные файлы проекта
- строит Mermaid flowchart для файлов, классов и изменений
- умеет собрать изменения из `git diff`

## Публикация

1. Создать релизный тег или поднять версию в `package.json`
2. Войти в npm: `npm login`
3. Опубликовать пакет: `npm publish`

После публикации инструмент можно запускать так:

```bash
npx open-code-visual --git-diff --out visual-report.html
```

## Ограничения

- разбор основан на регулярных выражениях, а не на AST
- это инструмент для быстрой карты проекта, а не для полного статического анализа
