import { promises as fs } from "fs";
import os from "os";
import path from "path";
import claudeToMarkdown from "./claude-to-markdown.js";

describe("claudeToMarkdown", () => {
  let tempDir;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "claudeToMarkdown-"));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("writes transcript metadata and files without export-only summaries", async () => {
    const json = [
      {
        uuid: "conv-1",
        name: "Alpha Chat",
        summary: "Short summary",
        created_at: "2025-01-01T00:00:00Z",
        updated_at: "2025-01-02T00:00:00Z",
        account: { uuid: "acct-1" },
        chat_messages: [
          {
            sender: "human",
            text: "Hi there",
            attachments: [{
              file_name: "doc.txt",
              file_type: "text/plain",
              file_size: 10,
              extracted_content: "file body",
            }],
            files: [{ file_name: "image.png" }, { file_uuid: "file-id", file_name: null }],
          },
          { sender: "assistant", text: "Hello!", content: [
            { type: "text", text: "" },
            { type: "injected_prompt_block", prompt: "Internal prompt" },
            { type: "document", title: "Example document" },
          ] },
        ],
      },
    ];

    await claudeToMarkdown(json, tempDir);
    const content = await fs.readFile(path.join(tempDir, "Alpha Chat.md"), "utf8");

    expect(content).toContain('title: "Alpha Chat"');
    expect(content).toContain("date: 2025-01-02T00:00:00.000Z");
    expect(content).toContain('source: "https://claude.ai/chat/conv-1"');
    expect(content).toContain("## User");
    expect(content).not.toContain("acct-1");
    expect(content).not.toContain("## Summary");
    expect(content).not.toContain("Short summary");
    expect(content).toContain("doc.txt (text/plain) 10 bytes");
    expect(content).toContain("file body");
    expect(content).toContain("Files: image.png, file-id");
    expect(content).toContain("Document: Example document");
    expect(content).toContain("Hello!");
    expect(content).not.toContain("Internal prompt");
  });

  it("renders tools, thinking, voice notes, token budget, and tool results", async () => {
    const json = [
      {
        uuid: "conv-2",
        name: "Tooling",
        created_at: "2025-02-01T00:00:00Z",
        updated_at: "2025-02-01T01:00:00Z",
        chat_messages: [
          {
            sender: "assistant",
            content: [
              { type: "thinking", thinking: "deep thought" },
              {
                type: "tool_use",
                name: "search",
                message: "doing it",
                input: { q: "hi" },
                display_content: { type: "code_block", language: "bash", code: "echo hi" },
              },
            ],
          },
          {
            sender: "assistant",
            content: [{
              type: "tool_result",
              name: "search",
              is_error: false,
              content: [{ type: "text", text: "done" }],
            }],
          },
          { sender: "assistant", content: [{ type: "token_budget" }] },
          { sender: "assistant", content: [{ type: "voice_note", title: "Note", text: "Audio text" }] },
        ],
      },
    ];

    await claudeToMarkdown(json, tempDir);
    const content = await fs.readFile(path.join(tempDir, "Tooling.md"), "utf8");

    expect(content).toContain("<details>");
    expect(content).toContain("deep thought");
    expect(content).toContain("<summary>Called tool: search</summary>");
    expect(content).toContain('"q": "hi"');
    expect(content).toContain("Response");
    expect(content).toContain("done");
    expect(content).toContain("[token budget]");
    expect(content).toContain("Voice note: Note");
    expect(content).toContain("Audio text");
  });

  it("handles duplicate and unsanitary titles with stable filenames", async () => {
    const json = [
      {
        uuid: "u1",
        name: "Dup",
        created_at: "2025-03-01T00:00:00Z",
        updated_at: "2025-03-01T00:00:00Z",
        chat_messages: [],
      },
      {
        uuid: "u2",
        name: "Dup",
        created_at: "2025-03-02T00:00:00Z",
        updated_at: "2025-03-02T00:00:00Z",
        chat_messages: [],
      },
      {
        uuid: "u3",
        name: "???",
        created_at: "2025-03-03T00:00:00Z",
        updated_at: "2025-03-03T00:00:00Z",
        chat_messages: [],
      },
    ];

    await claudeToMarkdown(json, tempDir);
    await expect(fs.access(path.join(tempDir, "Dup.md"))).resolves.not.toThrow();
    await expect(fs.access(path.join(tempDir, "Dup (1).md"))).resolves.not.toThrow();
    await expect(fs.access(path.join(tempDir, "u3.md"))).resolves.not.toThrow();
  });
});
