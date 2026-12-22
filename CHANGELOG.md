# Changelog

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
