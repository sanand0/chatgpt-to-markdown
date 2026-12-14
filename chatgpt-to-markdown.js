import { promises as fs } from "node:fs";
import path from "node:path";
import { codeFence, conversationFilename, details, frontmatter, isoDate } from "./scraper-format.js";
import { richToMarkdown } from "./rich-to-markdown.js";
export { richToMarkdown };

function cleanUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete("utm_source");
    return parsed.toString();
  } catch {
    return url;
  }
}

const linkLabel = (value) => String(value).replace(/[\\[\]]/g, "\\$&").replace(/\s*\r?\n\s*/g, " ");
const assetId = (pointer) => pointer?.split("://").at(-1);
const localPath = (file) => file.split("/").map(encodeURIComponent).join("/").replace(/[()]/g, (c) => c === "(" ? "%28" : "%29");
const getAsset = (files, id) => files && Object.hasOwn(files, id) ? files[id] : undefined;
const assetLink = (label, filename) => filename ? `[${linkLabel(label)}](${localPath(filename)})` : label;

function renderCitations(text, references = []) {
  const cited = references.filter(({ items }) => items?.some(({ url }) => url));
  let position = 0;
  return String(text ?? "").replace(/cite([^]+)/g, () => {
    const sources = cited[position++]?.items ?? [];
    return [
      ...new Set(
        sources.filter(({ url }) => url).map(({ attribution, title, url }) =>
          `[${attribution || title || "source"}](${cleanUrl(url)})`
        ),
      ),
    ].join(", ");
  });
}

function exportCitations(text, references, assetFiles) {
  text = String(text ?? "");
  const markers = /(cite|filecite|url|entity)([^]+)/g;
  if (!text.includes("")) return text;
  const groups = references.filter(({ type, items }) => (!type || type === "grouped_webpages") && items?.some(({ url }) => url))
    .map(({ items }) => ({
      items,
      keys: new Set(items.flatMap(({ refs }) => (refs ?? []).map((ref) =>
        typeof ref === "string" ? ref : `turn${ref.turn_index}${ref.ref_type}${ref.ref_index}`
      ))),
    }));
  const count = [...text.matchAll(markers)].filter(([, kind]) => kind === "cite").length;
  const link = (label, url) => /^https?:\/\//i.test(url ?? "")
    ? `[${linkLabel(label)}](${cleanUrl(url).replace(/[()<>\s]/g, (c) => "%" + c.charCodeAt(0).toString(16))})` : "";
  let index = 0;
  return text.replace(markers, (marker, kind, payload) => {
    const keys = payload.split("");
    if (kind === "url") {
      if (keys.length !== 2) return marker;
      const [label, url] = keys;
      const direct = link(label, url);
      if (direct) return direct;
      const captured = new Set(references.filter((ref) => ref.type === "url" && ref.title === label)
        .map(({ alt }) => typeof alt === "string" && alt.match(/^\[[^\n]+\]\((https?:\/\/[^\n]+)\)$/i)?.[1])
        .filter(Boolean));
      return captured.size === 1 ? link(label, [...captured][0]) : linkLabel(label);
    }
    if (kind === "entity") {
      try {
        const value = JSON.parse(payload);
        if (Array.isArray(value) && typeof value[0] === "string" &&
            typeof value[1] === "string" && value[1].trim()) return linkLabel(value[1]);
      } catch { /* Keep unfamiliar entity payloads in the export. */ }
      return marker;
    }
    if (kind === "filecite") {
      const [key, range] = keys;
      const refs = references.filter(({ type, input_pointer: p }) => type === "file" && p &&
        key === `turn${p.message_index}file${p.file_index}`);
      const ids = new Set(refs.map(({ id }) => id));
      const ref = ids.size === 1 ? refs[0] : undefined;
      const label = ref?.name || key;
      const file = getAsset(assetFiles, ref?.id);
      const source = file ? assetLink(label, file) : link(label, ref?.cloud_doc_url) || linkLabel(label);
      return `File: ${source}${/^L\d+(?:-L\d+)?$/.test(range ?? "") ? ` (${range})` : ""}`;
    }
    const ordered = groups[index++];
    const exact = groups.filter(({ keys: ids }) => keys.every((key) => ids.has(key)));
    // Use IDs when they identify a group. Some exports renumber IDs between the
    // text and metadata, but still provide one ordered group per citation.
    const group = exact.includes(ordered) ? ordered : exact.length === 1 ? exact[0]
      : count === groups.length && !exact.length ? ordered : undefined;
    const items = group?.items ?? [];
    return [...new Set(items.map(({ attribution, title, url }) => link(attribution || title || "source", url)).filter(Boolean))].join(", ");
  });
}

