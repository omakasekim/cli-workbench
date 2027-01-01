# cli-workbench

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-10B981?style=for-the-badge)](https://omakasekim.github.io/cli-workbench/)
[![CLI Companion](https://img.shields.io/badge/Plugin-Node%20CLI-0EA5E9?style=for-the-badge)](#command-line)
[![License: MIT](https://img.shields.io/badge/License-MIT-8B5CF6?style=for-the-badge)](LICENSE)

> **Will the model fit, why does the shell start slowly, which keys collide, and what is on this page?** A command line tool and a browser workbench for local models, Zsh, VS Code key bindings, HTML to Markdown and `yt-dlp`.

## What it does

| Part | Workbench | Command line |
| --- | --- | --- |
| Ollama memory | Model, quantization, context and hardware: weights, cache, headroom, speed limit and the commands to run | `vram` |
| Shell start | Reads pasted `zprof` output; writes a `.zshrc` block with a prompt and deferred loading for nvm, conda and compinit | `startup` times and profiles your Zsh |
| Key bindings | Opens VS Code's `keybindings.json` and lists keys bound more than once | `keys` |
| HTML to Markdown | Converts pasted HTML with the output rules of `markitdown` and estimates the tokens saved | `md` |
| `yt-dlp`, grids | Builds a `yt-dlp` command; shows Bootstrap and Tailwind breakpoints for a width | |

The start times and key bindings that you see first are examples. Nothing you paste or open leaves the browser tab.

## Architecture

```mermaid
flowchart LR
  A[Hardware / Zsh / HTML / Media Inputs] --> B[cliWorkbenchEngine.ts]
  B --> C[Ollama Memory & Speed Limit]
  B --> D[Zsh Start & Key Bindings]
  B --> E[HTML to Markdown · yt-dlp · Grid]
  C & D & E --> F[WorkbenchShell: ⌘K · #state= · SVG/PNG/MD/JSON/.zshrc]
```

## How the numbers are made

- **Weights** are the file sizes in the Ollama registry, read on 24 December 2026. Only builds that exist can be chosen.
- **Cache** is 2 x layers x key/value heads x head size x tokens x bytes, with 2 bytes for `f16` and 34/32 for `q8_0`. Gemma 3 keeps the full context in 10 of its 62 layers only.
- **Buffers** (0.65 GiB plus 0.015 GiB per billion parameters) are a rule of thumb.
- **Speed limit** is memory bandwidth divided by the size of the weights. Real speed is lower. What does not fit on a graphics card is counted at 80 GB/s in 64 GB of main memory.
- **Macs** let the GPU use about two thirds of the memory up to 36 GB, and three quarters above.
- `OLLAMA_CONTEXT_LENGTH`, `OLLAMA_FLASH_ATTENTION` and `OLLAMA_KV_CACHE_TYPE` are read by `ollama serve`, not by `ollama run`. With the desktop app, set them in its environment and restart it.
- **Tokens** are estimated at 4 characters each.
- The Markdown equals that of markdownify 1.2.4, with the rules that `markitdown` adds for links, pictures and check boxes, for 24,000 random well-formed documents, blank lines and runs of spaces aside. Links and videos with other schemes than `http`, `https` and `file` lose their target, and so do links inside code. Strikethrough is read from `<s>` and `<del>`, not from the obsolete `<strike>`. What browsers do not show (`noscript`, `template`) and the contents of `textarea` are left out. Unclosed tags are closed as browsers do, which markdownify does not.

## Quickstart

```bash
npm install   # Node 22.12 or newer
npm run dev
```

Run tests and production build:

```bash
npm test && npm run build
```

Share links (`#state=`) only restore known models, quantizations, hardware, cache type and a context length between 4,096 and 131,072 tokens; generated `ollama` and `yt-dlp` commands quote their inputs. See [CHANGELOG.md](CHANGELOG.md).

## Command line

Needs Node 22.18 or newer, and no `npm install`. It writes no files and uses no network.

```bash
node plugin/cli.mjs vram --model qwen2.5-coder:32b --ctx 32768 --hw rtx4090-24
node plugin/cli.mjs startup
node plugin/cli.mjs keys "$HOME/Library/Application Support/Code/User/keybindings.json"
curl -s https://example.com | node plugin/cli.mjs md
```

All take `--json`. `startup` runs your own `.zshrc` six times. Exit code 1 means that the model does not fit or that keys collide for certain, 2 that the input was wrong.

## License

[MIT](LICENSE)
