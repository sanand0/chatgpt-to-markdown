import { execFile } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

describe("chatgpt-to-markdown CLI", () => {
  let tempDir;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "chatgpt-to-markdown-cli-"));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("converts all conversation shards in an archive directory", async () => {
    const conversation = (title, id) => ({
      title,
      conversation_id: id,
      create_time: 1,
      update_time: 1,
      mapping: {},
    });
    await fs.writeFile(
      path.join(tempDir, "export_manifest.json"),
      JSON.stringify({
        logical_files: { "conversations.json": { files: ["conversations-000.json", "conversations-001.json"] } },
      }),
    );
    await fs.writeFile(path.join(tempDir, "conversations-000.json"), JSON.stringify([conversation("One", "1")]));
    await fs.writeFile(path.join(tempDir, "conversations-001.json"), JSON.stringify([conversation("Two", "2")]));

    const { stdout } = await execFileAsync(process.execPath, ["chatgpt-to-markdown-cli.js", tempDir], {
      cwd: import.meta.dirname,
    });

    expect(stdout).toContain("Converted 2 conversations from 2 file(s).");
    await expect(fs.access(path.join(tempDir, "One.md"))).resolves.not.toThrow();
    const markdown = await fs.readFile(path.join(tempDir, "One.md"), "utf8");
    expect(markdown).toContain("date: 1970-01-01T00:00:01.000Z");
    expect(markdown).toContain('source: "https://chatgpt.com/c/1"');
    await expect(fs.access(path.join(tempDir, "Two.md"))).resolves.not.toThrow();
  });

  it("waits for every streamed conversation to be written", async () => {
    const conversations = Array.from({ length: 120 }, (_, index) => ({
      title: `Conversation ${index}`,
      conversation_id: String(index),
      create_time: index + 1,
      update_time: index + 1,
      mapping: {},
    }));
    const filePath = path.join(tempDir, "conversations.json");
    await fs.writeFile(filePath, JSON.stringify(conversations));

    const { stdout } = await execFileAsync(process.execPath, ["chatgpt-to-markdown-cli.js", filePath], {
      cwd: import.meta.dirname,
    });

    expect(stdout).toContain("Converted 120 conversations from 1 file(s).");
    await expect(fs.access(path.join(tempDir, "Conversation 119.md"))).resolves.not.toThrow();
  });

  it("converts a split archive and links only actual files from a separate output directory", async () => {
    const input = path.join(tempDir, "input");
    const archive = path.join(tempDir, "my archive (assets)");
    const output = path.join(tempDir, "output");
    await Promise.all([fs.mkdir(input), fs.mkdir(archive)]);
    const shard = "conversations-029.json";
    const conversation = {
      title: "Voice chat",
      current_node: "a",
      mapping: { a: { parent: null, message: {
        author: { role: "user" },
        content: { content_type: "multimodal_text", parts: [
          { content_type: "audio_transcription", text: "Spoken question" },
          { content_type: "audio_transcription", text: "Spoken question" },
          { content_type: "image_asset_pointer", asset_pointer: "sediment://file-image" },
        ] },
        metadata: { attachments: [
          { id: "file-upload", name: "Notes [draft].txt" },
          { id: "file-missing", name: "Missing.txt" },
        ] },
      } } },
    };
    await fs.writeFile(path.join(input, shard), JSON.stringify([conversation, {}]));
    await fs.writeFile(path.join(archive, "export_manifest.json"), JSON.stringify({
      logical_files: { "conversations.json": { files: [shard] } },
    }));
    await fs.writeFile(path.join(archive, "conversation_asset_file_names.json"), JSON.stringify({
      "file-image.dat": "Diagram.png",
      "file-missing.dat": "Missing.txt",
    }));
    await Promise.all(["file-image.dat", "file-upload.dat"].map((file) => fs.writeFile(path.join(archive, file), "")));
    const { stdout } = await execFileAsync(process.execPath, [
      "chatgpt-to-markdown-cli.js", input, "--archive-dir", archive, "--output-dir", output,
    ], { cwd: import.meta.dirname });
    expect(stdout).toContain("Converted 1 conversations from 1 file(s).");
    expect(await fs.readdir(output)).toEqual(["Voice chat.md"]);
    expect(await fs.readdir(input)).toEqual([shard]);
    const markdown = await fs.readFile(path.join(output, "Voice chat.md"), "utf8");
    expect(markdown.match(/Spoken question/g)).toHaveLength(1);
    expect(markdown).not.toContain("audio_transcription");
    expect(markdown).toContain("[Diagram.png](../my%20archive%20%28assets%29/file-image.dat)");
    expect(markdown).toContain("[Notes \\[draft\\].txt](../my%20archive%20%28assets%29/file-upload.dat)");
    expect(markdown).toContain("Attachment: Missing.txt");
    expect(markdown).not.toContain("file-missing.dat");
  });

  it("reports missing shards and malformed JSON as CLI failures", async () => {
    const run = (file) => execFileAsync(process.execPath, ["chatgpt-to-markdown-cli.js", file], {
      cwd: import.meta.dirname, timeout: 5000,
    });
    const shard = path.join(tempDir, "conversations-000.json");
    await fs.writeFile(path.join(tempDir, "export_manifest.json"), JSON.stringify({
      logical_files: { "conversations.json": { files: ["conversations-000.json"] } },
    }));
    await expect(run(tempDir)).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("ENOENT") });
    await fs.writeFile(shard, "[");
    await expect(run(tempDir)).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("Parser") });
  });
});
