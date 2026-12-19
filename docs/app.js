// travel.xoleigh.com: read-only trip scrapbook (milestone 1).
// Pages (GitHub Pages serves 404.html for every path below, so the router reads location.pathname):
//   /                          your trips, or sign-in
//   /owner                     owner key: lets Leigh see every trip
//   /people                    owner: who can sign in (friends see every trip)
//   /<trip>                    As it happened: the trip's cities (phone), or cities + the first city's days (wide)
//   /<trip>/days/<YYYY-MM-DD>  one day
//   /<trip>/places             places rated 4 stars and up on this trip (no tab links here any more)
//   /countries/<country>[/<city>]  favorites from every trip: Restaurants, Things to Do, Hotels
//   /<trip>/places/<key>       one place
//   /<trip>/<city>/...         the same pages, cut down to one city's days (e.g. /iceland-2023/new-york)
// Friends sign in once per device with the name and password Leigh gave them.
import { API } from './config.js';
import { REGIONS } from './countries.js';

const FAVORITES = 'Favorites'; // tab name, Leigh's pick (Dec 15, 2026)
const OWNER_KEY = 'travel.ownerKey';
const VIEWER = 'travel.viewer'; // { token, name } after a friend signs in
const $app = document.getElementById('app');
const state = { trip: null, tripId: null };

// ---------------------------------------------------------------- helpers

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ownerKey = () => localStorage.getItem(OWNER_KEY);
const viewer = () => { try { return JSON.parse(localStorage.getItem(VIEWER)); } catch { return null; } };
// Safari can clear a site's storage after days without a visit; ask it to keep ours, where Leigh's owner key is.
// Asked once, when the key is saved. Not for friends: they needn't stay signed in (Leigh, Dec 18).
// Safari decides on its own and says yes more readily to a Home Screen app. Harmless if refused.
const keepKey = () => { navigator.storage?.persisted?.().then((p) => p || navigator.storage.persist()).catch(() => {}); };
const standalone = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const iPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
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

const slug = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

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
// On a day page (mix) a phone sizes them by count so every row is full (Leigh picked "D · Mix", Dec 19):
// 1 photo full width, 2 or 4 at half width, 5 as 2 then 3, 3 or 6+ in rows of 3 with +N on the sixth.
// Desktop keeps 4 across with +N on the fourth.
let viewerLists = [];
function grid(photos, list = photos, max = 4, mix = false) {
  if (!photos.length) return '';
  const li = viewerLists.push(list) - 1;
  const n = photos.length;
  if (mix) {
    const shown = photos.slice(0, 6);
    const one = n === 1;
    return `<div class="grid mix c${Math.min(n, 6)}">${shown.map((p, i) => {
      const m4 = i === 3 && n > 4 ? `<span class="more m4" aria-hidden="true">+${n - 3}</span>` : '';
      const m6 = i === 5 && n > 6 ? `<span class="more m6" aria-hidden="true">+${n - 5}</span>` : '';
      return `<button type="button" data-view="${li}" data-i="${list.indexOf(p)}" aria-label="${esc(p.alt || 'Open photo')}">
      <img src="${photoUrl(p, one ? 'large' : 'thumb')}" alt="${esc(p.alt || '')}" loading="lazy" draggable="false">${m4}${m6}</button>`;
    }).join('')}</div>`;
  }
  const shown = photos.slice(0, max);
  return `<div class="grid">${shown.map((p, i) => {
    const more = i === max - 1 && n > max ? n - max + 1 : 0;
    return `<button type="button" data-view="${li}" data-i="${list.indexOf(p)}" aria-label="${esc(more ? `${more} more photos` : (p.alt || 'Open photo'))}">
      <img src="${photoUrl(p, 'thumb')}" alt="${esc(p.alt || '')}" loading="lazy" draggable="false">${more ? `<span class="more" aria-hidden="true">+${more}</span>` : ''}</button>`;
  }).join('')}</div>`;
}
const dayGrid = (photos, list) => grid(photos, list, 6, true);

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

function tripHeader(t) {
  const tr = state.trip; // a city's page keeps the trip's name and dates
  const p = dateParts(tr.trip.start);
  const days = tr.days.length;
  // No Favorites tab: each city links to its own page, with favorites from every trip (Leigh, Dec 16).
  return `<header class="trip-head">
    <div><h1><a class="trip-title" href="${withK(`/${tr.trip.id}`)}">${esc(tr.trip.title)}</a></h1>
      <div class="trip-meta"><span class="tag">${MON[p.m - 1]} ${p.y}</span>${days} day${days === 1 ? '' : 's'}</div></div>
  </header>${draftBar(t)}`;
}

// Owner only, and only while some days are drafts.
function draftBar(t) {
  const n = t.viewer === 'owner' ? state.trip.days.filter((d) => d.draft).length : 0;
  if (!n) return '';
  return `<p class="draft-bar">${n} draft day${n === 1 ? '' : 's'}: only you see ${n === 1 ? 'it' : 'them'}.
    <button type="button" class="small" data-act="publish">Publish</button></p>`;
}

// Days grouped into cities: runs of days in the same city, in trip order. Always from the whole trip
// (what this viewer may see), so the list stays the same on a city's page.
function cityRuns() {
  const runs = [];
  for (const d of state.trip.days) {
    const last = runs[runs.length - 1];
    if (last && last.city === (d.city || '')) last.days.push(d); else runs.push({ city: d.city || '', days: [d] });
  }
  return runs;
}
const runDates = (r) => dateRange(r.days[0].date, r.days[r.days.length - 1].date, false);
const runMeta = (r) => r.days.length > 1 ? `${runDates(r)} · ${r.days.length} days` : runDates(r);
// Every stay in a city, in trip order: a trip can start and end in Paris.
const staysIn = (city) => cityRuns().filter((x) => x.city && slug(x.city) === slug(city));
// A city met more than once names its stays in order: Paris Part 1, Paris Part 2 (Leigh, Dec 18). Days at sea don't.
const isSea = (city) => slug(city) === 'at-sea';
function stayName(r) {
  const all = isSea(r.city) ? [] : staysIn(r.city);
  return all.length > 1 ? `${r.city} Part ${all.findIndex((x) => x.days[0].date === r.days[0].date) + 1}` : r.city;
}
// Each stay in a city is its own page. A city met more than once (Paris Nov 3–5, then Nov 21–25) names the
// stay with ?from=<its first day>; without it the city's page is its first stay.
function cityHref(r) {
  const again = staysIn(r.city).length > 1;
  return withK(`/${state.trip.trip.id}/${slug(r.city)}${again ? `?from=${r.days[0].date}` : ''}`);
}
// A stay of one day opens straight to that day; a longer stay opens to its page.
function runHref(r) {
  if (!r.city || r.days.length === 1) return withK(`/${state.trip.trip.id}/days/${r.days[0].date}`);
  return cityHref(r);
}

