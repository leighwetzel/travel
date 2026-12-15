// travel-api: the small API behind travel.xoleigh.com.
// Data in D1 (env.DB), photos in R2 (env.PHOTOS). No logins in v1:
//   - Leigh's owner key arrives as "Authorization: Bearer <key>"; the Worker keeps only its SHA-256
//     (secret OWNER_KEY_SHA256), plus people.key_hash rows for later keys (Brian).
//   - Friends use one share key per trip, sent as ?k=<key>.
// Every access check goes through access() below, so new rules (viewer accounts, listed trips) are added there.
// Share responses are built from an allowlist of fields: private notes never leave the server for friends.

const PHOTO_SIZES = { thumb: 'thumb.jpg', large: 'large.jpg' };
const OWNER_PHOTO_TOKEN_HOURS = 12;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      const res = await route(request, env, url);
      for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
      res.headers.set('X-Robots-Tag', 'noindex, nofollow, noimageindex');
      return res;
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status, cors);
      console.error(err);
      return json({ error: 'Something went wrong' }, 500, cors);
    }
  },
};

async function route(request, env, url) {
  const parts = url.pathname.split('/').filter(Boolean);
  const m = request.method;

  if (m === 'GET' && parts[0] === 'health') return json({ ok: true });
  if (m === 'GET' && parts[0] === 'robots.txt') return new Response('User-agent: *\nDisallow: /\n');

  // GET /whoami -> { owner: true } when the bearer key is good
  if (m === 'GET' && parts[0] === 'whoami') {
    const who = await person(request, env);
    return json({ owner: !!who, name: who?.name ?? null });
  }

  // GET /trips -> owner's list of trips with share status
  if (m === 'GET' && parts[0] === 'trips' && parts.length === 1) {
    await requireOwner(request, env);
    const { results } = await env.DB.prepare(
      `SELECT t.id, t.title, t.short_title, t.start_date, t.end_date, t.visibility,
              (SELECT key FROM share_keys s WHERE s.trip_id = t.id AND s.revoked_at IS NULL
                ORDER BY created_at DESC LIMIT 1) AS share_key
         FROM trips t ORDER BY t.start_date DESC`).all();
    return json({ trips: results });
  }

  // GET /trips/:id -> the whole trip, shaped for whoever is asking
  if (m === 'GET' && parts[0] === 'trips' && parts.length === 2) {
    const a = await access(request, env, url, parts[1]);
    return json(await tripView(env, parts[1], a), 200, { 'Cache-Control': 'no-store' });
  }

  // POST /trips/:id/share -> new link (turns off any old one). DELETE -> turn the link off.
  if (parts[0] === 'trips' && parts[2] === 'share' && parts.length === 3) {
    await requireOwner(request, env);
    const trip = await env.DB.prepare('SELECT id FROM trips WHERE id = ?').bind(parts[1]).first();
    if (!trip) throw new HttpError(404, 'No such trip');
    const now = new Date().toISOString();
    if (m === 'POST') {
      const key = randomKey();
      await env.DB.batch([
        env.DB.prepare('UPDATE share_keys SET revoked_at = ? WHERE trip_id = ? AND revoked_at IS NULL').bind(now, trip.id),
        env.DB.prepare('INSERT INTO share_keys (key, trip_id) VALUES (?, ?)').bind(key, trip.id),
        env.DB.prepare(`UPDATE trips SET visibility = 'key_link' WHERE id = ?`).bind(trip.id),
      ]);
      return json({ key });
    }
    if (m === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare('UPDATE share_keys SET revoked_at = ? WHERE trip_id = ? AND revoked_at IS NULL').bind(now, trip.id),
        env.DB.prepare(`UPDATE trips SET visibility = 'private' WHERE id = ?`).bind(trip.id),
      ]);
      return json({ ok: true });
    }
  }

  // GET /photos/:id/:size?k=... (friends) or ?t=... (owner, short-lived token)
  if (m === 'GET' && parts[0] === 'photos' && parts.length === 3 && PHOTO_SIZES[parts[2]]) {
    const photo = await env.DB.prepare('SELECT id, trip_id, hidden, complete FROM photos WHERE id = ?').bind(parts[1]).first();
    if (!photo || !photo.complete) throw new HttpError(404, 'No such photo');
    const a = await access(request, env, url, photo.trip_id);
    if (photo.hidden && a.role !== 'owner') throw new HttpError(404, 'No such photo');
    const obj = await env.PHOTOS.get(`photos/${photo.id}/${PHOTO_SIZES[parts[2]]}`);
    if (!obj) throw new HttpError(404, 'No such photo');
    return new Response(obj.body, {
      headers: {
        'Content-Type': 'image/jpeg',
        // private: no shared caches. An hour on the viewer's own device, so turning a link off
        // stops new loads at once and old copies age out quickly.
        'Cache-Control': 'private, max-age=3600',
        'Content-Disposition': 'inline',
        'ETag': obj.httpEtag,
      },
    });
  }

  throw new HttpError(404, 'Not found');
}

// ---------------------------------------------------------------- access

