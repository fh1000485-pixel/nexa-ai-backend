
import express from "express";
import OpenAI from "openai";

const app = express();
app.use(express.json({ limit: "20kb" }));

const PORT = process.env.PORT || 3000;

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

const requests = new Map();

app.get("/", (req, res) => {
  res.send("NEXA AI backend is running!");
});

app.post("/chat", async (req, res) => {
  try {
    const ip = req.ip;
    const now = Date.now();
    const record = requests.get(ip);

    if (record && now - record.time < 15 * 60 * 1000 &&
        record.count >= 20) {
      return res.status(429).json({
        error: "Too many requests. Try again later."
      });
    }

    if (!record || now - record.time >= 15 * 60 * 1000) {
      requests.set(ip, { time: now, count: 1 });
    } else {
      record.count++;
    }

    const message = req.body.message;

    if (typeof message !== "string" ||
        !message.trim() || message.length > 4000) {
      return res.status(400).json({
        error: "Please send a valid message."
      });
    }

    const response = await client.responses.create({
      model: "gpt-5.5",
      instructions:
        "You are NEXA AI, a friendly personal assistant. " +
        "Reply naturally in the language the user uses. " +
        "You can explain tasks and suggest safe phone actions, " +
        "but do not claim to have performed actions you cannot perform.",
      input: message.trim()
    });

    res.json({
      reply: response.output_text
    });

  } catch (error) {
    console.error("NEXA error:", error.message);
    res.status(500).json({
      error: "NEXA could not process your message."
    });
  }
});

app.listen(PORT, () => {
  console.log("NEXA backend running on port " + PORT);
});