// The city list: the whole trip page on a phone, the left column on a wide screen.
// The selected stay opens to list its days on a wide screen; on a day page (day = its date) that day is selected (Leigh, Dec 18).
function cityNav(t, current, root, day) {
  const id = state.trip.trip.id;
  const dayHref = (x) => withK(`${t.days.some((y) => y.date === x.date) ? t.base : `/${id}`}/days/${x.date}`);
  const dayList = (r) => `<div class="cn-days">${r.days.map((d) => `<a href="${dayHref(d)}" ${d.date === day ? 'aria-current="page"' : ''}>
      <span class="cn-day">${esc(d.short || d.title || r.city)}</span><span class="cn-when">Day ${d.n} · ${shortDate(d.date)}${d.draft ? ' · <span class="draft-tag">Draft</span>' : ''}</span></a>`).join('')}</div>`;
  return `<nav class="citynav${root ? ' root' : ''}" aria-label="Cities">${cityRuns().map((r) => {
    const ph = r.days.map((d) => t.m.dayPhotos(d.date)[0]).find(Boolean);
    const first = r.days.find((d) => d.title && !d.title.startsWith(r.city));
    const sub = runMeta(r) + (r.days.length === 1 && first ? ` · ${esc(first.title)}` : '');
    const here = current && r.days[0].date === current.days[0].date;
    const open = here && r.days.length > 1; // the selected stay lists its days, on its stay page too (Leigh, Dec 18)
    // On a day page the city is the open section and the day is the current page.
    return `<a href="${runHref(r)}" ${here ? `aria-current="${open && day ? 'true' : 'page'}"` : ''}>
      <span class="thumb">${ph ? `<img src="${photoUrl(ph, 'thumb')}" alt="" loading="lazy" draggable="false">` : ''}</span>
      <span class="cn-text"><span class="cn-city">${esc(stayName(r) || 'Other days')}</span><span class="cn-when">${sub}</span></span>
      <span class="chev" aria-hidden="true">›</span></a>${open ? dayList(r) : ''}`;
  }).join('')}</nav>`;
}
// On a wide screen a long city list scrolls by itself: start it with the selected day (or city) in view.
function showSelected() {
  const nav = document.querySelector('.citynav');
  const on = nav && [...nav.querySelectorAll('[aria-current]')].pop();
  if (!on || nav.scrollHeight <= nav.clientHeight) return;
  nav.scrollTop += on.getBoundingClientRect().top - nav.getBoundingClientRect().top - (nav.clientHeight - on.offsetHeight) / 2;
}
const runOf = (date) => cityRuns().find((r) => r.days.some((d) => d.date === date));

function cityPager(run) {
  const runs = cityRuns();
  const i = runs.findIndex((r) => r.days[0].date === run.days[0].date), prev = runs[i - 1], next = runs[i + 1];
  return `<nav class="daypager" aria-label="Other cities">${prev ? `<a href="${runHref(prev)}">‹ ${esc(stayName(prev))}</a>` : '<span></span>'}${next ? `<a href="${runHref(next)}">${esc(stayName(next))} ›</a>` : '<span></span>'}</nav>`;
}

function dayCard(t, d) {
  const ps = t.m.dayPhotos(d.date);
  // 6 thumbnails on a wide screen, 4 on a phone; each size has its own "+N".
  const tile = (p, j) => `<span class="tile"><img src="${photoUrl(p, 'thumb')}" alt="" loading="lazy" draggable="false">${
    j === 3 && ps.length > 4 ? `<span class="more m4">+${ps.length - 3}</span>` : ''}${j === 5 && ps.length > 6 ? `<span class="more m6">+${ps.length - 5}</span>` : ''}</span>`;
  return `<a class="day-card" href="${withK(`${t.base}/days/${d.date}`)}">
    <div class="when">Day ${d.n} · ${longDate(d.date)}${d.draft ? ' · <span class="draft-tag">Draft</span>' : ''}</div>
    <h2>${esc(d.title || d.short || d.city)}</h2>
    ${ps.length ? `<div class="thumbs" aria-hidden="true">${ps.slice(0, 6).map(tile).join('')}</div>` : ''}
  </a>`;
}

// The trip page lists its cities (phone). On a wide screen it shows the first city beside the list.
// A city's page (/<trip>/<city>) shows that city's days.
function renderDays(t) {
  const runs = cityRuns();
  const root = !t.city;
  if (!runs.length) { // no days this viewer can see yet (a new trip, or only drafts)
    shell(`<div class="wrap">${tripHeader(t, 'days')}<div class="main"><p class="empty">Nothing here yet.</p></div>${foot()}</div>`);
    document.title = `${state.trip.trip.title} · Travel`;
    return;
  }
  const from = new URLSearchParams(location.search).get('from');
  // The trip page shows the first stay; a city's page shows one stay: ?from=<its first day>, else the first.
  const stays = root ? [runs[0]] : staysIn(t.city);
  if (!stays.length) return renderMissing('That city isn’t part of this trip.');
  const run = stays.find((r) => r.days[0].date === from) || stays[0];
  const days = run.days.filter((d) => t.days.some((x) => x.date === d.date));
  const main = `${root ? '' : `<nav class="crumbs back" aria-label="Breadcrumb"><a href="${withK(`/${state.trip.trip.id}`)}">${esc(state.trip.trip.title)}</a></nav>`}
    ${stayHead(run, days)}
    ${days.map((d) => dayCard(t, d)).join('')}
    ${cityPager(run)}`;
  shell(`<div class="wrap${root ? ' trip-root' : ' stay-page'}">${tripHeader(t, 'days')}<div class="cols">${cityNav(t, run, root)}<div class="main city-main">${main}</div></div>${foot()}</div>`);
  showSelected();
  fillFavLinks();
  document.title = `${root ? state.trip.trip.title : `${stayName(run)} · ${state.trip.trip.title}`} · Travel`;
}

