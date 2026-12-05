#!/usr/bin/env node
import { promises as fs } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { readConversations } from "./archive-io.js";
import { processConversation } from "./chatgpt-to-markdown.js";

const usage = "Usage: chatgpt-to-markdown [archive-directory|conversations.json] [--archive-dir DIR] [--output-dir DIR]";

async function readOptionalJson(directory, name) {
  try {
    return JSON.parse(await fs.readFile(path.join(directory, name), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function archiveInputs(inputPath, archiveDir, isDirectory) {
  if (!isDirectory) return [inputPath];
  const manifest = await readOptionalJson(archiveDir, "export_manifest.json");
  const indexed = manifest?.logical_files?.["conversations.json"]?.files;
  if (indexed?.length) {
    if (!Array.isArray(indexed) || indexed.some((file) => typeof file !== "string" ||
        path.basename(file) !== file || !file.endsWith(".json"))) {
      throw new Error("Invalid conversation shard paths in export_manifest.json");
    }
    return [...new Set(indexed)].map((file) => path.join(inputPath, file));
  }

  const files = (await fs.readdir(inputPath))
    .filter((file) => /^conversations(?:-\d+)?\.json$/.test(file))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .map((file) => path.join(inputPath, file));
  if (!files.length) throw new Error(`No conversations JSON files found in '${inputPath}'`);
  return files;
}

async function readAssets(archiveDir, outputDir) {
  const assetNames = await readOptionalJson(archiveDir, "conversation_asset_file_names.json");
  const files = await fs.readdir(archiveDir, { withFileTypes: true });
  const assetFiles = Object.fromEntries(files
    .filter((file) => file.isFile() && file.name.endsWith(".dat"))
    .map(({ name }) => [name.slice(0, -4), path.relative(outputDir, path.join(archiveDir, name)).split(path.sep).join("/")]));
  return { assetFiles, assetNames };
}

async function run() {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { "archive-dir": { type: "string" }, "output-dir": { type: "string" }, help: { type: "boolean" } },
    });
    if (values.help) { console.log(usage); return; }
    if (positionals.length > 1) throw new Error("Expected one input path");
    const input = positionals[0] ?? "conversations.json";
    const isDirectory = (await fs.stat(input)).isDirectory();
    const sourceDir = isDirectory ? input : path.dirname(input);
    const archiveDir = values["archive-dir"] ?? sourceDir;
    const outputDir = values["output-dir"] ?? sourceDir;
    const files = await archiveInputs(input, archiveDir, isDirectory);
    const options = { ...await readAssets(archiveDir, outputDir), counts: {} };
    if (values["output-dir"]) await fs.mkdir(outputDir, { recursive: true });
    let processed = 0;
    for (const file of files) {
      await readConversations(file, async (conversation) => {
        if (!(await processConversation(conversation, outputDir, options))) return;
        if (++processed % 100 === 0) process.stdout.write(".");
      });
    }
    console.log(`\nConverted ${processed} conversations from ${files.length} file(s).`);
  } catch (error) {
    console.error(error.stack);
    console.error(`\n${usage}`);
    process.exitCode = 1;
  }
}

run();
