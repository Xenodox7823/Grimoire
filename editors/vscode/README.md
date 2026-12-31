# Grimoire for VS Code

Syntax highlighting and editor configuration for `.grim` files.

## Install locally (symlink)

Start VS Code, then link this directory into your extensions folder and reload the window:

```powershell
New-Item -ItemType SymbolicLink -Path "$env:USERPROFILE\.vscode\extensions\grimoire-vscode" -Target "$PWD\editors\vscode"
```

Or package as a `.vsix`:

```powershell
cd editors/vscode
npx @vscode/vsce package --no-dependencies
code --install-extension grimoire-vscode-0.1.0.vsix
```

## Language Server (`src/lsp/server.ts`)

Grimoire ships an LSP server supporting diagnostics, completions (keywords, `std:*`, `Key.*`), hover docs, and single-file go-to-definition (`textDocument/definition`).

Build the compiler first (`npm run build`), then launch the LSP over stdio with:

```powershell
node dist/src/lsp/server.js --stdio
```

Optional peer dependencies: `vscode-languageserver` and `vscode-languageserver-textdocument`.
