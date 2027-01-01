import { htmlToMarkdown } from "./htmlToMarkdown.ts";

export type Quantization = "Q4_K_M" | "Q5_K_M" | "Q8_0" | "FP16";

export interface OllamaModelSpec {
  id: string;
  name: string;
  paramsB: number;
  layers: number;
  kvHeads: number;
  headDim: number;
  /** Published builds with the size of their weights in bytes, from the Ollama registry on 2026-12-24. */
  builds: Partial<Record<Quantization, { tag: string; bytes: number }>>;
  /** Vision part that is loaded next to the weights. */
  projectorBytes?: number;
  /** Layers that only look back over a window need no cache for the full context. */
  slidingWindow?: { layers: number; tokens: number };
}

export interface HardwareSpec {
  id: string;
  name: string;
  /** What the GPU may use, in GiB. On a Mac this is less than the memory: about two thirds up to 36 GB, three quarters above. */
  vramGb: number;
  bandwidthGbS: number;
  kind: "GPU" | "Unified Memory";
  ramGb?: number;
}

export const OLLAMA_MODELS: OllamaModelSpec[] = [
  {
    id: "qwen2.5-coder:14b", name: "Qwen 2.5 Coder 14B", paramsB: 14.8, layers: 48, kvHeads: 8, headDim: 128,
    builds: {
      Q4_K_M: { tag: "qwen2.5-coder:14b", bytes: 8988110784 },
      Q5_K_M: { tag: "qwen2.5-coder:14b-instruct-q5_K_M", bytes: 10508873664 },
      Q8_0: { tag: "qwen2.5-coder:14b-instruct-q8_0", bytes: 15701598144 },
      FP16: { tag: "qwen2.5-coder:14b-instruct-fp16", bytes: 29547716544 },
    },
  },
  {
    id: "gemma3:27b", name: "Gemma 3 27B", paramsB: 27.0, layers: 62, kvHeads: 16, headDim: 128,
    builds: {
      Q4_K_M: { tag: "gemma3:27b", bytes: 16555661472 },
      Q8_0: { tag: "gemma3:27b-it-q8_0", bytes: 28716862912 },
      FP16: { tag: "gemma3:27b-it-fp16", bytes: 54036537696 },
    },
    projectorBytes: 857739168,
    // Every sixth layer sees the whole context; the others 1,024 tokens, stored with one batch of 512.
    slidingWindow: { layers: 52, tokens: 1536 },
  },
  {
    id: "qwen2.5-coder:32b", name: "Qwen 2.5 Coder 32B", paramsB: 32.8, layers: 64, kvHeads: 8, headDim: 128,
    builds: {
      Q4_K_M: { tag: "qwen2.5-coder:32b", bytes: 19851336384 },
      Q5_K_M: { tag: "qwen2.5-coder:32b-instruct-q5_K_M", bytes: 23262157504 },
      Q8_0: { tag: "qwen2.5-coder:32b-instruct-q8_0", bytes: 34820885184 },
      FP16: { tag: "qwen2.5-coder:32b-instruct-fp16", bytes: 65535969984 },
    },
  },
  {
    id: "llama3.3:70b", name: "Llama 3.3 70B", paramsB: 70.6, layers: 80, kvHeads: 8, headDim: 128,
    builds: {
      Q4_K_M: { tag: "llama3.3:70b", bytes: 42520398528 },
      Q5_K_M: { tag: "llama3.3:70b-instruct-q5_K_M", bytes: 49949821632 },
      Q8_0: { tag: "llama3.3:70b-instruct-q8_0", bytes: 74975054528 },
      FP16: { tag: "llama3.3:70b-instruct-fp16", bytes: 141117917888 },
    },
  },
  {
    id: "deepseek-r1:8b", name: "DeepSeek-R1 0528 Qwen3 8B", paramsB: 8.2, layers: 36, kvHeads: 8, headDim: 128,
    builds: {
      Q4_K_M: { tag: "deepseek-r1:8b", bytes: 5225373760 },
      Q8_0: { tag: "deepseek-r1:8b-0528-qwen3-q8_0", bytes: 8851075136 },
      FP16: { tag: "deepseek-r1:8b-0528-qwen3-fp16", bytes: 16388042816 },
    },
  },
];