// The one place that decides who can see a trip. Returns { role: 'owner' | 'friend', key? }.
async function access(request, env, url, tripId) {
  const trip = await env.DB.prepare('SELECT id, visibility FROM trips WHERE id = ?').bind(tripId).first();
  if (!trip) throw new HttpError(404, 'No such trip');
  if (await person(request, env)) return { role: 'owner' };

  const t = url.searchParams.get('t');
  if (t && (await checkPhotoToken(env, tripId, t))) return { role: 'owner' };

  const k = url.searchParams.get('k');
  if (k && trip.visibility !== 'private') {
    const row = await env.DB.prepare(
      'SELECT key FROM share_keys WHERE key = ? AND trip_id = ? AND revoked_at IS NULL').bind(k, tripId).first();
    if (row) return { role: 'friend', key: k };
  }
  // Same answer for "no such trip" and "no access", so trip ids can't be probed.
  throw new HttpError(404, 'This link is not working. Ask Leigh for a new one.');
}

async function person(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!key) return null;
  const hash = await sha256Hex(key);
  if (env.OWNER_KEY_SHA256 && timingSafeEqual(hash, env.OWNER_KEY_SHA256.trim().toLowerCase())) {
    return { id: 'leigh', name: 'Leigh', role: 'owner' };
  }
  const row = await env.DB.prepare(
    `SELECT id, name, role FROM people WHERE key_hash = ? AND role IN ('owner', 'editor')`).bind(hash).first();
  return row ?? null;
}

async function requireOwner(request, env) {
  const who = await person(request, env);
  if (!who) throw new HttpError(401, 'Owner key needed');
  return who;
}

// ---------------------------------------------------------------- the trip, shaped for the viewer

async function tripView(env, tripId, a) {
  const owner = a.role === 'owner';
  const [trip, days, places, visits, moments, photos, share] = await Promise.all([
    env.DB.prepare('SELECT * FROM trips WHERE id = ?').bind(tripId).first(),
    env.DB.prepare('SELECT date, tz, city, title, short FROM days WHERE trip_id = ? ORDER BY date').bind(tripId).all(),
    env.DB.prepare('SELECT * FROM places WHERE trip_id = ? ORDER BY name').bind(tripId).all(),
    env.DB.prepare(`SELECT id, date, time, sort, kind, title, detail, place_key, parent_id FROM visits
                     WHERE trip_id = ? AND removed = 0 ORDER BY date, sort, time`).bind(tripId).all(),
    env.DB.prepare('SELECT * FROM moments WHERE trip_id = ? ORDER BY date, time').bind(tripId).all(),
    env.DB.prepare(`SELECT id, taken_local, visit_id, moment_id, alt, caption, by_person, width, height, hidden
                      FROM photos WHERE trip_id = ? AND complete = 1 ORDER BY taken_local`).bind(tripId).all(),
    owner ? env.DB.prepare(`SELECT key, created_at FROM share_keys WHERE trip_id = ? AND revoked_at IS NULL
                             ORDER BY created_at DESC LIMIT 1`).bind(tripId).first() : null,
  ]);

  const out = {
    viewer: a.role,
    trip: {
      id: trip.id, title: trip.title, short_title: trip.short_title, start: trip.start_date, end: trip.end_date,
      travelers: trip.travelers, cover_photo: trip.cover_photo,
    },
    days: days.results,
    places: places.results.map((p) => {
      const o = {
        key: p.key, name: p.name, kind: p.kind, type: p.type, area: p.area, website: p.website, map_url: p.map_url,
        stars: p.stars, note: p.note, order_this: p.order_this, include_in_guides: p.include_in_guides,
        cover_photo: p.cover_photo,
      };
      if (owner) o.private_note = p.private_note;
      return o;
    }),
    visits: visits.results,
    moments: moments.results
      .filter((mo) => owner || mo.include_in_guides)
      .map((mo) => ({ id: mo.id, date: mo.date, time: mo.time, caption: mo.caption, visit_id: mo.visit_id, by: mo.by_person })),
    photos: photos.results
      .filter((p) => !p.hidden) // hidden photos stay stored but show to no one
      .map((p) => ({ id: p.id, taken: p.taken_local, visit_id: p.visit_id, moment_id: p.moment_id, alt: p.alt,
        caption: p.caption, by: p.by_person, w: p.width, h: p.height })),
    // What the page appends to photo addresses.
    photo_query: owner ? `t=${await makePhotoToken(env, tripId)}` : `k=${encodeURIComponent(a.key)}`,
  };
  if (owner) out.share = share ?? null;
  return out;
}

// ---------------------------------------------------------------- owner photo tokens

// <img> tags can't send the owner key, so owner pages get a short-lived signed token instead.
async function makePhotoToken(env, tripId) {
  const exp = Math.floor(Date.now() / 1000) + OWNER_PHOTO_TOKEN_HOURS * 3600;
  return `${exp}.${await hmac(env, `${tripId}:${exp}`)}`;
}
async function checkPhotoToken(env, tripId, token) {
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return timingSafeEqual(sig, await hmac(env, `${tripId}:${exp}`));
}
async function hmac(env, msg) {
  if (!env.OWNER_KEY_SHA256) throw new HttpError(500, 'OWNER_KEY_SHA256 is not set');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`photo-token:${env.OWNER_KEY_SHA256}`),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return b64url(new Uint8Array(sig)).slice(0, 32);
}

// ---------------------------------------------------------------- helpers

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

// 16 characters from a 31-character alphabet without look-alikes (about 79 bits).
function randomKey() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
