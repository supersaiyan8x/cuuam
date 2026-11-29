const PREFIX = "comment:";
const LIMIT = 10;
const MAX_STORED = 200;

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "Cache-Control": "no-store"
    }
  });
}

function clean(value, max) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export async function onRequestGet({ env, request }) {
  const url = new URL(request.url);
  const raw = Number(url.searchParams.get("limit"));
  const limit = Number.isInteger(raw) && raw > 0 ? Math.min(raw, LIMIT) : LIMIT;
  const listed = await env.COMMENTS_KV.list({ prefix: PREFIX, reverse: true, limit: LIMIT * 5 });
  const entries = await Promise.all(listed.keys.map(async (key) => {
    const value = await env.COMMENTS_KV.get(key.name, "json");
    return value ? Object.assign({}, value, { _key: key.name }) : null;
  }));
  const comments = entries
    .filter(Boolean)
    .sort((a, b) => String(b._key).localeCompare(String(a._key)))
    .slice(0, limit)
    .map((item) => {
      const out = Object.assign({}, item);
      delete out._key;
      return out;
    });
  return json({ comments });
}

export async function onRequestPost({ request, env }) {
  if (!(request.headers.get("content-type") || "").includes("application/json")) {
    return json({ error: "Vui lòng gửi dữ liệu JSON." }, 415);
  }
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: "Dữ liệu không hợp lệ." }, 400);
  }
  if (String(body.website || "").trim()) {
    return json({ error: "Không thể gửi đánh giá này." }, 400);
  }
  const name = clean(body.name, 40);
  const text = clean(body.text, 500);
  const rating = Number(body.rating);
  if (!name || !text || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return json({ error: "Họ tên, điểm và nội dung chưa đúng." }, 400);
  }
  const now = new Date();
  const id = (globalThis.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : String(now.getTime()) + "-" + Math.random().toString(36).slice(2);
  const comment = { id, name, rating, text, createdAt: now.toISOString() };
  const key = PREFIX + String(now.getTime()).padStart(16, "0") + ":" + id;
  await env.COMMENTS_KV.put(key, JSON.stringify(comment));
  try {
    const listed = await env.COMMENTS_KV.list({ prefix: PREFIX });
    const extra = listed.keys.length - MAX_STORED;
    if (extra > 0) {
      await Promise.all(listed.keys.slice(0, extra).map((k) => env.COMMENTS_KV.delete(k.name)));
    }
  } catch (e) {}
  return json({ comment }, 201);
}
