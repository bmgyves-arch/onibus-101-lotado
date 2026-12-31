const MAX_SCORE = 999999;
const MAX_ENTRIES_PER_REQUEST = 20;
const TOP_N = 50;
const BLOCKED_NAME_PARTS = [
  "caralho", "buceta", "cuzao", "fodase", "foda", "merda", "putaria", "puta",
  "viado", "bicha", "arrombado", "desgraca", "vagabunda", "piranha", "xereca",
  "piroca", "cacete", "porra", "filhadaputa", "corno", "pqp", "vsf", "tnc", "fdp",
  "fuck", "shit", "bitch", "asshole", "pussy", "nigger", "nigga", "faggot",
  "whore", "slut", "cunt", "bastard", "dick"
];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function cleanName(raw) {
  return String(raw ?? "")
    .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9 _.\-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 16)
    .trim();
}

function nameIsBlocked(name) {
  const flat = name.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e")
    .replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t")
    .replace(/[^a-z]/g, "");
  return BLOCKED_NAME_PARTS.some((word) => flat.includes(word));
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function ensureSchema(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS scores (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      score INTEGER NOT NULL CHECK (score > 0 AND score <= ${MAX_SCORE}),
      date TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      ip_hash TEXT NOT NULL,
      dev INTEGER NOT NULL DEFAULT 0
    )`),
    db.prepare("CREATE INDEX IF NOT EXISTS scores_rank_idx ON scores (score DESC, date ASC)"),
    db.prepare("CREATE INDEX IF NOT EXISTS scores_rate_idx ON scores (ip_hash, created_at DESC)")
  ]);
  try {
    await db.prepare("ALTER TABLE scores ADD COLUMN dev INTEGER NOT NULL DEFAULT 0").run();
  } catch { /* coluna ja existe */ }
}

async function readScores(db) {
  const { results } = await db.prepare(
    "SELECT id, name, score, date, dev FROM scores ORDER BY score DESC, date ASC LIMIT ?"
  ).bind(TOP_N).all();
  return results || [];
}

function validateEntry(raw, now) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "");
  if (!/^[A-Za-z0-9_-]{6,48}$/.test(id)) return null;
  const name = cleanName(raw.name);
  if (name.length < 2 || nameIsBlocked(name)) return null;
  const dev = (raw.dev === true || raw.dev === 1 || /\u00A9/.test(String(raw.name || ""))) ? 1 : 0;
  const score = Math.floor(Number(raw.score));
  if (!Number.isFinite(score) || score <= 0 || score > MAX_SCORE) return null;
  const parsedDate = new Date(raw.date);
  const date = Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() > now + 86400000
    ? new Date(now).toISOString()
    : parsedDate.toISOString();
  return { id, name, score, date, dev };
}

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ error: "ranking_not_configured" }, 503);
  try {
    await ensureSchema(env.DB);
    return json({ scores: await readScores(env.DB) });
  } catch {
    return json({ error: "ranking_unavailable" }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "ranking_not_configured" }, 503);

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const rawEntries = Array.isArray(payload?.entries) ? payload.entries : [];
  if (!rawEntries.length || rawEntries.length > MAX_ENTRIES_PER_REQUEST) {
    return json({ error: "invalid_entries" }, 400);
  }

  const now = Date.now();
  const entries = rawEntries.map((entry) => validateEntry(entry, now));
  if (entries.some((entry) => !entry)) {
    return json({ error: "invalid_entry" }, 400);
  }

  try {
    await ensureSchema(env.DB);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const ipHash = await sha256(`onibus-101-lotado:${ip}`);
    const recent = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM scores WHERE ip_hash = ? AND created_at > ?"
    ).bind(ipHash, now - 60000).first();
    if ((recent?.total || 0) + entries.length > 30) {
      return json({ error: "rate_limited" }, 429);
    }

    await env.DB.batch(entries.map((entry) => env.DB.prepare(
      "INSERT OR IGNORE INTO scores (id, name, score, date, created_at, ip_hash, dev) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(entry.id, entry.name, entry.score, entry.date, now, ipHash, entry.dev)));

    return json({ scores: await readScores(env.DB) });
  } catch {
    return json({ error: "ranking_unavailable" }, 500);
  }
}

export function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Allow": "GET, POST, OPTIONS",
      "Cache-Control": "no-store"
    }
  });
}