function visitBody(t, v, photos, list) {
  const pl = v.place_key ? t.m.places.get(v.place_key) : null;
  const stops = t.m.stopsOf.get(v.id) || [];
  const title = pl ? `<a href="${withK(`${t.base}/places/${pl.key}`)}">${esc(v.title)}</a>` : esc(v.title);
  const sub = pl ? [pl.type, pl.area].filter(Boolean).join(' · ') : v.detail;
  const parts = [`<div class="title-row"><h3>${title}</h3>${pl ? starsHtml(pl.stars) : ''}</div>`];
  if (sub) parts.push(`<div class="detail">${esc(sub)}</div>`);
  if (pl && v.detail) parts.push(`<div class="detail">${esc(v.detail)}</div>`);
  // The review (note, what to order) shows on the place's own page, not on the day (Leigh, Dec 17).
  if (stops.length) {
    // A day trip's own photos (not taken at one stop) go above its stops, at the title's width, so they
    // don't read as part of the last stop (Leigh, Dec 18).
    const own = t.m.photosOf.get(v.id) || [];
    if (own.length) parts.push(dayGrid(own, list));
    // No stop numbers on the day, so stop photos line up with every other photo row (Leigh, Dec 18).
    parts.push(`<ol class="stops day-stops">${stops.map((s) => {
      const sp = t.m.photosOf.get(s.id) || [];
      const spl = s.place_key ? t.m.places.get(s.place_key) : null;
      const name = spl ? `<a href="${withK(`${t.base}/places/${spl.key}`)}">${esc(s.title)}</a>` : esc(s.title);
      return `<li><div><b>${name}</b>${s.detail ? `<div class="detail">${esc(s.detail)}</div>` : ''}${dayGrid(sp, list)}${spl ? placeLinks(spl) : ''}</div></li>`;
    }).join('')}</ol>`);
  } else if (photos.length) parts.push(dayGrid(photos, list));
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
  const entries = dayEntries(t, date);
  // The viewer swipes through the whole day in time order: photos taken that day, and any shown with its visits
  // and stops that were taken on another date (a dinner that ran past midnight).
  const list = [...new Set([...t.m.dayPhotos(date), ...entries.flatMap((e) => e.photos)])]
    .sort((a, b) => (a.taken || '').localeCompare(b.taken || ''));
  const body = entries.map((e) => {
    if (e.kind === 'moment') {
      return `<article class="entry moment"><div class="time">${clock(e.time)}</div><figure class="body" style="margin:0">
        ${dayGrid(e.photos, list)}${e.caption ? `<figcaption>${esc(e.caption)}</figcaption>` : ''}</figure></article>`;
    }
    const plain = !e.v.place_key && !e.photos.length && !(t.m.stopsOf.get(e.v.id) || []).length;
    return `<article class="entry${plain ? ' plain' : ''}"><div class="time">${clock(e.time)}</div>
      <div class="body">${visitBody(t, e.v, e.photos, list)}</div></article>`;
  }).join('');
  const run = runOf(date);
  // Previous and next day of the whole trip (what this viewer may see). Days in this city keep the city's
  // address; the rest use the trip's.
  const all = state.trip.days, ai = all.findIndex((x) => x.date === date);
  const prev = all[ai - 1], next = all[ai + 1];
  const dayHref = (x) => withK(`${t.days.some((y) => y.date === x.date) ? t.base : `/${state.trip.trip.id}`}/days/${x.date}`);
  // Up: this stay's page when it has more than this one day, else the trip.
  // Breadcrumb, no arrows (Leigh, Dec 17): Trip › City inside a stay of several days, else just the trip.
  const many = run.city && run.days.length > 1;
  const up = [{ href: withK(`/${state.trip.trip.id}`), label: state.trip.trip.title }, ...(many ? [{ href: cityHref(run), label: stayName(run) }] : [])];
  // Phone: Trip › City › Day 2 of 5 at the top, and Trip › All 5 Tokyo days (All 5 days of Tokyo Part 1) again above the pager, so a long
  // day needn't scroll back up (Leigh, Dec 18). Desktop hides both: the city list beside the day does this.
  const links = (list) => list.map((u) => `<a href="${u.href}">${esc(u.label)}</a>`).join('<span aria-hidden="true">›</span>');
  const n = run.days.length;
  const at = many ? `<span aria-hidden="true">›</span><span class="here">Day ${run.days.findIndex((x) => x.date === date) + 1} of ${n}</span>` : '';
  // A trip can have several stretches at sea, so there the link counts only these days.
  const count = isSea(run.city) && staysIn(run.city).length > 1 ? `These ${n}` : n === 2 ? 'Both' : `All ${n}`;
  const upAll = many ? [up[0], { href: up[1].href, label: `${count} ${isSea(run.city) ? 'days at sea' : stayName(run) !== run.city ? `days of ${stayName(run)}` : `${run.city} days`}` }] : up;
  shell(`<div class="wrap stay-page">${tripHeader(t, 'days')}<div class="cols">${cityNav(t, run, false, date)}<div class="main">
    <nav class="crumbs back" aria-label="Breadcrumb">${links(up)}${at}</nav>
    ${run.days.length === 1 && run.city ? stayHead(run, run.days) : ''}
    <div class="day-head${many || !run.city ? ' page-title' : ''}"><h2>${esc(d.title || d.short || d.city)}</h2><div class="when">Day ${d.n} · ${longDate(date)}${d.draft ? ' · <span class="draft-tag">Draft, only you see this day</span>' : ''}</div></div>
    ${body ? `<div class="entries">${body}</div>` : '<p class="empty">Nothing here yet.</p>'}
    <nav class="crumbs back bottom" aria-label="${many ? 'Back to the city' : 'Back to the trip'}">${links(upAll)}</nav>
    <nav class="daypager" aria-label="Other days">
      ${prev ? `<a href="${dayHref(prev)}">‹ Day ${prev.n}</a>` : '<span></span>'}
      ${next ? `<a href="${dayHref(next)}">Day ${next.n} ›</a>` : '<span></span>'}
    </nav></div></div>${foot()}</div>`);
  document.title = `Day ${d.n} · ${t.trip.title}`;
  showSelected();
  fillFavLinks();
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
  const all = t.visits.filter((v) => v.place_key === pl.key).flatMap(t.m.allPhotos);
  const photos = cover ? [cover, ...all.filter((p) => p.id !== cover.id)].slice(0, 8) : [];
  const sub = [pl.type, pl.area].filter(Boolean).join(' · ');
  return `<article class="place-card">
    <div class="pc-photos">${photos.length ? `<a class="pc-track" href="${href}" tabindex="-1" aria-hidden="true">${photos.map((p) =>
      `<img src="${photoUrl(p, 'large')}" alt="" loading="lazy" draggable="false">`).join('')}</a>
      ${photos.length > 1 ? `<button type="button" class="pc-arrow prev" data-act="pcprev" aria-label="Previous photo">‹</button><button type="button" class="pc-arrow next" data-act="pcnext" aria-label="Next photo">›</button>
      <div class="pc-dots" aria-hidden="true">${photos.map((_, i) => `<span${i ? '' : ' class="on"'}></span>`).join('')}</div>` : ''}`
      : `<a class="pc-track empty" href="${href}" tabindex="-1" aria-hidden="true"><span>${esc(pl.type || pl.name)}</span></a>`}</div>
    <h3><a href="${href}">${esc(pl.name)}</a></h3>
    ${starsHtml(pl.stars)}
    ${sub ? `<div class="detail">${esc(sub)}</div>` : ''}
  </article>`;
}

