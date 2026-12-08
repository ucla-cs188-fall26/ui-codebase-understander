# CodeFlow

A VS Code extension that draws a folder's code as an interactive graph: folders and files as boxes, and the links
between them (imports, events, messages, web requests) as arrows.

## Run it

1. `npm install`
2. Press **F5** (**Run** > **Start Debugging**) or **Ctrl+F5** (**Run** > **Run Without Debugging**). A second VS Code window opens with the extension loaded.
3. In that window, open a folder, then run **Codeflow: Open Graph** from the Command Palette.

After changing code, reload that window with **Developer: Reload Window**.

## Commands

```sh
npm run compile     # type-check, lint, and bundle
npm run watch       # rebuild on save
npm run test:unit   # unit tests (fast, no VS Code window)
```

## Project website

The site lives in `docs/` and is built with Jekyll and the minima theme.

1. `gem install jekyll minima webrick`
2. `cd docs && jekyll serve --livereload`
3. Open http://127.0.0.1:4000.

Restart the server after editing `_config.yml`.

## Layout

| Folder | What's in it |
|---|---|
| `src/graph/` | reading the code: imports, events, messages, routes and requests, path aliases, `.gitignore` |
| `src/analysis/` | lookups and counts over the graph |
| `src/layout/` | where boxes and arrows go, and what's open, saved per workspace |
| `src/webview/` | the graph panel's UI |
| `src/host/` | the VS Code side: loading the graph, opening files |
| `docs/graph-ui-spec.md` | how the graph behaves |

Colors can be set under **Settings** > **Codeflow**.
