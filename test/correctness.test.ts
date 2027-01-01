import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  OLLAMA_MODELS,
  PROMPT_THEMES,
  breakpointsAt,
  buildZshrc,
  calculateOllamaVram,
  detectKeybindingCollisions,
  parseKeybindings,
  parseZprof,
} from "../src/core/cliWorkbenchEngine";
import { htmlToMarkdown } from "../src/core/htmlToMarkdown";

const home = mkdtempSync(join(tmpdir(), "cli-workbench-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const env = { PATH: process.env.PATH, HOME: home, ZDOTDIR: home, TERM: "dumb" };
const hasZsh = spawnSync("zsh", ["-c", "exit"]).status === 0;

describe("Ollama memory", () => {
  it("adds up published weights and the cache formula, in GiB", () => {
    const f16 = calculateOllamaVram("qwen2.5-coder:32b", "Q4_K_M", 16384, "rtx4090-24", false);
    // 2 x 64 layers x 8 heads x 128 x 16384 tokens x 2 bytes = 4 GiB
    expect(f16.kvCacheGb).toBe(4);
    expect(f16.weightsGb).toBe(18.49);
    expect(calculateOllamaVram("qwen2.5-coder:32b", "Q4_K_M", 16384, "rtx4090-24", true).kvCacheGb).toBe(2.13);
    // Gemma 3: 10 layers with the full context, 52 with 1,536 tokens.
    expect(calculateOllamaVram("gemma3:27b", "Q4_K_M", 131072, "m4-max-64", false).kvCacheGb).toBe(Number(((2 * 16 * 128 * 2 * (10 * 131072 + 52 * 1536)) / 1024 ** 3).toFixed(2)));
  });

  it("names only builds that exist, and puts server settings on the server", () => {
    const r = calculateOllamaVram("qwen2.5-coder:14b", "Q5_K_M", 8192, "rtx4090-24");
    expect(r.command).toBe("ollama run qwen2.5-coder:14b-instruct-q5_K_M");
    expect(r.serveCommand).toBe("OLLAMA_CONTEXT_LENGTH=8192 OLLAMA_FLASH_ATTENTION=1 OLLAMA_KV_CACHE_TYPE=q8_0 ollama serve");
    expect(calculateOllamaVram("gemma3:27b", "Q5_K_M", 8192, "rtx4090-24")).toMatchObject({ quant: "Q4_K_M", command: "ollama run gemma3:27b" });
    for (const m of OLLAMA_MODELS) for (const b of Object.values(m.builds)) expect(b.tag.startsWith(m.id)).toBe(true);
  });

  it("the speed is a limit that never rises with size, and there is none for a model that does not fit", () => {
    const small = calculateOllamaVram("qwen2.5-coder:32b", "Q4_K_M", 4096, "rtx4090-24");
    expect(small.fit).toBe("FULL_GPU");
    expect(small.maxTokPerSec).toBe(50.8);
    const large = calculateOllamaVram("qwen2.5-coder:32b", "Q8_0", 4096, "rtx4090-24");
    expect(large.fit).toBe("PARTIAL_OFFLOAD");
    expect(large.maxTokPerSec).toBeLessThan(10);
    expect(calculateOllamaVram("llama3.3:70b", "Q4_K_M", 4096, "m4-pro-24")).toMatchObject({ fit: "OOM", maxTokPerSec: 0 });
  });
});

describe("key bindings", () => {
  const bind = (shortcut: string, command: string, when = "") => ({ shortcut, command, when, source: "s" });

  it("tells certain collisions from those that depend on the context", () => {
    expect(detectKeybindingCollisions([bind("Shift+Cmd+P", "a"), bind("cmd+shift+p", "b", "x")])).toMatchObject([{ kind: "certain" }]);
    expect(detectKeybindingCollisions([bind("ctrl+a", "a", "x"), bind("ctrl+a", "b", "y")])).toMatchObject([{ kind: "context" }]);
    expect(detectKeybindingCollisions([bind("ctrl+a", "same", "x"), bind("ctrl+a", "same", "y")])).toEqual([]);
    expect(detectKeybindingCollisions([bind("ctrl+k", "a"), bind("ctrl+k ctrl+c", "b")])).toMatchObject([{ chord: true, kind: "certain" }]);
    expect(detectKeybindingCollisions([bind("ctrl++", "a"), bind("ctrl+=", "b")])).toEqual([]);
  });

  it("one command with two different arguments is a collision", () => {
    const send = (text: string, when = "") => ({ key: "ctrl+l", command: "workbench.action.terminal.sendSequence", when, args: { text } });
    const find = (...list: object[]) => detectKeybindingCollisions(parseKeybindings(JSON.stringify(list)));
    expect(find(send("a"), send("b"))).toMatchObject([{ kind: "certain", items: [{ args: '{"text":"a"}' }, { args: '{"text":"b"}' }] }]);
    expect(find(send("a", "x"), send("b", "y"))).toMatchObject([{ kind: "context" }]);
    expect(find(send("a", "x"), send("a", "y"), send("a", "x"))).toEqual([]);
  });

  it("reads VS Code's file with comments and trailing commas", () => {
    const text = `// mine\n[\n { "key": "ctrl+a", "command": "a", /* why */ "when": "x // y, ]", },\n { "key": "ctrl+a", "command": "-b" },\n {"key": 5}, null,\n]`;
    expect(parseKeybindings(text)).toEqual([{ shortcut: "ctrl+a", source: "keybindings.json", command: "a", when: "x // y, ]" }]);
    expect(() => parseKeybindings("{}")).toThrow(SyntaxError);
  });
});

describe("deferred loading", () => {
  // These parts of the block mean the same in Bash, so they are tested on machines without Zsh too.
  const [shell, ...clean] = hasZsh ? ["zsh", "-f"] : ["bash", "--norc", "--noprofile"];
  const run = (item: string, script: string, more: object = {}) =>
    spawnSync(shell, [...clean, "-c", `${buildZshrc("minimal", new Set([item]))}\n${script}`], { env: { HOME: home, PATH: "/usr/bin:/bin", ...more }, encoding: "utf8" });

  it("finds conda where its installer puts it, though it is not on the PATH", () => {
    const bin = join(home, "miniconda3/bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "conda"), `#!/bin/sh\n[ "$*" = "shell.zsh hook" ] && echo 'conda() { echo "real conda $*"; }'\n`, { mode: 0o755 });
    expect(run("conda", "conda activate 'my env'; conda list")).toMatchObject({ stdout: "real conda activate my env\nreal conda list\n", stderr: "" });
    expect(run("conda", "conda info", { HOME: "/nowhere", CONDA_EXE: join(bin, "conda") })).toMatchObject({ stdout: "real conda info\n", stderr: "" });
    expect(run("conda", "conda info", { HOME: "/nowhere", PATH: `${bin}:/usr/bin:/bin` })).toMatchObject({ stdout: "real conda info\n", stderr: "" });
  });

  it("finds nvm in its own folder and in Homebrew's", () => {
    const [own, brew] = [join(home, "own"), join(home, "brew")];
    mkdirSync(own);
    mkdirSync(join(brew, "opt/nvm"), { recursive: true });
    // Without a default version nvm.sh ends with an error; that must not load a second one.
    writeFileSync(join(own, "nvm.sh"), 'nvm() { echo "own $*"; }; node() { echo "own node $*"; }\nreturn 3\n');
    writeFileSync(join(brew, "opt/nvm/nvm.sh"), 'nvm() { echo "brew $* $NVM_DIR"; }\n');
    expect(run("nvm", "nvm use 24; node 'a b'", { NVM_DIR: own, HOMEBREW_PREFIX: brew })).toMatchObject({ stdout: "own use 24\nown node a b\n", stderr: "" });
    expect(run("nvm", "nvm use 24", { HOMEBREW_PREFIX: brew, HOME: "/nowhere" })).toMatchObject({ stdout: "brew use 24 /nowhere/.nvm\n", stderr: "" });
  });
});

describe.runIf(hasZsh)("zsh", () => {
  const zsh = (script: string) => spawnSync("zsh", ["-f", "-i", "-c", script], { env, encoding: "utf8", cwd: home });

  it("every generated block runs without an error and draws its prompt", () => {
    mkdirSync(join(home, ".nvm"), { recursive: true });
    writeFileSync(join(home, ".nvm/nvm.sh"), 'nvm() { echo "real nvm $*"; }\n');
    for (const theme of PROMPT_THEMES) {
      writeFileSync(join(home, "block.zsh"), buildZshrc(theme, new Set(["nvm", "conda", "compinit"])));
      const run = zsh('source ./block.zsh; for f in $precmd_functions; do $f; done; print -rP -- "$PROMPT"; nvm use 24; whence -w node');
      expect(run.stderr).toBe("");
      expect(run.stdout).toContain("real nvm use 24");
      expect(run.stdout).not.toContain("node: function");
      expect(run.stdout).not.toMatch(/%[FfKk]|emerald/);
    }
  });

  it("reads what zprof prints", () => {
    const rows = parseZprof(zsh("zmodload zsh/zprof; inner() { sleep 0.05 }; outer() { inner; inner }; outer; zprof").stdout);
    expect(rows.map((r) => [r.name, r.calls])).toEqual([["inner", 2], ["outer", 1]]);
    expect(rows[0].selfMs).toBeGreaterThan(90);
    expect(rows[1].selfMs).toBeLessThan(50);
    expect(parseZprof("nothing")).toEqual([]);
  });
});

describe("HTML to Markdown", () => {
  it("gives what markitdown gives", () => {
    for (const [html, markdown] of [
      ["<h3>T &amp; <em>x</em></h3><p>a_b * <a href='/u?a=1&amp;b' title='t'>l</a></p>", "### T & *x*\n\na\\_b \\* [l](/u?a=1&b \"t\")"],
      ["<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><p>d</p>", "* a\n  + b\n* c\n\nd"],
      ['<ol start="9"><li>x</li><li><p>y</p><p>z</p></li></ol>', "9. x\n10. y\n\n    z"],
      ["<pre><code>if a &lt; b:\n  *c*\n</code></pre>", "```\nif a < b:\n  *c*\n```"],
      ["<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>", "| A | B |\n| --- | --- |\n| 1 | 2 |"],
      ["<blockquote><p>a</p><p>b</p></blockquote>", "> a\n>\n> b"],
      ["<head><title>no</title></head><body><script>x('<p>')</script>yes<style>p{}</style></body>", "yes"],
      ['<a href="https://e.com">https://e.com</a> <a href="javascript:alert(1)">run</a>', "<https://e.com> run"],
    ]) expect(htmlToMarkdown(html)).toBe(markdown);
  });

  it("keeps links whole, and pictures, videos and check boxes, as markitdown does", () => {
    for (const [html, markdown] of [
      ["<a href='/My File (1).html'>f</a>", "[f](/My%20File%20%281%29.html)"],
      ["<a href='https://e.com/a%20b/한?q=x (y)#z'>f</a>", "[f](https://e.com/a%20b/%ED%95%9C?q=x (y)#z)"],
      ["<a href='//e.com:80/100%/x'>f</a>", "[f](//e.com:80/100%25/x)"],
      // Markdown reads entities in addresses too, so this must not come out as it went in.
      ["<a href='javascript&colon;alert(1)'>f</a>", "[f](javascript%26colon;alert%281%29)"],
      ["<h2><img src='a.png' alt='logo'> T</h2>", "## ![logo](a.png) T"],
      ["<table><tr><th><img src='a.png' alt='x\ny'></th></tr></table>", "| ![x y](a.png) |\n| --- |"],
      ["<img data-src='/real.png'><img src='data:image/gif;base64,R0lG' data-src='/late.png'>", "![](/real.png)![](/late.png)"],
      ["<img src='data:image/gif;base64,R0lG' alt='a'>", "![a](data:image/gif;base64...)"],
      ["<ul><li><input type=checkbox checked>a</li><li><input type='checkbox'>b <input value='no'></li></ul>", "* [x] a\n* [ ] b"],
      ["<video src='a.mp4' poster='p.png'>v</video> <video><source src='b.mp4'>w</video> <video poster='p.png'></video>", "[![v](p.png)](a.mp4) [w](b.mp4) ![](p.png)"],
      ["<video src='my clip (1).mp4' poster='p (1).png'>v</video>", "[![v](p%20%281%29.png)](my%20clip%20%281%29.mp4)"],
      ["<video src='javascript:alert(1)'>v</video> <video><source src='java&#10;script:alert(1)'>w</video>", "v w"],
      ["x<sub>\n2 </sub>y", "x2 y"],
    ]) expect(htmlToMarkdown(html), html).toBe(markdown);
  });

  it("reads the entities of HTML 4, and references to Windows-1252 as browsers do", () => {
    expect(htmlToMarkdown("canci&oacute;n &Aring;ngstr&ouml;m &yuml; &alpha;&Omega; &sum; &rsaquo; &lang; &nope;")).toBe("canción Ångström ÿ αΩ ∑ › ⟨ &nope;");
    expect(htmlToMarkdown("it&#146;s &#150; &#x80;5 &#133;")).toBe("it’s – €5 …");
  });

  it("takes long lists, tables and code blocks in linear time", () => {
    const n = 20_000;
    const start = performance.now();
    expect(htmlToMarkdown(`<ol>${"<li>x</li>".repeat(n)}</ol>`).endsWith(`\n${n}. x`)).toBe(true);
    for (const html of [`${"<ul><li>a</li></ul>x".repeat(n)}`, `<table><thead>${"<tr><td>x</td></tr>".repeat(n)}</thead></table>`, `<pre>a${" ".repeat(5 * n)}b${"\n".repeat(5 * n)}c</pre>`]) htmlToMarkdown(html);
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it("copes with unclosed tags, and stays fast on broken pages", () => {
    expect(htmlToMarkdown("<p>a<p>b<ul><li>x<li>y</ul>1 < 2")).toBe("a\n\nb\n\n* x\n* y\n\n1 < 2");
    expect(htmlToMarkdown("")).toBe("");
    const start = performance.now();
    for (const s of ["<", '<a "', "<!--", "<script", "<script>", "<div>", "<p", "</b>", "<ul><li>", "<li>", "&#1", "`"]) htmlToMarkdown(s.repeat(50_000));
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

it("Bootstrap and Tailwind change at their own widths", () => {
  expect(breakpointsAt(1199)).toEqual({ bootstrap: "lg", containerPx: 960, tailwind: "lg" });
  expect(breakpointsAt(1200)).toEqual({ bootstrap: "xl", containerPx: 1140, tailwind: "lg" });
  expect(breakpointsAt(400)).toEqual({ bootstrap: "xs", containerPx: 400, tailwind: "base" });
});

describe("command line", () => {
  const cli = (args: string[], input = "") => {
    const run = spawnSync(process.execPath, ["plugin/cli.mjs", ...args], { encoding: "utf8", input, env });
    return { code: run.status, out: run.stdout, err: run.stderr };
  };

  it("runs each command", () => {
    expect(JSON.parse(cli(["vram", "--model", "gemma3:27b", "--hw", "m4-max-64", "--json"]).out)).toMatchObject({ fit: "FULL_GPU", command: "ollama run gemma3:27b" });
    expect(cli(["vram", "--model", "llama3.3:70b", "--quant", "FP16"]).code).toBe(1);
    expect(cli(["md"], "<h1>Hi</h1>").out).toBe("# Hi\n");
    writeFileSync(join(home, "k.json"), '[{"key":"ctrl+a","command":"a"},{"key":"ctrl+a","command":"b"}]');
    expect(cli(["keys", join(home, "k.json")])).toMatchObject({ code: 1 });
  });

  it.runIf(hasZsh)("startup times the shell with the .zshrc in the home folder", () => {
    writeFileSync(join(home, ".zshrc"), "slow() { sleep 0.05 }; slow\n");
    const report = JSON.parse(cli(["startup", "--runs", "3", "--json"]).out);
    expect(report.medianMs).toBeGreaterThan(50);
    expect(report.functions[0].name).toBe("slow");
  });

  it("md reads pages in the encoding they name", () => {
    const md = (bytes: Buffer) => {
      writeFileSync(join(home, "page.html"), bytes);
      return cli(["md", join(home, "page.html")]).out;
    };
    const hangul = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]);
    expect(md(Buffer.concat([Buffer.from('<meta charset="euc-kr"><p>'), hangul]))).toBe("한글\n");
    expect(md(Buffer.concat([Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=EUC-KR"><p>'), hangul]))).toBe("한글\n");
    expect(md(Buffer.from("\ufeff<b>한글</b>", "utf16le"))).toBe("**한글**\n");
    expect(md(Buffer.from('\ufeff<meta charset="euc-kr"><p>한글'))).toBe("한글\n");
    expect(md(Buffer.concat([Buffer.from('<meta charset="nonsense"><p>a'), Buffer.from([0xff])]))).toBe("a\ufffd\n");
  });

  it("wrong usage exits with 2 and a short message", () => {
    for (const args of [["nope"], ["vram", "--ctx", "1"], ["vram", "--ctx", "1e5"], ["vram", "--model", "x"], ["vram", "--model", "gemma3:27b", "--quant", "Q5_K_M"], ["keys"], ["keys", join(home, "none")], ["keys", "README.md"], ["md", home], ["startup", "--runs", "0"], ["vram", "extra"], ["--bogus"]]) {
      const run = cli(args);
      expect(run.code, args.join(" ")).toBe(2);
      expect(run.err).toMatch(/^cli-workbench: [^\n]+\n$/);
    }
  });
});
