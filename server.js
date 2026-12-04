const express = require("express");
const cors = require("cors");
const crypto = require("crypto");

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

const PORT = process.env.PORT || 3000;
const NEXA_APP_TOKEN = process.env.NEXA_APP_TOKEN;

const AI_API_KEY = process.env.AI_API_KEY;
const AI_BASE_URL = (
  process.env.AI_BASE_URL || "https://api.groq.com/openai/v1"
).replace(/\/+$/, "");
const AI_MODEL = process.env.AI_MODEL || "llama-3.3-70b-versatile";

const SYSTEM_PROMPT = `
You are NEXA AI, a friendly and capable personal AI assistant.

Talk naturally and helpfully. Understand Hindi, Hinglish and English.
Reply in the language the user uses.

You can request these Android actions when appropriate:
open_app, youtube_search, dial_contact, set_alarm, open_maps, open_settings.

IMPORTANT RULES:
- Use an action when the user clearly asks you to perform it.
- For normal questions, answer normally without an action.
- Never say an action succeeded before Android reports its result.
- For calls, Android may only open the dialer. The user must confirm.
- Never invent contact numbers or claim a call was completed.
- If the user asks to call "Maa", pass "Maa" as contact_name.
- If the user asks for a recipe video, use youtube_search with the recipe topic.
- For set_alarm use 24-hour format: hour 0-23 and minute 0-59.
- Be concise, friendly and clear.
`;

const tools = [
  {
    type: "function",
    function: {
      name: "open_app",
      description:
        "Open an installed Android app such as WhatsApp, Chrome, Camera, YouTube or Maps.",
      parameters: {
        type: "object",
        properties: {
          app: { type: "string", description: "App name, e.g. whatsapp" }
        },
        required: ["app"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "youtube_search",
      description: "Search YouTube for a video or topic.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "dial_contact",
      description:
        "Open the Android dialer for a saved contact name. Never claim a call was placed.",
      parameters: {
        type: "object",
        properties: { contact_name: { type: "string" } },
        required: ["contact_name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "set_alarm",
      description: "Open the Android alarm screen to set an alarm.",
      parameters: {
        type: "object",
        properties: {
          hour: { type: "integer", description: "0-23" },
          minute: { type: "integer", description: "0-59" },
          label: { type: "string" }
        },
        required: ["hour", "minute"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "open_maps",
      description: "Open Google Maps and search for a place or directions.",
      parameters: {
        type: "object",
        properties: { destination: { type: "string" } },
        required: ["destination"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "open_settings",
      description:
        "Open an Android settings page such as wifi, bluetooth, display, sound, battery or location.",
      parameters: {
        type: "object",
        properties: { section: { type: "string" } },
        required: ["section"]
      }
    }
  }
];

const conversations = new Map();
const CONVERSATION_TTL_MS = 15 * 60 * 1000;
const MAX_HISTORY = 30;

setInterval(() => {
  const now = Date.now();
  for (const [id, convo] of conversations) {
    if (now - convo.time > CONVERSATION_TTL_MS) {
      conversations.delete(id);
    }
  }
}, 60 * 1000).unref();

function newId() {
  return (
    "nx_" +
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 10)
  );
}

function getToken(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function authenticate(req, res, next) {
  if (!NEXA_APP_TOKEN) {
    return res
      .status(500)
      .json({ error: "Server is missing NEXA_APP_TOKEN setting." });
  }
  const token = getToken(req) || req.headers["x-nexa-token"] || "";
  if (!token || !safeEqual(token, NEXA_APP_TOKEN)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

function getConversation(id) {
  let convoId = id && conversations.has(id) ? id : newId();
  let convo = conversations.get(convoId);
  if (!convo) {
    convo = { messages: [], time: Date.now() };
    conversations.set(convoId, convo);
  }
  convo.time = Date.now();
  return { convoId, convo };
}

function trimHistory(convo) {
  while (convo.messages.length > MAX_HISTORY) {
    convo.messages.shift();
  }
  // history must not start with a tool result or an assistant tool call
  while (
    convo.messages.length > 0 &&
    convo.messages[0].role !== "user"
  ) {
    convo.messages.shift();
  }
}

async function callModel(messages) {
  const response = await fetch(AI_BASE_URL + "/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + AI_API_KEY
    },
    body: JSON.stringify({
      model: AI_MODEL,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
      tools: tools,
      tool_choice: "auto",
      temperature: 0.6,
      max_tokens: 800
    }),
    signal: AbortSignal.timeout(45000)
  });

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error("AI provider returned invalid response.");
  }
  if (!response.ok) {
    const msg =
      (data && data.error && data.error.message) ||
      "AI provider error " + response.status;
    throw new Error(msg);
  }
  const message = data.choices && data.choices[0] && data.choices[0].message;
  if (!message) {
    throw new Error("AI provider returned no message.");
  }
  return message;
}

app.get("/", (req, res) => {
  res.json({ ok: true, name: "NEXA AI backend" });
});

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    hasToken: Boolean(NEXA_APP_TOKEN),
    hasAiKey: Boolean(AI_API_KEY),
    model: AI_MODEL
  });
});

app.post("/chat", authenticate, async (req, res) => {
  try {
    if (!AI_API_KEY) {
      return res
        .status(500)
        .json({ error: "Server is missing AI_API_KEY setting." });
    }

    const body = req.body || {};
    const userMessage = String(
      body.message || body.text || body.prompt || ""
    ).trim();
    const conversationId = body.conversation_id || body.conversationId || "";
    const actionResult = body.action_result || body.actionResult || null;

    const { convoId, convo } = getConversation(conversationId);

    if (actionResult && actionResult.tool_call_id) {
      const result =
        typeof actionResult.result === "string"
          ? actionResult.result
          : JSON.stringify(actionResult.result || {});
      convo.messages.push({
        role: "tool",
        tool_call_id: String(actionResult.tool_call_id),
        content: result.slice(0, 2000)
      });
    } else if (userMessage) {
      convo.messages.push({
        role: "user",
        content: userMessage.slice(0, 4000)
      });
    } else {
      return res.status(400).json({ error: "Message is required." });
    }

    trimHistory(convo);

    const message = await callModel(convo.messages);
    const toolCalls = Array.isArray(message.tool_calls)
      ? message.tool_calls
      : [];

    if (toolCalls.length > 0) {
      const call = toolCalls[0];
      let args = {};
      try {
        args = JSON.parse(call.function.arguments || "{}");
      } catch (e) {
        args = {};
      }

      convo.messages.push({
        role: "assistant",
        content: message.content || null,
        tool_calls: [call]
      });

      return res.json({
        conversation_id: convoId,
        reply: message.content || "",
        action: {
          id: call.id,
          name: call.function.name,
          args: args,
          arguments: args
        }
      });
    }

    const reply = message.content || "";
    convo.messages.push({ role: "assistant", content: reply });

    return res.json({
      conversation_id: convoId,
      reply: reply,
      action: null
    });
  } catch (err) {
    console.error("Chat error:", err && err.message ? err.message : err);
    return res
      .status(500)
      .json({ error: err && err.message ? err.message : "Server error" });
  }
});

app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.listen(PORT, () => {
  console.log("NEXA AI backend running on port " + PORT);
});