function assetMarkdown(part, attachments, assetFiles, assetNames) {
  const id = assetId(part.asset_pointer);
  const attachment = attachments.find(({ id: other }) => id === other);
  const name = attachment?.name ?? getAsset(assetNames, id + ".dat") ?? id ?? "Image";
  const filename = getAsset(assetFiles, id);
  const dimensions = part.width && part.height ? ` (${part.width}x${part.height})` : "";
  const prompt = part?.metadata?.dalle?.prompt;
  return `${filename ? assetLink(name, filename) : "Image"}${dimensions}${prompt ? `: ${prompt}` : ""}`;
}

function bodyMarkdown(message, { assetFiles, assetNames }, live, rich, wrappers, voice) {
  const content = message.content;
  if (!content || content.content_type === "user_editable_context") return "";
  const attachments = message.metadata?.attachments ?? [];
  const rendered = new Set();
  const references = message.metadata?.content_references ?? [];
  const cite = (text) => {
    const assistant = message.author?.role === "assistant";
    const body = rich && assistant && (!message.channel || message.channel === "final")
      ? richToMarkdown(text, message.metadata ?? {}, { wrappers, legacySpacing: !wrappers }) : text;
    return live ? renderCitations(body, references)
      : assistant ? exportCitations(body, references, assetFiles) : body;
  };
  let body = "";
  switch (content.content_type) {
    case "text":
      body = (content.parts ?? []).filter((p) => typeof p === "string").map(cite).join("\n");
      break;
    case "code":
      body = codeFence(content.text, content.language === "unknown" ? "" : content.language);
      break;
    case "execution_output":
      body = codeFence(content.text);
      break;
    case "multimodal_text": {
      const parts = content.parts ?? [];
      const seenText = new Set(parts.flatMap((part) => {
        if (typeof part === "string") return [part.trim()];
        return part?.content_type === "text" && typeof part.text === "string" ? [part.text.trim()] : [];
      }));
      body = parts.map((part) => {
        if (typeof part === "string") return cite(part);
        if (part?.content_type === "image_asset_pointer") {
          rendered.add(assetId(part.asset_pointer));
          return assetMarkdown(part, attachments, assetFiles, assetNames);
        }
        if (part?.content_type === "text") return cite(part.text);
        if (voice && part?.content_type === "audio_transcription") {
          const text = part.text?.trim();
          if (!text || seenText.has(text)) return "";
          seenText.add(text);
          return cite(text);
        }
        if (voice && part?.content_type === "audio_asset_pointer") {
          return assetLink("Audio recording", getAsset(assetFiles, assetId(part.asset_pointer)));
        }
        if (voice && part?.content_type === "real_time_user_audio_video_asset_pointer") {
          const audio = getAsset(assetFiles, assetId(part.audio_asset_pointer?.asset_pointer));
          const video = getAsset(assetFiles, assetId(part.video_container_asset_pointer?.asset_pointer));
          return [audio && assetLink("Audio recording", audio), video && assetLink("Video recording", video)]
            .filter(Boolean).join(" · ") || "Voice or video recording";
        }
        return part?.content_type || "";
      }).filter(Boolean).join("\n\n");
      break;
    }
    case "tether_browsing_display":
      body = codeFence([content.summary, content.result].filter(Boolean).join("\n"));
      break;
    case "tether_quote":
      body = `> ${[`${content.title} (${content.url})`, content.text].join("\n\n").replace(/\n/g, "\n> ")}`;
      break;
    case "system_error":
      body = [content.name, content.text].filter(Boolean).join("\n\n");
      break;
    case "thoughts":
      body = (content.thoughts ?? []).filter((thought) => thought.content?.trim()).map((thought) =>
        details(thought.summary || "Thinking", `> ${thought.content.trim().replace(/\n/g, "\n> ")}`)
      ).join("\n\n");
      break;
    case "reasoning_recap":
      body = content.content ? `*${content.content}*` : "";
      break;
    case "sonic_webpage":
      body = codeFence(`${content.title} (${content.url})\n\n${content.text}`);
      break;
    default:
      body = codeFence(JSON.stringify(content, null, 2), "json");
  }
  const extra = attachments.filter(({ id }) => !rendered.has(id)).map(({ id, name, mime_type }) => {
    const label = name ?? getAsset(assetNames, id + ".dat") ?? id ?? "File";
    const file = getAsset(assetFiles, id);
    return `* Attachment: ${assetLink(label, file)}${mime_type ? ` (${mime_type})` : ""}`;
  });
  if (extra.length) body = [body, extra.join("\n")].filter(Boolean).join("\n\n");
  return body.trim();
}