export const HARDWARE_TARGETS: HardwareSpec[] = [
  { id: "rtx3060-12", name: "NVIDIA RTX 3060 (12 GB)", vramGb: 12, bandwidthGbS: 360, kind: "GPU" },
  { id: "rtx4090-24", name: "NVIDIA RTX 4090 (24 GB)", vramGb: 24, bandwidthGbS: 1008, kind: "GPU" },
  { id: "m4-pro-24", name: "Apple M4 Pro (24 GB Unified)", vramGb: 16, bandwidthGbS: 273, kind: "Unified Memory", ramGb: 24 },
  { id: "m4-max-64", name: "Apple M4 Max (64 GB Unified)", vramGb: 48, bandwidthGbS: 546, kind: "Unified Memory", ramGb: 64 },
  { id: "m2-ultra-192", name: "Apple M2 Ultra (192 GB Unified)", vramGb: 144, bandwidthGbS: 800, kind: "Unified Memory", ramGb: 192 },
];

export const QUANTIZATIONS = ["Q4_K_M", "Q5_K_M", "Q8_0", "FP16"] as const satisfies Quantization[];
export const CONTEXT_MIN = 4096;
export const CONTEXT_MAX = 131072;
export const DEFAULT_CONTEXT = 16384;

/** Coerces any value to an integer context length inside the planner's range. */
export function clampContext(value: unknown): number {
  const n = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(n)) return DEFAULT_CONTEXT;
  return Math.min(CONTEXT_MAX, Math.max(CONTEXT_MIN, Math.round(n)));
}

export const MODES = ["ollama", "startup", "media"] as const;
export type ModeId = (typeof MODES)[number];

export interface ShareState {
  mode?: ModeId;
  modelId?: string;
  quant?: Quantization;
  ctx?: number;
  hwId?: string;
  q8Cache?: boolean;
}

/**
 * Share links carry state in the URL hash, so anyone can craft one. Only values the planner knows are
 * kept; everything else is dropped, so nothing from the link reaches a copyable command or an export.
 */
export function sanitizeShareState(raw: unknown): ShareState {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: ShareState = {};
  if (MODES.includes(r.mode as ModeId)) out.mode = r.mode as ModeId;
  if (OLLAMA_MODELS.some((m) => m.id === r.modelId)) out.modelId = r.modelId as string;
  if (QUANTIZATIONS.includes(r.quant as Quantization)) out.quant = r.quant as Quantization;
  if (typeof r.ctx === "number" && Number.isFinite(r.ctx)) out.ctx = clampContext(r.ctx);
  if (HARDWARE_TARGETS.some((h) => h.id === r.hwId)) out.hwId = r.hwId as string;
  if (typeof r.q8Cache === "boolean") out.q8Cache = r.q8Cache;
  return out;
}

/** POSIX single-quote escaping: the result is always one literal shell word. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export interface VramEstimate {
  /** The build that was used: Q4_K_M when the wanted one is not published. */
  quant: Quantization;
  weightsGb: number;
  kvCacheGb: number;
  overheadGb: number;
  totalGb: number;
  headroomGb: number;
  fit: "FULL_GPU" | "PARTIAL_OFFLOAD" | "OOM";
  /** Upper limit: every token reads all weights once, at the memory's full bandwidth. */
  maxTokPerSec: number;
  serveCommand: string;
  command: string;
}

const GIB = 1024 ** 3;
/** For models that do not fit on a graphics card: a desktop with this much memory at the speed of two DDR5 channels. */
export const ASSUMED_RAM_GB = 64;
export const ASSUMED_RAM_GBS = 80;
/** Bytes per cached value: q8_0 stores 32 values in 34 bytes. */
const CACHE_BYTES = { f16: 2, q8_0: 34 / 32 };

const round = (n: number, digits = 2) => Number(n.toFixed(digits));