function renderPlace(t, key) {
  const pl = t.m.places.get(key);
  if (!pl) return renderMissing('That place isn’t part of this trip.');
  const visits = t.visits.filter((v) => v.place_key === key);
  const photos = visits.flatMap(t.m.allPhotos);
  const cover = t.m.coverOf(pl);
  // The cover can be any photo from the trip. When it isn't from a visit here, the viewer gets it first.
  const heroPhotos = !cover || photos.includes(cover) ? photos : [cover, ...photos];
  const stops = visits.flatMap((v) => t.m.stopsOf.get(v.id) || []);
  // Place page (Leigh, Dec 17, option A): where it is, then name, stars and category above the photo; the
  // review; the trip it was part of at the bottom, opening the day of the visit. No date links.
  // The city and country are the first visit's on land, the same rule favorites() uses on the server, so the
  // links open the pages that list this place. With no visit on land, the place's own area and country, unlinked.
  const atSea = (c) => !c || /^at sea$/i.test(c);
  const landed = pl.country === 'At sea' ? null : visits.map((v) => state.trip.days.find((d) => d.date === v.date)).find((d) => d && !atSea(d.city));
  const country = landed ? landed.country || pl.country : pl.country;
  const city = landed ? landed.city : pl.area;
  // Every place has a page, whatever its rating, so people can read why one was bad (Leigh, Dec 17). The
  // breadcrumb links its country and city once favorites load, to each page that has favorites to show.
  const crumbs = [country && `<span data-ctry="${esc(country)}">${esc(country)}</span>`,
    city && `<span data-ctry="${esc(country || '')}" data-city="${esc(city)}">${esc(city)}</span>`].filter(Boolean);
  const tripHref = visits.length ? `${t.base}/days/${visits[0].date}` : t.base;
  shell(`<div class="wrap narrow">${crumbs.length ? `<nav class="crumbs" aria-label="Where">${crumbs.join('<span aria-hidden="true">›</span>')}</nav>` : ''}
    <div class="place-page">
    <div class="place-head"><h1>${esc(pl.name)}</h1><div class="place-meta">${starsHtml(pl.stars)}${pl.type ? `<span class="detail">${esc(pl.type)}</span>` : ''}</div></div>
    ${cover ? `<button type="button" class="hero" data-view="${viewerLists.push(heroPhotos) - 1}" data-i="${heroPhotos.indexOf(cover)}" aria-label="Open photos"><img src="${photoUrl(cover, 'large')}" alt="${esc(cover.alt || '')}" draggable="false"></button>` : ''}
    ${pl.note ? `<p class="note">${esc(pl.note)}</p>` : ''}
    ${pl.order_this ? `<p class="order"><b>Order this:</b> ${esc(pl.order_this)}</p>` : ''}
    ${stops.length ? `<ol class="stops">${stops.map((s, i) => `<li><span class="n" aria-hidden="true">${i + 1}</span><div><b>${esc(s.title)}</b>${s.detail ? `<div class="detail">${esc(s.detail)}</div>` : ''}</div></li>`).join('')}</ol>` : ''}
    ${pl.kind !== 'daytrip' ? placeLinks(pl) : ''}
    ${photos.length > 1 ? grid(photos, photos, 40) : ''}
    <div class="from-trip"><div>From our trip</div><a class="pill" href="${withK(tripHref)}">${esc(t.trip.short_title || t.trip.title)}</a></div>
  </div>${foot()}</div>`);
  document.title = `${pl.name} · ${t.trip.title}`;
  if (landed) linkCrumbs();
}
async function linkCrumbs() {
  try { state.favs = await loadFavs(); } catch { return; }
  for (const el of document.querySelectorAll('.crumbs [data-ctry]')) {
    const { ctry, city } = el.dataset;
    const has = city ? favsIn(ctry, city).length : (state.favs.places || []).some((p) => p.country && slug(p.country) === slug(ctry));
    if (has && el.isConnected) el.outerHTML = `<a href="${withK(city ? cityUrl(ctry, city) : `/countries/${slug(ctry)}`)}">${esc(city || ctry)}</a>`;
  }
}

// ---------------------------------------------------------------- city and country pages

// Favorites from every trip this person can see (GET /favorites). Kept for whoever is signed in now: a new
// owner key or a friend signing in or out loads them again. A failed load isn't kept, so the next try retries.
// They're loaded again after an hour, long before their photo links expire (30 days), and so new stars show.
const FAVS_MAX_AGE = 60 * 60 * 1000;
let favsCache = { who: null, p: null, at: 0 };
function loadFavs() {
  const who = ownerKey() || viewer()?.token || '';
  if (favsCache.who !== who || !favsCache.p || Date.now() - favsCache.at > FAVS_MAX_AGE) {
    const p = api('/favorites').catch((e) => { if (favsCache.p === p) favsCache.p = null; throw e; });
    favsCache = { who, p, at: Date.now() };
  }
  return favsCache.p;
}
const KINDS = [['Restaurants', ['eat']], ['Things to Do', ['do', 'daytrip']], ['Hotels', ['stay']]]; // Leigh's names and order
// A city is its country and its name together: Sydney, Australia and Sydney, Nova Scotia are two cities.
const cityUrl = (country, city) => `/countries/${slug(country)}/${slug(city)}`;
const sameCity = (x, country, city) => x.country && x.city && slug(x.country) === slug(country) && slug(x.city) === slug(city);
const favsIn = (country, city) => (state.favs?.places || []).filter((p) => sameCity(p, country, city));
const runCountry = (r) => r.days.find((d) => d.country)?.country || null;

// "Our 7 favorites in Reykjavík ›" on a stay page, only when the city has favorites (Leigh, Dec 17). The
// stay page draws without it, then favorites load in the background and fill the link in.
// A stay's heading: the city, then one line with its dates and, once loaded, its favorites (Leigh, Dec 17).
function stayHead(run, days) {
  return `<div class="city-head"><h2>${esc(stayName(run) || 'Other days')}</h2><p class="stay-meta">${runMeta({ ...run, days })}${favLink(run)}</p></div>`;
}
function favLink(run) {
  const country = runCountry(run);
  if (!country || !run.city) return '';
  return `<span class="fav-link" data-country="${esc(country)}" data-city="${esc(run.city)}" hidden></span>`;
}
async function fillFavLinks() {
  const els = [...document.querySelectorAll('.fav-link[data-city]')];
  if (!els.length) return;
  try { state.favs = await loadFavs(); } catch { return; } // no favorites, no link
  for (const el of els) {
    if (!el.isConnected) continue;
    const { country, city } = el.dataset;
    const n = favsIn(country, city).length;
    if (!n) continue;
    el.innerHTML = ` · <a href="${withK(cityUrl(country, city))}">${n === 1 ? '1 favorite' : `${n} favorites`}</a>`;
    el.hidden = false;
  }
}

