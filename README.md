# ⚡ Agent Playground

A teaching playground for explaining how AI agents work. Chat with a simple
agent and watch — live, step by step — how it reads its **skill**, **thinks**,
picks **tools**, and turns tool results into an **answer**.

Built on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript)
and authenticated with your local **Claude Code login** — no API key needed.

## Run it

```sh
npm install
npm start          # → http://localhost:3457
```

Requires Node 18+ and a machine where you've logged into Claude Code.

## What's in the UI

| Panel | What it teaches |
|---|---|
| **📜 Skill** (left) | The agent's instructions. Edit + save, send a new message, and the agent's behavior changes immediately. |
| **💬 Chat** (center) | Every agent turn renders as a numbered trace: 💭 thinking → 🔧 tool call (with exact JSON input) → ✅ tool result → 💬 answer, plus turn count / duration / cost. |
| **🔧 Tools** (right) | The tool catalog the agent sees (name, description, parameters). Cards light up when their tool gets called. |

## How it works

- `skill.md` — the system prompt ("skill"). Read fresh on every message, so edits apply instantly. (`skill.example.md` keeps the original default if you want to reset.)
- `tools.js` — three custom tools (`calculator`, `compound_interest`, `tip_split`) defined with `tool()` + zod schemas and served to the agent via an in-process MCP server (`createSdkMcpServer`).
- `server.js` — Express server. `POST /api/chat` runs `query()` from the Agent SDK and relays each SDK message (thinking blocks, tool_use, tool_result, text, final result) to the browser as Server-Sent Events. Conversations continue across messages via the SDK's `resume: sessionId`.
- `public/` — static UI, no build step.

The agent is sandboxed to the playground: `tools: []`, `strictMcpConfig: true`,
and `settingSources: []` mean it gets **only** the three playground tools —
none of Claude Code's built-in tools or your personal MCP servers.

## Teaching ideas

1. Say **"hi"** — no tools needed, just skill + answer.
2. Ask **"What's 847 × 392?"** — one tool call.
3. Ask **"$5,000 at 6% monthly vs 6.2% yearly for 10 years — which wins?"** — watch it chain multiple tool calls and think between them.
4. Edit the skill: rename the agent, make it answer in pirate speak, or delete the "always use tools" rule and watch it do math in its head instead.
5. Add a fourth tool in `tools.js` (copy an existing spec), restart, and the agent starts using it — no other changes needed.

## License

MIT — see [LICENSE](LICENSE).
