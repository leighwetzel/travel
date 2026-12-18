// travel-api: the small API behind travel.xoleigh.com.
// Data in D1 (env.DB), photos in R2 (env.PHOTOS).
//   - Leigh's owner key arrives as "Authorization: Bearer <key>"; the Worker keeps only its SHA-256
//     (secret OWNER_KEY_SHA256), plus people.key_hash rows for later keys (Brian).
//   - Friends sign in with a name and password Leigh gives them (people rows with role 'viewer').
//     Sign-in returns a device token, also sent as "Authorization: Bearer <token>"; only its SHA-256 is stored.
//     viewer_access says which trips, or which cities of a trip, each friend may see.
// Every access check goes through access() below.
// Share responses are built from an allowlist of fields: private notes never leave the server for friends.

const PHOTO_SIZES = { thumb: 'thumb.jpg', large: 'large.jpg' };
const PHOTO_TOKEN_HOURS = 30 * 24; // 30 days, so photos keep loading in a tab left open for days (Leigh, Dec 18, 2026)
const PBKDF2_ROUNDS = 100000; // the most Workers allow
const MAX_FAILED = 5, LOCK_MINUTES = 15;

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
    return json({ owner: !!who && who.role !== 'viewer', role: who?.role ?? null, name: who?.name ?? null });
  }

  // POST /login {name, password} -> { token, name }. DELETE /login signs this device out.
  if (parts[0] === 'login' && parts.length === 1) {
    if (m === 'POST') return json(await login(env, await request.json().catch(() => ({}))));
    if (m === 'DELETE') {
      const tok = bearer(request);
      if (tok) await env.DB.prepare('DELETE FROM viewer_sessions WHERE token_hash = ?').bind(await sha256Hex(tok)).run();
      return json({ ok: true });
    }
  }

  // GET /trips -> the trips this person can see, newest first, each with its countries and cities for the
  // homepage (By place) and a cover photo. Owner rows also say how many people can see each trip.
  if (m === 'GET' && parts[0] === 'trips' && parts.length === 1) {
    const who = await person(request, env);
    if (!who) throw new HttpError(401, 'Sign in');
    return json({ trips: await tripsList(env, who) }, 200, { 'Cache-Control': 'no-store' });
  }

  // GET /favorites -> places rated 4 stars and up from every trip this person can see, for city and country pages
  if (m === 'GET' && parts[0] === 'favorites' && parts.length === 1) {
    const who = await person(request, env);
    if (!who) throw new HttpError(401, 'Sign in');
    return json(await favorites(env, who), 200, { 'Cache-Control': 'no-store' });
  }

  // GET /trips/:id -> the whole trip, shaped for whoever is asking
  if (m === 'GET' && parts[0] === 'trips' && parts.length === 2) {
    const a = await access(request, env, url, parts[1]);
    return json(await tripView(env, parts[1], a), 200, { 'Cache-Control': 'no-store' });
  }

  // Owner: everyone who can sign in, and what each can see.
  //   GET /people · POST /people {name, password?, trip, city?} · DELETE /people/:id (removes the person)
  //   DELETE /people/:id/access?trip=&city= (removes one trip or city)
  if (parts[0] === 'people') {
    await requireOwner(request, env);
    if (m === 'GET' && parts.length === 1) return json(await peopleList(env));
    if (m === 'POST' && parts.length === 1) {
      const body = await request.json().catch(() => ({}));
      if (body.trip === '*') {
        await addViewer(env, null, body);
      } else {
        const trip = await env.DB.prepare('SELECT id FROM trips WHERE id = ?').bind(String(body.trip || '')).first();
        if (!trip) throw new HttpError(400, 'Pick a trip.');
        await addViewer(env, trip.id, body);
      }
      return json(await peopleList(env));
    }
    if (m === 'DELETE' && parts.length === 2) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM viewer_sessions WHERE person_id = ?').bind(parts[1]),
        env.DB.prepare('DELETE FROM viewer_access WHERE person_id = ?').bind(parts[1]),
        env.DB.prepare(`DELETE FROM people WHERE id = ? AND role = 'viewer'`).bind(parts[1]),
      ]);
      return json(await peopleList(env));
    }
    if (m === 'DELETE' && parts.length === 3 && parts[2] === 'access' && url.searchParams.get('trip') === '*') {
      await env.DB.prepare('UPDATE people SET all_trips = 0 WHERE id = ?').bind(parts[1]).run();
      return json(await peopleList(env));
    }
    if (m === 'DELETE' && parts.length === 3 && parts[2] === 'access') {
      await env.DB.prepare('DELETE FROM viewer_access WHERE person_id = ? AND trip_id = ? AND city = ?')
        .bind(parts[1], url.searchParams.get('trip') || '', url.searchParams.get('city') || '').run();
      return json(await peopleList(env));
    }
  }

  // Owner: POST /trips/:id/publish -> every draft day of the trip is shown to the people who can see it.
  if (m === 'POST' && parts[0] === 'trips' && parts[2] === 'publish' && parts.length === 3) {
    await requireOwner(request, env);
    const r = await env.DB.prepare('UPDATE days SET draft = 0 WHERE trip_id = ? AND draft = 1').bind(parts[1]).run();
    return json({ published: r.meta.changes });
  }

  // Owner: who can see a trip. GET lists, POST {name, password, city} adds (or updates a password),
  // DELETE /trips/:id/people/:person?city= removes that access. A friend with no access left sees nothing.
  if (parts[0] === 'trips' && parts[2] === 'people') {
    await requireOwner(request, env);
    const trip = await env.DB.prepare('SELECT id FROM trips WHERE id = ?').bind(parts[1]).first();
    if (!trip) throw new HttpError(404, 'No such trip');
    if (m === 'GET' && parts.length === 3) return json({ people: await tripPeople(env, trip.id) });
    if (m === 'POST' && parts.length === 3) {
      const body = await request.json().catch(() => ({}));
      await addViewer(env, trip.id, body);
      return json({ people: await tripPeople(env, trip.id) });
    }
    if (m === 'DELETE' && parts.length === 4) {
      const city = url.searchParams.get('city') || '';
      await env.DB.prepare('DELETE FROM viewer_access WHERE person_id = ? AND trip_id = ? AND city = ?')
        .bind(parts[3], trip.id, city).run();
      return json({ people: await tripPeople(env, trip.id) });
    }
  }

  // GET /photos/:id/:size?t=... (short-lived signed token from the trip response)
  if (m === 'GET' && parts[0] === 'photos' && parts.length === 3 && PHOTO_SIZES[parts[2]]) {
    const photo = await env.DB.prepare('SELECT id, trip_id, hidden, complete FROM photos WHERE id = ?').bind(parts[1]).first();
    if (!photo || !photo.complete) throw new HttpError(404, 'No such photo');
    const role = await checkPhotoToken(env, photo.trip_id, url.searchParams.get('t') || '');
    if (!role || photo.hidden) throw new HttpError(404, 'No such photo');
    const obj = await env.PHOTOS.get(`photos/${photo.id}/${PHOTO_SIZES[parts[2]]}`);
    if (!obj) throw new HttpError(404, 'No such photo');
    return new Response(obj.body, {
      headers: {
        'Content-Type': 'image/jpeg',
        // private: no shared caches. An hour on the viewer's own device, so removing someone
        // stops new loads within the token's life and old copies age out quickly.
        'Cache-Control': 'private, max-age=3600',
        'Content-Disposition': 'inline',
        'ETag': obj.httpEtag,
      },
    });
  }

  throw new HttpError(404, 'Not found');
}

