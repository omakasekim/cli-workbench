import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  FileText,
  Flame,
  LayoutGrid,
  Terminal,
  Video,
} from "lucide-react";
import { WorkbenchShell, decodeHashState, onHashState, type ExportBundle, type PaletteAction } from "./components/WorkbenchShell";
import {
  ASSUMED_RAM_GB,
  ASSUMED_RAM_GBS,
  DEFAULT_STARTUP_SPANS,
  HARDWARE_TARGETS,
  OLLAMA_MODELS,
  PROMPT_THEMES,
  QUANTIZATIONS,
  SAMPLE_KEYBINDINGS,
  breakpointsAt,
  buildYtDlpCommand,
  buildZshrc,
  calculateOllamaVram,
  sanitizeShareState,
  type ModeId,
  convertHtmlToMarkdown,
  detectKeybindingCollisions,
  parseKeybindings,
  parseZprof,
  type KeybindingEntry,
  type PromptTheme,
  type ZprofRow,
  type Quantization,
  type StartupSpan,
  type YtDlpOptions,
} from "./core/cliWorkbenchEngine";


const SAMPLE_HTML = `<article class="docs-wrapper" data-analytics="page-12">
  <style>.docs-wrapper { font-family: sans-serif; color: #333; }</style>
  <h1>Local Inference Quickstart</h1>
  <p>Run <strong>quantized open-weight models</strong> locally with zero cloud latency.</p>
  <h2>Recommended Flags</h2>
  <ul>
    <li>Enable <code>OLLAMA_FLASH_ATTENTION=1</code> with <code>OLLAMA_KV_CACHE_TYPE=q8_0</code> for a cache of about half the size.</li>
    <li>Pin <code>OLLAMA_CONTEXT_LENGTH=16384</code> for repository-wide diffs.</li>
  </ul>
  <script>window.__tracking = { id: "abc123", init: () => {} };</script>
</article>`;

