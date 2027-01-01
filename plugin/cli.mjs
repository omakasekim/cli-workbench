#!/usr/bin/env node
// Runs the workbench's own engine in the terminal. Writes no files and uses no network.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  CONTEXT_MAX,
  CONTEXT_MIN,
  HARDWARE_TARGETS,
  OLLAMA_MODELS,
  QUANTIZATIONS,
  calculateOllamaVram,
  convertHtmlToMarkdown,
  detectKeybindingCollisions,
  parseKeybindings,
  parseZprof,
} from "../src/core/cliWorkbenchEngine.ts";

const USAGE = `cli-workbench: local models, shell start, key bindings, HTML to Markdown

  node plugin/cli.mjs vram [--model ID] [--quant Q] [--ctx N] [--hw ID] [--f16-cache] [--json]
  node plugin/cli.mjs startup [--runs N] [--json]
      Times "zsh -i -c exit" (5 runs) and profiles your .zshrc with zprof. This runs your own shell configuration.
  node plugin/cli.mjs keys KEYBINDINGS.json [--json]
      Keys that VS Code's keybindings.json binds more than once.
  node plugin/cli.mjs md [FILE.html | -] [--json]

Models:   ${OLLAMA_MODELS.map((m) => m.id).join(", ")}
Quants:   ${QUANTIZATIONS.join(", ")}
Hardware: ${HARDWARE_TARGETS.map((h) => h.id).join(", ")}
Exit codes: 0 fine, 1 the model does not fit or keys collide for certain, 2 wrong usage or unreadable input`;

class UsageError extends Error {}

/** Names from files must not be able to control the terminal. */
const plain = (text) => String(text).replace(/[\p{Cc}\p{Cf}]/gu, "?");
const readBytes = (file) => readFileSync(file === "-" ? 0 : file);
const read = (file) => readBytes(file).toString("utf8");

/** Pages are UTF-8, or begin with the mark of UTF-16, or name their encoding in a <meta> near the start. */
function readPage(file) {
  const bytes = readBytes(file);
  const mark = bytes.toString("hex", 0, 2);
  if (mark === "fffe" || mark === "feff") return new TextDecoder(mark === "fffe" ? "utf-16le" : "utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const label = /<meta\s[^>]*charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(bytes.toString("latin1", 0, 4096))?.[1];
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      return new TextDecoder().decode(bytes);
    }
  }
}

function oneOf(value, fallback, allowed, name) {
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) throw new UsageError(`--${name} must be one of ${allowed.join(", ")}`);
  return value;
}

function integer(value, fallback, min, max, name) {
  if (value === undefined) return fallback;
  if (!/^\d{1,9}$/.test(value) || Number(value) < min || Number(value) > max) throw new UsageError(`--${name} must be a whole number from ${min} to ${max}`);
  return Number(value);
}

function vram(_, values) {
  const model = OLLAMA_MODELS.find((m) => m.id === oneOf(values.model, OLLAMA_MODELS[0].id, OLLAMA_MODELS.map((m) => m.id), "model"));
  const hw = HARDWARE_TARGETS.find((h) => h.id === oneOf(values.hw, HARDWARE_TARGETS[1].id, HARDWARE_TARGETS.map((h) => h.id), "hw"));
  const quant = oneOf(values.quant, "Q4_K_M", QUANTIZATIONS, "quant");
  if (!Object.hasOwn(model.builds, quant)) throw new UsageError(`${model.id} is not published as ${quant}; there is ${Object.keys(model.builds).join(", ")}`);
  const ctx = integer(values.ctx, 16384, CONTEXT_MIN, CONTEXT_MAX, "ctx");
  const r = calculateOllamaVram(model.id, quant, ctx, hw.id, !values["f16-cache"]);
  const speed = r.fit === "OOM" ? "does not fit" : `at most ${r.maxTokPerSec} tokens/s (memory bandwidth)`;
  return {
    data: { model: model.id, ctx, hardware: hw.id, ...r },
    text: `${model.name} ${quant}, ${ctx} tokens, on ${hw.name}\n  weights ${r.weightsGb} + cache ${r.kvCacheGb} + buffers about ${r.overheadGb} = ${r.totalGb} GiB of ${hw.vramGb}\n  ${r.fit}, ${speed}\n\n${r.serveCommand}\n${r.command}`,
    code: r.fit === "OOM" ? 1 : 0,
  };
}