/** All sizes in GiB. */
export function calculateOllamaVram(
  modelId: string,
  quantInput: Quantization,
  contextInput: number,
  hardwareId: string,
  q8Cache = true
): VramEstimate {
  const contextTokens = clampContext(contextInput);
  const model = OLLAMA_MODELS.find((m) => m.id === modelId) ?? OLLAMA_MODELS[0];
  const hw = HARDWARE_TARGETS.find((h) => h.id === hardwareId) ?? HARDWARE_TARGETS[1];
  const quant: Quantization = Object.hasOwn(model.builds, quantInput) ? quantInput : "Q4_K_M";
  const build = model.builds[quant]!;

  const windowed = model.slidingWindow ?? { layers: 0, tokens: 0 };
  const cachedTokens = (model.layers - windowed.layers) * contextTokens + windowed.layers * Math.min(contextTokens, windowed.tokens);
  const weights = (build.bytes + (model.projectorBytes ?? 0)) / GIB;
  const cache = (2 * model.kvHeads * model.headDim * cachedTokens * CACHE_BYTES[q8Cache ? "q8_0" : "f16"]) / GIB;
  // Compute buffers: a rule of thumb, not a published figure.
  const overhead = 0.65 + model.paramsB * 0.015;
  const total = weights + cache + overhead;

  const memory = hw.ramGb ?? hw.vramGb + ASSUMED_RAM_GB;
  const fit: VramEstimate["fit"] = total <= hw.vramGb ? "FULL_GPU" : total <= memory ? "PARTIAL_OFFLOAD" : "OOM";
  // On a Mac both parts share one memory; on a PC the part outside the card is read at the speed of the main memory.
  const outside = hw.kind === "GPU" ? Math.max(0, 1 - hw.vramGb / total) : 0;
  const secondsPerToken = (build.bytes / 1e9) * ((1 - outside) / hw.bandwidthGbS + outside / ASSUMED_RAM_GBS);

  return {
    quant,
    weightsGb: round(weights),
    kvCacheGb: round(cache),
    overheadGb: round(overhead),
    totalGb: round(total),
    headroomGb: round(hw.vramGb - total),
    fit,
    maxTokPerSec: fit === "OOM" ? 0 : round(1 / secondsPerToken, 1),
    // These settings are read by the server; "ollama run" only talks to it.
    serveCommand: `OLLAMA_CONTEXT_LENGTH=${contextTokens} ${q8Cache ? "OLLAMA_FLASH_ATTENTION=1 OLLAMA_KV_CACHE_TYPE=q8_0 " : ""}ollama serve`,
    command: `ollama run ${build.tag}`,
  };
}

export interface StartupSpan {
  id: string;
  host: "ohmyzsh" | "vscode";
  name: string;
  ms: number;
  lazyMs: number;
  lazyEnabled: boolean;
  tip: string;
}

export const DEFAULT_STARTUP_SPANS: StartupSpan[] = [
  { id: "nvm", host: "ohmyzsh", name: "nvm.sh (eager init)", ms: 460, lazyMs: 14, lazyEnabled: false, tip: "Wrap nvm/node/npm in lazy loader function or switch to fnm" },
  { id: "conda", host: "ohmyzsh", name: "conda initialize hook", ms: 340, lazyMs: 18, lazyEnabled: false, tip: "Set auto_activate_base: false and lazy-load conda" },
  { id: "compinit", host: "ohmyzsh", name: "compinit full rescan", ms: 190, lazyMs: 22, lazyEnabled: false, tip: "Check ~/.zcompdump only once a day; use `compinit -C` otherwise" },
  { id: "git-prompt", host: "ohmyzsh", name: "gitstatus / async prompt", ms: 95, lazyMs: 18, lazyEnabled: true, tip: "Use Powerlevel10k instant prompt or Starship async worker" },
  { id: "ts-server", host: "vscode", name: "vscode.typescript-language-features", ms: 380, lazyMs: 85, lazyEnabled: false, tip: "Disable the built-in extension in workspaces without TypeScript" },
  { id: "ext-gitlens", host: "vscode", name: "eamodio.gitlens", ms: 265, lazyMs: 60, lazyEnabled: false, tip: "Disable eager blame annotations on large monorepos" },
  { id: "ext-copilot", host: "vscode", name: "github.copilot-chat", ms: 210, lazyMs: 70, lazyEnabled: true, tip: "Disable it in workspaces where it is not used" },
];