export default function App() {
  const initial = useMemo(
    () => sanitizeShareState(decodeHashState()),
    []
  );

  const [mode, setMode] = useState<ModeId>(initial.mode ?? "ollama");
  const [modelId, setModelId] = useState<string>(initial.modelId ?? OLLAMA_MODELS[2].id);
  const [quant, setQuant] = useState<Quantization>(initial.quant ?? "Q4_K_M");
  const [ctxLen, setCtxLen] = useState<number>(initial.ctx ?? 16384);
  const [hwId, setHwId] = useState<string>(initial.hwId ?? HARDWARE_TARGETS[1].id);
  const [q8Cache, setQ8Cache] = useState(initial.q8Cache ?? true);
  const [copied, setCopied] = useState("");
  useEffect(
    () =>
      onHashState((raw) => {
        const s = sanitizeShareState(raw);
        if (s.mode !== undefined) setMode(s.mode);
        if (s.modelId !== undefined) setModelId(s.modelId);
        if (s.quant !== undefined) setQuant(s.quant);
        if (s.ctx !== undefined) setCtxLen(s.ctx);
        if (s.hwId !== undefined) setHwId(s.hwId);
        if (s.q8Cache !== undefined) setQ8Cache(s.q8Cache);
      }),
    []
  );

  // Mode 2: Startup Flamegraph & Prompt Builder
  const [spans, setSpans] = useState<StartupSpan[]>(DEFAULT_STARTUP_SPANS);
  const [promptTheme, setPromptTheme] = useState<PromptTheme>("devops");
  const [zprof, setZprof] = useState("");
  const zprofRows = useMemo<ZprofRow[]>(() => parseZprof(zprof), [zprof]);
  const [ownKeys, setOwnKeys] = useState<{ entries: KeybindingEntry[]; note: string } | null>(null);

  // Mode 3: markitdown + yt-dlp + Grid
  const [htmlInput, setHtmlInput] = useState(SAMPLE_HTML);
  const [ytOpts, setYtOpts] = useState<YtDlpOptions>({
    url: "https://www.youtube.com/watch?v=kCc8FmEb1nY",
    mode: "best-mp4",
    subtitles: true,
    sponsorBlock: true,
    embedMeta: true,
  });
  const [viewportPx, setViewportPx] = useState(1280);

  const hw = useMemo(() => HARDWARE_TARGETS.find((h) => h.id === hwId) ?? HARDWARE_TARGETS[1], [hwId]);
  const vram = useMemo(
    () => calculateOllamaVram(modelId, quant, ctxLen, hwId, q8Cache),
    [modelId, quant, ctxLen, hwId, q8Cache]
  );

  const startupTotals = useMemo(() => {
    const beforeMs = spans.reduce((a, b) => a + b.ms, 0);
    const afterMs = spans.reduce((a, b) => a + (b.lazyEnabled ? b.lazyMs : b.ms), 0);
    return { beforeMs, afterMs, savedMs: beforeMs - afterMs };
  }, [spans]);

  const collisions = useMemo(() => detectKeybindingCollisions(ownKeys?.entries ?? SAMPLE_KEYBINDINGS), [ownKeys]);
  const mdPreview = useMemo(() => convertHtmlToMarkdown(htmlInput), [htmlInput]);
  const ytCmd = useMemo(() => buildYtDlpCommand(ytOpts), [ytOpts]);

  const grid = breakpointsAt(viewportPx);
  const zshrcSnippet = useMemo(() => buildZshrc(promptTheme, new Set(spans.filter((x) => x.lazyEnabled).map((x) => x.id))), [promptTheme, spans]);

  const copyCommand = async (id: string, txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(id);
    } catch {
      setCopied(`${id}-failed`);
    }
    setTimeout(() => setCopied(""), 1600);
  };
  const copyButton = (id: string, txt: string) => (
    <button
      type="button"
      onClick={() => copyCommand(id, txt)}
      className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#0F172A] px-2 py-0.5 font-mono text-[10px] text-slate-200 hover:border-emerald-400"
    >
      {copied === id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
      {copied === id ? "Copied" : copied === `${id}-failed` ? "Not allowed" : "Copy"}
    </button>
  );
  const openKeys = async (file: File | undefined) => {
    if (!file) return;
    try {
      const entries = parseKeybindings(await file.text());
      setOwnKeys({ entries, note: `${entries.length} bindings read` });
    } catch (err) {
      setOwnKeys({ entries: [], note: `Cannot read ${file.name}: ${err instanceof Error ? err.message : String(err)}` });
    }
  };
  const speed = vram.fit === "OOM" ? "does not fit" : `≤ ${vram.maxTokPerSec} tok/s`;

  const renderVramSvg = () => {
    const maxScale = Math.max(hw.vramGb, vram.totalGb) * 1.1;
    const wW = Math.round((vram.weightsGb / maxScale) * 520);
    const wK = Math.round((vram.kvCacheGb / maxScale) * 520);
    const wO = Math.round((vram.overheadGb / maxScale) * 520);
    const limitX = 40 + Math.round((hw.vramGb / maxScale) * 520);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="170" viewBox="0 0 640 170">
      <rect width="640" height="170" fill="#070B14"/>
      <text x="40" y="34" fill="#F8FAFC" font-family="Inter,sans-serif" font-size="14" font-weight="700">${modelId} (${vram.quant}, ${ctxLen} ctx) on ${hw.name}</text>
      <rect x="40" y="64" width="${wW}" height="32" rx="4" fill="#06B6D4"/>
      <rect x="${40 + wW}" y="64" width="${wK}" height="32" rx="4" fill="#8B5CF6"/>
      <rect x="${40 + wW + wK}" y="64" width="${wO}" height="32" rx="4" fill="#F59E0B"/>
      <line x1="${limitX}" y1="52" x2="${limitX}" y2="112" stroke="#F43F5E" stroke-width="2" stroke-dasharray="4 3"/>
      <text x="40" y="136" fill="#10B981" font-family="JetBrains Mono,monospace" font-size="12">Total ${vram.totalGb} GiB / ${hw.vramGb} GiB · ${vram.fit} · ${speed}</text>
    </svg>`;
  };

  const exportBundle: ExportBundle = {
    filenameBase: `cli-workbench-${mode}`,
    svg: mode === "ollama" ? renderVramSvg : undefined,
    markdown: () => {
      if (mode === "ollama") {
        return [
          `# Ollama plan`,
          ``,
          `- **Model:** \`${modelId}\` (${vram.quant}, ${ctxLen} tokens, cache ${q8Cache ? "q8_0" : "f16"})`,
          `- **Hardware:** ${hw.name}`,
          `- **Memory:** ${vram.totalGb} GiB of ${hw.vramGb} (weights ${vram.weightsGb}, cache ${vram.kvCacheGb}, buffers about ${vram.overheadGb}): **${vram.fit}**, ${speed}`,
          ``,
          "```sh",
          vram.serveCommand,
          vram.command,
          "```",
          ``,
        ].join("\n");
      }
      if (mode === "startup") {
        return [
          `# Shell start and key bindings`,
          ``,
          ...(zprofRows.length ? zprofRows.map((x) => `- ${x.name}: ${x.selfMs} ms`) : [`- Example data: ${startupTotals.beforeMs} ms before, ${startupTotals.afterMs} ms after`]),
          ``,
          ...collisions.map((c) => `- **${c.shortcut}** (${c.kind}): ${c.items.map((x) => (x.args ? `${x.command} ${x.args}` : x.command)).join(", ")}`),
          ``,
        ].join("\n");
      }
      return mdPreview.markdown + "\n";
    },
    json: () =>
      mode === "ollama" ? { modelId, ctxLen, hwId, q8Cache, vram } : mode === "startup" ? { zprof: zprofRows, collisions } : { htmlTokens: mdPreview.htmlTokens, mdTokens: mdPreview.mdTokens, markdown: mdPreview.markdown, ytCmd },
    codeLabel: "~/.zshrc block",
    codeExt: "zshrc",
    code: mode === "startup" ? () => zshrcSnippet : undefined,
  };

  const paletteActions: PaletteAction[] = [
    ...OLLAMA_MODELS.map((m) => ({
      id: `mod-${m.id}`,
      label: `Plan Ollama Model: ${m.name}`,
      group: "Ollama",
      run: () => {
        setModelId(m.id);
        setMode("ollama");
      },
    })),
    {
      id: "lazy-all",
      label: "Enable Lazy Loading on All Slow Shell/VS Code Spans",
      group: "Startup",
      run: () => {
        setSpans((prev) => prev.map((s) => ({ ...s, lazyEnabled: true })));
        setMode("startup");
      },
    },
  ];

  const maxBarGb = Math.max(hw.vramGb, vram.totalGb) * 1.08;

  return (
    <WorkbenchShell
      name="cli-workbench"
      subtitle="Ollama VRAM Matrix · Zsh start and key bindings · HTML to Markdown & yt-dlp"
      badge="CLI + DEV"
      accentHex="#10B981"
      icon={<Terminal className="h-4 w-4" />}
      modes={[
        { id: "ollama", label: "Ollama VRAM Matrix", shortKey: "1" },
        { id: "startup", label: "Zsh & VS Code Startup", shortKey: "2" },
        { id: "media", label: "markitdown · yt-dlp · Grid", shortKey: "3" },
      ]}
      activeMode={mode}
      onModeChange={(id) => setMode(id as ModeId)}
      actions={paletteActions}
      exportBundle={exportBundle}
      getShareState={() => ({ mode, modelId, quant, ctx: ctxLen, hwId, q8Cache })}
      onResetView={() => {
        setQuant("Q4_K_M");
        setCtxLen(16384);
        setQ8Cache(true);
      }}
      headerExtra={
        <div className="hidden items-center gap-2 rounded-lg border border-[#1E293B] bg-[#070B14] px-2.5 py-1 font-mono text-[11px] lg:flex">
          <span className={vram.fit === "FULL_GPU" ? "text-emerald-400" : vram.fit === "PARTIAL_OFFLOAD" ? "text-amber-300" : "text-rose-400"}>
            {vram.totalGb} / {hw.vramGb} GiB
          </span>
          <span className="text-slate-600">·</span>
          <span className="text-cyan-300">{speed}</span>
        </div>
      }
    >
      {mode === "ollama" && (
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-[#1E293B] bg-[#0F172A] p-4 space-y-3.5">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-100">
                <Cpu className="h-4 w-4 text-emerald-400" /> Local Inference Configuration
              </h2>

              <div>
                <div className="font-mono text-[10px] uppercase text-slate-400">Model Weight Family</div>
                <div className="mt-1.5 grid grid-cols-1 gap-1.5">
                  {OLLAMA_MODELS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setModelId(m.id)}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                        modelId === m.id
                          ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-100"
                          : "border-[#1E293B] bg-[#070B14] text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      <span className="font-semibold">{m.name}</span>
                      <span className="font-mono text-[11px] text-slate-400">{m.paramsB}B</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-mono text-[10px] uppercase text-slate-400">Target Accelerator</div>
                <select
                  value={hwId}
                  onChange={(e) => setHwId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#1E293B] bg-[#070B14] px-3 py-2 font-mono text-xs text-slate-100"
                >
                  {HARDWARE_TARGETS.map((h) => (
                    <option key={h.id} value={h.id}>{h.name} — {h.bandwidthGbS} GB/s</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {QUANTIZATIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={!OLLAMA_MODELS.find((m) => m.id === modelId)?.builds[q]}
                    title={OLLAMA_MODELS.find((m) => m.id === modelId)?.builds[q]?.tag ?? "Not published for this model"}
                    onClick={() => setQuant(q)}
                    className={`rounded-lg border py-1.5 font-mono text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
                      vram.quant === q ? "border-cyan-500 bg-cyan-500/20 text-cyan-200" : "border-[#1E293B] bg-[#070B14] text-slate-400"
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>

              <label className="block font-mono text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>Context Window</span>
                  <span className="text-cyan-300">{ctxLen.toLocaleString()} tokens</span>
                </div>
                <input
                  type="range"
                  min={4096}
                  max={131072}
                  step={4096}
                  value={ctxLen}
                  onChange={(e) => setCtxLen(Number(e.target.value))}
                  className="mt-1.5 w-full accent-emerald-500"
                />
              </label>

              <label className="flex items-center justify-between rounded-lg border border-[#1E293B] bg-[#070B14] px-3 py-2 text-xs text-slate-200">
                <span>Store the cache as q8_0 (about half the size)</span>
                <input type="checkbox" checked={q8Cache} onChange={(e) => setQ8Cache(e.target.checked)} className="accent-emerald-500" />
              </label>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-2xl border border-[#1E293B] bg-[#0F172A] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-100">VRAM Budget & Bandwidth Throughput</h3>
                  <p className="text-xs text-slate-400">{hw.name} · {hw.kind}{hw.ramGb ? ` · the GPU may use about ${hw.vramGb} of ${hw.ramGb} GB` : ""}</p>
                </div>
                <span className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold ${
                  vram.fit === "FULL_GPU"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : vram.fit === "PARTIAL_OFFLOAD"
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-rose-500/20 text-rose-300"
                }`}>
                  {vram.fit.replace("_", " ")} · {speed}
                </span>
              </div>

              {/* Stacked Memory Gauge */}
              <div className="rounded-xl border border-[#1E293B] bg-[#070B14] p-4">
                <div className="relative h-9 w-full overflow-hidden rounded-lg bg-slate-900 flex">
                  <div className="h-full bg-cyan-500" style={{ width: `${(vram.weightsGb / maxBarGb) * 100}%` }} title={`Weights ${vram.weightsGb} GB`} />
                  <div className="h-full bg-violet-500" style={{ width: `${(vram.kvCacheGb / maxBarGb) * 100}%` }} title={`KV Cache ${vram.kvCacheGb} GB`} />
                  <div className="h-full bg-amber-500" style={{ width: `${(vram.overheadGb / maxBarGb) * 100}%` }} title={`Overhead ${vram.overheadGb} GB`} />
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 border-r-2 border-dashed border-rose-400"
                    style={{ left: `${Math.min(99, (hw.vramGb / maxBarGb) * 100)}%` }}
                  />
                </div>
                <div className="mt-3 grid grid-cols-4 gap-2 font-mono text-xs">
                  <div><span className="text-cyan-400">■ Weights:</span> {vram.weightsGb} GiB</div>
                  <div><span className="text-violet-400">■ KV Cache:</span> {vram.kvCacheGb} GiB</div>
                  <div><span className="text-amber-400">■ Runtime:</span> {vram.overheadGb} GiB</div>
                  <div><span className="text-rose-400">│ Limit:</span> {hw.vramGb} GiB</div>
                </div>
              </div>

              {/* Quantization Comparison Matrix */}
              <div className="overflow-x-auto rounded-xl border border-[#1E293B] bg-[#070B14]">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="border-b border-[#1E293B] text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Quant</th>
                      <th className="px-3 py-2">Total VRAM</th>
                      <th className="px-3 py-2">Headroom</th>
                      <th className="px-3 py-2">Speed limit</th>
                      <th className="px-3 py-2">Verdict</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]">
                    {QUANTIZATIONS.map((q) => {
                      if (!OLLAMA_MODELS.find((m) => m.id === modelId)?.builds[q]) return null;
                      const est = calculateOllamaVram(modelId, q, ctxLen, hwId, q8Cache);
                      return (
                        <tr key={q} className={q === vram.quant ? "bg-emerald-500/10" : ""}>
                          <td className="px-3 py-2 font-bold text-slate-100">{q}</td>
                          <td className="px-3 py-2 text-cyan-300">{est.totalGb} GiB</td>
                          <td className={`px-3 py-2 ${est.headroomGb >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                            {est.headroomGb >= 0 ? `+${est.headroomGb}` : est.headroomGb} GiB
                          </td>
                          <td className="px-3 py-2 text-slate-200">{est.fit === "OOM" ? "-" : `${est.maxTokPerSec} tok/s`}</td>
                          <td className="px-3 py-2 text-[11px] text-slate-300">{est.fit.replace("_", " ")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl border border-emerald-500/35 bg-[#070B14] p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase text-emerald-400">Server with these settings, and the model in a second terminal</span>
                  <span className="flex gap-1.5">{copyButton("serve", vram.serveCommand)}{copyButton("run", vram.command)}</span>
                </div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-xs text-emerald-200">{`${vram.serveCommand}\n${vram.command}`}</pre>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                Weights are the sizes in the Ollama registry (24 December 2026); buffers are a rule of thumb. The speed limit is what the memory bandwidth allows when each token reads all weights; real speed is lower. If a model does not fit on a graphics card, {ASSUMED_RAM_GB} GB of main memory at {ASSUMED_RAM_GBS} GB/s are assumed.
              </p>
            </div>
          </div>
        </div>
      )}

      {mode === "startup" && (
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-2xl border border-[#1E293B] bg-[#0F172A] p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-100">
                  <Flame className="h-4 w-4 text-amber-400" /> Oh-My-Zsh & VS Code startup time
                </h2>
                <div className="font-mono text-xs">
                  <span className="text-slate-400 line-through">{startupTotals.beforeMs}ms</span>
                  <span className="mx-1.5 text-slate-600">→</span>
                  <span className="font-bold text-emerald-400">{startupTotals.afterMs}ms</span>
                </div>
              </div>
              <p className="mt-1 text-xs text-slate-400">Example times, not measured on your machine. Choosing a shell item adds its deferred loading to the block on the right. For your own times paste zprof output below, or run node plugin/cli.mjs startup.</p>
              <div className="mt-3 space-y-2">
                {spans.map((sp) => {
                  const activeMs = sp.lazyEnabled ? sp.lazyMs : sp.ms;
                  const widthPct = Math.min(100, Math.max(6, (activeMs / 480) * 100));
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => setSpans((prev) => prev.map((x) => (x.id === sp.id ? { ...x, lazyEnabled: !x.lazyEnabled } : x)))}
                      className="block w-full rounded-xl border border-[#1E293B] bg-[#070B14] p-3 text-left hover:border-emerald-500/50"
                    >
                      <div className="flex items-center justify-between font-mono text-xs">
                        <span>
                          <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] ${sp.host === "ohmyzsh" ? "bg-violet-500/20 text-violet-300" : "bg-sky-500/20 text-sky-300"}`}>
                            {sp.host}
                          </span>
                          <span className="text-slate-100">{sp.name}</span>
                        </span>
                        <span className={sp.lazyEnabled ? "text-emerald-400" : "text-rose-400"}>
                          {activeMs}ms {sp.lazyEnabled ? "(lazy ✓)" : "(eager)"}
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div className={`h-full rounded-full transition-all ${sp.lazyEnabled ? "bg-emerald-400" : "bg-rose-400"}`} style={{ width: `${widthPct}%` }} />
                      </div>
                      <div className="mt-1.5 text-[11px] text-slate-400">Tip: {sp.tip}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-[#1E293B] bg-[#0F172A] p-4">
              <h3 className="text-sm font-bold text-slate-100">Your own shell</h3>
              <p className="mt-1 text-xs text-slate-300">
                Put <code className="text-cyan-300">zmodload zsh/zprof</code> in the first line of ~/.zshrc, open a shell, run <code className="text-cyan-300">zprof</code> and paste what it prints.
              </p>
              <textarea aria-label="Output of zprof" value={zprof} onChange={(e) => setZprof(e.target.value)} rows={4} spellCheck={false} className="mt-2 w-full rounded-xl border border-[#1E293B] bg-[#070B14] p-3 font-mono text-[11px] text-slate-200" />
              {zprof.trim() !== "" && zprofRows.length === 0 && <p role="status" className="text-xs text-amber-300">No zprof table recognised.</p>}
              <div className="mt-2 space-y-1.5">
                {zprofRows.slice(0, 15).map((x) => (
                  <div key={x.name} className="font-mono text-xs text-slate-200">
                    <div className="flex justify-between gap-3"><span className="truncate">{x.name}</span><span>{x.selfMs.toFixed(1)} ms</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-slate-800"><div className="h-full rounded-full bg-amber-400" style={{ width: `${(x.selfMs / Math.max(zprofRows[0].selfMs, 0.01)) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-[#1E293B] bg-[#0F172A] p-4">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
                <AlertTriangle className="h-4 w-4 text-rose-400" /> Keybinding Collision Radar ({collisions.length})
              </h3>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-300">
                <label className="cursor-pointer rounded-md border border-cyan-500/50 bg-cyan-500/10 px-2.5 py-1 font-semibold text-cyan-200 focus-within:ring-2 focus-within:ring-cyan-300">
                  Open keybindings.json
                  <input type="file" accept=".json" className="sr-only" onChange={(e) => { void openKeys(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
                <span role="status">{ownKeys?.note ?? "Example data"}</span>
              </div>
              <div className="mt-3 space-y-2.5">
                {collisions.map((c) => (
                  <div key={`${c.shortcut}-${c.chord}`} className="rounded-xl border border-rose-500/35 bg-[#070B14] p-3">
                    <div className="font-mono text-xs font-bold text-rose-300">{c.shortcut}: {c.items.length} bindings, {c.chord ? "a chord and its first key" : c.kind === "certain" ? "they collide" : "depends on the context"}</div>
                    <div className="mt-1.5 space-y-1 font-mono text-[11px] text-slate-300">
                      {c.items.map((it, idx) => (
                        <div key={idx}>• [{it.source}] {it.command} {it.args} <span className="text-slate-400">{it.when && `(${it.when})`}</span></div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-[#1E293B] bg-[#0F172A] p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-100">Block for ~/.zshrc</h3>
                <div className="flex gap-1">
                  {copyButton("zshrc", zshrcSnippet)}
                  {PROMPT_THEMES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setPromptTheme(t)}
                      className={`rounded px-2 py-0.5 font-mono text-[10px] ${promptTheme === t ? "bg-emerald-500/20 text-emerald-200" : "bg-[#070B14] text-slate-400"}`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <pre className="mt-3 overflow-x-auto rounded-xl border border-[#1E293B] bg-[#070B14] p-3 font-mono text-[11px] text-emerald-300">
                {zshrcSnippet}
              </pre>
            </div>
          </div>
        </div>
      )}

      {mode === "media" && (
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            <div className="rounded-2xl border border-[#1E293B] bg-[#0F172A] p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-100">
                  <FileText className="h-4 w-4 text-cyan-400" /> markitdown Token-Savings Inspector
                </h2>
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-xs font-bold text-emerald-300">
                  -{mdPreview.savedPct}%, about {mdPreview.htmlTokens} → {mdPreview.mdTokens} tokens
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                <textarea
                  aria-label="HTML"
                  value={htmlInput}
                  onChange={(e) => setHtmlInput(e.target.value)}
                  rows={10}
                  className="rounded-xl border border-[#1E293B] bg-[#070B14] p-3 font-mono text-[11px] text-slate-300"
                />
                <pre className="overflow-auto rounded-xl border border-emerald-500/30 bg-[#070B14] p-3 font-mono text-[11px] text-emerald-200 whitespace-pre-wrap">
                  {mdPreview.markdown}
                </pre>
              </div>
            </div>

            <div className="rounded-2xl border border-[#1E293B] bg-[#0F172A] p-4">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-100">
                  <LayoutGrid className="h-4 w-4 text-violet-400" /> Bootstrap / Tailwind Breakpoint Grid Ruler
                </h3>
                <span className="font-mono text-xs text-violet-300">{viewportPx}px · Bootstrap {grid.bootstrap}, container {grid.containerPx}px · Tailwind {grid.tailwind}</span>
              </div>
              <input
                type="range"
                aria-label="Viewport width"
                min={375}
                max={1536}
                step={1}
                value={viewportPx}
                onChange={(e) => setViewportPx(Number(e.target.value))}
                className="mt-2.5 w-full accent-violet-500"
              />
              <div className="mt-3 grid gap-1.5 rounded-xl border border-[#1E293B] bg-[#070B14] p-3" style={{ gridTemplateColumns: "repeat(12, minmax(0, 1fr))" }}>
                {Array.from({ length: 12 }, (_, i) => (
                  <div key={i} className="rounded bg-violet-500/20 py-2 text-center font-mono text-[10px] text-violet-200">
                    {i + 1}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-6">
            <div className="rounded-2xl border border-[#1E293B] bg-[#0F172A] p-4 space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-100">
                <Video className="h-4 w-4 text-rose-400" /> Visual yt-dlp Media Pipeline Builder
              </h2>
              <input
                aria-label="Video address"
                placeholder="https://..."
                value={ytOpts.url}
                onChange={(e) => setYtOpts((o) => ({ ...o, url: e.target.value }))}
                className="w-full rounded-lg border border-[#1E293B] bg-[#070B14] px-3 py-2 font-mono text-xs text-slate-100"
              />
              <div className="grid grid-cols-3 gap-2">
                {([
                  ["best-mp4", "Best MP4"],
                  ["4k-av1", "4K AV1"],
                  ["audio-mp3", "Audio MP3"],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setYtOpts((o) => ({ ...o, mode: id }))}
                    className={`rounded-lg border py-1.5 font-mono text-xs ${
                      ytOpts.mode === id ? "border-rose-500 bg-rose-500/20 text-rose-200" : "border-[#1E293B] bg-[#070B14] text-slate-400"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <label className="flex items-center gap-2 rounded-lg border border-[#1E293B] bg-[#070B14] px-2.5 py-2 text-slate-200">
                  <input type="checkbox" checked={ytOpts.subtitles} onChange={(e) => setYtOpts((o) => ({ ...o, subtitles: e.target.checked }))} /> Subtitles
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-[#1E293B] bg-[#070B14] px-2.5 py-2 text-slate-200">
                  <input type="checkbox" checked={ytOpts.sponsorBlock} onChange={(e) => setYtOpts((o) => ({ ...o, sponsorBlock: e.target.checked }))} /> SponsorBlock
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-[#1E293B] bg-[#070B14] px-2.5 py-2 text-slate-200">
                  <input type="checkbox" checked={ytOpts.embedMeta} onChange={(e) => setYtOpts((o) => ({ ...o, embedMeta: e.target.checked }))} /> Metadata
                </label>
              </div>
              <div className="flex justify-end">{ytOpts.url.trim() ? copyButton("yt", ytCmd) : <span className="text-xs text-amber-300">Enter an address first</span>}</div>
              <pre className="overflow-x-auto rounded-xl border border-emerald-500/35 bg-[#070B14] p-3.5 font-mono text-xs text-emerald-200">
                {ytCmd}
              </pre>
            </div>
          </div>
        </div>
      )}
    </WorkbenchShell>
  );
}
