#!/usr/bin/env node
import path from "node:path";
import { readConversations } from "./archive-io.js";
import { processConversation } from "./claude-to-markdown.js";

async function run() {
  const filePath = process.argv[2] || "conversations.json";
  const sourceDir = path.dirname(filePath);
  const counts = {};
  let processed = 0;

  try {
    await readConversations(filePath, async (conversation) => {
      await processConversation(conversation, sourceDir, { counts });
      if (++processed % 100 === 0) process.stdout.write(".");
    });
  } catch (error) {
    console.error(error.stack);
    console.error("\nUsage: claude-to-markdown [conversations.json]");
    process.exitCode = 1;
  }
}

run();