function zsh(args) {
  const started = process.hrtime.bigint();
  const run = spawnSync("zsh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60_000 });
  if (run.error) throw new UsageError(`zsh did not finish: ${run.error.message}`);
  return { ms: Number(process.hrtime.bigint() - started) / 1e6, out: run.stdout };
}

function startup(_, values) {
  const runs = integer(values.runs, 5, 1, 50, "runs");
  const times = Array.from({ length: runs }, () => zsh(["-i", "-c", "exit"]).ms).sort((a, b) => a - b);
  const medianMs = (times[(runs - 1) >> 1] + times[runs >> 1]) / 2;
  // -f keeps zsh from reading .zshrc before the profiler is loaded.
  const functions = parseZprof(zsh(["-f", "-i", "-c", 'zmodload zsh/zprof; [[ -r "${ZDOTDIR:-$HOME}/.zshrc" ]] && source "${ZDOTDIR:-$HOME}/.zshrc"; zprof']).out);
  return {
    data: { runs, medianMs, fastestMs: times[0], slowestMs: times.at(-1), functions },
    text: [
      `zsh starts in ${medianMs.toFixed(0)} ms (median of ${runs}; ${times[0].toFixed(0)} to ${times.at(-1).toFixed(0)} ms)`,
      functions.length ? "Functions in .zshrc by their own time:" : "No functions ran in .zshrc; the profiler sees only functions.",
      ...functions.slice(0, 12).map((f) => `  ${f.selfMs.toFixed(1).padStart(8)} ms  ${plain(f.name)} (${f.calls}x)`),
    ].join("\n"),
    code: 0,
  };
}

function keys([file], values) {
  if (!file) throw new UsageError("keys needs a keybindings.json");
  let entries;
  try {
    entries = parseKeybindings(read(file));
  } catch (err) {
    throw err.syscall ? err : new UsageError(`cannot read ${file}: ${err.message}`);
  }
  const collisions = detectKeybindingCollisions(entries);
  const certain = collisions.filter((c) => c.kind === "certain").length;
  return {
    data: { bindings: entries.length, collisions },
    text: [
      `${entries.length} bindings, ${certain} certain collisions, ${collisions.length - certain} that depend on the context`,
      ...collisions.flatMap((c) => [`${c.kind.toUpperCase()} ${plain(c.shortcut)}${c.chord ? " (a chord and its first key)" : ""}`, ...c.items.map((i) => `    ${plain(i.shortcut)}  ${plain(i.command)}${i.args ? ` ${plain(i.args)}` : ""}${i.when ? `  when ${plain(i.when)}` : ""}`)]),
    ].join("\n"),
    code: certain ? 1 : 0,
  };
}

function md([file = "-"]) {
  const data = convertHtmlToMarkdown(readPage(file));
  return { data, text: data.markdown, code: 0 };
}

const COMMANDS = { vram, startup, keys, md };

try {
  const text = { type: "string" };
  const flag = { type: "boolean" };
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { model: text, quant: text, ctx: text, hw: text, runs: text, "f16-cache": flag, json: flag, help: { ...flag, short: "h" } },
  });
  const [command, ...rest] = positionals;
  if (values.help || !command) {
    console.log(USAGE);
  } else {
    if (!Object.hasOwn(COMMANDS, command)) throw new UsageError(`unknown command "${command}"; try --help`);
    if (rest.length > (command === "keys" || command === "md" ? 1 : 0)) throw new UsageError(`unexpected argument "${rest.at(-1)}"`);
    const out = COMMANDS[command](rest, values);
    console.log(values.json ? JSON.stringify(out.data, null, 2) : out.text);
    process.exitCode = out.code;
  }
} catch (err) {
  if (!(err instanceof UsageError) && !String(err.code).startsWith("ERR_PARSE_ARGS") && !err.syscall) throw err;
  console.error(`cli-workbench: ${plain(err.message)}`);
  process.exitCode = 2;
}
