// @ts-check
// Parse the exported rich-response syntax as data. Never run its JavaScript or callbacks.
import { parse, parseExpressionAt, tokenizer } from "acorn";
import { codeFence } from "./scraper-format.js";

const options = { ecmaVersion: "latest" };
const tags = new Set("box card row col column stack grid grid-item flow flow-item title text caption badge label bold italic underline strikethrough code math icon divider spacer list list-item table table-section table-row table-cell WritingBlock CodeBlock Chart chart Entity Link Cite FileCite MemoryCite AsyncImage AsyncImageGroup AsyncVideo Image MapWidgetV2 svg g rect circle path line polyline polygon defs marker textPath radio-group radio checkbox select input textarea slider segmented-control button form carousel carousel-item carousel-media-item popover popover-trigger popover-content pressable blockquote escape AppBlock".split(" "));
const layout = /^(box|card|row|col|column|stack|grid|grid-item|flow|flow-item|title|text|caption|badge|icon|divider|spacer|list|table|svg|chart)$/;
const signal = /(?:<(?:(?:WritingBlock|CodeBlock|Chart|Entity|Link|Cite|FileCite|MemoryCite|AsyncImage(?:Group)?|MapWidgetV2|AppBlock)\b|(?:box|card|row|col|grid|grid-item|list|table|title|text|caption|badge|icon|svg)\s[^>]*(?:gap|align|radius|size|color|weight|columns|marker|viewBox|padding|variant|border)\b)|\{@body\b|\{#(?:each|if)\b|<table-row\b|<list-item\b)/;
// Use inert custom tags for components that otherwise collide with real HTML semantics.
const wrapperNames = Object.fromEntries("box card row col column stack grid grid-item flow flow-item list chart carousel carousel-item carousel-media-item popover pressable radio-group".split(" ").map(name => [name,name]));
Object.assign(wrapperNames, { col:"rich-col", WritingBlock:"writing-block", CodeBlock:"code-block", AppBlock:"app-block", Chart:"chart", MapWidgetV2:"map-widget-v2", svg:"rich-svg", table:"rich-table", form:"rich-form", blockquote:"rich-blockquote", AsyncImage:"async-image", AsyncImageGroup:"async-image-group", AsyncVideo:"async-video" });
const wrappersSet = new Set(Object.values(wrapperNames));
const wrapperSignal = /<[a-z][a-z-]* data-markdown>/;
const forbidden = new Set(["__proto__", "constructor", "prototype"]);
const own = (o, k) => o != null && !forbidden.has(String(k)) && Object.hasOwn(o, k);
const unsupported = () => { throw new Error("Unsupported rich response expression"); };
const safeURL = (s) => /^(?:https?:\/\/|mailto:|tel:)/i.test(String(s)) ? String(s).replace(/[<>\s]/g, encodeURIComponent) : "";
const urlMarkdown = (title, url) => "[" + title + "](<" + url + ">)";
const plain = (s) => String(s ?? "").replace(/[\\`*_[\]<>]/g, "\\$&");
const cell = (s) => String(s).trim().replace(/\r?\n+/g, " ").replace(/\|/g, "\\|");
const arrow = { "arrow-down": "↓", "arrow-up": "↑", "arrow-left": "←", "arrow-right": "→", "arrow-down-up": "↕", "arrow-up-down": "↕", "arrow-left-right": "↔", "arrow-right-left": "↔", check: "✓", "check-circle": "✓", "circle-check": "✓", x: "✗", "alert-triangle": "Warning:", "triangle-alert": "Warning:" };

function closingBrace(s, start) {
  // Acorn's tokenizer handles nested braces, quotes, comments and template interpolation.
  const stream = tokenizer(s.slice(start), options);
  let depth = 0;
  for (const token of stream) {
    const type = token.type.label;
    if (type === "{" || type === "\x24{") depth++;
    if (type === "}" && depth-- === 0) return start + token.start;
  }
  throw new Error("Unclosed expression");
}

function directive(s, i) {
  const m = /^\{(@body|@module|#each|#if|:else\s+if|:else|\/each|\/if)\b\s*/.exec(s.slice(i));
  if (!m) return null;
  const end = closingBrace(s, i + m[0].length);
  return { kind: m[1], value: s.slice(i + m[0].length, end).trim(), end: end + 1 };
}

function tagAt(s, i) {
  const m = /^<(\/?)([A-Za-z][\w:-]*)(?=[\s/>])/.exec(s.slice(i));
  if (!m) return null;
  const attrs = Object.create(null);
  let p = i + m[0].length;
  for (;;) {
    p += /^\s*/.exec(s.slice(p))[0].length;
    if (s.startsWith("/>", p) || s[p] === ">") return { name: m[2], close: !!m[1], self: s[p] === "/", attrs, end: p + (s[p] === "/" ? 2 : 1) };
    const key = /^[\w:-]+/.exec(s.slice(p));
    if (!key) return null;
    p += key[0].length;
    p += /^\s*/.exec(s.slice(p))[0].length;
    let value = true;
    if (s[p] === "=") {
      p++;
      p += /^\s*/.exec(s.slice(p))[0].length;
      if (s[p] === "{") {
        const end = closingBrace(s, p + 1);
        value = { expression: s.slice(p + 1, end) };
        p = end + 1;
      } else if (s[p] === '"' || s[p] === "'") {
        const q = s[p++];
        const start = p;
        while (p < s.length && s[p] !== q) p += s[p] === "\\" ? 2 : 1;
        if (p >= s.length) return null;
        value = s.slice(start, p++).replace(/\\(["'\\])/g, "$1");
      } else {
        const bare = /^[^\s<>]+?(?=\s|\/?>)/.exec(s.slice(p));
        if (!bare) return null;
        value = bare[0];
        p += value.length;
      }
    }
    attrs[key[0]] = value;
  }
}

function literalEnd(s, i, nested) {
  if (i === 0 || s[i - 1] === "\n") {
    const f = /^ {0,3}(`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(s.slice(i));
    if (f) {
      const close = new RegExp("^ {0,3}" + f[1][0] + "{" + f[1].length + ",}[ \\t]*(?:\\n|$)", "m");
      const match = close.exec(s.slice(i + f[0].length));
      return match ? i + f[0].length + match.index + match[0].length : s.length;
    }
    if (!nested && /^(?: {4}|\t)\S/.test(s.slice(i))) {
      return i + /^[^\n]*(?:\n|$)/.exec(s.slice(i))[0].length;
    }
  }
  if (s[i] === "`") {
    const run = /^`+/.exec(s.slice(i))[0];
    const close = new RegExp("(?<!`)" + run + "(?!`)").exec(s.slice(i + run.length));
    return close ? i + run.length + close.index + run.length : i + run.length;
  }
  if (s[i] === "\\") return Math.min(s.length, i + 2);
  return i;
}

// A normalized block is opaque Markdown, not another rich program. Recognize
// only our exact marker on a standalone line and skip code fences when finding its end.
function markdownBlockAt(s, i, t) {
  if (!t || t.close || t.self || !wrappersSet.has(t.name) || s.slice(i,t.end) !== "<"+t.name+" data-markdown>" ||
      i > 0 && s[i-1] !== "\n" || !/^\r?\n\r?\n/.test(s.slice(t.end))) return null;
  let p = t.end + /^\r?\n\r?\n/.exec(s.slice(t.end))[0].length;
  const start = p, close = "</"+t.name+">";
  while (p < s.length) {
    const end = literalEnd(s,p,false);
    if (end > p) { p = end; continue; }
    const newline = s.indexOf("\n",p);
    const lineEnd = newline < 0 ? s.length : newline;
    if (s.slice(p,lineEnd).replace(/\r$/, "") === close && /\r?\n\r?\n$/.test(s.slice(start,p))) {
      return { kind:"markdown-wrapper", value:s.slice(start,p).trim(), raw:s.slice(i,p+close.length), end:p+close.length };
    }
    p = newline < 0 ? s.length : newline+1;
  }
  return null;
}

function parseRich(s, trusted) {
  let i = 0, count = 0;
  const parseNodes = (nested = false, stop = null, depth = 0) => {
    if (depth > 80) unsupported();
    const nodes = [];
    let start = i;
    const flush = () => { if (i > start) nodes.push({ kind: "text", value: s.slice(start, i) }); };
    while (i < s.length) {
      if (++count > 2_000_000) unsupported();
      const end = literalEnd(s, i, nested);
      if (end > i) { i = end; continue; }
      let d = null, t = null;
      if (s[i] === "{") {
        try { d = directive(s, i); } catch { /* malformed markup stays literal */ }
      }
      if (s[i] === "<") {
        try { t = tagAt(s, i); } catch { /* malformed markup stays literal */ }
      }
      if (stop && stop(d, t)) { flush(); return nodes; }
      if (!nested && t) {
        const block = markdownBlockAt(s,i,t);
        if (block) {
          flush(); nodes.push(block); i = start = block.end; continue;
        }
      }
      if (d?.kind === "@body" || d?.kind === "@module") {
        flush(); nodes.push({ ...d, raw: s.slice(i, d.end) }); i = start = d.end; continue;
      }
      if (d?.kind === "#each" || d?.kind === "#if") {
        flush();
        const from = i;
        i = d.end;
        const children = parseNodes(true, (x) => x && (x.kind === (d.kind === "#each" ? "/each" : "/if") || d.kind === "#if" && x.kind.startsWith(":else")), depth + 1);
        const branches = [{ test: d.value, children }];
        let next = directive(s, i);
        while (d.kind === "#if" && next?.kind.startsWith(":else")) {
          i = next.end;
          const branch = parseNodes(true, (x) => x && (x.kind === "/if" || x.kind.startsWith(":else")), depth + 1);
          branches.push({ test: next.kind === ":else" ? "true" : next.value, children: branch });
          next = directive(s, i);
        }
        if (next?.kind !== (d.kind === "#each" ? "/each" : "/if")) throw new Error("Unclosed control block");
        i = next.end;
        nodes.push({ kind: d.kind, value: d.value, children, branches, raw: s.slice(from, i) });
        start = i; continue;
      }
      const strong = t && (trusted || t.name === "table" && /<table-row\b/.test(s.slice(i, i+10000)) || !layout.test(t.name) || Object.keys(t.attrs).some(k => /^(gap|align|radius|size|color|weight|columns|marker|viewBox|padding|variant|border|flex|background|justify)$/.test(k)));
      if (t && !t.close && (nested || tags.has(t.name) && strong)) {
        flush();
        const from = i;
        i = t.end;
        let children = [];
        if (!t.self) {
          if (["WritingBlock", "CodeBlock", "AppBlock", "escape"].includes(t.name)) {
            const close = "</" + t.name + ">";
            const at = s.indexOf(close, i);
            if (at < 0) throw new Error("Unclosed raw component");
            children = [{ kind: "text", value: s.slice(i, at) }];
            i = at + close.length;
          } else {
            children = parseNodes(true, (_, tag) => tag?.close && tag.name === t.name, depth + 1);
            const close = tagAt(s, i);
            if (!close?.close || close.name !== t.name) throw new Error("Unclosed component " + t.name);
            i = close.end;
          }
        }
        nodes.push({ kind: "tag", ...t, children, raw: s.slice(from, i) });
        start = i; continue;
      }
      if (nested && s[i] === "{" && !d) {
        let end;
        try { end = closingBrace(s, i + 1); } catch { /* literal brace */ }
        if (end !== undefined) {
          flush(); nodes.push({ kind: "expression", value: s.slice(i + 1, end), raw: s.slice(i, end + 1) });
          i = start = end + 1; continue;
        }
      }
      i++;
    }
    flush();
    return nodes;
  };
  return parseNodes();
}

// Only an explicit subset of AST nodes and methods is interpreted. No object-prototype
// traversal, arbitrary functions, assignments, host calls or runtime compilation.
function interpreter(metadata) {
  const root = Object.create(null);
  const defaults = Object.create(null);
  const state = metadata.view_state?.root ?? {};
  const callbacks = new WeakMap();
  let budget = 150_000;
  const step = () => { if (--budget < 0) unsupported(); };
  const bounded = (value) => {
    if (typeof value === "string" && value.length > 1_000_000 || Array.isArray(value) && value.length > 3000) unsupported();
    return value;
  };
  const child = (env) => Object.create(env);
  const lookup = (env, name) => {
    if (forbidden.has(name)) unsupported();
    for (let scope = env; scope; scope = Object.getPrototypeOf(scope)) if (own(scope, name)) return scope[name];
    if (name === "undefined") return undefined;
    unsupported();
  };
  const member = (o, k) => {
    if (forbidden.has(String(k))) unsupported();
    if (typeof o === "string" && k === "length" || Array.isArray(o) && k === "length") return o.length;
    if ((typeof o === "string" || Array.isArray(o)) && /^\d+$/.test(String(k))) return o[k];
    if (own(o, k)) return o[k];
    return undefined;
  };
  const call = (fn, args) => {
    const f = callbacks.get(fn);
    if (!f) unsupported();
    const env = child(f.env);
    f.node.params.forEach((p, i) => bind(p, args[i], env));
    return evaluate(f.node.body, env);
  };
  function bind(pattern, value, env) {
    if (pattern.type === "Identifier" && !forbidden.has(pattern.name)) env[pattern.name] = value;
    else if (pattern.type === "ArrayPattern" && Array.isArray(value)) pattern.elements.forEach((p, i) => { if (p) bind(p, value[i], env); });
    else unsupported();
  }
  function argsOf(nodes, env) {
    const result = [];
    for (const n of nodes) {
      if (n.type === "SpreadElement") {
        const a = evaluate(n.argument, env);
        if (!Array.isArray(a)) unsupported();
        result.push(...a);
      } else result.push(n === null ? null : evaluate(n, env));
      bounded(result);
    }
    return result;
  }
  function evaluate(n, env) {
    step();
    if (!n) return undefined;
    const e = (v) => evaluate(v, env);
    switch (n.type) {
      case "Literal": if (n.regex || n.bigint !== undefined) unsupported(); return n.value;
      case "Identifier": return lookup(env, n.name);
      case "ArrayExpression": return argsOf(n.elements, env);
      case "ObjectExpression": {
        const out = Object.create(null);
        for (const p of n.properties) {
          if (p.type !== "Property" || p.kind !== "init" || p.method) unsupported();
          const key = p.computed ? e(p.key) : p.key.name ?? p.key.value;
          if (forbidden.has(String(key))) unsupported();
          out[key] = e(p.value);
        }
        return out;
      }
      case "MemberExpression": return member(e(n.object), n.computed ? e(n.property) : n.property.name);
      case "ChainExpression": return e(n.expression);
      case "ConditionalExpression": return e(n.test) ? e(n.consequent) : e(n.alternate);
      case "LogicalExpression": {
        const a = e(n.left);
        return n.operator === "&&" ? a && e(n.right) : n.operator === "||" ? a || e(n.right) : a ?? e(n.right);
      }
      case "UnaryExpression": {
        const a = e(n.argument);
        if (n.operator === "!") return !a;
        if (n.operator === "+") return +a;
        if (n.operator === "-") return -a;
        return unsupported();
      }
      case "BinaryExpression": {
        const a = e(n.left), b = e(n.right);
        if (a !== null && typeof a === "object" || b !== null && typeof b === "object") unsupported();
        switch (n.operator) {
          case "+": return bounded(a + b);
          case "-": return a - b;
          case "*": return a * b;
          case "/": return a / b;
          case "%": return a % b;
          case "**": return a ** b;
          case "<": return a < b;
          case "<=": return a <= b;
          case ">": return a > b;
          case ">=": return a >= b;
          case "===": return a === b;
          case "!==": return a !== b;
          default: return unsupported();
        }
      }
      case "TemplateLiteral": return bounded(n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? String(e(n.expressions[i])) : "")).join(""));
      case "ArrowFunctionExpression": {
        if (n.async || n.body.type === "BlockStatement") unsupported();
        const fn = Object.create(null);
        callbacks.set(fn, { node: n, env });
        return fn;
      }
      case "CallExpression": {
        if (n.callee.type === "Identifier") return call(e(n.callee), argsOf(n.arguments, env));
        if (n.callee.type !== "MemberExpression" || n.callee.computed) unsupported();
        const method = n.callee.property.name, args = argsOf(n.arguments, env);
        const object = n.callee.object;
        if (object.type === "Identifier" && object.name === "Math" && ["round","floor","ceil","abs","min","max","sqrt","log","log2","log10","pow"].includes(method)) return Math[method](...args.map(Number));
        if (object.type === "Identifier" && object.name === "Array" && method === "from") {
          const input = args[0], length = Array.isArray(input) ? input.length : input?.length;
          if (!Number.isInteger(length) || length < 0 || length > 3000) unsupported();
          return Array.from({length}, (_,i) => args[1] ? call(args[1],[input[i],i]) : input[i]);
        }
        if (object.type === "Identifier" && object.name === "DIL" && method === "useState") return [args[0], undefined];
        const value = e(object);
        if (Array.isArray(value)) {
          if (method === "map") return bounded(value.map((v,i) => call(args[0], [v,i,value])));
          if (method === "filter") return value.filter((v,i) => call(args[0], [v,i,value]));
          if (method === "sort") return [...value].sort((a,b) => Number(call(args[0],[a,b])));
          if (method === "reduce") return args.length > 1 ? value.reduce((a,v,i) => call(args[0],[a,v,i,value]),args[1]) : value.reduce((a,v,i) => call(args[0],[a,v,i,value]));
          if (method === "slice") return value.slice(...args);
          if (method === "includes") return value.includes(args[0]);
          if (method === "join") return bounded(value.join(args[0]));
          if (method === "at") return value.at(args[0]);
        }
        if (typeof value === "string") {
          if (["includes","startsWith","endsWith","slice","substring","toLowerCase","toUpperCase","trim","localeCompare"].includes(method)) return bounded(value[method](...args));
          if (method === "split") return bounded(value.split(...args));
        }
        if (typeof value === "number") {
          if (method === "toFixed") return value.toFixed(args[0]);
          if (method === "toLocaleString") return value.toLocaleString("en-US");
        }
        return unsupported();
      }
      default: return unsupported();
    }
  }
  const expression = (s, env) => {
    const node = parseExpressionAt(s, 0, options);
    if (s.slice(node.end).trim()) unsupported();
    return evaluate(node, env);
  };
  // Captured server bindings are data only; never use compiled UI code.
  const bindings = metadata.model_dil_v2?.appData?.opGenui?.modelDataBindings;
  if (bindings && typeof bindings === "object") for (const [k,v] of Object.entries(bindings)) if (!forbidden.has(k)) root[k] = v;
  const declare = (s, env) => {
    const program = parse(s, options);
    for (const statement of program.body) {
      if (statement.type !== "VariableDeclaration" || statement.kind !== "const") unsupported();
      for (const d of statement.declarations) {
        const value = evaluate(d.init, env);
        if (d.id.type === "ArrayPattern" && d.init?.type === "CallExpression" && d.init.callee.object?.name === "DIL" && d.init.callee.property?.name === "useState") {
          const name = d.id.elements[0]?.name;
          if (name) {
            defaults[name] = value[0];
            if (own(state, name)) value[0] = state[name];
          }
        }
        bind(d.id, value, env);
      }
    }
  };
  return { root, defaults, child, expression, declare, step };
}

const display = (v) => v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
const tidy = (s) => s.trim();
const join = (items, sep = "\n\n") => items.map(tidy).filter(Boolean).join(sep);
const list = (items, numbered = false) => items.filter(Boolean).map((s,i) => {
  const marker = numbered ? (i + 1) + ". " : "- ";
  return marker + s.trim().replace(/\n/g, "\n" + " ".repeat(marker.length));
}).join("\n");
const table = (rows) => {
  if (!rows.length) return "";
  const width = rows[0].length;
  if (!width || rows.some(r => r.length !== width)) return rows.map(r => r.join(" — ")).join("\n\n");
  const row = (r) => "| " + r.map(cell).join(" | ") + " |";
  return [row(rows[0]), row(Array(width).fill("---")), ...rows.slice(1).map(row)].join("\n");
};
const label = (v) => plain(display(v));
const refId = (r) => typeof r === "string" ? r : r && "turn" + r.turn_index + r.ref_type + r.ref_index;
function sources(metadata) {
  const found = new Map();
  const results = metadata.model_dil_v2?.appData?.opGenui?.componentResults ?? {};
  const add = (item) => {
    if (!safeURL(item?.url)) return;
    for (const id of [item.ref_id,item.ref,item.reference_id,...(item.refs ?? [])].map(refId).filter(Boolean)) found.set(id,item);
  };
  for (const group of metadata.search_result_groups ?? []) for (const item of group.entries ?? []) add(item);
  for (const r of metadata.content_references ?? []) for (const item of r.items ?? []) add(item);
  for (const r of Object.values(results)) if (r.status === "resolved") for (const item of r.state?.items ?? []) add(item);
  return found;
}

/** Convert supported rich markup to portable Markdown. Unsupported regions remain inert source.
 * Ordinary prose, literal code and user-authored XML are not globally rewritten. */
export function richToMarkdown(source, metadata = {}, { wrappers = true, legacySpacing = false } = {}) {
  if (typeof source !== "string" || !(signal.test(source) || wrapperSignal.test(source))) return source;
  if (source.length > 1_000_000) return source;
  let nodes;
  try { nodes = parseRich(source, !!metadata.model_dil_v2); }
  catch { return source; } // A malformed document is safer left intact than truncated.
  if (nodes.every(n => n.kind === "text")) return source;
  const vm = interpreter(metadata);
  const declarations = [];
  const references = sources(metadata);
  const capturedMaps = (metadata.content_references ?? []).filter(r=>r.category==="map" && Array.isArray(r.data?.points));
  let outputBudget = 4_000_000;
  const pointKey = p => [p.ref,p.id,p.name,p.address,p.lat,p.long].map(v=>v??null);
  const resolvedMap = (points) => {
    const matches = capturedMaps.filter(r=>{
      try {
        const raw = r.matched_text?.match(/\uE202([\s\S]+)\uE201$/u)?.[1];
        const input = JSON.parse(raw).map_widget_v2?.points;
        return Array.isArray(input) && JSON.stringify(input.map(pointKey))===JSON.stringify(points.map(pointKey)) &&
          r.data.points.length === points.length;
      } catch { return false; }
    });
    return matches.length===1 ? matches[0].data.points : points;
  };
  const failed = [];
  const fallback = (raw) => "\n\n**Unresolved rich content**\n\n" + codeFence([...declarations, raw].join("\n"), "text") + "\n\n";
  const attr = (node, k, env = node.env) => {
    const v = node.attrs[k];
    return v && typeof v === "object" && own(v,"expression") ? vm.expression(v.expression, env) : v;
  };
  function expand(nodes, env) {
    const out = [];
    for (const n of nodes) {
      vm.step();
      if (n.kind === "@body" || n.kind === "@module") {
        declarations.push(n.raw);
        try { vm.declare(n.value, env); } catch { failed.push(n.raw); }
      } else if (n.kind === "#each") {
        const m = /^(.*?)\s+as\s+([A-Za-z_$][\w$]*)(?:\s*,\s*([A-Za-z_$][\w$]*))?$/s.exec(n.value);
        if (!m) unsupported();
        const items = vm.expression(m[1], env);
        if (!Array.isArray(items) || items.length > 3000) unsupported();
        items.forEach((v,i) => {
          const local = vm.child(env);
          local[m[2]] = v;
          if (m[3]) local[m[3]] = i;
          out.push(...expand(n.children, local));
        });
      } else if (n.kind === "#if") {
        const branch = n.branches.find(b => vm.expression(b.test, env));
        if (branch) out.push(...expand(branch.children, env));
      } else if (n.kind === "expression") {
        const value = vm.expression(n.value, env);
        if (value === undefined) unsupported();
        const valueText = label(value);
        if ((outputBudget -= valueText.length) < 0) unsupported();
        out.push({ kind:"text", value: valueText });
      } else if (n.kind === "tag") out.push({ ...n, env, children: expand(n.children, env) });
      else out.push(n);
    }
    return out.reduce((acc,n) => {
      if (n.kind === "text" && acc.at(-1)?.kind === "text") acc[acc.length-1] = {kind:"text",value:acc.at(-1).value+n.value};
      else acc.push(n);
      return acc;
    },[]);
  }
  const meaningful = (ns) => ns.filter(n => n.kind !== "text" || n.value.trim());
  const descendants = (ns, name) => ns.flatMap(n => n.kind !== "tag" ? [] : n.name === name ? [n] : descendants(n.children, name));
  const content = (ns, sep = "\n\n") => join(ns.map(render), sep);
  const inline = (ns) => content(ns, " ");
  function render(n) {
    if (n.kind === "text") return n.value.replace(/^([ \t]+)(?=\S)/gm, (indent,_,offset) => offset === 0 ? "" : indent);
    const a = (k) => attr(n,k);
    const c = n.children;
    const text = () => content(c);
    const flat = () => inline(c);
    switch (n.name) {
      case "WritingBlock": return c.map(v => v.value).join("").trim().replace(/^(#{1,2}) (User|Assistant|ChatGPT|Claude|Gemini|Codex|System|Tool|human|assistant)[ \t]*$/gm, "\\$1 $2");
      case "CodeBlock": return codeFence(c.map(v=>v.value).join("").replace(/^\n/,""), display(a("language")).replace(/[^\w+#.-]/g,""));
      case "escape": return label(c.map(v=>v.value).join(""));
      case "AppBlock": return fallback(n.raw);
      case "title": return "**" + flat() + "**";
      case "text": case "caption": case "label": return flat() || label(a("label") ?? a("value"));
      case "bold": return "**" + flat() + "**";
      case "italic": return "*" + flat() + "*";
      case "underline": return flat();
      case "strikethrough": return "~~" + flat() + "~~";
      case "code": return "`" + flat() + "`";
      case "math": return display(a("value")) || flat();
      case "icon": return arrow[a("name")] ?? "";
      case "divider": case "spacer": case "MemoryCite": return "";
      case "badge": return flat() || label(a("label"));
      case "Entity": return label(a("value") ?? a("query")) + (a("disambig") ? " (" + label(a("disambig")) + ")" : "");
      case "Link": {
        const url = safeURL(a("url")), title = flat() || label(a("title")) || url;
        return url ? urlMarkdown(title, url) : title;
      }
      case "Cite": case "FileCite": {
        const refs = a("refs") ?? [a("ref") ?? a("ref_id")];
        if (!Array.isArray(refs)) return fallback(n.raw);
        const links = refs.map(ref => references.get(ref)).filter(Boolean).map(item =>
          urlMarkdown(label(item.source_label ?? item.attribution ?? item.title ?? "Source"),safeURL(item.url)));
        return [...new Set(links)].join(", ") + (refs.filter(Boolean).some(ref=>!references.has(ref)) ? (links.length ? ", " : "") + "[Source reference unavailable]" : "");
      }
      case "AsyncImage": case "AsyncImageGroup": case "Image": case "AsyncVideo": {
        const alt = a("alt");
        return alt ? "Image: " + label(alt) : "";
      }
      case "list": return list(descendants(c,"list-item").map(textOf), a("marker") === "number");
      case "list-item": return text();
      case "table": return table(descendants(c,"table-row").map(r => descendants(r.children,"table-cell").map(textOf)));
      case "table-row": case "table-cell": case "table-section": return text();
      case "Chart": case "chart": {
        const d = a("content") ?? a("data");
        if (!d || !Array.isArray(d.data)) return fallback(n.raw);
        const series = d.series ?? [];
        const x = d.xKey ?? d.nameKey;
        const columns = series.length ? series : [{ dataKey:d.valueKey, label:d.valueKey }];
        if (!x || columns.some(s=>!s.dataKey)) return fallback(n.raw);
        const rows = [[d.xAxisLabel ?? x,...columns.map(s=>s.label ?? s.dataKey)],...d.data.map(r=>[display(r[x]),...columns.map(s=>r[s.dataKey] == null ? "" : (s.valuePrefix ?? "")+display(r[s.dataKey])+(s.valueSuffix ?? ""))])];
        return join([d.meta?.title ?? d.title ?? "",table(rows),d.meta?.footer ?? ""]);
      }
      case "MapWidgetV2": {
        const points = a("points");
        if (!Array.isArray(points)) return fallback(n.raw);
        // Exact captured point identity, not an inferred correspondence by position.
        const resolved = resolvedMap(points);
        const names = resolved.map(p => p.name ? [p.name,p.address].filter(Boolean).join(" — ") : p.address ?? (p.lat != null && p.long != null ? p.lat + ", " + p.long : "Location reference unavailable"));
        const groups = a("groups");
        const route = Array.isArray(groups) ? groups.map(g=>join([label(g.title),list((g.locations??[]).map(l=>[l.point_id, l.notes,l.arrival_time].filter(Boolean).join(" — ")),true)])) : [];
        return join([label(a("title")),label(a("narrative")),list(names),...route]);
      }
      case "svg": {
        const labels = descendants(c,"text").map(textOf).filter(Boolean);
        return labels.length ? "Diagram labels (visual relationships not reproduced):\n\n" + list(labels) : "Diagram (visual details not reproduced).";
      }
      case "radio-group": {
        const selected = a("value") ?? a("defaultValue");
        const expr = n.attrs.value?.expression;
        const m = expr && /^(\w+)(?:\[(.+)\])?$/.exec(expr);
        let recommended = a("defaultValue");
        if (m && own(vm.defaults,m[1])) recommended = m[2] ? vm.defaults[m[1]]?.[vm.expression(m[2],n.env)] : vm.defaults[m[1]];
        return list(descendants(c,"radio").map(r => {
          const val = attr(r,"value");
          const recorded = m && own(metadata.view_state?.root,m[1]);
          return textOf(r) + (val === recommended ? " (recommended)" : "") + (val === selected && (recorded || recommended === undefined) ? " (selected)" : "");
        }));
      }
      case "radio": return text();
      case "checkbox": return (a("checked") ?? a("defaultChecked") ? "[x] " : "[ ] ") + (flat() || label(a("label")));
      case "select": case "segmented-control": {
        const opts = a("options");
        const selected = a("value") ?? a("defaultValue");
        return Array.isArray(opts) ? list(opts.map(o=>label(o.label ?? o.value ?? o)+( (o.value ?? o) === selected ? " (selected)" : ""))) : label(selected);
      }
      case "input": case "textarea": return label(a("value") || a("defaultValue") || a("placeholder"));
      case "slider": return label(a("value") ?? a("defaultValue"));
      case "button": return ""; // No action is performed by an archive.
      case "row": return join(meaningful(c).map(k => {
        if (["box","col","column","stack"].includes(k.name) && k.children.every(x=>x.kind==="text" || ["text","caption","title","badge","icon"].includes(x.name))) return join(meaningful(k.children).map(render), " — ");
        return render(k);
      }), " — ");
      case "grid": case "flow": return list(meaningful(c).map(render));
      case "grid-item": case "flow-item": case "card": case "box": case "col": case "column": case "stack": {
        const kids = meaningful(c).filter(k => !["divider","spacer"].includes(k.name));
        const groups = [];
        for (let i=0;i<kids.length;) {
          if (kids[i].name !== "row") { groups.push(render(kids[i++])); continue; }
          const rows = [];
          while (kids[i]?.name === "row") rows.push(render(kids[i++]));
          groups.push(rows.length > 1 ? list(rows) : rows[0]);
        }
        return join(groups);
      }
      case "blockquote": return text().split("\n").map(l=>"> "+l).join("\n");
      case "form": case "carousel": case "carousel-item": case "carousel-media-item": case "popover": case "popover-trigger": case "popover-content": case "pressable": return text();
      default: return tags.has(n.name) ? text() : join([label(a("title") ?? a("label")),text()]) || fallback(n.raw);
    }
  }
  function textOf(n) { return content(n.children, " "); }
  // Only the outer converted blocks are marked. No layout attributes, bindings,
  // callbacks, or nested markup are copied into the archival wrapper.
  const renderOuter = (n) => {
    if (n.kind === "markdown-wrapper") return wrappers ? n.raw : n.value;
    const value = render(n);
    const name = n.kind === "tag" && Object.hasOwn(wrapperNames,n.name) ? wrapperNames[n.name] : null;
    return wrappers && name && value.trim() ? "<"+name+" data-markdown>\n\n"+value.trim()+"\n\n</"+name+">" : value;
  };
  let result = "";
  const addBlock = (value) => {
    result = result.replace(/\n+$/, "") + (result.trim() ? "\n\n" : "") + value.trim() + "\n\n";
  };
  for (const n of nodes) {
    if (n.kind === "text") { result += result.endsWith("\n\n") ? n.value.replace(/^\n+/, "") : n.value; continue; }
    try {
      const rendered = expand([n],vm.root).map(renderOuter).filter(Boolean).join("\n\n");
      if (rendered) {
        if (n.kind === "tag" && ["Entity","Link","Cite","FileCite","badge","text","icon","MemoryCite"].includes(n.name)) result += rendered;
        else if (legacySpacing) result += result.endsWith("\n\n") ? rendered+"\n\n" : "\n\n"+rendered+"\n\n";
        else addBlock(rendered);
      }
    } catch { result += fallback(n.raw); }
  }
  if (failed.length && !result.includes("Unresolved rich content")) result += fallback("");
  return result.trim();
}

