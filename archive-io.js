import { createReadStream } from "node:fs";
import { createRequire } from "node:module";
import { pipeline } from "node:stream/promises";

const require = createRequire(import.meta.url);
const { parser } = require("stream-json");
const { streamArray } = require("stream-json/streamers/StreamArray");

export function readConversations(file, visit) {
  return pipeline(createReadStream(file), parser(), streamArray(), async (entries) => {
    for await (const { value } of entries) await visit(value);
  });
}
