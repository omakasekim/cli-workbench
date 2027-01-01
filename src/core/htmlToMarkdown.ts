/**
 * HTML to Markdown with the output rules of markitdown (which uses markdownify). Own parser: lenient, and in
 * linear time, because pasted pages are long and often broken.
 */

interface Element {
  name: string;
  attrs: Map<string, string>;
  children: Child[];
  parent: Element | null;
}
type Child = Element | string;
const isElement = (c: Child | undefined): c is Element => typeof c === "object";

const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const RAW = new Set(["script", "style", "textarea", "title", "noscript", "template"]);
/** A new one of these ends an open one, up to the nearest container. */
const ENDS: Record<string, { ends: Set<string>; within: Set<string> }> = {};
for (const [names, ends, within] of [
  ["li", "li", "ul ol"],
  ["dt dd", "dt dd", "dl"],
  ["tr", "tr td th", "table"],
  ["td th", "td th", "tr table"],
  ["thead tbody tfoot", "thead tbody tfoot tr td th", "table"],
  ["p div ul ol dl table h1 h2 h3 h4 h5 h6 pre blockquote section article hr", "p", "td th li dd div section article blockquote button"],
]) {
  for (const name of names.split(" ")) ENDS[name] = { ends: new Set(ends.split(" ")), within: new Set(within.split(" ")) };
}
/** Deeper elements are taken as if their tags were not there. */
const MAX_DEPTH = 200;

/** The names of HTML 4. Those from U+00A0 to U+00FF stand in order. */
const LATIN_1 =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 " +
  "ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml " +
  "ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring " +
  "aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc " +
  "uuml yacute thorn yuml";
const OTHERS =
  "OElig=Œ oelig=œ Scaron=Š scaron=š Yuml=Ÿ fnof=ƒ circ=ˆ tilde=˜ Alpha=Α Beta=Β Gamma=Γ Delta=Δ Epsilon=Ε Zeta=Ζ Eta=Η Theta=Θ Iota=Ι Kappa=Κ " +
  "Lambda=Λ Mu=Μ Nu=Ν Xi=Ξ Omicron=Ο Pi=Π Rho=Ρ Sigma=Σ Tau=Τ Upsilon=Υ Phi=Φ Chi=Χ Psi=Ψ Omega=Ω alpha=α beta=β gamma=γ delta=δ epsilon=ε " +
  "zeta=ζ eta=η theta=θ iota=ι kappa=κ lambda=λ mu=μ nu=ν xi=ξ omicron=ο pi=π rho=ρ sigmaf=ς sigma=σ tau=τ upsilon=υ phi=φ chi=χ psi=ψ omega=ω " +
  "thetasym=ϑ upsih=ϒ piv=ϖ ensp=\u2002 emsp=\u2003 thinsp=\u2009 zwnj=\u200c zwj=\u200d lrm=\u200e rlm=\u200f ndash=– mdash=— lsquo=‘ rsquo=’ " +
  "sbquo=‚ ldquo=“ rdquo=” bdquo=„ dagger=† Dagger=‡ bull=• hellip=… permil=‰ prime=′ Prime=″ lsaquo=‹ rsaquo=› oline=‾ frasl=⁄ euro=€ image=ℑ " +
  "weierp=℘ real=ℜ trade=™ alefsym=ℵ larr=← uarr=↑ rarr=→ darr=↓ harr=↔ crarr=↵ lArr=⇐ uArr=⇑ rArr=⇒ dArr=⇓ hArr=⇔ forall=∀ part=∂ exist=∃ " +
  "empty=∅ nabla=∇ isin=∈ notin=∉ ni=∋ prod=∏ sum=∑ minus=− lowast=∗ radic=√ prop=∝ infin=∞ ang=∠ and=∧ or=∨ cap=∩ cup=∪ int=∫ there4=∴ sim=∼ " +
  "cong=≅ asymp=≈ ne=≠ equiv=≡ le=≤ ge=≥ sub=⊂ sup=⊃ nsub=⊄ sube=⊆ supe=⊇ oplus=⊕ otimes=⊗ perp=⊥ sdot=⋅ lceil=⌈ rceil=⌉ lfloor=⌊ rfloor=⌋ " +
  "lang=⟨ rang=⟩ loz=◊ spades=♠ clubs=♣ hearts=♥ diams=♦";