// ---------------------------------------------------------------- access

// The one place that decides who can see a trip. Returns { role: 'owner' | 'viewer', cities: null | [slug] }.
// cities null = the whole trip. Signed out -> 401 (the page shows sign-in); no access -> 404, the same as
// "no such trip", so trip ids can't be probed.
async function access(request, env, url, tripId) {
  const who = await person(request, env);
  if (!who) throw new HttpError(401, 'Sign in to see this trip.');
  const trip = await env.DB.prepare('SELECT id FROM trips WHERE id = ?').bind(tripId).first();
  if (who.role !== 'viewer') {
    if (!trip) throw new HttpError(404, 'No such trip');
    return { role: 'owner', who };
  }
  const { results } = await env.DB.prepare('SELECT city FROM viewer_access WHERE person_id = ? AND trip_id = ?')
    .bind(who.id, tripId).all();
  if (trip && who.all_trips) return { role: 'viewer', who, cities: null };
  if (!trip || !results.length) throw new HttpError(404, 'You don’t have access to this trip. Ask Leigh.');
  const cities = results.some((r) => r.city === '') ? null : results.map((r) => r.city);
  return { role: 'viewer', who, cities };
}

function bearer(request) {
  const auth = request.headers.get('Authorization') || '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}

async function person(request, env) {
  const key = bearer(request);
  if (!key) return null;
  const hash = await sha256Hex(key);
  if (env.OWNER_KEY_SHA256 && timingSafeEqual(hash, env.OWNER_KEY_SHA256.trim().toLowerCase())) {
    return { id: 'leigh', name: 'Leigh', role: 'owner' };
  }
  const row = await env.DB.prepare(
    `SELECT id, name, role FROM people WHERE key_hash = ? AND role IN ('owner', 'editor')`).bind(hash).first();
  if (row) return row;
  return await env.DB.prepare(
    `SELECT p.id, p.name, p.role, p.all_trips FROM viewer_sessions s JOIN people p ON p.id = s.person_id
      WHERE s.token_hash = ? AND p.role = 'viewer'`).bind(hash).first() ?? null;
}

async function requireOwner(request, env) {
  const who = await person(request, env);
  if (!who || who.role === 'viewer') throw new HttpError(401, 'Owner key needed');
  return who;
}

// ---------------------------------------------------------------- the trip, shaped for the viewer

async function tripView(env, tripId, a) {
  const owner = a.role === 'owner';
  const [trip, days, places, visits, moments, photos] = await Promise.all([
    env.DB.prepare('SELECT * FROM trips WHERE id = ?').bind(tripId).first(),
    env.DB.prepare('SELECT date, tz, city, country, title, short, draft FROM days WHERE trip_id = ? ORDER BY date').bind(tripId).all(),
    env.DB.prepare('SELECT * FROM places WHERE trip_id = ? ORDER BY name').bind(tripId).all(),
    env.DB.prepare(`SELECT id, date, time, sort, kind, title, detail, place_key, parent_id FROM visits
                     WHERE trip_id = ? AND removed = 0 ORDER BY date, sort, time`).bind(tripId).all(),
    env.DB.prepare('SELECT * FROM moments WHERE trip_id = ? ORDER BY date, time').bind(tripId).all(),
    env.DB.prepare(`SELECT id, taken_local, visit_id, moment_id, alt, caption, by_person, width, height, hidden
                      FROM photos WHERE trip_id = ? AND complete = 1 ORDER BY taken_local`).bind(tripId).all(),
  ]);
  // A friend allowed only some cities gets only those days, and what happened on them.
  let dayRows = days.results;
  if (!owner) dayRows = dayRows.filter((d) => !d.draft).map(({ draft, ...d }) => d); // drafts: Leigh only
  if (a.cities) dayRows = dayRows.filter((d) => d.city && a.cities.includes(slug(d.city)));
  const tripHead = {
    id: trip.id, title: trip.title, short_title: trip.short_title, start: trip.start_date, end: trip.end_date,
    travelers: trip.travelers, cover_photo: trip.cover_photo,
  };
  // Before the trip starts (by the clock where it starts), friends get only its route: each day's date and city.
  if (!owner && trip.start_date > todayIn(days.results[0]?.tz)) {
    return { viewer: a.role, name: a.who.name, cities: a.cities, route_only: true,
      trip: { ...tripHead, cover_photo: null }, days: dayRows.map((d) => ({ date: d.date, city: d.city, ...(isSea(d.city) && d.short ? { short: d.short } : {}) })),
      places: [], visits: [], moments: [], photos: [], photo_query: '' };
  }
  const dates = new Set(dayRows.map((d) => d.date));
  const visitRows = visits.results.filter((v) => dates.has(v.date));
  const placeKeys = new Set(visitRows.map((v) => v.place_key).filter(Boolean));

  const out = {
    viewer: a.role,
    name: a.who.name,
    cities: a.cities,
    trip: tripHead,
    days: dayRows,
    places: places.results.filter((p) => owner || placeKeys.has(p.key)).map((p) => { // friends: only places on days they can see
      const o = {
        key: p.key, name: p.name, kind: p.kind, type: p.type, area: p.area, country: p.country, website: p.website, map_url: p.map_url,
        stars: p.stars, note: p.note, order_this: p.order_this, include_in_guides: p.include_in_guides,
        cover_photo: p.cover_photo,
      };
      if (owner) o.private_note = p.private_note;
      return o;
    }),
    visits: visitRows,
    moments: moments.results
      .filter((mo) => (owner || mo.include_in_guides) && dates.has(mo.date))
      .map((mo) => ({ id: mo.id, date: mo.date, time: mo.time, caption: mo.caption, visit_id: mo.visit_id, by: mo.by_person })),
    photos: photos.results
      .filter((p) => !p.hidden && dates.has((p.taken_local || '').slice(0, 10))) // hidden photos show to no one
      .map((p) => ({ id: p.id, taken: p.taken_local, visit_id: p.visit_id, moment_id: p.moment_id, alt: p.alt,
        caption: p.caption, by: p.by_person, w: p.width, h: p.height })),
    // What the page appends to photo addresses.
    photo_query: `t=${await makePhotoToken(env, tripId, a.role)}`,
  };
  return out;
}

// ---------------------------------------------------------------- the homepage list

// Friends get only what tripView() would show them: no draft days, only their cities, and covers only
// from days they can see. Days "At sea" (or with no city) are left out of the places.
async function tripsList(env, who) {
  const owner = who.role !== 'viewer';
  const [trips, days, places, covers, access] = await Promise.all([
    env.DB.prepare(`SELECT t.id, t.title, t.short_title, t.start_date, t.end_date, t.cover_photo,
        (SELECT COUNT(DISTINCT person_id) FROM viewer_access a WHERE a.trip_id = t.id) AS people
        FROM trips t ORDER BY t.start_date DESC`).all(),
    env.DB.prepare('SELECT trip_id, date, tz, city, country, draft FROM days ORDER BY trip_id, date').all(),
    // Only places the plan still uses: the loader keeps places dropped from trip.json, and those need no country.
    env.DB.prepare(`SELECT trip_id, key, area, country FROM places p WHERE EXISTS
        (SELECT 1 FROM visits v WHERE v.trip_id = p.trip_id AND v.place_key = p.key AND v.removed = 0)`).all(),
    // Candidate cover photos: the trip's own, and each place's, best rated first.
    env.DB.prepare(`SELECT p.trip_id, p.country, p.stars, ph.id, ph.taken_local FROM places p
        JOIN photos ph ON ph.id = p.cover_photo AND ph.complete = 1 AND ph.hidden = 0
        WHERE p.country IS NOT NULL ORDER BY p.stars IS NULL, p.stars DESC, ph.taken_local`).all(),
    owner || who.all_trips ? Promise.resolve({ results: [] })
      : env.DB.prepare('SELECT trip_id, city FROM viewer_access WHERE person_id = ?').bind(who.id).all(),
  ]);
  const tripCovers = await env.DB.prepare(`SELECT id, trip_id, taken_local FROM photos
      WHERE complete = 1 AND hidden = 0 AND id IN (SELECT cover_photo FROM trips WHERE cover_photo IS NOT NULL)`).all();
  // Country photos Leigh picked in trip.json (country_covers); they win over the best-rated place's cover.
  const countryCovers = await env.DB.prepare(`SELECT c.trip_id, c.country, ph.id, ph.taken_local FROM country_covers c
      JOIN photos ph ON ph.id = c.photo_id AND ph.complete = 1 AND ph.hidden = 0`).all();

  const out = [];
  for (const t of trips.results) {
    let cities = null; // null = every city
    if (!owner && !who.all_trips) {
      const rows = access.results.filter((a) => a.trip_id === t.id);
      if (!rows.length) continue;
      cities = rows.some((r) => r.city === '') ? null : rows.map((r) => r.city);
    }
    let ds = days.results.filter((d) => d.trip_id === t.id);
    if (!owner) ds = ds.filter((d) => !d.draft);
    if (cities) ds = ds.filter((d) => d.city && cities.includes(slug(d.city)));
    const dates = new Set(ds.map((d) => d.date));
    const placeCountry = {};
    for (const p of places.results) if (p.trip_id === t.id && p.area && p.country && !placeCountry[p.area]) placeCountry[p.area] = p.country;

    // Countries in the order the trip reaches them; cities in order within each.
    const countries = [];
    for (const d of ds) {
      if (!d.city || /^at sea$/i.test(d.city)) continue;
      const country = d.country || placeCountry[d.city] || null;
      let c = countries.find((x) => x.country === country);
      if (!c) countries.push(c = { country, cities: [], from: d.date, to: d.date, photo: null });
      c.to = d.date;
      if (!c.cities.some((x) => x.name === d.city)) c.cities.push({ name: d.city, slug: slug(d.city) });
    }
    // Friends see no photos of a trip that hasn't started (tripView() sends them only its route).
    const early = !owner && t.start_date > todayIn(days.results.find((d) => d.trip_id === t.id)?.tz);
    const seen = (ph) => owner || (!early && dates.has((ph.taken_local || '').slice(0, 10)));
    for (const c of countries) {
      const pick = (list) => list.find((ph) => ph.trip_id === t.id && ph.country === c.country && seen(ph))?.id;
      c.photo = pick(countryCovers.results) ?? pick(covers.results) ?? null;
    }
    const tc = tripCovers.results.find((ph) => ph.trip_id === t.id && ph.id === t.cover_photo && seen(ph));
    const row = {
      id: t.id, title: t.title, short_title: t.short_title, start_date: t.start_date, end_date: t.end_date,
      ...(ds.length ? { day_count: ds.length } : {}), // no days yet (all drafts): left out, so the card counts from the dates
      cover: tc?.id ?? countries.find((c) => c.photo)?.photo ?? null, countries,
    };
    if (row.cover || countries.some((c) => c.photo)) row.photo_query = `t=${await makePhotoToken(env, t.id, owner ? 'owner' : 'viewer')}`;
    if (owner) {
      row.people = t.people;
      // Every place and every day (but days at sea) should name its country; flag what's missing for Leigh.
      const missing = [...new Set(countries.filter((c) => !c.country).flatMap((c) => c.cities.map((x) => x.name)))];
      const places_missing = places.results.filter((p) => p.trip_id === t.id && !p.country).map((p) => p.key);
      if (missing.length || places_missing.length) row.missing_country = { cities: missing, places: places_missing };
    }
    out.push(row);
  }
  return out;
}

// ---------------------------------------------------------------- favorites across trips

// A place's city is the city of the day it was visited (a place's area can be a neighborhood: Chelsea is
// New York). Friends see only what tripView() would show them: days they can see, of trips that have started,
// and the same place fields (never private_note).
async function favorites(env, who) {
  const owner = who.role !== 'viewer';
  const [trips, rows, access, shots, days] = await Promise.all([
    env.DB.prepare('SELECT id, title, short_title, start_date FROM trips').all(),
    env.DB.prepare(`SELECT p.trip_id, p.key, p.name, p.kind, p.type, p.area, p.country, p.website, p.map_url, p.stars,
        p.include_in_guides, p.cover_photo, d.date, d.tz, d.city, d.country AS day_country, d.draft, ph.taken_local AS cover_taken
        FROM places p JOIN visits v ON v.trip_id = p.trip_id AND v.place_key = p.key AND v.removed = 0
        JOIN days d ON d.trip_id = v.trip_id AND d.date = v.date
        LEFT JOIN photos ph ON ph.id = p.cover_photo AND ph.complete = 1 AND ph.hidden = 0
        WHERE p.kind != 'travel' AND (p.include_in_guides = 1 OR (p.include_in_guides IS NULL AND p.stars >= 4))
        ORDER BY d.date`).all(),
    owner || who.all_trips ? Promise.resolve({ results: [] })
      : env.DB.prepare('SELECT trip_id, city FROM viewer_access WHERE person_id = ?').bind(who.id).all(),
    // A place with no cover photo set uses its first photo, as the trip pages do.
    env.DB.prepare(`SELECT v.trip_id, v.place_key, ph.id, ph.taken_local FROM photos ph
        JOIN visits v ON v.trip_id = ph.trip_id AND v.id = ph.visit_id AND v.removed = 0
        WHERE ph.complete = 1 AND ph.hidden = 0 AND v.place_key IS NOT NULL ORDER BY ph.taken_local`).all(),
    env.DB.prepare('SELECT trip_id, date, tz, city, country, draft FROM days ORDER BY trip_id, date').all(),
  ]);
  const tripOf = new Map(trips.results.map((t) => [t.id, t]));
  const allowed = (r) => {
    if (owner) return true;
    if (r.draft || tripOf.get(r.trip_id).start_date > todayIn(r.tz)) return false;
    if (who.all_trips) return true;
    const a = access.results.filter((x) => x.trip_id === r.trip_id);
    return a.some((x) => x.city === '' || (r.city && x.city === slug(r.city)));
  };
  const seen = new Map(); // trip:key -> place, from its first visit this person can see
  const dates = new Map(); // trip -> days this person can see (a cover photo must be from one)
  for (const r of rows.results) {
    if (!allowed(r)) continue;
    if (!dates.has(r.trip_id)) dates.set(r.trip_id, new Set());
    dates.get(r.trip_id).add(r.date);
    const id = `${r.trip_id}:${r.key}`;
    if (seen.has(id) || isSea(r.city) || r.country === 'At sea') continue;
    seen.set(id, r);
  }
  const ok = (trip, taken) => owner || dates.get(trip).has((taken || '').slice(0, 10));
  const cover = (r) => r.cover_photo && r.cover_taken !== null && ok(r.trip_id, r.cover_taken) ? r.cover_photo
    : shots.results.find((ph) => ph.trip_id === r.trip_id && ph.place_key === r.key && ok(r.trip_id, ph.taken_local))?.id ?? null;
  const places = [...seen.values()].map((r) => ({
    // A favorite's city and country are the day's it was visited (a day trip counts where we stayed), so city
    // pages, stays and the trip page all agree. The place's own country is the fallback.
    trip: r.trip_id, key: r.key, name: r.name, kind: r.kind, type: r.type, area: r.area, country: r.day_country || r.country,
    city: r.city, date: r.date, stars: r.stars,
    cover: cover(r),
  }));
  // Each trip's stays: runs of days in one city, from the days this person can see, the same runs the trip
  // page makes. A city page links to each stay with its dates (?from=<first day>), so a trip that starts and
  // ends in Paris shows two.
  const stays = [];
  let last = null;
  for (const d of days.results) {
    if (!tripOf.has(d.trip_id) || !allowed(d)) continue;
    if (last && last.trip === d.trip_id && last.city === (d.city || '')) { last.to = d.date; continue; }
    last = { trip: d.trip_id, city: d.city || '', country: d.country || null, from: d.date, to: d.date };
    stays.push(last);
  }
  const ids = [...new Set([...places.map((p) => p.trip), ...stays.map((x) => x.trip)])];
  const tripsOut = {};
  for (const id of ids) {
    const t = tripOf.get(id);
    tripsOut[id] = { title: t.short_title || t.title, photo_query: `t=${await makePhotoToken(env, id, owner ? 'owner' : 'viewer')}` };
  }
  return { places, stays: stays.filter((x) => !isSea(x.city)), trips: tripsOut };
}

// ---------------------------------------------------------------- photo tokens

// <img> tags can't send a header, so trip pages get a short-lived signed token for that trip's photos.
// Photo ids are SHA-256 hashes of the files, so a token is no use without a trip response that lists them.
async function makePhotoToken(env, tripId, role) {
  const exp = Math.floor(Date.now() / 1000) + PHOTO_TOKEN_HOURS * 3600;
  const r = role === 'owner' ? 'o' : 'v';
  return `${exp}.${r}.${await hmac(env, `${tripId}:${exp}:${r}`)}`;
}
async function checkPhotoToken(env, tripId, token) {
  const [exp, r, sig] = token.split('.');
  if (!exp || !sig || !['o', 'v'].includes(r) || Number(exp) < Date.now() / 1000) return null;
  return timingSafeEqual(sig, await hmac(env, `${tripId}:${exp}:${r}`)) ? (r === 'o' ? 'owner' : 'viewer') : null;
}

// ---------------------------------------------------------------- friends: passwords and sign-in

const nameKey = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();

// A day at sea (or with no city). Its short line names the voyage on the route, e.g. "Fiji Transpacific Cruise".
const isSea = (city) => !city || /^at sea$/i.test(city);

// Today's date (YYYY-MM-DD) on the clock in an IANA zone; UTC when there's none or it's unknown.
function todayIn(tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC' }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}

// Same rule as the page: "New York" -> "new-york", "Reykjavík" -> "reykjavik".
const slug = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function hashPassword(password, saltHex) {
  const salt = Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ROUNDS }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const newSalt = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function login(env, body) {
  const nk = nameKey(body.name);
  const password = String(body.password || '');
  const bad = new HttpError(401, 'That name and password don’t match.');
  if (!nk || !password) throw bad;
  const p = await env.DB.prepare(
    `SELECT id, name, pw_salt, pw_hash, failed_count, locked_until FROM people WHERE name_key = ? AND role = 'viewer'`).bind(nk).first();
  if (p?.locked_until && p.locked_until > new Date().toISOString()) {
    throw new HttpError(429, 'Too many tries. Wait 15 minutes, then try again.');
  }
  // Hash even for an unknown name, so timing doesn't reveal who has an account.
  const got = await hashPassword(password, p?.pw_salt || '00'.repeat(16));
  if (!p || !p.pw_hash || !timingSafeEqual(got, p.pw_hash)) {
    if (p) {
      const failed = p.failed_count + 1;
      const lock = failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null;
      await env.DB.prepare('UPDATE people SET failed_count = ?, locked_until = ? WHERE id = ?')
        .bind(lock ? 0 : failed, lock, p.id).run();
    }
    throw bad;
  }
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare('UPDATE people SET failed_count = 0, locked_until = NULL WHERE id = ?').bind(p.id),
    env.DB.prepare('INSERT INTO viewer_sessions (token_hash, person_id) VALUES (?, ?)').bind(await sha256Hex(token), p.id),
  ]);
  return { token, name: p.name };
}