export interface ZprofRow {
  name: string;
  calls: number;
  /** Time in the function itself, without the functions it calls. */
  selfMs: number;
  selfPct: number;
}

/** Reads the table that zsh's `zprof` prints. */
export function parseZprof(text: string): ZprofRow[] {
  const rows: ZprofRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s{0,8}\d+\)\s+(\d+)\s+[\d.]+\s+[\d.]+\s+[\d.]+%\s+([\d.]+)\s+[\d.]+\s+([\d.]+)%\s+(\S.*)$/.exec(line);
    if (m) rows.push({ calls: Number(m[1]), selfMs: Number(m[2]), selfPct: Number(m[3]), name: m[4].trim() });
    // The table is followed by one section for each function.
    else if (rows.length > 0 && /^-{20,}/.test(line)) break;
  }
  return rows.sort((a, b) => b.selfMs - a.selfMs);
}

export const PROMPT_THEMES = ["minimal", "powerline", "devops"] as const;
export type PromptTheme = (typeof PROMPT_THEMES)[number];

/** A block for ~/.zshrc: a prompt, and deferred loading for the chosen shell items. */
export function buildZshrc(theme: PromptTheme, lazy: ReadonlySet<string>): string {
  const parts = ["# Generated by cli-workbench. Replaces the lines in ~/.zshrc that load the same tools."];
  if (lazy.has("nvm")) {
    parts.push(`export NVM_DIR="\${NVM_DIR:-$HOME/.nvm}"
_load_nvm() {
  unset -f nvm node npm npx
  local dir
  # Homebrew keeps nvm.sh in its own folder and only the Node versions in NVM_DIR.
  for dir in "$NVM_DIR" "\${HOMEBREW_PREFIX:-/opt/homebrew}/opt/nvm" /usr/local/opt/nvm; do
    if [[ -s "$dir/nvm.sh" ]]; then source "$dir/nvm.sh"; break; fi
  done
}
nvm() { _load_nvm; nvm "$@"; }
node() { _load_nvm; node "$@"; }
npm() { _load_nvm; npm "$@"; }
npx() { _load_nvm; npx "$@"; }`);
  }
  if (lazy.has("conda")) {
    parts.push(`conda() {
  unset -f conda
  local exe="\${CONDA_EXE:-conda}" base name
  # The block of "conda init" put conda on the PATH. Without it, look where the installers put it.
  if ! command -v "$exe" >/dev/null; then
    for base in "$HOME" /opt; do
      for name in miniconda3 anaconda3 miniforge3 mambaforge; do
        [[ -x "$base/$name/bin/conda" ]] && exe="$base/$name/bin/conda" && break 2
      done
    done
  fi
  eval "$("$exe" shell.zsh hook)"
  conda "$@"
}`);
  }
  if (lazy.has("compinit")) {
    parts.push(`autoload -Uz compinit
() {
  setopt local_options extended_glob
  # Rebuild the completion cache when it is missing or older than a day.
  local fresh=(\${ZDOTDIR:-$HOME}/.zcompdump(#qN.mh-24))
  if (( $#fresh )); then compinit -C; else compinit; touch \${ZDOTDIR:-$HOME}/.zcompdump; fi
}`);
  }
  if (theme === "minimal") parts.push("PROMPT='%F{cyan}%1~%f %F{green}❯%f '");
  if (theme === "powerline") parts.push("# Needs a Powerline or Nerd Font.\nPROMPT='%K{blue}%F{white} %~ %k%F{blue}\ue0b0%f '");
  if (theme === "devops") {
    parts.push(`autoload -Uz vcs_info add-zsh-hook
add-zsh-hook precmd vcs_info
zstyle ':vcs_info:git:*' formats '(%b) '
setopt prompt_subst
PROMPT='%F{magenta}[%n@%m]%f %F{cyan}%2~%f \${vcs_info_msg_0_}%F{green}λ%f '`);
  }
  return `${parts.join("\n\n")}\n`;
}