const NAMED = new Map<string, string>([
  ["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"],
  ...LATIN_1.split(" ").map((name, i): [string, string] => [name, String.fromCharCode(0xa0 + i)]),
  ...OTHERS.split(" ").map((pair) => pair.split("=") as [string, string]),
]);
/** References from &#128; to &#159; mean the characters of Windows-1252, as in every browser. */
const WINDOWS_1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

function decode(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,8}));/g, (whole, dec, hex, name) => {
    if (name) return NAMED.get(name) ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    if (code >= 0x80 && code <= 0x9f) return WINDOWS_1252[code - 0x80];
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? "\ufffd" : String.fromCodePoint(code);
  });
}

// The name must end where it ends: without the lookahead a missing ">" is retried from every letter.
const TAG = /<(\/?)([a-zA-Z][^\s/>]*)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/y;
const ATTRIBUTE = /([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

function parse(html: string): Element {
  const root: Element = { name: "[document]", attrs: new Map(), children: [], parent: null };
  const open: Element[] = [root];
  let at = 0;
  const addText = (raw: string) => {
    if (raw === "") return;
    const { children } = open[open.length - 1];
    const text = decode(raw);
    if (typeof children[children.length - 1] === "string") children[children.length - 1] += text;
    else children.push(text);
  };
  while (at < html.length) {
    const lt = html.indexOf("<", at);
    if (lt < 0) {
      addText(html.slice(at));
      break;
    }
    addText(html.slice(at, lt));
    const next = html[lt + 1] ?? "";
    if (next === "!" || next === "?") {
      const comment = html.startsWith("<!--", lt);
      const end = comment ? html.indexOf("-->", lt + 4) : html.indexOf(">", lt);
      at = end < 0 ? html.length : end + (comment ? 3 : 1);
      continue;
    }
    if (!/[a-zA-Z/]/.test(next)) {
      addText("<");
      at = lt + 1;
      continue;
    }
    TAG.lastIndex = lt;
    let m = TAG.exec(html);
    if (!m) {
      // A quote that never closes: the tag ends at the next ">" then.
      const end = html.indexOf(">", lt);
      if (end < 0) {
        addText(html.slice(lt));
        break;
      }
      const inner = /^<(\/?)([a-zA-Z][^\s/>"']*)/.exec(html.slice(lt, Math.min(end, lt + 100)));
      at = end + 1;
      if (!inner) continue;
      m = Object.assign([html.slice(lt, end + 1), inner[1], inner[2], ""], { index: lt, input: html }) as unknown as RegExpExecArray;
    } else {
      at = TAG.lastIndex;
    }
    const name = m[2].toLowerCase();
    if (m[1]) {
      for (let i = open.length - 1; i > 0; i--) {
        if (open[i].name === name) {
          open.length = i;
          break;
        }
      }
      continue;
    }
    const rule = ENDS[name];
    if (rule) {
      for (let i = open.length - 1; i > 0 && !rule.within.has(open[i].name); i--) {
        if (rule.ends.has(open[i].name)) open.length = i;
      }
    }
    if (RAW.has(name)) {
      const close = new RegExp(`</${name}(?=[\\s/>])[^>]*>|$`, "gi");
      close.lastIndex = at;
      at = close.exec(html) ? close.lastIndex : html.length;
      continue;
    }
    const attrs = new Map<string, string>();
    for (const a of m[3].matchAll(ATTRIBUTE)) {
      const key = a[1].toLowerCase();
      if (!attrs.has(key)) attrs.set(key, decode(a[2] ?? a[3] ?? a[4] ?? ""));
    }
    const parent = open[open.length - 1];
    if (open.length > MAX_DEPTH && !VOID.has(name)) continue;
    const element: Element = { name, attrs, children: [], parent };
    parent.children.push(element);
    if (!VOID.has(name)) open.push(element);
  }
  return root;
}

const HEADING = /^h([1-6])$/;
const BLOCK = new Set("p blockquote article div section ol ul li dl dt dd table thead tbody tfoot tr td th h1 h2 h3 h4 h5 h6".split(" "));
const isBlock = (c: Child | undefined) => isElement(c) && BLOCK.has(c.name);
const isBlockOrPre = (c: Child | undefined) => isElement(c) && (BLOCK.has(c.name) || c.name === "pre");

function find(element: Element, names: Set<string>, found: Element[] = []): Element[] {
  for (const c of element.children) {
    if (!isElement(c)) continue;
    if (names.has(c.name)) found.push(c);
    find(c, names, found);
  }
  return found;
}

interface Context { inline: boolean; plain: boolean; pre: boolean; list: boolean; lists: number }

/** Leaves a non-breaking space alone, unlike trim(). */
const trimAscii = (s: string) => s.replace(/^[ \t\r\n]+/, "").replace(/(?<![ \t\r\n])[ \t\r\n]+$/, "");
const oneLine = (s: string) => s.replace(/[\t \r\n]+/g, " ");
const eachLine = (s: string, indent: string) => s.split("\n").map((l) => (l ? indent + l : "")).join("\n");

/** Puts marks around a text and leaves its outer spaces outside: "<b> x</b>" is " **x**". */
function around(text: string, before: string, after = before): string {
  const inner = text.trim();
  return inner ? `${text.startsWith(" ") ? " " : ""}${before}${inner}${after}${text.endsWith(" ") ? " " : ""}` : "";
}

/** Where an element stands in its parent: its place among all children, and the number of list items before it. */
interface Place { index: number; items: number }

function render(node: Element, context: Context, place: Place): string {
  const { name, children } = node;
  const inside: Context = {
    inline: context.inline || HEADING.test(name) || name === "td" || name === "th",
    plain: context.plain || ["pre", "code", "kbd", "samp"].includes(name),
    pre: context.pre || name === "pre",
    list: context.list || name === "li",
    lists: context.lists + (name === "ul" ? 1 : 0),
  };
  const parts: string[] = [];
  let items = 0;
  children.forEach((child, i) => {
    const [before, after] = [children[i - 1], children[i + 1]];
    if (isElement(child)) {
      parts.push(render(child, inside, { index: i, items }));
      if (child.name === "li") items++;
      return;
    }
    const atEdge = BLOCK.has(name) && (i === 0 || i === children.length - 1);
    if (child.trim() === "" && (atEdge || isBlockOrPre(before) || isBlockOrPre(after))) return;
    let text = child;
    if (!inside.pre) text = text.replace(/[\t \r\n]+/g, (space) => (/[\r\n]/.test(space) ? "\n" : " "));
    if (!inside.plain) text = text.replace(/[*_]/g, "\\$&");
    if (isBlockOrPre(before) || (BLOCK.has(name) && i === 0)) text = text.replace(/^[ \t\r\n]+/, "");
    if (isBlockOrPre(after) || (BLOCK.has(name) && i === children.length - 1)) text = text.trimEnd();
    parts.push(text);
  });
  let text: string;
  if (inside.pre) {
    text = parts.join("");
  } else {
    // Between two parts the larger number of line breaks counts, and never more than two.
    const out: string[] = [];
    let breaks = 0;
    let started = false;
    for (const part of parts) {
      if (part === "") continue;
      const lead = part.length - part.replace(/^\n+/, "").length;
      const body = part.slice(lead).replace(/(?<!\n)\n+$/, "");
      const trail = lead === part.length ? 0 : part.length - lead - body.length;
      const joined = breaks > 0 && lead > 0 ? Math.min(2, Math.max(breaks, lead)) : breaks + lead;
      if (body === "") {
        breaks = joined;
        continue;
      }
      out.push("\n".repeat(started ? joined : breaks + lead > 2 && breaks > 0 ? 2 : joined), body);
      started = true;
      breaks = trail;
    }
    text = out.join("") + "\n".repeat(breaks);
  }
  return finish(node, text, context, place);
}

/** Links that a page may run as a script are dropped, as markitdown does. */
const safeLink = (href: string) => {
  const scheme = /^\s*([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(href.replace(/[\u0000-\u0020]/g, ""))?.[1].toLowerCase();
  return scheme === undefined || ["http", "https", "file"].includes(scheme);
};
/** Spaces and brackets in the path would end the link early. Only the path changes, and what is already escaped stays. */
function escapePath(href: string): string {
  const url = href.replace(/^[\u0000-\u0020]+/, "").replace(/[\t\r\n]/g, "");
  const start = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:)?(?:\/\/[^/?#]*)?/.exec(url)![0];
  const end = url.slice(start.length).search(/[?#]/);
  const path = end < 0 ? url.slice(start.length) : url.slice(start.length, start.length + end);
  const escaped = path.replace(/%[0-9a-fA-F]{2}|[^\w.~/;=-]+/g, (part) =>
    /^%[0-9a-fA-F]{2}$/.test(part) ? part : Array.from(new TextEncoder().encode(part), (byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`).join(""));
  return start + escaped + url.slice(start.length + path.length);
}
const titled = (target: string, title: string | undefined) => (title ? `${target} "${title.replace(/"/g, '\\"')}"` : target);

function finish(node: Element, text: string, { inline, plain, list, lists }: Context, place: Place): string {
  const { name, attrs, parent } = node;
  const block = (s: string) => (inline ? ` ${s} ` : s ? `\n\n${s}\n\n` : "");
  const level = HEADING.exec(name);
  if (level) return inline ? text : `\n\n${"#".repeat(Number(level[1]))} ${oneLine(text.trim())}\n\n`;
  switch (name) {
    case "b":
    case "strong":
      return plain ? text : around(text, "**");
    case "i":
    case "em":
      return plain ? text : around(text, "*");
    case "del":
    case "s":
      return plain ? text : around(text, "~~");
    case "code":
    case "kbd":
    case "samp": {
      if (plain) return text;
      const longest = (text.match(/`+/g) ?? []).reduce((n, run) => Math.max(n, run.length), 0);
      const marks = "`".repeat(longest + 1);
      return longest ? around(text, `${marks} `, ` ${marks}`) : around(text, marks);
    }
    case "a": {
      if (plain) return text;
      const raw = attrs.get("href");
      if (!raw || !safeLink(raw)) return raw === undefined || text.trim() === "" ? around(text, "") : text;
      const href = escapePath(raw);
      if (text.trim().replace(/\\_/g, "_") === href && !attrs.get("title")) return `<${href}>`;
      return around(text, "[", `](${titled(href, attrs.get("title"))})`);
    }
    case "img": {
      const alt = (attrs.get("alt") ?? "").replace(/\n/g, " ");
      // Pages that load pictures late keep the address in data-src and a dummy, or nothing, in src.
      const dummy = /^(?:data:|$)/i.test(attrs.get("src") ?? "");
      const src = (dummy && attrs.get("data-src")) || (attrs.get("src") ?? "");
      return `![${alt}](${titled(/^data:/i.test(src) ? `${src.split(",")[0]}...` : src, attrs.get("title"))})`;
    }
    case "input":
      return attrs.get("type")?.toLowerCase() === "checkbox" ? (attrs.has("checked") ? "[x] " : "[ ] ") : "";
    case "video": {
      if (inline) return text;
      const raw = attrs.get("src") || find(node, new Set(["source"])).map((c) => attrsOf(c, "src")).find(Boolean) || "";
      // The address of a video becomes a link that is clicked, so the rules for links hold.
      const src = safeLink(raw) ? escapePath(raw) : "";
      const poster = escapePath(attrs.get("poster") ?? "");
      if (src) return poster ? `[![${text}](${poster})](${src})` : `[${text}](${src})`;
      return poster ? `![${text}](${poster})` : text;
    }
    case "sub":
    case "sup":
      return plain ? text : around(text, "");
    case "br":
      return inline ? " " : "  \n";
    case "hr":
      return "\n\n---\n\n";
    case "q":
      return `"${text}"`;
    case "p":
      return block(trimAscii(text));
    case "div":
    case "article":
    case "section":
    case "dl":
      return block(text.trim());
    case "figcaption":
    case "table":
      return `\n\n${text.trim()}\n\n`;
    case "caption":
      return `${text.trim()}\n\n`;
    case "blockquote": {
      const quoted = trimAscii(text);
      if (inline) return ` ${quoted} `;
      return quoted ? `\n${quoted.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n")}\n\n` : "\n";
    }
    case "pre":
      return text ? `\n\n\`\`\`\n${text.replace(/^[ \n]*\n/, "").replace(/(?<![ \n])[ \n]+$/, "")}\n\`\`\`\n\n` : "";
    case "dt":
      return inline ? ` ${oneLine(text.trim())} ` : text.trim() ? `\n\n${oneLine(text.trim())}\n` : "\n";
    case "dd":
      return inline ? ` ${text.trim()} ` : text.trim() ? `:${eachLine(text.trim(), "    ").slice(1)}\n` : "\n";
    case "ul":
    case "ol": {
      if (list) return `\n${text.trimEnd()}`;
      const siblings = parent?.children ?? [];
      // Two texts never stand side by side, so this looks at two siblings at most.
      let i = place.index + 1;
      while (i < siblings.length && !isElement(siblings[i]) && (siblings[i] as string).trim() === "") i++;
      const next: Child | undefined = siblings[i];
      const separate = next !== undefined && !(isElement(next) && (next.name === "ul" || next.name === "ol"));
      return `\n\n${text}${separate ? "\n" : ""}`;
    }
    case "li": {
      const item = text.trim();
      if (!item) return "\n";
      let bullet = `${"*+-"[(Math.max(1, lists) - 1) % 3]} `;
      if (parent?.name === "ol") {
        const start = /^\d{1,9}$/.test(attrsOf(parent, "start")) ? Number(attrsOf(parent, "start")) : 1;
        bullet = `${start + place.items}. `;
      }
      return `${bullet}${eachLine(item, " ".repeat(bullet.length)).slice(bullet.length)}\n`;
    }
    case "td":
    case "th":
      return ` ${text.trim().replace(/\n/g, " ")}${" |".repeat(span(node))}`;
    case "tr":
      return tableRow(node, text);
    default:
      return text;
  }
}

const attrsOf = (node: Element, key: string) => node.attrs.get(key) ?? "";
const span = (cell: Element) => (/^\d+$/.test(attrsOf(cell, "colspan")) ? Math.max(1, Math.min(1000, Number(attrsOf(cell, "colspan")))) : 1);

function tableRow(row: Element, text: string): string {
  const parent = row.parent!;
  if (parent.children.find(isElement) !== row) return `|${text}\n`;
  const cells = find(row, new Set(["td", "th"]));
  const columns = cells.reduce((n, c) => n + span(c), 0);
  const rule = `| ${Array(columns).fill("---").join(" | ")} |\n`;
  const heads = cells.every((c) => c.name === "th") || (parent.name === "thead" && find(parent, new Set(["tr"])).length === 1);
  if (heads) return `|${text}\n${rule}`;
  const headMissing = parent.name !== "tbody" || find(parent.parent!, new Set(["thead"])).length === 0 || parent.parent!.children.find(isElement) === parent;
  // Markdown has no table without a header, so an empty one is written.
  return `${headMissing ? `| ${Array(columns).fill("").join(" | ")} |\n${rule}` : ""}|${text}\n`;
}

export function htmlToMarkdown(html: string): string {
  const root = parse(html);
  const body = find(root, new Set(["body"]))[0] ?? root;
  return render(body, { inline: false, plain: false, pre: false, list: false, lists: 0 }, { index: 0, items: 0 }).trim();
}
