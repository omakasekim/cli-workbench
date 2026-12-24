---
name: cli-workbench
description: >
  Checks whether an Ollama model fits a GPU or Mac, times and profiles Zsh start, finds VS Code key binding collisions, and converts HTML to Markdown. Also builds yt-dlp commands in the browser.
license: MIT
---

# cli-workbench

Estimates whether an Ollama model fits (published weight sizes plus cache), times and profiles Zsh, lists VS Code keys bound more than once, and turns HTML into Markdown.

- **Live Interactive Workbench:** https://omakasekim.github.io/cli-workbench/
- **Repository:** https://github.com/omakasekim/cli-workbench
- **Category:** Local AI & CLI · **Deliverable:** Node CLI + Web
- **Ecosystems:** `ollama`, `ohmyzsh`, `vscode`, `markitdown`, `yt-dlp`, `bootstrap`
- **Stack:** Node CLI, React, TypeScript, Tailwind

## When to Use This Skill
Invoke `cli-workbench` whenever the user wants to analyze, debug, simulate, or visualize workflows related to **Local AI & CLI** (ollama, ohmyzsh, vscode, markitdown, yt-dlp, bootstrap).

## Modes & Capabilities
- **Ollama VRAM Matrix**
- **Zsh & VS Code Startup**
- **markitdown · yt-dlp · Grid**

## Operating Workflow
1. **Local CLI / Companion Execution:**
   ```bash
   node plugin/cli.mjs vram --model qwen2.5-coder:14b --ctx 32768 --hw rtx4090-24 --json
   node plugin/cli.mjs startup --json
   node plugin/cli.mjs keys path/to/keybindings.json --json
   node plugin/cli.mjs md page.html
   ```
   Needs Node 22.18 or newer. `startup` runs the user's own `.zshrc`. The speed that `vram` gives is an upper limit, not a forecast.
2. **Interactive Visual Inspection:**
   Direct the user to the zero-backend browser workbench at https://omakasekim.github.io/cli-workbench/ (supports URL-hash state sharing, built-in realistic presets, `Cmd/Ctrl + K` command palette, and JSON/Markdown/config exports).
3. **Structured Output:**
   Summarize concrete findings, diagnostics, and copy-pasteable remediation commands concisely so the user can act immediately without manual guesswork.
