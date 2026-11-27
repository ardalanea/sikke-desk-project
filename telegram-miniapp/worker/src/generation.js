import { json } from "./auth.js";

// A request left on 'running' this long is treated as a dead run, so it
// cannot block the queue for ever.
const STALE_RUNNING_MS = 6 * 60 * 60 * 1000;
// After a start, the run needs a moment before it marks its request 'running'.
const START_GRACE_KEY = "sikke:routine_start_grace";
const START_GRACE_SECONDS = 120;

// Telegram-auth: queue a request for a new edition, then start the cloud routine
// (outside this Worker) that picks up 'pending' rows and runs the Sikke cycle.
// Runs go one at a time: if one is in progress the request waits, and the next
// run is started when that one reports done or failed (updateGenerationRequest).
// The routine's own scheduled check (four a day) picks up anything a failed
// start left behind.
export async function requestGeneration(env, body, user) {
  const now = new Date().toISOString();
  const id = `gen-${now}-${Math.random().toString(36).slice(2, 8)}`;
  await env.DB.prepare(
    "INSERT INTO generation_requests (id, requested_by, requested_at, angle, desks_json, status, updated_at) VALUES (?,?,?,?,?,'pending',?)"
  )
    .bind(id, user.telegram_user_id, now, body.angle || "", JSON.stringify(body.desks || []), now)
    .run();
  const busy = await runInProgress(env, true);
  const started = busy ? false : await fireRoutine(env, id);
  return json({ ok: true, id, started, busy });
}

async function runInProgress(env, honourGrace) {
  const cutoff = new Date(Date.now() - STALE_RUNNING_MS).toISOString();
  const running = await env.DB.prepare(
    "SELECT id FROM generation_requests WHERE status = 'running' AND updated_at > ? LIMIT 1"
  )
    .bind(cutoff)
    .first();
  if (running) return true;
  return honourGrace ? Boolean(await env.OAUTH_KV.get(START_GRACE_KEY)) : false;
}

// Starts the routine through its API trigger. Returns true only when a run
// was actually created; never throws, so queuing cannot fail because of it.
async function fireRoutine(env, requestId) {
  if (!env.ROUTINE_FIRE_URL || !env.ROUTINE_FIRE_TOKEN) return false;
  try {
    const res = await fetch(env.ROUTINE_FIRE_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.ROUTINE_FIRE_TOKEN}`,
        "anthropic-beta": "experimental-cc-routine-2026-04-01",
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({ text: `Mini App generation request ${requestId}` }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      console.log(`routine fire failed: HTTP ${res.status}`);
      return false;
    }
    await env.OAUTH_KV.put(START_GRACE_KEY, requestId, { expirationTtl: START_GRACE_SECONDS });
    return true;
  } catch (err) {
    console.log(`routine fire failed: ${err.message}`);
    return false;
  }
}

// Telegram-auth: so the Mini App can show "request queued, check back soon".
export async function listGenerationRequests(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM generation_requests ORDER BY requested_at DESC LIMIT 10"
  ).all();
  return json(results);
}

// Service-key only: the polling routine claims pending requests.
export async function listPendingGenerationRequests(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM generation_requests WHERE status = 'pending' ORDER BY requested_at ASC"
  ).all();
  return json(results);
}

// Service-key only: the polling routine updates status as it works.
export async function updateGenerationRequest(env, id, body) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE generation_requests SET status=?, edition_id=?, note=?, updated_at=? WHERE id=?"
  )
    .bind(body.status || "pending", body.edition_id || "", body.note || "", now, id)
    .run();
  // A finished run frees the desk: start the next waiting request, if any.
  if (body.status === "done" || body.status === "failed") {
    const next = await env.DB.prepare(
      "SELECT id FROM generation_requests WHERE status = 'pending' ORDER BY requested_at ASC LIMIT 1"
    ).first();
    if (next && !(await runInProgress(env, false))) await fireRoutine(env, next.id);
  }
  return json({ ok: true });
}