function currentBranch(conversation) {
  const mapping = conversation.mapping ?? {};
  if (!conversation.current_node || !mapping[conversation.current_node]) {
    return Object.values(mapping).sort((a, b) => (a?.message?.create_time ?? 0) - (b?.message?.create_time ?? 0));
  }
  const result = [];
  const seen = new Set();
  let id = conversation.current_node;
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    result.push(mapping[id]);
    id = mapping[id].parent;
  }
  return result.reverse();
}

function conversationTurns(conversation, assets, snapshotMessages, rich = true, wrappers = true, voice = true) {
  const turns = [];
  const appendToAssistant = (body) => {
    if (!body) return;
    const last = turns[turns.length - 1];
    if (last?.role === "assistant") last.body += `\n\n${body}`;
    else turns.push({ role: "assistant", body });
  };
  const live = snapshotMessages !== undefined;
  for (const message of snapshotMessages ?? currentBranch(conversation).map((node) => node?.message)) {
    const role = message?.author?.role;
    if (!["user", "assistant", "tool"].includes(role)) continue;
    const generatedImage = role === "tool" && message.channel === "final" &&
      message.content?.parts?.some((part) => part?.content_type === "image_asset_pointer");
    if (live && (message.status === "in_progress" || message.metadata?.is_visually_hidden_from_conversation ||
      (role === "tool" && !generatedImage) ||
      (role === "assistant" && ((message.recipient && message.recipient !== "all") ||
        (message.channel && message.channel !== "final") ||
        !["text", "multimodal_text", "system_error"].includes(message.content?.content_type))))) continue;
    const body = bodyMarkdown(message, assets, live, rich, wrappers, voice);
    if (!body) continue;
    const type = message.content?.content_type;
    if (role === "tool" && (!live || !generatedImage)) {
      appendToAssistant(details(`Called tool: ${message.author?.name ?? "Tool"}`, body));
      continue;
    }
    if (role === "assistant" && ["thoughts", "reasoning_recap"].includes(type)) {
      appendToAssistant(body);
      continue;
    }
    turns.push({ role: generatedImage ? "assistant" : role, body, timestamp: isoDate(message.create_time) });
  }
  return turns;
}

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
export const formatDate = (date) => dateFormatter.format(date);

/** Convert ChatGPT conversations into the same Markdown transcript as chatgptscraper.js. */
async function chatgptToMarkdown(json, sourceDir, { assetFiles, assetNames, dateFormat } = {}) {
  if (!Array.isArray(json)) throw new TypeError("The first argument must be an array.");
  if (typeof sourceDir !== "string") throw new TypeError("The second argument must be a string.");
  const sorted = [...json].sort((a, b) => (a?.create_time ?? 0) - (b?.create_time ?? 0));
  const counts = {};
  for (const conversation of sorted) {
    await processConversation(conversation, sourceDir, { assetFiles, assetNames, dateFormat, counts });
  }
}

