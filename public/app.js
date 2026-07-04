// Agent Playground — frontend.
// Streams the agent's steps (thinking → tool calls → answer) from the server
// and renders them as a live trace, so learners can see exactly how an agent
// turns a message into an answer.

const $ = (sel) => document.querySelector(sel);

const messagesEl = $("#messages");
const emptyState = $("#empty-state");
const chatForm = $("#chat-form");
const chatInput = $("#chat-input");
const sendBtn = $("#send-btn");
const skillEditor = $("#skill-editor");
const skillSave = $("#skill-save");
const skillStatus = $("#skill-status");
const toolsList = $("#tools-list");
const modelBadge = $("#model-badge");
const resetBtn = $("#reset-btn");

let sessionId = null;   // set by the first agent turn; keeps the conversation going
let busy = false;
const toolUseCounts = {};

/* ── Load skill + tools into the side panels ─────────────────────── */

async function loadConfig() {
  const res = await fetch("/api/config");
  const { skill, tools } = await res.json();

  skillEditor.value = skill;

  toolsList.innerHTML = "";
  for (const tool of tools) {
    const card = document.createElement("div");
    card.className = "tool-card";
    card.id = `tool-card-${tool.name}`;
    card.innerHTML = `
      <h3>⚙️ ${tool.name} <span class="uses" hidden>0×</span></h3>
      <p>${escapeHtml(tool.description)}</p>
      <div class="tool-params">
        ${tool.params
          .map(
            (p) => `
          <div class="tool-param">
            <span class="pname">${escapeHtml(p.name)}</span>
            <span class="ptype">${escapeHtml(p.type)}</span>
            <span class="pdesc">— ${escapeHtml(p.description)}</span>
          </div>`
          )
          .join("")}
      </div>`;
    toolsList.appendChild(card);
  }
}

/* ── Skill editing ───────────────────────────────────────────────── */

skillEditor.addEventListener("input", () => {
  skillStatus.textContent = "unsaved changes";
  skillStatus.className = "status dirty";
});

skillSave.addEventListener("click", async () => {
  const res = await fetch("/api/skill", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ skill: skillEditor.value }),
  });
  if (res.ok) {
    skillStatus.textContent = "saved ✓ — applies to your next message";
    skillStatus.className = "status";
    setTimeout(() => {
      if (skillStatus.className === "status") skillStatus.textContent = "";
    }, 4000);
  } else {
    skillStatus.textContent = "save failed";
    skillStatus.className = "status dirty";
  }
});

/* ── Chat ────────────────────────────────────────────────────────── */

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (text && !busy) sendMessage(text);
});

document.querySelectorAll(".chip").forEach((chip) =>
  chip.addEventListener("click", () => {
    if (!busy) sendMessage(chip.textContent.trim());
  })
);

resetBtn.addEventListener("click", () => {
  sessionId = null;
  messagesEl.querySelectorAll(".msg-user, .trace").forEach((el) => el.remove());
  emptyState.hidden = false;
});

