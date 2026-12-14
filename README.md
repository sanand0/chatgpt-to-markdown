# ChatGPT to Markdown

Convert ChatGPT and Claude chat export JSON files to Markdown format with ease.

[![npm version](https://badge.fury.io/js/chatgpt-to-markdown.svg)](https://badge.fury.io/js/chatgpt-to-markdown)
[![license](https://img.shields.io/npm/l/chatgpt-to-markdown.svg)](LICENSE)

## ChatGPT exports

Go to [chat.openai.com](https://chat.openai.com/) > Settings > Data controls > Export data and export your data.

Unzip the file you're mailed and run:

```bash
npx chatgpt-to-markdown path/to/your/chatgpt-archive
```

**NO NEED TO INSTALL** - `npx` will automatically install the package if it's not already installed.

The command accepts either the exported archive directory or a specific `conversations.json` / `conversations-001.json`
file. Directory input reads the archive manifest and converts every conversation shard.

By default, Markdown files go next to the input JSON. The file name is derived from the chat title.
Duplicate titles get `(1)`, `(2)` suffixes to keep names unique.
Running the converter again can overwrite Markdown with the same filenames. Use `--output-dir DIR`
to write to a separate directory.

If the conversation shards and the rest of the export are in different directories, pass
the conversation directory as the input and the directory with the manifest and assets
as `--archive-dir`. Run this from the repository to use the local converter.

```bash
node chatgpt-to-markdown-cli.js ~/Documents/chatgpt \
  --archive-dir ~/Downloads/chatgpt-export-2026-12-05 \
  --output-dir ~/Documents/chatgpt-markdown
```

The CLI uses the manifest to order the shards, finds exported `.dat` assets by ID, and
uses `conversation_asset_file_names.json` for display names when a message lacks one.
Links are relative to the output directory. Keep the export assets at that location relative
to the Markdown when moving the archive.

The output format matches [`chatgptscraper.js`](https://github.com/sanand0/tools/tree/main/aiscrapers):
YAML frontmatter (`title`, `date`, `source`), `# User` / `# ChatGPT` headings,
plain Markdown message bodies (no blockquotes for user messages), and optional `_ISO timestamp_` per turn.
The transcript follows the active conversation branch. It includes voice transcriptions,
attachment names, available local image and file links, and file citation line ranges.
Web citations use matching reference IDs where possible, with an ordered fallback for exports
that renumber IDs. Reasoning and tool activity become collapsible `<details>` blocks within
assistant turns. The converter skips internal system messages.

The export's **last updated** timestamp is used for `date`; the bookmarklet instead records the time
it was copied. Export timestamps use UTC (`Z`) rather than the browser's local timezone offset.
Metadata that is not visible in the bookmarklet, such as model flags, is not added to the transcript.
The actual content may differ when UI-only links or artifact previews are absent from the export.

For example:

````markdown
---
title: "Medium-Style Table CSS"
date: 2026-06-11T12:00:00.000Z
source: "https://chatgpt.com/c/example"
---

# User

Generate CSS for a Medium-style table.

# ChatGPT

Here's a minimalist table style:

```css
table {
  border-collapse: collapse;
  width: 100%;
}
```
````

### Claude exports

Go to [claude.ai](https://claude.ai/) > Settings > Privacy > Export data and export your data. Unzip the file you're mailed and run:

```bash
npx -p chatgpt-to-markdown claude-to-markdown path/to/your/conversations.json
```

This writes a Markdown file per conversation using the format of `claudescraper.js`: YAML frontmatter,
`## User` / `## Claude` sections, and `---` after every turn. Reasoning and paired tool requests/results
appear in collapsible details. The transcript includes available attachments, files, and voice notes.
The converter skips injected prompts, export-only conversation summaries, and account IDs.

### Thinking Time Analysis

Analyze thinking time statistics from your ChatGPT conversations:

```bash
npx -p chatgpt-to-markdown thinktime path/to/your/conversations.json
```

This will analyze all conversations and show statistics about thinking/reasoning time, including:

- Conversations with recorded thinking times
- Total thinking time and blocks
- Distribution of thinking times
- Top conversations by thinking time
- Top individual thinking blocks

The detailed statistics use recorded `finished_duration_sec` values. The command separately totals
rounded display timings from recap lines such as `Thought for 1m 20s`. One reasoning block
can appear in both totals, and some recaps contain no timing.

Optional flag:

- `--save-details`: Save detailed results to `thinking_analysis_results_node.json`

## Installation

```bash
npm install chatgpt-to-markdown
```

## API

You can also use `chatgpt-to-markdown` programmatically in your JavaScript or TypeScript projects.

```javascript
import chatgptToMarkdown from "chatgpt-to-markdown";

const json = [
  // ... your ChatGPT conversation data
];

const sourceDir = "./output";
const options = {
  // Optional: override the default ISO 8601 UTC frontmatter date
  dateFormat: (d) => d.toISOString(),
  // Optional map from ChatGPT asset IDs to archive-relative file paths
  assetFiles: { "file-abc": "file-abc.dat" },
};
await chatgptToMarkdown(json, sourceDir, options);
```

### Options

- `dateFormat`: Optional function converting the export's updated `Date` into a frontmatter date string. Defaults to ISO 8601 UTC (e.g., `2026-06-11T12:00:00.000Z`).
- `assetFiles`: An optional object mapping ChatGPT asset IDs to file paths relative to the output directory.
- `assetNames`: An optional object mapping exported filenames such as `file-abc.dat` to display names.

### Render a native ChatGPT snapshot

`renderSnapshot(snapshot)` returns a Markdown string for a complete native ChatGPT
`messages[]` branch or a captured conversation tree. It uses the active branch and
renders the visible prompts and replies, including citations and attachment labels.
Image entries describe the image represented by the snapshot, with file bytes available
from the official export when included there.

```js
import { readFile } from "node:fs/promises";
import { renderSnapshot } from "chatgpt-to-markdown";

const snapshot = JSON.parse(await readFile("conversation.json", "utf8"));
console.log(renderSnapshot(snapshot));
```

### Convert rich assistant markup to ordinary Markdown

`richToMarkdown(text, metadata = {}, { wrappers = true } = {})` (also exported as `chatgpt-to-markdown/rich`) converts
ChatGPT's serialized layouts, lists, tables, charts, writing blocks, and form choices to
readable Markdown. It expands a bounded subset of literal data, expressions, and loops
using an Acorn AST interpreter; it never executes embedded JavaScript or event handlers.
When native message metadata is available, it uses recorded selections and resolved
source links. Unsupported regions retain source text; SVGs preserve labels rather than
guess visual relationships. Plain Markdown, fenced code, and user messages are preserved.

```js
import { richToMarkdown } from "chatgpt-to-markdown/rich";
richToMarkdown('<card gap={2}><title>Status</title><text>Ready</text></card>');
// "<card data-markdown>\n\n**Status**\n\nReady\n\n</card>"
```

Only outer rich blocks retain boundaries: for example, `<box data-markdown>` and
`</box>`, each separated from its Markdown body by blank lines. The marker identifies
already-converted Markdown; original layout attributes and executable bindings are omitted.
Native HTML element names such as table and svg become inert `rich-table` and `rich-svg`
wrappers. Pass `{ wrappers: false }` as the third argument for plain Markdown (including
when reading already-converted blocks). Code fences and draft contents are not reinterpreted.

Native snapshot exports record a transcript format marker in frontmatter. For migration tools,
`renderSnapshot(snapshot, { rich: false })` reproduces the legacy native transcript, and
`renderSnapshot(snapshot, { wrappers: false })` reproduces the previous flattened native export.
Use `renderSnapshot(snapshot, { voice: false })` to reproduce the wrapped format before voice transcription support.

## Development

```bash
git clone https://github.com/sanand0/chatgpt-to-markdown.git
cd chatgpt-to-markdown

npm install
npm run lint
npm test
# Optional, uses local private exports; reads them without modifying them
node scripts/real-export-smoke.mjs ~/Documents/chatgpt ~/Documents/claude/conversations.json

npm publish
git commit . -m"$COMMIT_MSG"; git tag $VERSION; git push --follow-tags
```

## Release notes

- 1.17.0 (5 Dec 2026): Support split ChatGPT exports with `--archive-dir` and
  `--output-dir`. Preserve voice transcriptions, link available exported assets,
  and render web citations, file citations, and URL and entity markers.
  Recover Claude text from older message fields and omit injected prompts.
  Stream thinking-time analysis and report rounded recap timings separately.

- 1.16.0 (1 Dec 2026): Convert ChatGPT rich response markup to semantic Markdown, including
  layouts, dynamic lists/tables, charts, captured form selections and resolved citations.
  Expose a standalone converter with conservative inert fallbacks; native exports carry
  the converter version. Claude conversion is unchanged.

- 1.15.0 (19 Nov 2026): Add the programmatic `renderSnapshot(snapshot)` export for complete
  native ChatGPT branches and captured trees. Preserve the visible transcript, citations,
  timestamps, attachment labels, and generated-image entries. This release also includes the
  1.14.0 export formatting changes below, which were previously available from the repository.

- 1.14.0 (26 Oct 2026): Align both archive exporters with the ChatGPT/Claude bookmarklets' YAML
  frontmatter, speaker headings, message separators, and collapsible reasoning/tool blocks;
  test against varied synthetic cases and real export shards. This intentionally changes the default Markdown layout.
- [1.13.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.13.0): 11 Jun 2026. Read sharded ChatGPT archive directories; follow active branches; link attachments and citations; improve Markdown formatting
- [1.12.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.12.0): 22 Jan 2026. Claude Markdown metadata shows created, updated, and link - same as ChatGPT
- [1.11.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.11.0): 28 Nov 2025. Add Claude converter + CLI, richer tool formatting (artifacts, web_search, bash_tool, create_file, str_replace, web_fetch, view, repl)
- [1.10.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.10.0): 8 Oct 2025. Streams conversations.json to handle large files
- [1.9.1](https://npmjs.com/package/chatgpt-to-markdown/v/1.9.1): 2 Aug 2025. Sort conversations by create_time to ensure chronological ordering of filenames
- [1.9.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.9.0): 31 Jul 2025. Append numeric suffixes for duplicate chat titles
- [1.8.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.8.0): 30 Jul 2025. Standardized package.json & README.md
- [1.7.1](https://npmjs.com/package/chatgpt-to-markdown/v/1.7.1): 29 Jun 2025. Add thinktime analysis tool as npx executable. Analyze thinking/reasoning time statistics from ChatGPT conversations
- [1.6.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.6.0): 18 Jun 2025. Handle `thoughts`, `reasoning_recap`, `sonic_webpage`. Include projects
- [1.5.5](https://npmjs.com/package/chatgpt-to-markdown/v/1.5.5): 2 Nov 2024. Add conversation link. Use conversation ID as fallback title if title is empty
- [1.5.4](https://npmjs.com/package/chatgpt-to-markdown/v/1.5.4): 2 Nov 2024. Skip `user_editable_context` to avoid polluting Markdown with custom instructions
- [1.5.3](https://npmjs.com/package/chatgpt-to-markdown/v/1.5.3): 5 Aug 2024. Show text from multimodal prompts
- [1.5.2](https://npmjs.com/package/chatgpt-to-markdown/v/1.5.2): 5 Aug 2024. Show tether_browsing_display summary
- [1.5.1](https://npmjs.com/package/chatgpt-to-markdown/v/1.5.1): 22 Mar 2024. Handle unicode filenames
- [1.5.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.5.0): 28 Nov 2023. Handle `tether_browsing_display`, `tether_quote` and `system_error`
- [1.4.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.4.0): 29 Oct 2023. Handle multi-modal text from Dall-E
- [1.3.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.3.0): 29 Sept 2023. Set create and update dates from chat
- [1.2.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.2.0): 28 Sept 2023. Added test cases
- [1.1.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.1.0): 26 Sept 2023. Add date format option
- [1.0.0](https://npmjs.com/package/chatgpt-to-markdown/v/1.0.0): 26 Sept 2023. Initial release

## License

[MIT](LICENSE)
