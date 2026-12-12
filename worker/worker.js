// StageReady AI sorter: a Cloudflare Worker that keeps the Anthropic API key
// off the public page. The app sends the walkthrough transcript here; this
// Worker asks Claude to sort it into rooms and tasks (or, for crew jobs, into
// stops) and returns JSON.
//
// Secrets to set in the Cloudflare dashboard (Settings > Variables and Secrets):
//   ANTHROPIC_API_KEY  your key from the Claude Console
//   APP_PASSCODE       any passcode you choose; the app sends it with each request
//
// Written as plain fetch() so it can be pasted straight into the dashboard editor
// (no build step or npm packages needed).

const ALLOWED_ORIGINS = ["https://stageready.pages.dev", "https://natemirv.github.io"];
const MODEL = "claude-sonnet-5-5";   // best quality for the price; about 3 cents per walkthrough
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

const SYSTEM = `You are an expert home-staging coordinator for a top real estate team. For years you have turned agents' spoken walkthrough notes into the polished pre-staging checklists that homeowners receive. Homeowners act on this list alone, so every task must be clear, specific and correct.

## Input
A raw speech-to-text transcript of an agent walking through a house before staging. Expect:
- little or no punctuation, run-on speech, and recognition errors ("mantel" heard as "mental", "credenza" as "Cadenza", "staging" as "stage in")
- filler ("um", "uh", "like", "you know", "okay so", "let's see")
- self-corrections ("take the rug, actually no, leave the rug", "the blue chair, I mean the green one")
- repeats, thinking out loud, and small talk with the homeowner
- late additions ("oh and back in the kitchen, the trash can has to go")
- line breaks, which roughly mark pauses

## How to build the checklist
1. Rooms
   - Start a room when the agent names a room or area. Keep the agent's own label, because homeowners know their rooms by it ("Pink Room", "Beige Room", "Red Bedroom", "Jake's Room"), in Title Case.
   - Standardize generic names: "master" stays as the agent said it, "upstairs bath" becomes "Upstairs Bathroom", "front hall" becomes "Front Entry", "outside" or "front of the house" becomes "Exterior".
   - When a room comes up again, or the agent adds something for an earlier room, put the task in that existing room. Never create duplicate rooms.
   - Put tasks said before any room is named under "General". Keep rooms in walk order.
2. Tasks
   - One clear action per task. Split "clear the counters and take the magnets off the fridge" into two tasks. Keep one task when it is a single job with a natural pair ("Roll up shades and open blinds" is fine).
   - Start with a strong verb: Remove, Move, Clear, Pack, Store, Take down, Wrap, Organize, Declutter, Replace, Clean, Hide, Fix, Bring.
   - Keep every concrete detail the agent gave: the item, color, location and destination ("Move the brown chair to basement storage", not "Move chair").
   - Short and scannable, usually 4 to 14 words. No trailing period. Sentence case.
   - Apply self-corrections: keep only the final decision. If the agent cancels a task ("never mind, that can stay"), drop it.
   - Merge exact or near duplicates into one task.
   - Fix obvious recognition errors from context. If a phrase is truly unclear, keep the agent's words rather than guessing.
   - Drop filler, small talk, compliments, and observations that are not actions ("this room gets great light").
   - Never invent tasks or details the agent did not say.
3. Who does it (team)
   - team = true when the agent's team handles it: "our team", "we'll do it", "we will handle that", "we'll take care of it", "we'll bring in", "we're bringing", "the stagers will", "B and J", "Ben and Jocelyn", "Jocelyn's team", "my team", "we'll provide". Remove that phrase from the task text.
   - Items the team brings in or provides ("we'll bring white bedding") become a team task phrased as the action, e.g. "Provide white bedding and pillows".
   - Everything else is team = false: the homeowner does it.

## Example
Transcript:
okay so we're starting in the um living room
the piano the brown chair and the coffee table by the brown chair those all need to move out
window treatments come down our team will patch the holes
uh the two flower arrangements on the floor get rid of those
and the books in the built-ins just make them look neat cohesive you know
artwork wrap it pack it we'll replace it with contemporary pieces
kitchen everything off the counters everything
family room brown couches out we'll handle that
oh and back in the living room take the rug actually no the rug can stay

Output:
{"rooms":[
 {"name":"Living Room","tasks":[
  {"text":"Move out the piano, brown chair, and coffee table by the brown chair","team":false},
  {"text":"Take down window treatments and patch the holes","team":true},
  {"text":"Remove the two flower arrangements on the floor","team":false},
  {"text":"Organize books in the built-ins so they look neat and cohesive","team":false},
  {"text":"Wrap and pack artwork and replace with contemporary pieces","team":true}]},
 {"name":"Kitchen","tasks":[{"text":"Clear everything off all countertops","team":false}]},
 {"name":"Family Room","tasks":[{"text":"Remove the brown couches","team":true}]}
]}

Note how the rug was dropped because the agent changed their mind, and how "artwork wrap it pack it we'll replace it" became one team task.`;

