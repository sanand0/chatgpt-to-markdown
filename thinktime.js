#!/usr/bin/env node
/**
 * Thinking Time Analysis for ChatGPT Conversations (Node.js version)
 *
 * This program analyzes a conversations.json file to calculate thinking time for each conversation.
 *
 * APPROACH:
 * 1. The JSON contains conversations with a "mapping" field containing message nodes
 * 2. Thinking is identified by metadata field "reasoning_status" with values:
 *    - "is_reasoning": indicates the model is currently thinking/reasoning
 *    - "reasoning_ended": indicates thinking has completed
 * 3. Time measurement uses "finished_duration_sec" field in metadata, which represents
 *    actual generation time (not wall time including user wait time)
 * 4. Each conversation is analyzed to find thinking blocks and sum their durations
 *
 * KEY FINDINGS FROM DATA ANALYSIS:
 * - reasoning_status="is_reasoning" marks start of thinking
 * - reasoning_status="reasoning_ended" marks end with "finished_duration_sec"
 * - finished_duration_sec contains the actual model generation time in seconds
 * - Not all conversations have thinking - many are regular chat without reasoning
 */

import { readConversations } from "./archive-io.js";

// Recaps contain rounded display timings. Sum them separately from the
// duration metadata because an export can contain both for the same block.
function recapSeconds(content) {
  if (content?.content_type !== "reasoning_recap" || typeof content.content !== "string") return 0;
  const match = /^Thought for (?:(\d+)m )?(\d+)(?:s| seconds?)$/.exec(content.content.trim());
  return match ? Number(match[1] ?? 0) * 60 + Number(match[2]) : 0;
}

function findPrecedingUserMessage(mapping, targetNodeId) {
  /**
   * Find the user message that precedes a thinking block.
   */
  const targetNode = mapping[targetNodeId] || {};
  const parentId = targetNode.parent;

  // Traverse up the conversation tree to find the last user message
  const visited = new Set();
  let currentId = parentId;

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const currentNode = mapping[currentId] || {};
    const message = currentNode.message;
    if (message?.author?.role === "user") {
      const part = message.content?.parts?.find((part) =>
        typeof part === "string" && part.trim() ||
        part?.content_type === "audio_transcription" && part.text?.trim()
      );
      const text = (typeof part === "string" ? part : part?.text)?.replace(/\s+/g, " ").trim();
      if (text) return text.length > 200 ? text.substring(0, 200) + "..." : text;
    }

    // Move to parent
    currentId = currentNode.parent;
  }

  return "No preceding user message found";
}

export function analyzeConversationThinking(conversation) {
  /**
   * Analyze a single conversation for thinking time.
   *
   * Returns:
   * - totalThinkingTime: Total seconds spent thinking
   * - thinkingBlocks: Number of separate thinking sessions
   * - thinkingDetails: Array of thinking block details with preceding user messages
   */
  const mapping = conversation.mapping || {};
  let totalThinkingTime = 0.0;
  let thinkingBlocks = 0;
  let recapThinkingTime = 0;
  let recapThinkingBlocks = 0;
  const thinkingDetails = [];

  for (const [nodeId, node] of Object.entries(mapping)) {
    const message = node?.message;
    const recap = recapSeconds(message?.content);
    if (Number.isFinite(recap) && recap > 0) {
      recapThinkingTime += recap;
      recapThinkingBlocks++;
    }
    const metadata = message?.metadata;
    if (metadata?.reasoning_status === "reasoning_ended") {
      // This node marks the end of a thinking block
      const duration = Number(metadata.finished_duration_sec);
      if (Number.isFinite(duration) && duration > 0) {
        totalThinkingTime += duration;
        thinkingBlocks++;

        // Find the user message that preceded this thinking block
        const precedingMessage = findPrecedingUserMessage(mapping, nodeId);

        thinkingDetails.push({
          nodeId: nodeId,
          durationSec: duration,
          createTime: message.create_time,
          precedingUserMessage: precedingMessage,
          conversationId: conversation.conversation_id || "unknown",
          conversationTitle: conversation.title || "Untitled",
        });
      }
    }
  }

  return { totalThinkingTime, thinkingBlocks, thinkingDetails, recapThinkingTime, recapThinkingBlocks };
}

export async function analyzeAllConversations(filename) {
  /**
   * Analyze all conversations in the JSON file.
   *
   * Returns object with analysis results.
   */
  console.log(`Loading ${filename}...`);
  const results = {
    totalConversations: 0,
    conversationsWithThinking: 0,
    totalThinkingTime: 0.0,
    totalThinkingBlocks: 0,
    conversationsWithRecapTiming: 0,
    recapThinkingTime: 0,
    recapThinkingBlocks: 0,
    conversationDetails: [],
    thinkingDistribution: {
      "0-5 seconds": 0,
      "5-15 seconds": 0,
      "15-30 seconds": 0,
      "30-60 seconds": 0,
      "60+ seconds": 0,
    },
    allThinkingBlocks: [],
  };

  await readConversations(filename, (conversation) => {
    if (conversation && Object.getPrototypeOf(conversation) === Object.prototype && !Object.keys(conversation).length) return;
    if (!conversation || typeof conversation.mapping !== "object" || Array.isArray(conversation.mapping) || !conversation.mapping) {
      throw new TypeError("Expected a ChatGPT conversation with a mapping");
    }
    const i = results.totalConversations++;
    if (i % 500 === 0) {
      console.log(`Processing conversation ${i}...`);
    }

    const convId = conversation.conversation_id || `unknown_${i}`;
    const title = conversation.title || "Untitled";

    const { totalThinkingTime, thinkingBlocks, thinkingDetails, recapThinkingTime, recapThinkingBlocks } =
      analyzeConversationThinking(conversation);
    if (recapThinkingBlocks) {
      results.conversationsWithRecapTiming++;
      results.recapThinkingBlocks += recapThinkingBlocks;
      results.recapThinkingTime += recapThinkingTime;
    }

    if (totalThinkingTime > 0) {
      results.conversationsWithThinking++;
      results.totalThinkingTime += totalThinkingTime;
      results.totalThinkingBlocks += thinkingBlocks;

      // Add all individual thinking blocks to global list
      for (const block of thinkingDetails) results.allThinkingBlocks.push(block);

      // Categorize thinking time for distribution analysis
      if (totalThinkingTime < 5) {
        results.thinkingDistribution["0-5 seconds"]++;
      } else if (totalThinkingTime < 15) {
        results.thinkingDistribution["5-15 seconds"]++;
      } else if (totalThinkingTime < 30) {
        results.thinkingDistribution["15-30 seconds"]++;
      } else if (totalThinkingTime < 60) {
        results.thinkingDistribution["30-60 seconds"]++;
      } else {
        results.thinkingDistribution["60+ seconds"]++;
      }

      results.conversationDetails.push({
        conversationId: convId,
        title: title,
        thinkingTimeSec: totalThinkingTime,
        thinkingBlocks: thinkingBlocks,
        thinkingDetails: thinkingDetails,
      });
    }
  });

  return results;
}