async function addViewer(env, tripId, body) {
  const name = String(body.name || '').trim().replace(/\s+/g, ' ');
  const nk = nameKey(name);
  const password = String(body.password || '');
  const city = body.city ? slug(body.city) : '';
  if (!nk) throw new HttpError(400, 'Add a name.');
  if (nk.length > 60) throw new HttpError(400, 'That name is too long.');
  let p = await env.DB.prepare('SELECT id, role FROM people WHERE name_key = ?').bind(nk).first();
  if (p && p.role !== 'viewer') throw new HttpError(400, 'That name is taken.');
  if (password && password.length < 4) throw new HttpError(400, 'Use a password of at least 4 characters.');
  const stmts = [];
  if (!p) {
    if (!password) throw new HttpError(400, 'Add a password for them.');
    p = { id: `v-${b64url(crypto.getRandomValues(new Uint8Array(9)))}` };
    const salt = newSalt();
    stmts.push(env.DB.prepare(`INSERT INTO people (id, name, role, name_key, pw_salt, pw_hash) VALUES (?, ?, 'viewer', ?, ?, ?)`)
      .bind(p.id, name, nk, salt, await hashPassword(password, salt)));
  } else if (password) {
    // A new password signs them out everywhere.
    const salt = newSalt();
    stmts.push(env.DB.prepare('UPDATE people SET pw_salt = ?, pw_hash = ?, failed_count = 0, locked_until = NULL WHERE id = ?')
      .bind(salt, await hashPassword(password, salt), p.id));
    stmts.push(env.DB.prepare('DELETE FROM viewer_sessions WHERE person_id = ?').bind(p.id));
  }
  if (tripId) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO viewer_access (person_id, trip_id, city) VALUES (?, ?, ?)').bind(p.id, tripId, city));
  else stmts.push(env.DB.prepare('UPDATE people SET all_trips = 1 WHERE id = ?').bind(p.id));
  await env.DB.batch(stmts);
}