export interface KeybindingEntry {
  shortcut: string;
  source: string;
  command: string;
  when: string;
  /** What the command is called with, as JSON: "type" with "a" and "type" with "b" do two things. */
  args?: string;
}

export const SAMPLE_KEYBINDINGS: KeybindingEntry[] = [
  { shortcut: "Cmd+K", source: "VS Code Core", command: "workbench.action.terminal.clear", when: "terminalFocus" },
  { shortcut: "Cmd+K", source: "AI Inline Chat", command: "inlineChat.start", when: "editorTextFocus" },
  { shortcut: "Cmd+K", source: "Custom User", command: "workbench.action.quickOpen", when: "global" },
  { shortcut: "Ctrl+R", source: "Oh-My-Zsh", command: "history-incremental-search-backward", when: "zsh" },
  { shortcut: "Ctrl+R", source: "Atuin / fzf", command: "fzf-history-widget", when: "zsh" },
  { shortcut: "Cmd+Shift+P", source: "VS Code Core", command: "workbench.action.showCommands", when: "global" },
];

const MODIFIERS: Record<string, string> = { ctrl: "ctrl", control: "ctrl", shift: "shift", alt: "alt", option: "alt", cmd: "cmd", meta: "cmd", win: "cmd", super: "cmd" };

/** "Shift+Meta+P" and "cmd+shift+p" are one key. Chords keep their order. */
function normalizeShortcut(shortcut: string): string[] {
  return shortcut.trim().toLowerCase().split(/\s+/).filter(Boolean).map((press) => {
    const parts = press.split(/\+(?!$)/);
    const key = parts.pop() ?? "";
    return [...new Set(parts.map((p) => MODIFIERS[p] ?? p))].sort().concat(key).join("+");
  });
}

export interface KeybindingCollision {
  shortcut: string;
  items: KeybindingEntry[];
  /** certain: two bindings have the same condition, or one has none. context: it depends on the conditions. */
  kind: "certain" | "context";
  /** The key alone and a chord that begins with it. */
  chord: boolean;
}

const action = (e: KeybindingEntry) => `${e.command} ${e.args ?? ""}`;
const always = (e: KeybindingEntry) => e.when.trim() === "" || e.when.trim() === "global";
const overlap = (a: KeybindingEntry, b: KeybindingEntry) => always(a) || always(b) || a.when.trim() === b.when.trim();

export function detectKeybindingCollisions(entries: KeybindingEntry[]): KeybindingCollision[] {
  const byKey = new Map<string, KeybindingEntry[]>();
  for (const e of entries) {
    const key = normalizeShortcut(e.shortcut).join(" ");
    if (key === "") continue;
    const list = byKey.get(key);
    if (list) list.push(e);
    else byKey.set(key, [e]);
  }
  const collisions: KeybindingCollision[] = [];
  for (const [key, own] of byKey) {
    const items = own.filter((e, i) => own.findIndex((o) => action(o) === action(e) && o.when === e.when) === i);
    if (new Set(items.map(action)).size > 1) {
      const certain = items.some((a, i) => items.some((b, j) => j > i && action(a) !== action(b) && overlap(a, b)));
      collisions.push({ shortcut: items[0].shortcut, items, kind: certain ? "certain" : "context", chord: false });
    }
    const first = key.split(" ")[0];
    const single = first === key ? undefined : byKey.get(first);
    if (single) collisions.push({ shortcut: own[0].shortcut, items: [...single, ...own], kind: single.some((a) => own.some((b) => overlap(a, b))) ? "certain" : "context", chord: true });
  }
  return collisions.sort((a, b) => Number(b.kind === "certain") - Number(a.kind === "certain"));
}