function favCard(p, sub) {
  const tr = state.favs.trips[p.trip];
  const href = withK(`/${p.trip}/places/${p.key}`);
  return `<article class="place-card"><div class="pc-photos">${p.cover
    ? `<a class="pc-track" href="${href}" tabindex="-1" aria-hidden="true"><img src="${API}/photos/${p.cover}/large?${tr.photo_query}" alt="" loading="lazy" draggable="false"></a>`
    : `<a class="pc-track empty" href="${href}" tabindex="-1" aria-hidden="true"><span>${esc(p.type || p.name)}</span></a>`}</div>
    <h3><a href="${href}">${esc(p.name)}</a></h3>${starsHtml(p.stars)}
    ${sub ? `<div class="detail">${esc(sub)}</div>` : ''}</article>`;
}

// Restaurants, Things to Do, Hotels: best rated first. A thin line above each heading but the first.
function favSections(fs, sub) {
  fs = [...fs].sort((a, b) => (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name));
  return KINDS.map(([label, kinds]) => {
    const ps = fs.filter((p) => kinds.includes(p.kind));
    return ps.length ? `<section class="fav-sec"><h2>${label} <span>${ps.length}</span></h2>
      <div class="place-list">${ps.map((p) => favCard(p, sub(p))).join('')}</div></section>` : '';
  }).join('');
}

async function renderPlaces(countrySlug, citySlug) {
  try { state.favs = await loadFavs(); } catch (e) {
    if (e.status !== 401) return renderError(e);
    if (!ownerKey()) localStorage.removeItem(VIEWER);
    return renderSignIn();
  }
  // What we know about this country: the stays (every trip that came here) and the favorites.
  const staysHere = (state.favs.stays || []).filter((x) => x.country && slug(x.country) === countrySlug && (!citySlug || slug(x.city) === citySlug));
  const inCountry = state.favs.places.filter((p) => p.country && slug(p.country) === countrySlug);
  const fs = citySlug ? inCountry.filter((p) => slug(p.city) === citySlug) : inCountry;
  if (!fs.length && !staysHere.length) return renderMissing('We haven’t been there yet.');
  const any = fs[0] || staysHere[0];
  const country = any.country, city = citySlug ? any.city : null;
  const tripIds = [...new Set(fs.map((p) => p.trip))];
  const n = fs.length ? `${fs.length} favorite${fs.length === 1 ? '' : 's'} from ${tripIds.length} trip${tripIds.length === 1 ? '' : 's'}. Rated 4 stars and up.`
    : 'No favorites here yet.';
  let head;
  if (city) {
    // Pills: one per trip that came here, showing the trip's name and opening its first stay page (Leigh, Dec 16).
    const pills = [...new Set(staysHere.map((x) => x.trip))].map((id) =>
      `<a class="pill" href="${withK(`/${id}/${citySlug}`)}">${esc(state.favs.trips[id].title)}</a>`).join('');
    head = `<nav class="crumbs" aria-label="Where"><a href="${withK(`/countries/${countrySlug}`)}">${esc(country)}</a></nav>
      <h1 class="place-h1">${esc(city)}</h1><div class="trip-pills">${pills}</div><p class="detail">${n}</p>`;
  } else {
    // Cities with favorites, in the order we first came, with how many each has. No link to a city without
    // favorites (Leigh, Dec 17).
    const cities = [...new Map([...staysHere, ...fs].filter((x) => x.city).map((x) => [slug(x.city), x.city])).values()]
      .filter((c) => favsIn(country, c).length);
    head = `<h1 class="place-h1">${esc(country)}</h1><p class="detail">${n}</p>
      <nav class="city-links" aria-label="Cities">${cities.map((c) => {
        const k = favsIn(country, c).length;
        return `<a href="${withK(cityUrl(country, c))}"><span>${esc(c)}</span><span class="muted">${k} favorite${k === 1 ? '' : 's'} ›</span></a>`;
      }).join('')}</nav>`;
  }
  const sub = (p) => [p.type, city ? (p.area !== p.city ? p.area : '') : p.city].filter(Boolean).join(' · ');
  shell(`<div class="wrap places-page">${head}${favSections(fs, sub)}${foot()}</div>`);
  document.title = `${city || country} · Travel`;
}

function renderMissing(msg) {
  shell(`<div class="wrap"><p class="empty">${esc(msg)}</p>${foot()}</div>`);
}

function foot() {
  const v = !ownerKey() && viewer();
  return `<footer class="foot">Leigh &amp; Brian’s Trips${ownerKey() ? ' · <a href="/people">People</a> · <a href="/owner">Owner</a>' : v ? '' : ' · <a href="/owner">Owner</a>'}${v ? ` · Signed in as ${esc(v.name)} · <button type="button" class="linkish" data-act="signout">Sign out</button>` : ''}</footer>`;
}

// ---------------------------------------------------------------- home: By place (default) and By year

// Countries group under the headings in countries.js. A country not listed goes under "Elsewhere".
const regionOf = (country) => REGIONS.find(([, cs]) => cs.includes(country))?.[0] || 'Elsewhere';

const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysBetween = (a, b) => Math.round((Date.UTC(...b.split('-').map((n, i) => n - (i === 1))) - Date.UTC(...a.split('-').map((n, i) => n - (i === 1)))) / 86400000);
const monYear = (iso) => { const p = dateParts(iso); return `${MON[p.m - 1]} ${p.y}`; };
function dateRange(a, b, withYear = true) {
  const p = dateParts(a), q = dateParts(b);
  const y = withYear ? `, ${q.y}` : '';
  if (a === b) return `${MON[p.m - 1]} ${p.d}${y}`;
  if (p.y !== q.y) return `${MON[p.m - 1]} ${p.d}, ${p.y} – ${MON[q.m - 1]} ${q.d}, ${q.y}`;
  return p.m === q.m ? `${MON[p.m - 1]} ${p.d} – ${q.d}${y}` : `${MON[p.m - 1]} ${p.d} – ${MON[q.m - 1]} ${q.d}${y}`;
}
const tripPhoto = (tr, id) => `${API}/photos/${id}/thumb?${tr.photo_query}`;
const PLANE = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 10h4a2 2 0 0 1 0 4h-4l-4 7h-3l2 -7h-4l-2 2h-3l2 -4l-2 -4h3l2 2h4l-2 -7h3z"/></svg>';
const thumb = (tr, id) => id ? `<img src="${tripPhoto(tr, id)}" alt="" loading="lazy" draggable="false">` : `<span class="thumb-empty">${PLANE}</span>`;
const tripName = (tr) => tr.short_title || tr.title;

