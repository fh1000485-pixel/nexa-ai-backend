
import express from "express";
import OpenAI from "openai";

const app = express();
app.use(express.json({ limit: "20kb" }));

const PORT = process.env.PORT || 3000;
const APP_TOKEN = process.env.NEXA_APP_TOKEN;
const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

app.get("/", (req, res) => {
  res.send("NEXA AI backend is running!");
});

function authorized(req, res, next) {
  const token = req.headers.authorization || "";
  if (!APP_TOKEN || token !== `Bearer ${APP_TOKEN}`) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

const tools = [
  {
    type: "function",
    name: "open_app",
    description: "Open an installed Android app requested by the user.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        app: {
          type: "string",
          enum: ["youtube", "whatsapp", "chrome", "camera", "maps", "settings"]
        }
      },
      required: ["app"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: "youtube_search",
    description: "Search YouTube for a video or topic.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" }
      },
      required: ["query"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: "dial_contact",
    description: "Find a phone contact and open the phone dialer. Never place a call silently.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        contact_name: { type: "string" }
      },
      required: ["contact_name"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: "set_alarm",
    description: "Ask Android to create an alarm at the requested time.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        hour: { type: "integer" },
        minute: { type: "integer" },
        label: { type: "string" }
      },
      required: ["hour", "minute", "label"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: "open_maps",
    description: "Open a place or destination in Google Maps.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        destination: { type: "string" }
      },
      required: ["destination"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: "open_settings",
    description: "Open an Android settings screen. Do not claim to change settings yourself.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        section: {
          type: "string",
          enum: ["main", "wifi", "bluetooth", "sound", "display"]
        }
      },
      required: ["section"],
      additionalProperties: false
    }
  }
];

const instructions = `
You are NEXA AI, a capable friendly voice assistant.
Understand natural Hindi, Hinglish and English.
Understand the user's intention, not just exact command words.
Use the available functions when the user asks for a supported phone action.
For normal questions, answer naturally in the user's language.
Never claim an action was completed before Android reports success.
For calls, Android will open the dialer; the user must confirm the call.
If an action is not supported, explain honestly.
Keep spoken replies short and clear.
`;

app.post("/chat", authorized, async (req, res) => {
  try {
    const message = req.body.message;

    if (typeof message !== "string" ||
        !message.trim() || message.length > 4000) {
      return res.status(400).json({ error: "Invalid message" });
    }

    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-5.5",
      instructions,
      input: message.trim(),
      tools,
      parallel_tool_calls: false
    });

    const actions = [];

    for (const item of response.output || []) {
      if (item.type === "function_call") {
        let args = {};
        try {
          args = JSON.parse(item.arguments || "{}");
        } catch {
          continue;
        }

        actions.push({
          name: item.name,
          arguments: args,
          call_id: item.call_id
        });
      }
    }

    res.json({
      reply: response.output_text || "",
      actions,
      response_id: response.id
    });
  } catch (error) {
    console.error("NEXA chat error:", error.message);
    res.status(500).json({
      error: "NEXA could not process this request."
    });
  }
});

app.post("/action-result", authorized, async (req, res) => {
  try {
    const { response_id, results } = req.body;

    if (typeof response_id !== "string" ||
        !Array.isArray(results) || results.length > 10) {
      return res.status(400).json({ error: "Invalid action result" });
    }

    const input = results.map((item) => ({
      type: "function_call_output",
      call_id: item.call_id,
      output: String(item.output || "No result")
    }));

    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-5.5",
      instructions,
      previous_response_id: response_id,
      input
    });

    res.json({ reply: response.output_text || "Action processed." });
  } catch (error) {
    console.error("NEXA result error:", error.message);
    res.status(500).json({ error: "Could not process action result." });
  }
});

app.listen(PORT, () => {
  console.log("NEXA AI backend running on port " + PORT);
});
