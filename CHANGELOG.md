# Changelog

## [1.2.1] - 2027-01-02

### Fixed
- HTML to Markdown knew 58 named entities, so `canci&oacute;n` or `&alpha;` stayed as they were; now all 252 of HTML 4. References such as `&#146;`, common in pages from older Word versions, became invisible control characters instead of `’`.
- HTML to Markdown took time with the square of the length for numbered lists, neighbouring lists, long table heads and spaces in code blocks: 40,000 numbered items took 26 seconds and now take 0.1.
- HTML to Markdown followed `markitdown` only in part. An address with a space or a bracket, such as `/My File (1).html`, gave a broken link; its path is now escaped. This also closes a way around the filter for script links, `javascript&colon;...`. Pictures in headings and table cells lost their address, pictures that load late (`data-src`) came out empty, and check boxes and videos were lost.
- `md` read every page as UTF-8, so one in EUC-KR, Shift JIS, Windows-1252 or UTF-16 came out garbled. It now follows the encoding that the page names.
- Key bindings: two bindings of one key to the same command with different arguments, such as `type` or `sendSequence`, were not reported. The arguments are now compared and shown.
- The `.zshrc` block: the deferred `conda` ended in "command not found" unless conda was on the PATH already, which only the replaced `conda init` lines do for Miniconda, Anaconda and Miniforge. It now looks in their folders. The deferred `nvm` now also finds the one from Homebrew.
- A share link opened in a tab that already showed the workbench changed the address and nothing else. The view now follows it.

## [1.2.0] - 2026-12-24

### Added
- The command line tool now does the work: `vram`, `startup` (times and profiles your Zsh), `keys` and `md`. Before, it printed the branch name and a link.
- The workbench reads your `zprof` output and your `keybindings.json`. The `.zshrc` block now contains the deferred loading for the items you choose.
- Copy button for the `yt-dlp` command.

### Fixed
- Ollama: the settings were put in front of `ollama run`, where they have no effect; they belong to `ollama serve`. The setting that shrinks the cache, `OLLAMA_KV_CACHE_TYPE=q8_0`, was missing. Tags such as `gemma3:27b-q5_k_m` do not exist; the real ones are used now.
- Ollama: weights were guessed per parameter (Qwen 14B Q8_0: 15.9 instead of 14.6 GiB) and mixed GB with GiB. They are now the published sizes. `deepseek-r1:8b` was described as the old Llama build. The cache of Gemma 3 was several times too large. The speed was a made-up factor and is now an upper limit from the memory bandwidth.
- Security: an address such as `--exec=...` in the `yt-dlp` builder became an option that runs a program. `en.*` was not quoted, so Zsh refused the command. AV1 downloads fell back to low quality when there was no AV1.
- HTML to Markdown lost links, images, tables, numbered and nested lists, code blocks, `h3` to `h6` and entities, took `<pre>` for `<p>` and `<link>` for `<li>`, and could hang on broken pages. New converter, checked against markdownify.
- Key bindings: `Cmd+Shift+P` and `Shift+Cmd+P` were two keys, removed bindings counted, and bindings for different contexts were called conflicts.
- The `.zshrc` prompt used a colour that Zsh does not have and showed `$(git_prompt_info)` as text; the powerline theme had lost its separator.
- The grid ruler claimed 8 and 4 columns for narrow widths. Bootstrap and Tailwind have 12 at every width and different breakpoints.
- Copy, Share and PNG export reported success even when they failed; Ctrl+R and Cmd+1 triggered the app's own shortcuts; every view exported the Ollama picture.

## [1.1.0] - 2026-12-22

### Fixed
- Share links (`#state=`) could inject shell text into the copyable Ollama command: the context length and quantization were read from the URL unchecked, so a crafted link such as `ctx: "1; curl … | sh #"` produced a command that ran it on paste. Share state is now filtered by `sanitizeShareState` to known modes, models, quantizations and hardware, and the context length is clamped to 4,096 to 131,072 tokens. Exported SVG and Markdown no longer carry raw link text.
- The yt-dlp builder wrapped the URL in double quotes, so `$(...)`, backticks or a `"` in a pasted URL ran on the shell. The URL is now POSIX single-quoted.
- `npm audit`: 6 advisories (3 critical, 3 moderate, all in the Vite/Vitest dev toolchain) down to 0.

### Changed
- Vite 5 to 8, `@vitejs/plugin-react` 4 to 6, Vitest 2 to 5. Production JS 188.65 kB to 182.71 kB (gzip 58.21 to 57.72 kB), CSS 18.23 kB to 16.71 kB, build 623 ms to 297 ms on the same machine.
- Pages workflow builds on Node 24.
- 4 new regression tests (7 in total).

## [1.0.0]

- Initial release.
