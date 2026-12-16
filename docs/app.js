// travel.xoleigh.com: read-only trip scrapbook (milestone 1).
// Pages (GitHub Pages serves 404.html for every path below, so the router reads location.pathname):
//   /                          your trips, or sign-in
//   /owner                     owner key: lets Leigh see every trip and choose who sees each
//   /<trip>                    As it happened: the days
//   /<trip>/days/<YYYY-MM-DD>  one day
//   /<trip>/places             Favorites: places rated 4 stars and up
//   /<trip>/places/<key>       one place
//   /<trip>/<city>/...         the same pages, cut down to one city's days (e.g. /iceland-2023/new-york)
// Friends sign in once per device with the name and password Leigh gave them.
import { API } from './config.js';

const FAVORITES = 'Favorites'; // tab name, Leigh's pick (Dec 15, 2026)
const OWNER_KEY = 'travel.ownerKey';
const VIEWER = 'travel.viewer'; // { token, name } after a friend signs in
const $app = document.getElementById('app');
const state = { trip: null, tripId: null };

// ---------------------------------------------------------------- helpers

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ownerKey = () => localStorage.getItem(OWNER_KEY);
const viewer = () => { try { return JSON.parse(localStorage.getItem(VIEWER)); } catch { return null; } };
const withK = (href) => href; // links used to carry a share key; kept as the one place to add link state

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  const tok = ownerKey() || viewer()?.token;
  if (tok) headers.Authorization = `Bearer ${tok}`;
  if (opts.json) { headers['Content-Type'] = 'application/json'; opts = { ...opts, body: JSON.stringify(opts.json) }; }
  const res = await fetch(API + path, { ...opts, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || `Error ${res.status}`), { status: res.status });
  return body;
}

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dateParts(iso) { const [y, m, d] = iso.split('-').map(Number); return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }; }
const shortDate = (iso) => { const p = dateParts(iso); return `${DOW[p.dow].slice(0, 3)}, ${MON[p.m - 1]} ${p.d}`; };
const longDate = (iso) => { const p = dateParts(iso); return `${DOW[p.dow]}, ${MON[p.m - 1]} ${p.d}`; };
function clock(hhmm) {
  if (!hhmm) return '';
  let [h, m] = hhmm.split(':').map(Number);
  const ap = h < 12 ? 'am' : 'pm';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}
const photoTime = (p) => (p.taken ? p.taken.slice(11, 16) : null);

