const express = require("express");
const cors = require("cors");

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

function authenticate(req, re
