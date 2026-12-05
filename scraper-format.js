/** Markdown primitives shared by the archive converters and their browser bookmarklets. */
export const yamlEscape = (value) =>
  JSON.stringify(String(value ?? "").replace(/\r\n?|\n/g, " ")).slice(1, -1);

export function conversationFilename(title, id, fallback, counts) {
  // Leave room for the duplicate suffix and extension in a 255-byte filename.
  const sanitize = (value) => String(value ?? "").replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
  const base = (sanitize(title) || sanitize(id) || fallback).slice(0, 230).trimEnd();
  const name = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base) ? `_${base}` : base;
  const count = Object.hasOwn(counts, name) ? counts[name] : 0;
  Object.defineProperty(counts, name, { value: count + 1, writable: true, configurable: true, enumerable: true });
  return `${name}${count ? ` (${count})` : ""}.md`;
}

/** Exports have UTC timestamps; the browser bookmarklets use browser-local offsets. */
export function isoDate(value) {
  if (value === null || value === undefined || value === "") return undefined;
  const numeric = Number(value);
  const date = new Date(Number.isFinite(numeric) ? numeric * (Math.abs(numeric) < 1e12 ? 1000 : 1) : value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function frontmatter(title, date, source) {
  return `---\ntitle: "${yamlEscape(title)}"\n${date ? `date: ${date}\n` : ""}source: "${yamlEscape(source)}"\n---\n\n`;
}

export function codeFence(value, language = "") {
  const code = String(value ?? "").replace(/\n+$/, "");
  let length = 3;
  for (const [run] of code.matchAll(/`+/g)) length = Math.max(length, run.length + 1);
  const tick = "`".repeat(length);
  return `${tick}${String(language || "").toLowerCase()}\n${code}\n${tick}`;
}

export function details(summary, body) {
  return `<details>\n<summary>${String(summary ?? "").replace(/\n/g, " ")}</summary>\n\n${body.trim()}\n\n</details>`;
}