/** Reads VS Code's keybindings.json, which may have comments and trailing commas. */
export function parseKeybindings(text: string, source = "keybindings.json"): KeybindingEntry[] {
  const json = text
    .replace(/^\uFEFF/, "")
    .replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*(?:[^*]|\*(?!\/))*\*\//g, (token) => (token[0] === '"' ? token : " "))
    .replace(/"(?:\\.|[^"\\])*"|,(?=\s*[\]}])/g, (token) => (token === "," ? "" : token));
  const list: unknown = JSON.parse(json);
  if (!Array.isArray(list)) throw new SyntaxError("keybindings.json holds a list");
  return list.flatMap((e: unknown) => {
    const { key, command, when, args } = (e ?? {}) as Record<string, unknown>;
    // "-command" takes a default binding away.
    if (typeof key !== "string" || typeof command !== "string" || command.startsWith("-") || command === "") return [];
    return [{ shortcut: key, source, command, when: typeof when === "string" ? when : "", ...(args === undefined ? {} : { args: JSON.stringify(args) }) }];
  });
}

/** Token counts are estimates at 4 characters per token. */
export function convertHtmlToMarkdown(html: string): { markdown: string; htmlTokens: number; mdTokens: number; savedPct: number } {
  const markdown = htmlToMarkdown(html);
  const htmlTokens = Math.ceil(html.length / 4);
  const mdTokens = Math.ceil(markdown.length / 4);
  const savedPct = html.length ? Math.max(0, Math.round((1 - markdown.length / html.length) * 100)) : 0;
  return { markdown, htmlTokens, mdTokens, savedPct };
}

export const BOOTSTRAP_BREAKPOINTS = [["xxl", 1400, 1320], ["xl", 1200, 1140], ["lg", 992, 960], ["md", 768, 720], ["sm", 576, 540]] as const;
export const TAILWIND_BREAKPOINTS = [["2xl", 1536], ["xl", 1280], ["lg", 1024], ["md", 768], ["sm", 640]] as const;

/** Both grids have 12 columns at every width; what changes is the prefix in force and Bootstrap's container. */
export function breakpointsAt(widthPx: number): { bootstrap: string; containerPx: number; tailwind: string } {
  const b = BOOTSTRAP_BREAKPOINTS.find(([, min]) => widthPx >= min);
  return { bootstrap: b?.[0] ?? "xs", containerPx: b?.[2] ?? widthPx, tailwind: TAILWIND_BREAKPOINTS.find(([, min]) => widthPx >= min)?.[0] ?? "base" };
}

export interface YtDlpOptions {
  url: string;
  mode: "best-mp4" | "audio-mp3" | "4k-av1";
  subtitles: boolean;
  sponsorBlock: boolean;
  embedMeta: boolean;
}

export function buildYtDlpCommand(opts: YtDlpOptions): string {
  const flags: string[] = ["yt-dlp"];
  if (opts.mode === "audio-mp3") {
    flags.push("-x", "--audio-format mp3", "--audio-quality 0");
  } else if (opts.mode === "4k-av1") {
    flags.push("-f 'bv*[vcodec^=av01][height<=2160]+ba/bv*[height<=2160]+ba/b'");
  } else {
    flags.push("-f 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b'", "--merge-output-format mp4");
  }
  // Quoted: zsh would take en.* for a file name. Audio files hold no subtitles.
  if (opts.subtitles && opts.mode !== "audio-mp3") flags.push("--write-subs", "--write-auto-subs", "--sub-langs 'en.*'", "--embed-subs");
  if (opts.sponsorBlock) flags.push("--sponsorblock-remove sponsor,selfpromo");
  if (opts.embedMeta) flags.push("--embed-metadata", "--embed-thumbnail");
  flags.push("-o '%(uploader)s/%(title)s [%(id)s].%(ext)s'");
  // Without "--" an address such as "--exec=..." would be an option, and that one runs a program.
  flags.push("--");
  flags.push(shellQuote(opts.url.trim()));
  return flags.join(" \\\n  ");
}