async function peopleList(env) {
  const [people, access, trips, days] = await Promise.all([
    env.DB.prepare(`SELECT id, name, all_trips, created_at FROM people WHERE role = 'viewer' ORDER BY name COLLATE NOCASE`).all(),
    env.DB.prepare('SELECT person_id, trip_id, city FROM viewer_access ORDER BY trip_id, city').all(),
    env.DB.prepare('SELECT id, title, short_title, start_date FROM trips ORDER BY start_date DESC').all(),
    env.DB.prepare('SELECT trip_id, city FROM days ORDER BY trip_id, date').all(),
  ]);
  return {
    people: people.results.map((p) => ({ ...p, access: [...(p.all_trips ? [{ trip: '*', city: '' }] : []),
      ...access.results.filter((a) => a.person_id === p.id).map((a) => ({ trip: a.trip_id, city: a.city }))] })),
    trips: trips.results.map((t) => {
      const cities = [];
      for (const d of days.results) {
        if (d.trip_id !== t.id || !d.city || d.city === 'At sea') continue;
        if (!cities.some((c) => c.name === d.city)) cities.push({ slug: slug(d.city), name: d.city });
      }
      return { id: t.id, title: t.short_title || t.title, cities };
    }),
  };
}

async function tripPeople(env, tripId) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.name, a.city FROM viewer_access a JOIN people p ON p.id = a.person_id
      WHERE a.trip_id = ? ORDER BY p.name COLLATE NOCASE, a.city`).bind(tripId).all();
  return results;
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