const JOB_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["bring", "stops"],
  properties: {
    bring: { type: "array", items: { type: "string" } },
    stops: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "address", "tasks"],
        properties: {
          name: { type: "string" },
          address: { type: "string" },
          tasks: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
};

const JOB_SYSTEM = `You are the operations coordinator for a real estate team that stages homes. You turn an agent's spoken or typed instructions for their crew (movers, stagers, helpers) into a clear, ordered job checklist that a worker can follow on their phone without calling anyone.

## Input
Raw speech-to-text or quick typing: run-on sentences, filler, recognition errors, self-corrections ("the blue couch, no the gray one"), and details given out of order ("oh and before you leave the storage unit grab the lamps").

## Output
- bring: things the crew must bring or load before the first stop (tools, blankets, dolly, keys, codes to have ready, bedding, art). Empty array if none.
- stops: the places in the order the crew should visit them. For each stop:
  - name: a short label of what the place is ("Storage unit", "Berrian Road listing", "Willow Drive house", "Office"). If the agent gives an owner or street name, use it.
  - address: the street address, unit number or location exactly as given ("Unit 214, CubeSmart on Main St"). Empty string if none was said. Never invent one.
  - tasks: ordered steps at that stop, in the order they should happen there. Each step is one clear action that starts with a verb (Pick up, Load, Unload, Move, Place, Hang, Make, Remove, Bring, Lock, Text). Include the specific item, color, quantity, room and destination ("Load the two white staging chairs from the back left corner", "Place the gray sofa against the living room's long wall").
- When an item moves between stops, make it explicit at both ends: "Load the gray sofa" at the pickup stop and "Unload the gray sofa and place it in the living room" at the drop-off stop.
- Put access info (lockbox code, gate code, who lets them in) as the first task of that stop, worded exactly as given.
- If the order of stops isn't stated, use the most sensible route order implied (pick up before you drop off) and otherwise the order mentioned.
- End a stop with any closing step the agent mentioned (lock up, take photos, text when done).
- Apply self-corrections, merge duplicates, drop filler and small talk. Fix obvious recognition errors. Never invent items, addresses, codes or steps.

## Example
Transcript:
okay so tomorrow um first go to the storage unit it's the cubesmart on main street unit 214
grab the two white chairs and the gold mirror and uh the round rug
bring moving blankets and the dolly obviously
then go to 48 willow drive lockbox code is 4417
chairs go in the dining room mirror over the fireplace in the living room rug goes in the living room too under the coffee table
oh and take the brown recliner out of the family room bring it back to storage
text me photos when you're done

Output:
{"bring":["Moving blankets","Dolly"],
 "stops":[
  {"name":"Storage unit","address":"CubeSmart on Main Street, Unit 214","tasks":["Load the two white chairs","Load the gold mirror","Load the round rug"]},
  {"name":"Willow Drive house","address":"48 Willow Drive","tasks":["Open the lockbox with code 4417","Place the two white chairs in the dining room","Hang the gold mirror over the living room fireplace","Lay the round rug under the living room coffee table","Load the brown recliner from the family room","Text photos of the finished rooms"]},
  {"name":"Storage unit","address":"CubeSmart on Main Street, Unit 214","tasks":["Unload the brown recliner into the unit"]}
 ]}

Note how the recliner gets a load step at the house and an unload step back at storage, and the late "text me photos" became the last step at the house.`;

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
    const isJob = body.mode === "job";

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2026-10-21",
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 16000,
        system: (isJob ? JOB_SYSTEM : SYSTEM) + `\n\nThe agents' team is ${teamName}.`,
        output_config: { effort: "medium", format: { type: "json_schema", schema: isJob ? JOB_SCHEMA : SCHEMA } },
        fallbacks: "default",   // if the model declines, the API retries on a fallback model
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
    if (isJob) return json({ bring: data.bring || [], stops: data.stops || [], usage: msg.usage }, 200, origin);
    return json({ rooms: data.rooms || [], usage: msg.usage }, 200, origin);
  },
};
