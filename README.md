<p align="center">
    <img src="docs/assets/logo.png" alt="CodeFlow logo" width="240">
</p>

<h1 align="center">CodeFlow</h1>

A VS Code extension that draws a folder's code as an interactive graph. Boxes are folders and files and arrows are the links between them (imports, events, messages, web requests).

## Running

1. `npm install`
2. Press **F5** (**Run** > **Start Debugging**) or **Ctrl+F5** (**Run** > **Run Without Debugging**). A second VS Code window will open with the extension loaded.
3. In that window, open a folder, then run **Codeflow: Open Graph** from the Command Palette.

After changing code, reload that window with **Developer: Reload Window** or **Ctrl+R**.

## Commands

```sh
npm run compile     # type-check, lint, and bundle
npm run watch       # rebuild on save
npm run test:unit   # unit tests
```

## Project website

The site lives in `docs/` and is built with Jekyll and the [minima](https://github.com/jekyll/minima) theme.

```sh
gem install jekyll minima webrick
cd docs
jekyll serve --livereload
```

Then, open http://localhost:4000/.

Pages and styles reload on save, but restarting the server is necessary after editing `_config.yml`.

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