async function sendMessage(text) {
  busy = true;
  sendBtn.disabled = true;
  chatInput.value = "";
  emptyState.hidden = true;

  // user bubble
  const userEl = document.createElement("div");
  userEl.className = "msg-user";
  userEl.textContent = text;
  messagesEl.appendChild(userEl);

  // trace container for the agent's steps
  const trace = document.createElement("div");
  trace.className = "trace";
  messagesEl.appendChild(trace);

  const working = document.createElement("div");
  working.className = "working";
  working.innerHTML = `<span class="dots"><span></span><span></span><span></span></span> agent is working…`;
  trace.appendChild(working);
  scrollDown();

  let stepNum = 0;
  const toolCards = {}; // tool_use id → step element (to attach the result)
  let lastTextLabel = null; // so interim narration gets relabeled once more steps follow

  const nextStepNum = () => `Step ${++stepNum}`;

  // The final text block is the Answer; any earlier text was just the agent
  // narrating progress. Relabel the previous text step when a new step lands.
  function demoteLastText() {
    if (lastTextLabel) {
      lastTextLabel.innerHTML = lastTextLabel.innerHTML.replace("💬 Answer", "💬 Progress update");
      lastTextLabel = null;
    }
  }

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, sessionId }),
    });
    if (!res.ok || !res.body) throw new Error(`server error (${res.status})`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });

      let idx;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of chunk.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          handleEvent(JSON.parse(line.slice(6)));
        }
      }
    }
  } catch (err) {
    addErrorStep(trace, String(err?.message ?? err));
  }

  working.remove();
  busy = false;
  sendBtn.disabled = false;
  chatInput.focus();
  scrollDown();

  function handleEvent(ev) {
    switch (ev.type) {
      case "init": {
        sessionId = ev.sessionId;
        if (ev.model) modelBadge.textContent = `model: ${ev.model}`;
        break;
      }

      case "thinking": {
        demoteLastText();
        const step = document.createElement("details");
        step.className = "step step-thinking";
        step.innerHTML = `
          <summary class="step-label">
            <span class="step-num">${nextStepNum()}</span> 💭 Thinking
            <span class="disclosure">click to expand</span>
          </summary>
          <div class="step-body">${escapeHtml(ev.text)}</div>`;
        trace.insertBefore(step, working);
        scrollDown();
        break;
      }

      case "tool_use": {
        demoteLastText();
        const step = document.createElement("div");
        step.className = "step step-tool";
        step.innerHTML = `
          <div class="step-label">
            <span class="step-num">${nextStepNum()}</span> 🔧 Tool call
            <span class="tool-name">${escapeHtml(ev.name)}</span>
          </div>
          <pre class="tool-input">${escapeHtml(JSON.stringify(ev.input, null, 2))}</pre>
          <div class="tool-pending">running…</div>`;
        trace.insertBefore(step, working);
        toolCards[ev.id] = step;
        flashToolCard(ev.name);
        scrollDown();
        break;
      }

      case "tool_result": {
        const step = toolCards[ev.id];
        if (!step) break;
        step.querySelector(".tool-pending")?.remove();
        const result = document.createElement("div");
        result.className = "tool-result" + (ev.isError ? " error" : "");
        result.innerHTML = `<span>${ev.isError ? "✗" : "→"}</span><span>${escapeHtml(ev.content)}</span>`;
        step.appendChild(result);
        scrollDown();
        break;
      }

      case "text": {
        demoteLastText();
        const step = document.createElement("div");
        step.className = "step step-answer";
        step.innerHTML = `
          <div class="step-label">
            <span class="step-num">${nextStepNum()}</span> 💬 Answer
          </div>
          <div class="step-body">${renderText(ev.text)}</div>`;
        trace.insertBefore(step, working);
        lastTextLabel = step.querySelector(".step-label");
        scrollDown();
        break;
      }

      case "result": {
        const stats = document.createElement("div");
        stats.className = "trace-stats";
        const bits = [];
        if (ev.turns != null) bits.push(`↻ ${ev.turns} turn${ev.turns === 1 ? "" : "s"}`);
        if (ev.durationMs != null) bits.push(`⏱ ${(ev.durationMs / 1000).toFixed(1)}s`);
        if (ev.costUsd != null) bits.push(`$ ${ev.costUsd.toFixed(4)}`);
        stats.innerHTML = bits.map((b) => `<span>${b}</span>`).join("");
        trace.appendChild(stats);
        break;
      }

      case "error": {
        addErrorStep(trace, ev.message);
        break;
      }
    }
  }
}

function addErrorStep(trace, message) {
  const step = document.createElement("div");
  step.className = "step step-error";
  step.innerHTML = `
    <div class="step-label">⚠️ Error</div>
    <div class="step-body">${escapeHtml(message)}</div>`;
  trace.appendChild(step);
}

function flashToolCard(name) {
  const card = document.getElementById(`tool-card-${name}`);
  if (!card) return;
  toolUseCounts[name] = (toolUseCounts[name] || 0) + 1;
  const uses = card.querySelector(".uses");
  uses.hidden = false;
  uses.textContent = `${toolUseCounts[name]}× used`;
  card.classList.add("active");
  setTimeout(() => card.classList.remove("active"), 2500);
}

/* ── Small helpers ───────────────────────────────────────────────── */

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Minimal markdown-ish rendering: **bold**, `code`, line breaks.
function renderText(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br>");
}

function scrollDown() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

loadConfig();
chatInput.focus();