async function renderHome() {
  if (!ownerKey() && !viewer()) return renderSignIn();
  shell('<div class="wrap"><p class="loading">Loading…</p></div>');
  let trips, favs;
  try { [{ trips }, favs] = await Promise.all([api('/trips'), loadFavs().catch(() => null)]); } catch (e) {
    if (e.status === 401 && !ownerKey()) { localStorage.removeItem(VIEWER); return renderSignIn(); }
    return renderError(e);
  }
  state.favs = favs;
  const owner = !!ownerKey();
  const today = todayIso();
  const byYear = new URLSearchParams(location.search).get('by') === 'year';
  const upcoming = trips.filter((t) => t.end_date >= today).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const past = trips.filter((t) => t.end_date < today); // newest first, as the API sends them
  const seg = `<nav class="seg home-seg" aria-label="Sort trips">
      <a href="/" ${byYear ? '' : 'aria-current="page"'}>By region</a><a href="/?by=year" ${byYear ? 'aria-current="page"' : ''}>By year</a></nav>`;
  const secs = [];
  if (upcoming.length) secs.push(`<section class="home-sec"><h2>Upcoming Trips <span>${upcoming.length}</span></h2>
    <div class="up-list">${upcoming.map((t) => upRow(t, owner, today)).join('')}</div></section>`);
  if (past.length) secs.push(`<section class="home-sec"><h2>Past Trips <span>${past.length}</span></h2>${past.length > 1 ? seg : ''}
    ${byYear ? pastByYear(past, owner) : pastByRegion(past, owner)}</section>`);
  const visited = countriesVisited(past); // a country counts once its trip is over (Leigh, Dec 17)
  if (visited) secs.push(visited);
  shell(`<div class="wrap home">${secs.join('') || `<p class="empty">No trips yet.</p>`}${foot()}</div>`);
  document.title = 'Trips · Travel';
}

// Upcoming Trips: rows, no boxes. Friends can open a trip once it has started (before that, only Leigh).
function upRow(t, owner, today) {
  const linked = owner || t.start_date <= today;
  const tag = linked ? 'a' : 'div';
  const when = t.start_date > today ? `In ${daysBetween(today, t.start_date)} days` : 'Happening now';
  return `<${tag} class="trip-row"${linked ? ` href="/${esc(t.id)}"` : ''}><span class="thumb">${thumb(t, t.cover)}</span>
    <span class="c-body"><span class="c-name">${esc(tripName(t))}</span><span class="visit">${dateRange(t.start_date, t.end_date)}</span>
    <span class="tag">${when}</span>${needsCountry(t)}</span></${tag}>`;
}

function tripRow(t, owner) {
  const n = t.day_count ?? daysBetween(t.start_date, t.end_date) + 1; // the days in trip.json: a date-line crossing skips one
  const who = owner ? ` · ${t.people ? `${t.people} ${t.people === 1 ? 'person' : 'people'} can see this` : 'only you'}` : '';
  const also = t.countries.slice(1).map((c) => c.country).filter(Boolean);
  return `<a class="trip-row" href="/${esc(t.id)}"><span class="thumb" aria-hidden="true">${thumb(t, t.cover)}</span>
    <span class="c-body"><span class="c-name">${esc(tripName(t))}</span>
    <span class="visit">${dateRange(t.start_date, t.end_date)} · ${n} days${who}</span>
    ${also.length ? `<span class="visit">Also ${esc([...new Set(also)].join(', '))}</span>` : ''}${needsCountry(t)}</span></a>`;
}

// By region: a trip goes under the region of the first country it reached.
function pastByRegion(trips, owner) {
  const groups = new Map([...REGIONS.map(([r]) => [r, []]), ['Elsewhere', []]]);
  for (const t of trips) groups.get(regionOf(t.countries.find((c) => c.country)?.country)).push(t);
  return `<div class="regions">${[...groups].filter(([, ts]) => ts.length).map(([r, ts]) =>
    `<section class="region"><h3>${esc(r)}</h3>${ts.map((t) => tripRow(t, owner)).join('')}</section>`).join('')}</div>`;
}

function pastByYear(trips, owner) {
  const years = new Map();
  for (const t of trips) { const y = t.start_date.slice(0, 4); if (!years.has(y)) years.set(y, []); years.get(y).push(t); }
  return `<div class="regions">${[...years].map(([y, ts]) =>
    `<section class="region"><h3>${y}</h3>${ts.map((t) => tripRow(t, owner)).join('')}</section>`).join('')}</div>`;
}

// Countries Visited, A to Z: a card for each country with favorites, opening its country page. Countries with
// none get a line, not a link (Leigh, Dec 17).
function countriesVisited(trips) {
  const all = new Map();
  for (const t of trips) for (const c of t.countries) if (c.country) {
    if (!all.has(c.country)) all.set(c.country, { country: c.country, t, photo: c.photo });
    else if (!all.get(c.country).photo && c.photo) Object.assign(all.get(c.country), { t, photo: c.photo });
  }
  if (!all.size) return '';
  const fs = state.favs?.places || [];
  const list = [...all.values()].sort((a, b) => a.country.localeCompare(b.country));
  const withFavs = list.filter((c) => fs.some((p) => p.country && slug(p.country) === slug(c.country)));
  const none = list.filter((c) => !withFavs.includes(c)).map((c) => c.country);
  const cards = withFavs.map((c) => {
    const mine = fs.filter((p) => p.country && slug(p.country) === slug(c.country));
    const cities = new Set(mine.map((p) => slug(p.city))).size;
    return `<a class="ctry-card" href="/countries/${slug(c.country)}"><span class="ctry-photo">${c.photo ? thumb(c.t, c.photo) : ''}</span>
      <span class="c-name">${esc(c.country)}</span><span class="visit">${mine.length} favorite${mine.length === 1 ? '' : 's'} · ${cities} ${cities === 1 ? 'city' : 'cities'}</span></a>`;
  }).join('');
  const also = none.length ? `<p class="detail also">${withFavs.length ? 'Also visited' : 'Visited'} ${esc(none.length > 1 ? `${none.slice(0, -1).join(', ')} and ${none[none.length - 1]}` : none[0])}.</p>` : '';
  return `<section class="home-sec"><h2>Countries Visited <span>${list.length}</span></h2>${cards ? `<div class="ctry-cards">${cards}</div>` : ''}${also}</section>`;
}