function transcriptMarkdown(conversation, title, turns, dateFormat) {
  const url = conversation.conversation_id ? `https://chatgpt.com/c/${conversation.conversation_id}` : "";
  const iso = isoDate(conversation.update_time ?? conversation.create_time);
  const date = dateFormat && iso ? dateFormat(new Date(iso)) : iso;
  const sections = turns.map(({ role, body, timestamp }) =>
    `# ${role === "user" ? "User" : "ChatGPT"}\n\n${timestamp ? `_${timestamp}_\n\n` : ""}${body}`
  );
  return frontmatter(title, date, url) + (sections.length ? `${sections.join("\n\n")}\n` : "");
}

/** Render a complete native transcript. Use voice: false for pre-voice migration comparisons. */
export function renderSnapshot(snapshot, { rich = true, wrappers = true, voice = rich && wrappers } = {}) {
  if (!snapshot.current_node) throw new Error("Snapshot is missing its current node");
  let messages;
  if (Array.isArray(snapshot.messages)) {
    if (snapshot.page_info?.has_previous_page !== false || snapshot.page_info?.has_next_page !== false ||
        snapshot.messages.at(-1)?.id !== snapshot.current_node) throw new Error("Snapshot is not a complete branch");
    messages = snapshot.messages;
  } else {
    messages = [];
    const seen = new Set();
    let id = snapshot.current_node;
    while (id !== null) {
      const node = snapshot.mapping?.[id];
      if (!node || seen.has(id)) throw new Error("Snapshot has a broken current branch");
      seen.add(id);
      if (node.message) messages.push(node.message);
      id = node.parent;
    }
    messages.reverse();
  }
  if (messages.some((message) => !message?.id || !message.content || (message.id === snapshot.current_node && message.status === "in_progress")) ||
      new Set(messages.map(({ id }) => id)).size !== messages.length) throw new Error("Snapshot contains unfinished or invalid messages");
  const turns = conversationTurns(snapshot, {}, messages, rich, wrappers, voice);
  if (!turns.length) throw new Error("Snapshot has no visible messages");
  const conversation_id = snapshot.conversation_id ?? snapshot.id;
  const result = transcriptMarkdown({ ...snapshot, conversation_id }, snapshot.title || conversation_id, turns);
  if (!rich) return result;
  // The backup migration recognizes this native transcript format marker.
  return result.replace("\n---\n", '\nconverter: "chatgpt-to-markdown/1.16.0"\n---\n');
}

/** Write a single conversation; shared counts keep duplicate filenames unique across shards. */
export async function processConversation(conversation, sourceDir, { assetFiles, assetNames, dateFormat, counts = {} } = {}) {
  // Some exports end with an empty object after the last conversation.
  if (conversation && Object.getPrototypeOf(conversation) === Object.prototype && !Object.keys(conversation).length) return false;
  if (!conversation || typeof conversation.mapping !== "object" || Array.isArray(conversation.mapping) || !conversation.mapping) {
    throw new TypeError("Expected a ChatGPT conversation with a mapping");
  }
  const title = conversation.title || conversation.conversation_id || "Untitled conversation";
  const filename = conversationFilename(title, conversation.conversation_id, "Untitled conversation", counts);
  const timestamp = isoDate(conversation.update_time ?? conversation.create_time);
  const created = isoDate(conversation.create_time);
  const markdown = transcriptMarkdown(conversation, title, conversationTurns(conversation, { assetFiles, assetNames }), dateFormat);
  const file = path.join(sourceDir, filename);
  await fs.writeFile(file, markdown, "utf8");
  if (timestamp && created) await fs.utimes(file, new Date(timestamp), new Date(created));
  return true;
}

export default chatgptToMarkdown;
