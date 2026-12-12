// StageReady AI sorter: a Cloudflare Worker that keeps the Anthropic API key
// off the public page. The app sends the walkthrough transcript here; this
// Worker asks Claude Haiku to sort it into rooms and tasks and returns JSON.
//
// Secrets to set in the Cloudflare dashboard (Settings > Variables and Secrets):
//   ANTHROPIC_API_KEY  your key from the Claude Console
//   APP_PASSCODE       any passcode you choose; the app sends it with each request
//
// Written as plain fetch() so it can be pasted straight into the dashboard editor
// (no build step or npm packages needed).

const ALLOWED_ORIGINS = ["https://natemirv.github.io"];
const MODEL = "claude-haiku-5-5";
const MAX_TRANSCRIPT_CHARS = 20000;   // about a 30 to 40 minute walkthrough
const MAX_REQUESTS_PER_HOUR = 30;     // per visitor IP, best effort

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["rooms"],
  properties: {
    rooms: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "tasks"],
        properties: {
          name: { type: "string" },
          tasks: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["text", "team"],
              properties: {
                text: { type: "string" },
                team: { type: "boolean" },
              },
            },
          },
        },
      },
    },
  },
};

const SYSTEM = `You turn a real estate agent's spoken pre-staging walkthrough into a clean checklist.

The input is raw speech-to-text. It has little or no punctuation, may contain recognition errors, filler words and repeats, and each new line is roughly a pause in speech.

Rules:
- Start a new room whenever the agent names a room or area (for example "kitchen", "pink room", "master bedroom", "upstairs bathroom", "front entry", "basement"). Use the agent's own name for the room, in Title Case. If the same room is mentioned again later, add the tasks to that room instead of creating a duplicate.
- Split the speech into separate, short, clear tasks. One action per task where reasonable. Start each task with a verb ("Remove", "Move", "Clear", "Pack", "Take down"). Fix obvious recognition errors and grammar, but keep the agent's meaning and specific details (items, colors, locations, names). Do not invent tasks.
- Set team to true when the agent says their own team will handle it ("our team", "we'll do it", "we will handle that", "B and J", "Ben and Jocelyn's team", "we'll bring in", "staging team will"). Remove that phrase from the task text. Otherwise team is false (the homeowner does it).
- Drop small talk and anything that is not a task.
- If no room has been named yet, put tasks under "General".
- Keep rooms in the order they were walked.`;

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-App-Passcode",
    "Access-Control-Max-Age": "86400",
  };
}
const json = (data, status, origin) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });

// Simple per-IP limit. It lives in memory, so it resets when Cloudflare recycles
// the Worker. Your real safety net is the monthly spend limit in the Claude Console.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now(), hour = 3600_000;
  const list = (hits.get(ip) || []).filter(t => now - t < hour);
  list.push(now); hits.set(ip, list);
  return list.length > MAX_REQUESTS_PER_HOUR;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== "POST") return json({ error: "Use POST" }, 405, origin);
    if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: "Not allowed" }, 403, origin);
    if (!env.APP_PASSCODE || request.headers.get("X-App-Passcode") !== env.APP_PASSCODE)
      return json({ error: "Wrong passcode" }, 401, origin);
    if (rateLimited(request.headers.get("CF-Connecting-IP") || "unknown"))
      return json({ error: "Too many requests. Try again in a bit." }, 429, origin);

    let body;
    try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400, origin); }
    const transcript = String(body.transcript || "").trim();
    if (!transcript) return json({ error: "Empty transcript" }, 400, origin);
    if (transcript.length > MAX_TRANSCRIPT_CHARS) return json({ error: "Transcript is too long" }, 413, origin);
    const teamName = String(body.teamName || "the agents").slice(0, 80);

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2026-10-21",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 8000,
        system: SYSTEM + `\nThe agents' team is ${teamName}.`,
        output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        messages: [{ role: "user", content: `<transcript>\n${transcript}\n</transcript>` }],
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.log("Anthropic API error", res.status, detail.slice(0, 500));
      return json({ error: "AI service error (" + res.status + ")" }, 502, origin);
    }
    const msg = await res.json();
    if (msg.stop_reason === "refusal") return json({ error: "The AI declined this request" }, 502, origin);
    if (msg.stop_reason === "max_tokens") return json({ error: "Walkthrough too long to sort in one go" }, 502, origin);
    const text = (msg.content || []).filter(b => b.type === "text").map(b => b.text).join("");
    let data;
    try { data = JSON.parse(text); } catch { return json({ error: "AI returned an unreadable answer" }, 502, origin); }
    return json({ rooms: data.rooms || [], usage: msg.usage }, 200, origin);
  },
};