// Leigh only (the API sends missing_country to the owner): a trip with a city or place that has no country.
function needsCountry(tr) {
  const m = tr.missing_country;
  if (!m) return '';
  const what = [...m.cities, ...m.places.map((k) => `place ${k}`)].join(', ');
  return ` <span class="tag warn" title="Add a country in trip.json for: ${esc(what)}">Needs a country</span>`;
}

// Before a trip starts, friends see only its route: each city and its dates (the API sends nothing else).
// In a city view the length is that city's days; the start is always the whole trip's.
function renderRoute(t, tripStart) {
  const stops = [];
  for (const d of t.days) {
    const name = d.city && !/^at sea$/i.test(d.city) ? d.city : (d.short || 'At sea'); // at sea: the voyage's name
    const last = stops[stops.length - 1];
    if (last && last.name === name) last.to = d.date; else stops.push({ name, from: d.date, to: d.date });
  }
  const n = t.days.length; // not first-to-last: a date-line crossing skips a date
  const wait = Math.max(1, daysBetween(todayIso(), tripStart));
  shell(`<div class="wrap"><header class="trip-head"><div><h1>${esc(t.trip.title)}</h1>
      <div class="trip-meta"><span class="tag">${monYear(t.trip.start)}</span>${n} ${n === 1 ? 'day' : 'days'} · starts in ${wait} ${wait === 1 ? 'day' : 'days'}</div></div></header>
    <div class="main" style="max-width:640px"><h2 class="section-h">Where we’ll be</h2>
    <ol class="route">${stops.map((s, i) => `<li><span class="n">${i + 1}</span><span><b>${esc(s.name)}</b><br>
      <span class="detail">${dateRange(s.from, s.to, false)}</span></span></li>`).join('')}</ol>
    <p class="detail">Day-by-day pages, photos and ${FAVORITES} start on ${longDate(tripStart)}.</p></div>${foot()}</div>`);
  document.title = `${t.trip.title} · Travel`;
}

async function renderPeople(data) {
  if (!ownerKey()) return renderMissing('Only Leigh can see this page.');
  if (!data) {
    shell('<div class="wrap"><p class="loading">Loading…</p></div>');
    try { data = await api('/people'); } catch (e) { return renderError(e); }
  }
  const rows = data.people.map((p) => `<article class="person">
    <div class="title-row"><h3>${esc(p.name)}</h3>
      <button type="button" class="danger small" data-act="delperson" data-id="${esc(p.id)}">Remove</button></div></article>`).join('');
  shell(`<div class="wrap"><header class="trip-head"><h1>People</h1></header><div class="main" style="max-width:640px">
    <p class="detail">People sign in at travel.xoleigh.com with their name and password, and see every trip, including future ones.</p>
    <form id="addPerson" class="add-person" autocomplete="off">
      <h2 class="section-h">Add someone, or change their password</h2>
      <input name="name" placeholder="Name" aria-label="Name" required maxlength="60">
      <input name="password" placeholder="Password" aria-label="Password" required minlength="4" maxlength="100">
      <button type="submit" class="primary">Save</button>
      <p class="detail" id="personMsg" role="status"></p>
    </form>
    <h2 class="section-h">Who can sign in</h2>
    ${rows || '<p class="empty">Nobody yet.</p>'}
  </div>${foot()}</div>`);
  document.title = 'People · Travel';
}

