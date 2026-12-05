import { promises as fs } from "fs";
import os from "os";
import path from "path";

import { analyzeAllConversations } from "./thinktime.js";

describe("thinktime", () => {
  let tempDir;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "thinktime-"));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("should analyze conversations with thinking time", async () => {
    const conversations = [
      {
        conversation_id: "test1",
        title: "Test Conversation",
        mapping: {
          node1: {
            message: {
              metadata: {
                reasoning_status: "reasoning_ended",
                finished_duration_sec: 5.5,
              },
              create_time: 1630454400,
            },
          },
        },
      },
    ];

    const testFile = path.join(tempDir, "test.json");
    await fs.writeFile(testFile, JSON.stringify(conversations));

    const results = await analyzeAllConversations(testFile);

    expect(results.totalConversations).toBe(1);
    expect(results.conversationsWithThinking).toBe(1);
    expect(results.totalThinkingTime).toBe(5.5);
    expect(results.totalThinkingBlocks).toBe(1);
    expect(results.thinkingDistribution["5-15 seconds"]).toBe(1);
  });

  it("reports rounded recap timings separately from metadata durations", async () => {
    const mapping = Object.fromEntries(["Thought for 7s", "Thought for 2m 5s", "Thought for 1 second",
      "Thought for a while, then waited 10s"].map((content, index) => [index, { message: {
        content: { content_type: "reasoning_recap", content },
        ...(index === 0 && { metadata: { reasoning_status: "reasoning_ended", finished_duration_sec: 7.4 } }),
      } }]));
    const testFile = path.join(tempDir, "test.json");
    await fs.writeFile(testFile, JSON.stringify([{ mapping }, {}]));
    const results = await analyzeAllConversations(testFile);
    expect(results.totalConversations).toBe(1);
    expect(results.totalThinkingTime).toBe(7.4);
    expect(results.conversationsWithRecapTiming).toBe(1);
    expect(results.recapThinkingBlocks).toBe(3);
    expect(results.recapThinkingTime).toBe(133);
  });

  it("should ignore conversations without thinking", async () => {
    const conversations = [
      {
        conversation_id: "test1",
        title: "Test Conversation",
        mapping: {
          node1: {
            message: {
              author: { role: "user" },
              content: { content_type: "text", parts: ["Hello"] },
            },
          },
        },
      },
    ];

    const testFile = path.join(tempDir, "test.json");
    await fs.writeFile(testFile, JSON.stringify(conversations));

    const results = await analyzeAllConversations(testFile);

    expect(results.totalConversations).toBe(1);
    expect(results.conversationsWithThinking).toBe(0);
    expect(results.totalThinkingTime).toBe(0);
    expect(results.totalThinkingBlocks).toBe(0);
  });

  it("should categorize thinking time correctly", async () => {
    const conversations = [
      {
        conversation_id: "test1",
        mapping: {
          node1: {
            message: {
              metadata: { reasoning_status: "reasoning_ended", finished_duration_sec: 3 },
            },
          },
        },
      },
      {
        conversation_id: "test2",
        mapping: {
          node1: {
            message: {
              metadata: { reasoning_status: "reasoning_ended", finished_duration_sec: 10 },
            },
          },
        },
      },
      {
        conversation_id: "test3",
        mapping: {
          node1: {
            message: {
              metadata: { reasoning_status: "reasoning_ended", finished_duration_sec: 70 },
            },
          },
        },
      },
    ];

    const testFile = path.join(tempDir, "test.json");
    await fs.writeFile(testFile, JSON.stringify(conversations));

    const results = await analyzeAllConversations(testFile);

    expect(results.thinkingDistribution["0-5 seconds"]).toBe(1);
    expect(results.thinkingDistribution["5-15 seconds"]).toBe(1);
    expect(results.thinkingDistribution["60+ seconds"]).toBe(1);
  });

  it("should handle multiple thinking blocks in one conversation", async () => {
    const conversations = [
      {
        conversation_id: "test1",
        mapping: {
          node1: {
            message: {
              metadata: { reasoning_status: "reasoning_ended", finished_duration_sec: 5 },
            },
          },
          node2: {
            message: {
              metadata: { reasoning_status: "reasoning_ended", finished_duration_sec: 3 },
            },
          },
        },
      },
    ];

    const testFile = path.join(tempDir, "test.json");
    await fs.writeFile(testFile, JSON.stringify(conversations));

    const results = await analyzeAllConversations(testFile);

    expect(results.conversationsWithThinking).toBe(1);
    expect(results.totalThinkingTime).toBe(8);
    expect(results.totalThinkingBlocks).toBe(2);
    expect(results.allThinkingBlocks).toHaveLength(2);
  });

  it("should ignore reasoning blocks with zero duration", async () => {
    const conversations = [
      {
        conversation_id: "test1",
        mapping: {
          node1: {
            message: {
              metadata: { reasoning_status: "reasoning_ended", finished_duration_sec: 0 },
            },
          },
        },
      },
    ];

    const testFile = path.join(tempDir, "test.json");
    await fs.writeFile(testFile, JSON.stringify(conversations));

    const results = await analyzeAllConversations(testFile);

    expect(results.conversationsWithThinking).toBe(0);
    expect(results.totalThinkingTime).toBe(0);
  });
});