function starsHtml(n) {
  if (n) return `<span class="stars" role="img" aria-label="${n} of 5 stars"><span class="on">${'★'.repeat(n)}</span><span class="off">${'★'.repeat(5 - n)}</span></span>`;
  return state.trip?.viewer === 'owner' ? '<span class="unrated">Not rated yet</span>' : '';
}
function photoUrl(p, size) { return `${API}/photos/${p.id}/${size}?${state.trip.photo_query}`; }
const mapUrl = (pl) => pl.map_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([pl.name, pl.area].filter(Boolean).join(', '))}`;

// Up to 4 thumbnails, then a "+N" tile. Each opens the viewer on the given list.
let viewerLists = [];
function grid(photos, list = photos, max = 4) {
  if (!photos.length) return '';
  const li = viewerLists.push(list) - 1;
  const shown = photos.slice(0, max);
  return `<div class="grid">${shown.map((p, i) => {
    const more = i === max - 1 && photos.length > max ? photos.length - max + 1 : 0;
    return `<button type="button" data-view="${li}" data-i="${list.indexOf(p)}" aria-label="${esc(more ? `${more} more photos` : (p.alt || 'Open photo'))}">
      <img src="${photoUrl(p, 'thumb')}" alt="${esc(p.alt || '')}" loading="lazy" draggable="false">${more ? `<span class="more" aria-hidden="true">+${more}</span>` : ''}</button>`;
  }).join('')}</div>`;
}

// ---------------------------------------------------------------- trip model

function model(t) {
  t.days.forEach((d, i) => { d.n = i + 1; }); // day numbers stay the same in a city view
  const places = new Map(t.places.map((p) => [p.key, p]));
  const visits = new Map(t.visits.map((v) => [v.id, v]));
  const photosOf = new Map();
  const loose = [];
  for (const p of t.photos) {
    if (p.visit_id && visits.has(p.visit_id)) {
      if (!photosOf.has(p.visit_id)) photosOf.set(p.visit_id, []);
      photosOf.get(p.visit_id).push(p);
    } else loose.push(p);
  }
  const stopsOf = new Map();
  for (const v of t.visits) if (v.parent_id) {
    if (!stopsOf.has(v.parent_id)) stopsOf.set(v.parent_id, []);
    stopsOf.get(v.parent_id).push(v);
  }
  for (const s of stopsOf.values()) s.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  // All photos of a visit, its stops' included, in time order.
  const allPhotos = (v) => [...(photosOf.get(v.id) || []), ...(stopsOf.get(v.id) || []).flatMap((s) => photosOf.get(s.id) || [])]
    .sort((a, b) => (a.taken || '').localeCompare(b.taken || ''));
  const dayPhotos = (date) => t.photos.filter((p) => p.taken?.startsWith(date)).sort((a, b) => a.taken.localeCompare(b.taken));
  const coverOf = (pl) => t.photos.find((p) => p.id === pl.cover_photo)
    || t.visits.filter((v) => v.place_key === pl.key).flatMap(allPhotos)[0];
  t.m = { places, visits, photosOf, stopsOf, loose, allPhotos, dayPhotos, coverOf };
  return t;
}

// Photos not tied to a visit group into moments: photos within about 30 minutes of each other.
function looseMoments(t, date) {
  const ps = t.m.loose.filter((p) => p.taken?.startsWith(date)).sort((a, b) => a.taken.localeCompare(b.taken));
  const groups = [];
  for (const p of ps) {
    const g = groups[groups.length - 1];
    const mins = (s) => Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16));
    if (g && mins(p.taken) - mins(g[g.length - 1].taken) <= 30) g.push(p); else groups.push([p]);
  }
  return groups.map((g) => ({ kind: 'moment', time: photoTime(g[0]), photos: g, caption: g.find((p) => p.caption)?.caption }));
}

function dayEntries(t, date) {
  const top = t.visits.filter((v) => v.date === date && !v.parent_id);
  const entries = top.map((v) => {
    const ps = t.m.allPhotos(v);
    return { kind: 'visit', v, time: v.time || (ps[0] ? photoTime(ps[0]) : null), photos: ps };
  });
  // Sort by time. An entry with no time keeps its place after the entry before it.
  let last = '';
  entries.forEach((e, i) => { e.key = e.time || last; e.i = i; last = e.key; });
  entries.sort((a, b) => a.key.localeCompare(b.key) || a.i - b.i);
  // Moments slot in after the last entry at or before their time.
  for (const mo of looseMoments(t, date)) {
    let at = 0;
    entries.forEach((e, i) => { if ((e.key ?? e.time) && (e.key ?? e.time) <= mo.time) at = i + 1; });
    entries.splice(at, 0, mo);
  }
  return entries;
}

const isFavorite = (pl) => pl.kind !== 'travel' && (pl.include_in_guides === 1 || (pl.include_in_guides == null && pl.stars >= 4));

// ---------------------------------------------------------------- pages

function shell(inner) {
  $app.innerHTML = inner;
}

function tripHeader(t, tab) {
  const p = dateParts(t.trip.start);
  const days = t.days.length;
  return `<header class="trip-head">
    <div><h1>${esc(t.trip.title)}</h1>
      <div class="trip-meta"><span class="tag">${MON[p.m - 1]} ${p.y}</span>${days} day${days === 1 ? '' : 's'}</div></div>
    <nav class="seg" aria-label="Trip views">
      <a href="${withK(`${t.base}`)}" ${tab === 'days' ? 'aria-current="page"' : ''}>As it happened</a>
      <a href="${withK(`${t.base}/places`)}" ${tab === 'places' ? 'aria-current="page"' : ''}>${FAVORITES}</a>
    </nav>
  </header>${t.viewer === 'owner' ? ownerBar(t) : ''}`;
}

function ownerBar(t) {
  const where = t.city ? `the ${esc(t.city)} days` : 'this trip';
  const people = state.people ?? [];
  const here = people.filter((p) => p.city === (t.city ? slug(t.city) : ''));
  const elsewhere = people.filter((p) => p.city !== (t.city ? slug(t.city) : ''));
  const cityName = (c) => state.trip.days.find((d) => d.city && slug(d.city) === c)?.city || c;
  return `<section class="owner-bar" aria-label="Who can see this">
    <div><b>Only you see this view.</b> People you add sign in with their name and password and see ${where}, except private notes and “Not rated yet.”</div>
    ${state.people == null ? '<div class="detail">Loading people…</div>' : `<ul class="people">${here.map((p) => `<li><span>${esc(p.name)}</span>
      <button type="button" class="danger small" data-act="remove" data-id="${esc(p.id)}" data-city="${esc(p.city)}">Remove</button></li>`).join('')
      || `<li class="detail">Nobody yet.</li>`}</ul>`}
    ${elsewhere.length ? `<div class="detail">Also: ${elsewhere.map((p) => `${esc(p.name)} (${p.city ? esc(cityName(p.city)) : 'whole trip'})`).join(', ')}</div>` : ''}
    <form id="addPerson" class="row" autocomplete="off">
      <input name="name" placeholder="Name" aria-label="Name" required maxlength="60">
      <input name="password" placeholder="Password" aria-label="Password" maxlength="100">
      <button type="submit" class="primary">Add</button>
    </form>
    <div class="row"><button type="button" data-act="copy">Copy link</button><span class="detail" id="personMsg" role="status"></span></div>
    <code id="shareLink" hidden>${esc(location.origin + t.base)}</code>
    ${cityLinks(t)}
  </section>`;
}

async function loadPeople() {
  try { state.people = (await api(`/trips/${state.tripId}/people`)).people; } catch { state.people = []; }
  if (state.trip) route();
}

// Owner-only: open the trip at one city, so Copy link copies that city's link. Same key as the whole trip.
function cityLinks(t) {
  const all = state.trip.days.map((d) => d.city).filter((c) => c && c !== 'At sea');
  const cities = [...new Set(all)];
  if (cities.length < 2) return '';
  const id = state.trip.trip.id;
  return `<div class="cities"><span>Show one city:</span> ${t.city ? `<a href="/${id}">Whole trip</a>` : ''}
    ${cities.filter((c) => c !== t.city).map((c) => `<a href="/${id}/${slug(c)}">${esc(c)}</a>`).join('')}</div>`;
}

function dayNav(t, current) {
  return `<nav class="daynav" aria-label="Days">${t.days.map((d, i) => `<a href="${withK(`${t.base}/days/${d.date}`)}" ${d.date === current ? 'aria-current="page"' : ''}>
    <div class="when">Day ${d.n} · ${shortDate(d.date)}</div><div class="what">${esc(d.short || d.city || '')}</div></a>`).join('')}</nav>`;
}

function renderDays(t) {
  const cards = t.days.map((d, i) => {
    const ps = t.m.dayPhotos(d.date);
    return `<a class="day-card" href="${withK(`${t.base}/days/${d.date}`)}">
      <div class="when">Day ${d.n} · ${longDate(d.date)}</div>
      <h2>${esc(d.title || d.short || d.city)}</h2>
      ${ps.length ? `<div class="grid" aria-hidden="true">${ps.slice(0, 4).map((p, j) => `<span style="aspect-ratio:1;border-radius:10px;overflow:hidden;position:relative;background:#E9EDF1"><img src="${photoUrl(p, 'thumb')}" alt="" loading="lazy" draggable="false" style="width:100%;height:100%;object-fit:cover;display:block">${j === 3 && ps.length > 4 ? `<span class="more">+${ps.length - 3}</span>` : ''}</span>`).join('')}</div>` : ''}
    </a>`;
  }).join('');
  shell(`<div class="wrap">${tripHeader(t, 'days')}<div class="cols">${dayNav(t, null)}<div class="main">${cards}</div></div>${foot()}</div>`);
  document.title = `${t.trip.title} · Travel`;
}

function visitBody(t, v, photos, list) {
  const pl = v.place_key ? t.m.places.get(v.place_key) : null;
  const stops = t.m.stopsOf.get(v.id) || [];
  const title = pl ? `<a href="${withK(`${t.base}/places/${pl.key}`)}">${esc(v.title)}</a>` : esc(v.title);
  const sub = pl ? [pl.type, pl.area].filter(Boolean).join(' · ') : v.detail;
  const parts = [`<div class="title-row"><h3>${title}</h3>${pl ? starsHtml(pl.stars) : ''}</div>`];
  if (sub) parts.push(`<div class="detail">${esc(sub)}</div>`);
  if (pl && v.detail && v.kind !== 'daytrip') parts.push(`<div class="detail">${esc(v.detail)}</div>`);
  if (pl?.kind === 'daytrip' && v.detail) parts.push(`<div class="detail">${esc(v.detail)}</div>`);
  if (pl?.note) parts.push(`<p class="note">${esc(pl.note)}</p>`);
  if (pl?.order_this) parts.push(`<p class="order"><b>Order this:</b> ${esc(pl.order_this)}</p>`);
  if (pl?.private_note) parts.push(`<p class="private"><b>Private note</b> (only you see this): ${esc(pl.private_note)}</p>`);
  if (stops.length) {
    parts.push(`<ol class="stops">${stops.map((s, i) => {
      const sp = t.m.photosOf.get(s.id) || [];
      const spl = s.place_key ? t.m.places.get(s.place_key) : null;
      const name = spl ? `<a href="${withK(`${t.base}/places/${spl.key}`)}">${esc(s.title)}</a>` : esc(s.title);
      return `<li><span class="n" aria-hidden="true">${i + 1}</span><div><b>${name}</b>${s.detail ? `<div class="detail">${esc(s.detail)}</div>` : ''}${grid(sp, list)}${spl ? placeLinks(spl) : ''}</div></li>`;
    }).join('')}</ol>`);
    const own = t.m.photosOf.get(v.id) || [];
    if (own.length) parts.push(grid(own, list));
  } else if (photos.length) parts.push(grid(photos, list));
  if (pl && pl.kind !== 'daytrip') parts.push(placeLinks(pl));
  return parts.join('');
}

function placeLinks(pl) {
  const links = [];
  if (pl.website) links.push(`<a href="${esc(pl.website)}" target="_blank" rel="noopener">Website</a>`);
  links.push(`<a href="${esc(mapUrl(pl))}" target="_blank" rel="noopener">Map</a>`);
  return `<div class="links">${links.join('')}</div>`;
}

function renderDay(t, date) {
  const di = t.days.findIndex((d) => d.date === date);
  if (di < 0) return renderMissing('That day isn’t part of this trip.');
  const d = t.days[di];
  const list = t.m.dayPhotos(date); // the viewer swipes through the whole day in time order
  const body = dayEntries(t, date).map((e) => {
    if (e.kind === 'moment') {
      return `<article class="entry moment"><div class="time">${clock(e.time)}</div><figure class="body" style="margin:0">
        ${grid(e.photos, list)}${e.caption ? `<figcaption>${esc(e.caption)}</figcaption>` : ''}</figure></article>`;
    }
    const plain = !e.v.place_key && !e.photos.length && !(t.m.stopsOf.get(e.v.id) || []).length;
    return `<article class="entry${plain ? ' plain' : ''}"><div class="time">${clock(e.time)}</div>
      <div class="body">${visitBody(t, e.v, e.photos, list)}</div></article>`;
  }).join('');
  const prev = t.days[di - 1], next = t.days[di + 1];
  shell(`<div class="wrap">${tripHeader(t, 'days')}<div class="cols">${dayNav(t, date)}<div class="main">
    <div class="day-head"><div class="when">Day ${d.n} · ${longDate(date)}</div><h2>${esc(d.title || d.short || d.city)}</h2></div>
    ${body || '<p class="empty">Nothing here yet.</p>'}
    <nav class="daypager" aria-label="Other days">
      ${prev ? `<a href="${withK(`${t.base}/days/${prev.date}`)}">‹ Day ${prev.n}</a>` : `<a href="${withK(`${t.base}`)}">‹ All days</a>`}
      ${next ? `<a href="${withK(`${t.base}/days/${next.date}`)}">Day ${next.n} ›</a>` : '<span></span>'}
    </nav></div></div>${foot()}</div>`);
  document.title = `Day ${d.n} · ${t.trip.title}`;
}

function renderFavorites(t) {
  const favs = t.places.filter(isFavorite).sort((a, b) => (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name));
  const groups = [['eat', 'Eat'], ['stay', 'Stay'], ['do', 'Do'], ['daytrip', 'Day trips']];
  const html = groups.map(([kind, label]) => {
    const ps = favs.filter((p) => p.kind === kind);
    if (!ps.length) return '';
    return `<h2 class="section-h">${label}</h2><div class="place-list">${ps.map((pl) => placeCard(t, pl)).join('')}</div>`;
  }).join('');
  const empty = t.viewer === 'owner'
    ? `<p class="empty">Places you rate 4 or 5 stars show up here. Give Claude your stars and notes in chat to fill this in.</p>`
    : '<p class="empty">No favorites yet.</p>';
  shell(`<div class="wrap">${tripHeader(t, 'places')}<div class="main">${html || empty}</div>${foot()}</div>`);
  document.title = `${FAVORITES} · ${t.trip.title}`;
}

function placeCard(t, pl) {
  const href = withK(`${t.base}/places/${pl.key}`);
  const cover = t.m.coverOf(pl);
  const stops = pl.kind === 'daytrip' ? t.visits.filter((v) => v.place_key === pl.key).flatMap((v) => t.m.stopsOf.get(v.id) || []) : [];
  return `<article class="place-card">
    ${cover ? `<a class="cover" href="${href}" tabindex="-1" aria-hidden="true"><img src="${photoUrl(cover, 'large')}" alt="" loading="lazy" draggable="false"></a>` : ''}
    <div class="pc-body"><div class="title-row"><h3><a href="${href}">${esc(pl.name)}</a></h3>${starsHtml(pl.stars)}</div>
      <div class="detail">${esc([pl.type, pl.area].filter(Boolean).join(' · '))}</div>
      ${pl.note ? `<p class="note">${esc(pl.note)}</p>` : ''}
      ${pl.order_this ? `<p class="order"><b>Order this:</b> ${esc(pl.order_this)}</p>` : ''}
      ${stops.length ? `<ol class="stops">${stops.map((s, i) => `<li><span class="n" aria-hidden="true">${i + 1}</span><div><b>${esc(s.title)}</b>${s.detail ? `<div class="detail">${esc(s.detail)}</div>` : ''}</div></li>`).join('')}</ol>` : ''}
      ${pl.kind !== 'daytrip' ? placeLinks(pl) : ''}
    </div></article>`;
}

function renderPlace(t, key) {
  const pl = t.m.places.get(key);
  if (!pl) return renderMissing('That place isn’t part of this trip.');
  const visits = t.visits.filter((v) => v.place_key === key);
  const photos = visits.flatMap(t.m.allPhotos);
  const cover = t.m.coverOf(pl);
  const stops = visits.flatMap((v) => t.m.stopsOf.get(v.id) || []);
  shell(`<div class="wrap">${tripHeader(t, isFavorite(pl) ? 'places' : 'days')}<div class="place-page">
    ${cover ? `<button type="button" class="hero" data-view="${viewerLists.push(photos) - 1}" data-i="${Math.max(0, photos.indexOf(cover))}" aria-label="Open photos"><img src="${photoUrl(cover, 'large')}" alt="${esc(cover.alt || '')}" draggable="false"></button>` : ''}
    <div class="title-row"><h2>${esc(pl.name)}</h2>${starsHtml(pl.stars)}</div>
    <div class="detail">${esc([pl.type, pl.area].filter(Boolean).join(' · '))}</div>
    ${pl.note ? `<p class="note">${esc(pl.note)}</p>` : ''}
    ${pl.order_this ? `<p class="order"><b>Order this:</b> ${esc(pl.order_this)}</p>` : ''}
    ${pl.private_note ? `<p class="private"><b>Private note</b> (only you see this): ${esc(pl.private_note)}</p>` : ''}
    ${stops.length ? `<ol class="stops">${stops.map((s, i) => `<li><span class="n" aria-hidden="true">${i + 1}</span><div><b>${esc(s.title)}</b>${s.detail ? `<div class="detail">${esc(s.detail)}</div>` : ''}</div></li>`).join('')}</ol>` : ''}
    ${pl.kind !== 'daytrip' ? placeLinks(pl) : ''}
    ${visits.length ? `<ul class="visits">${visits.map((v) => `<li><a href="${withK(`${t.base}/days/${v.date}`)}">${longDate(v.date)}</a>${v.time ? `, ${clock(v.time)}` : ''}</li>`).join('')}</ul>` : ''}
    ${photos.length > 1 ? grid(photos, photos, 40) : ''}
  </div>${foot()}</div>`);
  document.title = `${pl.name} · ${t.trip.title}`;
}

function renderMissing(msg) {
  shell(`<div class="wrap"><p class="empty">${esc(msg)}</p>${foot()}</div>`);
}

function foot() {
  const v = !ownerKey() && viewer();
  return `<footer class="foot">Leigh &amp; Brian’s trips${ownerKey() ? ' · <a href="/owner">Owner</a>' : ''}${v ? ` · Signed in as ${esc(v.name)} · <button type="button" class="linkish" data-act="signout">Sign out</button>` : ''}</footer>`;
}

async function renderHome() {
  if (!ownerKey() && !viewer()) return renderSignIn();
  shell('<div class="wrap"><p class="loading">Loading…</p></div>');
  try {
    const { trips } = await api('/trips');
    const owner = !!ownerKey();
    shell(`<div class="wrap"><header class="trip-head"><h1>Trips</h1></header><div class="main">${trips.map((tr) => `<a class="day-card" href="/${tr.id}">
      <div class="when">${owner ? (tr.people ? `${tr.people} ${tr.people === 1 ? 'person' : 'people'} can see this` : 'Only you') : esc(tr.start_date.slice(0, 4))}</div><h2>${esc(tr.short_title || tr.title)}</h2><div class="detail">${esc(tr.title)}</div></a>`).join('') || `<p class="empty">${owner ? 'No trips yet.' : 'No trips shared with you yet.'}</p>`}</div>${foot()}</div>`);
  } catch (e) { if (e.status === 401 && !ownerKey()) { localStorage.removeItem(VIEWER); return renderSignIn(); } renderError(e); }
}

function renderOwner() {
  const has = !!ownerKey();
  shell(`<div class="wrap"><header class="trip-head"><h1>Owner key</h1></header><div class="main" style="max-width:520px">
    ${has ? `<p>This browser has your owner key. You can see private trips and make share links.</p>
      <div class="row" style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/">See trips</a><button type="button" class="danger" data-act="forget">Remove key from this browser</button></div>`
    : `<p>Paste the owner key from your password manager. It stays on this device.</p>
      <form id="keyForm" style="display:flex;flex-direction:column;gap:10px"><label class="detail" for="ok">Owner key</label>
      <input id="ok" type="password" autocomplete="current-password" required>
      <button class="primary" type="submit">Save</button><p class="detail" id="keyMsg" role="status"></p></form>`}
  </div>${foot()}</div>`);
}

function renderSignIn(msg = '') {
  shell(`<div class="wrap"><header class="trip-head"><h1>Sign in</h1></header><div class="main" style="max-width:420px">
    <p>Sign in with the name and password Leigh gave you. You’ll stay signed in on this device.</p>
    <form id="signIn" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
      <label class="detail" for="vn">Name</label><input id="vn" name="name" autocomplete="username" autocapitalize="words" required>
      <label class="detail" for="vp">Password</label><input id="vp" name="password" type="password" autocomplete="current-password" required>
      <button class="primary" type="submit">Sign in</button><p class="detail" id="signMsg" role="status">${esc(msg)}</p></form>
  </div>${foot()}</div>`);
  document.title = 'Sign in · Travel';
}

function renderError(e) {
  if (e.status === 404) return renderMissing(viewer() && !ownerKey() ? 'You don’t have access to this trip. Ask Leigh.' : 'There’s no trip here.');
  if (e.status === 401) return renderMissing('That owner key didn’t work.');
  renderMissing('Couldn’t load this page. Check your connection and try again.');
}

// ---------------------------------------------------------------- viewer

function openViewer(list, i) {
  const t = state.trip;
  const el = document.createElement('div');
  el.className = 'viewer';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Photo viewer');
  document.body.append(el);
  document.body.style.overflow = 'hidden';
  const where = (p) => {
    const v = p.visit_id && t.m.visits.get(p.visit_id);
    const parent = v?.parent_id && t.m.visits.get(v.parent_id);
    const pl = (v?.place_key && t.m.places.get(v.place_key)) || (parent?.place_key && t.m.places.get(parent.place_key));
    return [clock(photoTime(p)), v ? (pl && !v.parent_id ? pl.name : v.title) : null].filter(Boolean).join(' · ');
  };
  const draw = () => {
    const p = list[i];
    el.innerHTML = `<div class="v-top"><span>${i + 1} of ${list.length}${p.taken ? ` · ${shortDate(p.taken.slice(0, 10))}` : ''}</span>
      <button type="button" class="v-close" aria-label="Close"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="v-stage"><img src="${photoUrl(p, 'large')}" alt="${esc(p.alt || '')}" draggable="false">
      ${i > 0 ? '<button type="button" class="v-nav v-prev" aria-label="Previous photo">‹</button>' : ''}
      ${i < list.length - 1 ? '<button type="button" class="v-nav v-next" aria-label="Next photo">›</button>' : ''}</div>
      <div class="v-cap"><div class="v-where">${esc(where(p))}</div>${p.caption || p.alt ? `<div class="v-text">${esc(p.caption || p.alt)}</div>` : ''}</div>`;
    if (list[i + 1]) new Image().src = photoUrl(list[i + 1], 'large');
    el.querySelector('.v-close').focus({ preventScroll: true });
  };
  const go = (d) => { const n = i + d; if (n >= 0 && n < list.length) { i = n; draw(); } };
  const close = () => {
    el.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey);
    window.removeEventListener('popstate', onPop);
    if (history.state?.viewer) history.back();
  };
  const onKey = (e) => {
    if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'Escape') close();
  };
  const onPop = () => { history.replaceState(null, ''); el.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); window.removeEventListener('popstate', onPop); };
  el.addEventListener('click', (e) => {
    if (e.target.closest('.v-close')) close();
    else if (e.target.closest('.v-prev')) go(-1);
    else if (e.target.closest('.v-next')) go(1);
  });
  let x0 = null;
  el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
  });
  document.addEventListener('keydown', onKey);
  history.pushState({ viewer: true }, '');
  window.addEventListener('popstate', onPop);
  draw();
}

// ---------------------------------------------------------------- events and routing

document.addEventListener('contextmenu', (e) => { if (e.target.tagName === 'IMG') e.preventDefault(); });

document.addEventListener('click', async (e) => {
  const v = e.target.closest('[data-view]');
  if (v) { openViewer(viewerLists[Number(v.dataset.view)], Number(v.dataset.i) || 0); return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'copy') {
    const text = document.getElementById('shareLink').textContent;
    try { await navigator.clipboard.writeText(text); e.target.textContent = 'Copied'; } catch { document.getElementById('personMsg').textContent = text; }
    return;
  }
  if (act === 'remove') {
    const b = e.target.closest('[data-act]');
    if (!confirmSoft(b, 'Tap again to remove')) return;
    const r = await api(`/trips/${state.tripId}/people/${encodeURIComponent(b.dataset.id)}?city=${encodeURIComponent(b.dataset.city)}`, { method: 'DELETE' });
    state.people = r.people; route();
    return;
  }
  if (act === 'signout') {
    await api('/login', { method: 'DELETE' }).catch(() => {});
    localStorage.removeItem(VIEWER); state.trip = null; state.tripId = null;
    history.pushState(null, '', '/'); route();
    return;
  }
  if (act === 'forget') { localStorage.removeItem(OWNER_KEY); route(); return; }
  // Internal links: no full reload.
  const a = e.target.closest('a[href^="/"]');
  if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && a.target !== '_blank') {
    e.preventDefault();
    history.pushState(null, '', a.getAttribute('href'));
    route();
    window.scrollTo(0, 0);
  }
});

// Two taps instead of a browser dialog: the first tap swaps the button text.
function confirmSoft(btn, msg) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1'; btn.textContent = msg;
  return false;
}

document.addEventListener('submit', async (e) => {
  if (e.target.id === 'signIn') {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      const r = await api('/login', { method: 'POST', json: { name: f.name.value, password: f.password.value } });
      localStorage.setItem(VIEWER, JSON.stringify(r));
      state.trip = null; state.tripId = null; route();
    } catch (err) {
      btn.disabled = false;
      document.getElementById('signMsg').textContent = err.status === 401 || err.status === 429 ? err.message : 'Couldn’t sign in. Check your connection and try again.';
    }
    return;
  }
  if (e.target.id === 'addPerson') {
    e.preventDefault();
    const f = e.target;
    const t = state.view;
    try {
      const r = await api(`/trips/${state.tripId}/people`, { method: 'POST', json: { name: f.name.value, password: f.password.value, city: t?.city || '' } });
      state.people = r.people; route();
      document.getElementById('personMsg').textContent = `Added. Send them the link and their password.`;
    } catch (err) { document.getElementById('personMsg').textContent = err.message; }
    return;
  }
  if (e.target.id !== 'keyForm') return;
  e.preventDefault();
  const key = document.getElementById('ok').value.trim();
  const msg = document.getElementById('keyMsg');
  localStorage.setItem(OWNER_KEY, key);
  try {
    const who = await api('/whoami');
    if (!who.owner) throw new Error('no');
    history.pushState(null, '', '/'); route();
  } catch {
    localStorage.removeItem(OWNER_KEY);
    msg.textContent = 'That key didn’t work. Check it and try again.';
  }
});

window.addEventListener('popstate', (e) => { if (!e.state?.viewer && !document.querySelector('.viewer')) route(); });

const slug = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// A city view: the same trip cut down to that city's days, and Favorites from those days.
function scope(t, citySlug) {
  if (!citySlug) return { ...t, base: `/${t.trip.id}`, city: null };
  const days = t.days.filter((d) => d.city && slug(d.city) === citySlug);
  if (!days.length) return null;
  const dates = new Set(days.map((d) => d.date));
  const visits = t.visits.filter((v) => dates.has(v.date));
  const keys = new Set(visits.map((v) => v.place_key).filter(Boolean));
  return { ...t, days, visits, places: t.places.filter((p) => keys.has(p.key)),
    trip: { ...t.trip, title: `${days[0].city} · ${t.trip.title}`, start: days[0].date },
    base: `/${t.trip.id}/${citySlug}`, city: days[0].city };
}

async function route() {
  viewerLists = [];
  // GitHub Pages' 404 fallback keeps the path; nothing to restore.
  const parts = location.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (!parts.length) return renderHome();
  if (parts[0] === 'owner') return renderOwner();

  const tripId = parts[0];
  if (state.tripId !== tripId || !state.trip) {
    state.tripId = tripId; state.trip = null; state.people = null;
    shell('<div class="wrap"><p class="loading">Loading…</p></div>');
    try {
      state.trip = model(await api(`/trips/${encodeURIComponent(tripId)}`));
    } catch (err) { state.tripId = null; return err.status === 401 ? renderSignIn() : renderError(err); }
    if (state.trip.viewer === 'owner') loadPeople();
  }
  let city = parts[1] && parts[1] !== 'days' && parts[1] !== 'places' ? parts.splice(1, 1)[0] : null;
  if (!city && state.trip.cities?.length === 1) city = state.trip.cities[0]; // a friend allowed one city
  const t = scope(state.trip, city);
  if (!t) return renderMissing('That city isn’t part of this trip.');
  state.view = t;
  if (parts[1] === 'days' && parts[2]) return renderDay(t, parts[2]);
  if (parts[1] === 'places' && parts[2]) return renderPlace(t, parts[2]);
  if (parts[1] === 'places') return renderFavorites(t);
  return renderDays(t);
}

route();