function renderOwner() {
  const has = !!ownerKey();
  shell(`<div class="wrap"><header class="trip-head"><h1>Owner key</h1></header><div class="main" style="max-width:520px">
    ${has ? `<p>This browser has your owner key. You can see private trips and make share links.</p>
      ${!iPhone() || standalone() ? '' : '<p class="detail">On your iPhone, add this site to your Home Screen (Share, then Add to Home Screen) and open it from there. Safari can forget sign-ins after a week without a visit; the Home Screen app keeps them. It has its own storage, so the first time, tap Owner at the bottom of its sign-in page and paste your key.</p>'}
      <div class="row" style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/">See trips</a><button type="button" class="danger" data-act="forget">Remove key from this browser</button></div>`
    : `<p>Paste the owner key from your password manager. It stays on this device.</p>
      <form id="keyForm" style="display:flex;flex-direction:column;gap:10px">
      <label class="detail" for="ok">Owner key</label>
      <input id="ok" type="password" autocomplete="current-password" required>
      <button class="primary" type="submit">Save</button><p class="detail" id="keyMsg" role="status"></p></form>`}
  </div>${foot()}</div>`);
}

function renderSignIn(msg = '') {
  shell(`<div class="wrap"><header class="trip-head"><h1>Sign in</h1></header><div class="main" style="max-width:420px">
    <p>Sign in with the name and password Leigh gave you.</p>
    <form id="signIn" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
      <label class="detail" for="vn">Name</label><input id="vn" name="name" autocomplete="username" autocapitalize="words" required>
      <label class="detail" for="vp">Password</label><input id="vp" name="password" type="password" autocomplete="current-password" required>
      <button class="primary" type="submit">Sign in</button><p class="detail" id="signMsg" role="status">${esc(msg)}</p></form>
  </div>${foot()}</div>`);
  document.title = 'Sign in · Travel';
}

function renderError(e) {
  if (e.status === 404) return renderMissing('There’s no trip here.');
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
  // The photos sit side by side in a strip that scrolls sideways and snaps, so a swipe drags the photo under
  // your finger like Photos does (Leigh, Dec 19: people tried to swipe and the old flick felt dead).
  el.innerHTML = `<div class="v-top"><span class="v-count"></span>
      <button type="button" class="v-close" aria-label="Close"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="v-stage"><div class="v-track">${list.map((p) => `<div class="v-slide"><img alt="${esc(p.alt || '')}" draggable="false"></div>`).join('')}</div>
      <button type="button" class="v-nav v-prev" aria-label="Previous photo">‹</button>
      <button type="button" class="v-nav v-next" aria-label="Next photo">›</button></div>
    <div class="v-cap" aria-live="polite"></div>`;
  const track = el.querySelector('.v-track');
  const imgs = [...track.querySelectorAll('img')];
  const draw = () => {
    const p = list[i];
    for (let j = Math.max(0, i - 1); j <= Math.min(list.length - 1, i + 2); j++) if (!imgs[j].src) imgs[j].src = photoUrl(list[j], 'large');
    el.querySelector('.v-count').textContent = `${i + 1} of ${list.length}${p.taken ? ` · ${shortDate(p.taken.slice(0, 10))}` : ''}`;
    el.querySelector('.v-cap').innerHTML = `<div class="v-where">${esc(where(p))}</div>${p.caption || p.alt ? `<div class="v-text">${esc(p.caption || p.alt)}</div>` : ''}`;
    el.querySelector('.v-prev').hidden = i === 0;
    el.querySelector('.v-next').hidden = i === list.length - 1;
  };
  // A photo that failed to load (patchy signal) drops its src, so the next draw() near it asks again.
  imgs.forEach((img) => img.addEventListener('error', () => img.removeAttribute('src')));
  // i is the photo on screen; to is where the strip is heading, so quick presses add up while it still scrolls.
  let to = i, tick = 0, rest = 0;
  const go = (d) => {
    const n = to + d;
    if (n < 0 || n >= list.length) return;
    to = n;
    track.scrollTo({ left: n * track.clientWidth, behavior: 'smooth' });
  };
  track.addEventListener('scroll', () => {
    clearTimeout(rest);
    rest = setTimeout(() => { to = i; }, 150); // at rest, wherever a swipe left it
    cancelAnimationFrame(tick);
    tick = requestAnimationFrame(() => {
      const n = Math.max(0, Math.min(list.length - 1, Math.round(track.scrollLeft / track.clientWidth)));
      if (n !== i) { i = n; draw(); }
    });
  }, { passive: true });
  const onResize = () => { track.scrollLeft = i * track.clientWidth; };
  const close = () => {
    el.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey);
    window.removeEventListener('popstate', onPop); window.removeEventListener('resize', onResize);
    if (history.state?.viewer) history.back();
  };
  const onKey = (e) => {
    if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'Escape') close();
  };
  const onPop = () => { history.replaceState(null, ''); el.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); window.removeEventListener('popstate', onPop); window.removeEventListener('resize', onResize); };
  el.addEventListener('click', (e) => {
    if (e.target.closest('.v-close')) close();
    else if (e.target.closest('.v-prev')) go(-1);
    else if (e.target.closest('.v-next')) go(1);
  });
  // The strip scrolls by itself; a swipe across the top bar or caption moves one photo too.
  for (const bar of el.querySelectorAll('.v-top, .v-cap')) {
    let from = null;
    bar.addEventListener('touchstart', (e) => { from = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
    bar.addEventListener('touchend', (e) => {
      if (!from) return;
      const dx = e.changedTouches[0].clientX - from.clientX, dy = e.changedTouches[0].clientY - from.clientY;
      from = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  window.addEventListener('resize', onResize);
  document.addEventListener('keydown', onKey);
  history.pushState({ viewer: true }, '');
  window.addEventListener('popstate', onPop);
  draw();
  onResize();
  el.querySelector('.v-close').focus({ preventScroll: true });
}

// ---------------------------------------------------------------- events and routing

document.addEventListener('contextmenu', (e) => { if (e.target.tagName === 'IMG') e.preventDefault(); });

document.addEventListener('click', async (e) => {
  const v = e.target.closest('[data-view]');
  if (v) { openViewer(viewerLists[Number(v.dataset.view)], Math.max(0, Number(v.dataset.i) || 0)); return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'copy') {
    const text = document.getElementById('shareLink').textContent;
    try { await navigator.clipboard.writeText(text); e.target.textContent = 'Copied'; } catch { document.getElementById('personMsg').textContent = text; }
    return;
  }
  if (act === 'publish') {
    const b = e.target.closest('[data-act]');
    if (!confirmSoft(b, 'Tap again to show them to everyone')) return;
    await api(`/trips/${state.tripId}/publish`, { method: 'POST' });
    state.trip = null; route();
    return;
  }
  if (act === 'pcprev' || act === 'pcnext') {
    const tr = e.target.closest('.pc-photos').querySelector('.pc-track');
    tr.scrollBy({ left: (act === 'pcnext' ? 1 : -1) * tr.clientWidth, behavior: 'smooth' });
    return;
  }
  if (act === 'delperson') {
    const b = e.target.closest('[data-act]');
    if (!confirmSoft(b, 'Tap again to remove')) return;
    renderPeople(await api(`/people/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' }));
    return;
  }
  if (act === 'signout') {
    await api('/login', { method: 'DELETE' }).catch(() => {});
    localStorage.removeItem(VIEWER); state.trip = null; state.tripId = null;
    history.pushState(null, '', '/'); route();
    return;
  }
  if (act === 'forget') { localStorage.removeItem(OWNER_KEY); state.trip = null; state.tripId = null; route(); return; }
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

// Favorites cards: keep the dots in step with the swiped photo.
document.addEventListener('scroll', (e) => {
  const tr = e.target;
  if (!(tr instanceof Element) || !tr.classList.contains('pc-track')) return;
  const i = Math.round(tr.scrollLeft / tr.clientWidth);
  tr.parentElement.querySelectorAll('.pc-dots span').forEach((d, j) => d.classList.toggle('on', i === j));
}, true);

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
    try {
      const name = f.name.value.trim();
      const r = await api('/people', { method: 'POST', json: { name, password: f.password.value } });
      renderPeople(r);
      document.getElementById('personMsg').textContent = `Saved ${name}. Send them travel.xoleigh.com and their password.`;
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
    if (!who.owner) throw Object.assign(new Error('no'), { status: 401 });
    keepKey();
    state.trip = null; state.tripId = null; // a trip opened as a friend has no draft days
    history.pushState(null, '', '/'); route();
  } catch (err) {
    localStorage.removeItem(OWNER_KEY);
    // Only the server can say a key is wrong. If it couldn't be reached, the key stays in the box to try again.
    msg.textContent = err.status === 401 ? 'That key didn’t work. Check it and try again.'
      : 'Couldn’t check your key. It’s still in the box: check your connection and tap Save again.';
  }
});

window.addEventListener('popstate', (e) => { if (!e.state?.viewer && !document.querySelector('.viewer')) route(); });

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
  if (parts[0] === 'people') return renderPeople();
  if (parts[0] === 'countries' && parts[1]) return renderPlaces(parts[1], parts[2]);

  const tripId = parts[0];
  if (state.tripId !== tripId || !state.trip) {
    state.tripId = tripId; state.trip = null;
    shell('<div class="wrap"><p class="loading">Loading…</p></div>');
    try {
      state.trip = model(await api(`/trips/${encodeURIComponent(tripId)}`));
    } catch (err) { state.tripId = null; return err.status === 401 ? renderSignIn() : renderError(err); }
  }
  const city = parts[1] && parts[1] !== 'days' && parts[1] !== 'places' ? parts.splice(1, 1)[0] : null;
  const t = scope(state.trip, city);
  if (!t) return renderMissing('That city isn’t part of this trip.');
  state.view = t;
  if (t.route_only) return renderRoute(t, state.trip.trip.start); // a friend, before the trip: the route only
  if (parts[1] === 'days' && parts[2]) return renderDay(t, parts[2]);
  if (parts[1] === 'places' && parts[2]) return renderPlace(t, parts[2]);
  if (parts[1] === 'places') return renderFavorites(t);
  return renderDays(t);
}

route();
