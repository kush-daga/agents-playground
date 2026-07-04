// Agent Playground server.
//
// - Serves the static UI from ./public
// - GET  /api/config  → current skill + tool catalog (for the side panels)
// - PUT  /api/skill   → save an edited skill (applies to the next message)
// - POST /api/chat    → runs the agent via the Claude Agent SDK and streams
//                       every step (thinking, tool calls, tool results, text,
//                       final stats) back as Server-Sent Events.
//
// Auth: the Agent SDK picks up your local Claude Code login automatically —
// no ANTHROPIC_API_KEY needed.
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { playgroundServer, toolCatalog, SERVER_NAME } from "./tools.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_PATH = path.join(__dirname, "skill.md");
const PORT = process.env.PORT || 3457;

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/config", (_req, res) => {
  res.json({
    skill: fs.readFileSync(SKILL_PATH, "utf8"),
    tools: toolCatalog,
  });
});

app.put("/api/skill", (req, res) => {
  const { skill } = req.body ?? {};
  if (typeof skill !== "string" || !skill.trim()) {
    return res.status(400).json({ error: "skill must be a non-empty string" });
  }
  fs.writeFileSync(SKILL_PATH, skill);
  res.json({ ok: true });
});

// Turn a tool_result content payload (string | block array) into plain text.
function flattenContent(content) {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => (typeof b === "string" ? b : b?.text ?? ""))
      .filter(Boolean)
      .join("\n");
  }
  return JSON.stringify(content);
}

const TOOL_PREFIX = `mcp__${SERVER_NAME}__`;
const shortToolName = (name) =>
  name.startsWith(TOOL_PREFIX) ? name.slice(TOOL_PREFIX.length) : name;

app.post("/api/chat", async (req, res) => {
  const { message, sessionId } = req.body ?? {};
  if (typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "message required" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);

  try {
    // Read the skill fresh on every message so edits apply immediately.
    const skill = fs.readFileSync(SKILL_PATH, "utf8");

    const stream = query({
      prompt: message,
      options: {
        systemPrompt: skill,
        mcpServers: { [SERVER_NAME]: playgroundServer },
        allowedTools: toolCatalog.map((t) => t.fullName),
        // No built-in tools (Bash, Read, ...) — the agent only gets the
        // playground tools, which keeps the demo focused and safe.
        tools: [],
        // Isolate the playground: ignore the user's global Claude Code
        // settings and MCP servers so the agent ONLY has the tools above.
        strictMcpConfig: true,
        settingSources: [],
        maxTurns: 12,
        // Ask for readable thinking summaries — without this, thinking
        // blocks stream with empty text on newer models.
        thinking: { type: "adaptive", display: "summarized" },
        ...(sessionId ? { resume: sessionId } : {}),
      },
    });

    for await (const msg of stream) {
      if (msg.type === "system" && msg.subtype === "init") {
        send({ type: "init", sessionId: msg.session_id, model: msg.model });
      } else if (msg.type === "assistant") {
        for (const block of msg.message?.content ?? []) {
          if (block.type === "thinking" && block.thinking?.trim()) {
            send({ type: "thinking", text: block.thinking });
          } else if (block.type === "text" && block.text?.trim()) {
            send({ type: "text", text: block.text });
          } else if (block.type === "tool_use") {
            send({
              type: "tool_use",
              id: block.id,
              name: shortToolName(block.name),
              input: block.input,
            });
          }
        }
      } else if (msg.type === "user") {
        const content = msg.message?.content;
        if (Array.isArray(content)) {
          for (const block of content) {
            if (block.type === "tool_result") {
              send({
                type: "tool_result",
                id: block.tool_use_id,
                content: flattenContent(block.content),
                isError: Boolean(block.is_error),
              });
            }
          }
        }
      } else if (msg.type === "result") {
        send({
          type: "result",
          subtype: msg.subtype,
          sessionId: msg.session_id,
          turns: msg.num_turns,
          costUsd: msg.total_cost_usd,
          durationMs: msg.duration_ms,
        });
      }
    }
  } catch (err) {
    send({ type: "error", message: String(err?.message ?? err) });
  }

  send({ type: "done" });
  res.end();
});

app.listen(PORT, () => {
  console.log(`⚡ Agent Playground running at http://localhost:${PORT}`);
});
