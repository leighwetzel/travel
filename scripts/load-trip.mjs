#!/usr/bin/env node
// Load one trip into travel.xoleigh.com from a trip folder:
//   <folder>/trip.json   the trip (format: docs/trip-json.md in this repo)
//   <folder>/photos/     photos picked for the scrapbook (JPEG, HEIC or PNG; originals stay in Apple Photos)
//
// For each photo: fingerprint (SHA-256 of the file) = its id; read the time taken and camera; make a
// ~400px thumbnail and a ~1,800px large copy (metadata stripped); upload both to R2. Photos already
// loaded are skipped, so running this again is safe. Then the trip's rows are written to D1.
//
//   node scripts/load-trip.mjs <folder> --local      # wrangler dev's local D1 and R2 (testing)
//   node scripts/load-trip.mjs <folder> --remote     # the real ones (needs CLOUDFLARE_API_TOKEN)
//   node scripts/load-trip.mjs <folder> --dry-run    # check the trip and write the SQL, upload nothing
//
// Plan fields always come from trip.json. Site-owned fields (stars, note, order_this, private_note,
// include_in_guides) are written only when trip.json has the key, so a later plan file without them
// never wipes a review.

import { readFile, readdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import exifr from 'exifr';
import { COUNTRIES, COUNTRY_ALIASES, AT_SEA } from '../docs/countries.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const workerDir = path.resolve(here, '../worker');
const DB = 'travel';
const BUCKET = 'travel-photos';
const SIZES = { thumb: 400, large: 1800 };
const SITE_FIELDS = ['stars', 'note', 'order_this', 'private_note', 'include_in_guides'];
const PHOTO_EXT = /\.(jpe?g|heic|heif|png)$/i;

const args = process.argv.slice(2);
const folder = args.find((a) => !a.startsWith('--'));
const mode = args.includes('--remote') ? 'remote' : args.includes('--local') ? 'local' : args.includes('--dry-run') ? 'dry' : null;
if (!folder || !mode) {
  console.error('Usage: node scripts/load-trip.mjs <trip folder> --local | --remote | --dry-run');
  process.exit(2);
}

const tripFile = path.join(folder, 'trip.json');
const t = JSON.parse(await readFile(tripFile, 'utf8'));
check(t);
const tripId = t.trip.id;
console.log(`Trip ${tripId}: ${t.days.length} days, ${t.places.length} places, ${t.items.length} items`);

// ---------------------------------------------------------------- photos

const photoDir = path.join(folder, 'photos');
let files = [];
try { files = (await readdir(photoDir)).filter((f) => PHOTO_EXT.test(f)).sort(); } catch { /* no photos yet */ }
const listed = new Map((t.photos ?? []).map((p) => [p.file, p]));
for (const f of listed.keys()) if (!files.includes(f)) console.warn(`! trip.json lists ${f}, but it is not in photos/`);

const already = mode === 'dry' ? new Set() : new Set(
  d1Query(`SELECT id FROM photos WHERE trip_id = ${q(tripId)} AND complete = 1`).map((r) => r.id));

const work = await mkdtemp(path.join(tmpdir(), 'trip-'));
const photos = [];
for (const file of files) {
  const src = path.join(photoDir, file);
  const bytes = await readFile(src);
  const id = createHash('sha256').update(bytes).digest('hex');
  const meta = listed.get(file) ?? {};
  const ex = (await exifr.parse(bytes, { reviveValues: false, pick: ['DateTimeOriginal', 'SubSecTimeOriginal', 'OffsetTimeOriginal', 'OffsetTime', 'Model'] }).catch(() => null)) ?? {};

  // trip.json can set "taken" (YYYY-MM-DDTHH:MM) for photos whose own date is wrong, like a screenshot from a video.
  let taken = meta.taken ? (meta.taken.length === 16 ? meta.taken + ':00' : meta.taken)
    : ex.DateTimeOriginal ? ex.DateTimeOriginal.replace(/^(\d{4}):(\d{2}):(\d{2}) /, '$1-$2-$3T') : null;
  if (taken && !meta.taken && ex.SubSecTimeOriginal) taken += '.' + String(ex.SubSecTimeOriginal).slice(0, 2);
  const item = meta.item ? t.items.find((i) => i.id === meta.item) : null;
  if (!taken && item) taken = `${item.date}T${item.time ?? '12:00'}:00`;
  if (!taken) { console.warn(`! ${file}: no time taken and no item to place it; skipped`); continue; }
  const day = t.days.find((d) => d.date === taken.slice(0, 10));
  let offset = (!meta.taken && (ex.OffsetTimeOriginal || ex.OffsetTime)) || (day ? tzOffset(day.tz, taken) : null);
  if (offset === 'Z') offset = '+00:00';

  const p = {
    id, file, taken, offset, utc: offset ? toUtc(taken, offset) : null, camera: ex.Model ?? null,
    visit: meta.item ?? null, moment: meta.moment ?? null, alt: meta.alt ?? null, caption: meta.caption ?? null,
    by: meta.by ?? null, hidden: meta.hidden ? 1 : 0, cover: !!meta.cover, w: null, h: null,
  };

  if (mode !== 'dry') {
    let input = bytes;
    if (/\.hei[cf]$/i.test(file)) input = heicToJpeg(src, work); // sharp's prebuilt build can't read HEIC
    const large = await sharp(input).rotate().resize({ width: SIZES.large, height: SIZES.large, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    p.w = large.info.width; p.h = large.info.height;
    if (!already.has(id)) {
      const thumb = await sharp(input).rotate().resize({ width: SIZES.thumb, height: SIZES.thumb, fit: 'outside', withoutEnlargement: true })
        .jpeg({ quality: 78, mozjpeg: true }).toBuffer();
      const lp = path.join(work, `${id}-large.jpg`); const tp = path.join(work, `${id}-thumb.jpg`);
      await writeFile(lp, large.data); await writeFile(tp, thumb);
      r2Put(`photos/${id}/large.jpg`, lp);
      r2Put(`photos/${id}/thumb.jpg`, tp);
      console.log(`  uploaded ${file} (${p.w}×${p.h})`);
    } else {
      console.log(`  ${file} already loaded`);
    }
  }
  photos.push(p);
}

// Second duplicate check: same moment to the hundredth of a second on the same camera. Flag, don't drop.
const seen = new Map();
for (const p of photos) {
  const k = `${p.taken}|${p.camera}`;
  if (seen.has(k) && p.taken.includes('.')) console.warn(`! ${p.file} looks like a duplicate of ${seen.get(k)}`);
  seen.set(k, p.file);
}

// ---------------------------------------------------------------- SQL

const sql = [];
const tr = t.trip;
const coverTrip = photos.find((p) => p.file === tr.cover_photo)?.id ?? null;
sql.push(`INSERT INTO trips (id, title, short_title, start_date, end_date, travelers, cover_photo, updated_at)
VALUES (${q(tripId)}, ${q(tr.title)}, ${q(tr.short_title)}, ${q(tr.start)}, ${q(tr.end)}, ${q(tr.travelers)}, ${q(coverTrip)}, strftime('%Y-%m-%dT%H:%M:%SZ','now'))
ON CONFLICT (id) DO UPDATE SET title = excluded.title, short_title = excluded.short_title, start_date = excluded.start_date,
  end_date = excluded.end_date, travelers = excluded.travelers, cover_photo = COALESCE(excluded.cover_photo, trips.cover_photo),
  updated_at = excluded.updated_at;`);

// The photo for each country's card on the homepage (optional): "country_covers": { "<country>": "<file>" }.
sql.push(`DELETE FROM country_covers WHERE trip_id = ${q(tripId)};`);
for (const [country, file] of Object.entries(tr.country_covers || {})) {
  const id = photos.find((p) => p.file === file)?.id;
  if (!id) { console.warn(`! country_covers: no photo ${file} for ${country}`); continue; }
  sql.push(`INSERT INTO country_covers (trip_id, country, photo_id) VALUES (${q(tripId)}, ${q(country)}, ${q(id)});`);
}

sql.push(`DELETE FROM days WHERE trip_id = ${q(tripId)} AND date NOT IN (${t.days.map((d) => q(d.date)).join(', ')});`);
for (const d of t.days) {
  // "draft": true hides a new day from friends until Leigh publishes it on the site. A later load never hides a
  // day she has published; taking "draft" off a day in trip.json publishes it too.
  sql.push(`INSERT INTO days (trip_id, date, tz, city, country, title, short, draft) VALUES (${q(tripId)}, ${q(d.date)}, ${q(d.tz)}, ${q(d.city)}, ${q(d.country)}, ${q(d.title)}, ${q(d.short)}, ${d.draft ? 1 : 0})
ON CONFLICT (trip_id, date) DO UPDATE SET tz = excluded.tz, city = excluded.city, country = excluded.country, title = excluded.title, short = excluded.short, draft = MIN(days.draft, excluded.draft);`);
}

// A place's cover: a photo marked cover on one of its visits (or on a stop of its day trip).
const placeCover = {};
for (const p of photos) {
  if (!p.cover || !p.visit) continue;
  const it = t.items.find((i) => i.id === p.visit);
  const placeKey = it?.place ?? t.items.find((i) => i.id === it?.parent)?.place;
  if (placeKey && !placeCover[placeKey]) placeCover[placeKey] = p.id;
}
for (const pl of t.places) {
  const site = SITE_FIELDS.filter((f) => f in pl);
  const cols = ['trip_id', 'key', 'name', 'kind', 'type', 'area', 'country', 'website', 'map_url', 'cover_photo', ...site];
  const vals = [tripId, pl.key, pl.name, pl.kind, pl.type, pl.area, pl.country ?? null, pl.website, pl.map, placeCover[pl.key] ?? null,
    ...site.map((f) => (f === 'include_in_guides' && pl[f] != null ? (pl[f] ? 1 : 0) : pl[f]))];
  const upd = ['name', 'kind', 'type', 'area', 'country', 'website', 'map_url', ...site].map((c) => `${c} = excluded.${c}`);
  upd.push('cover_photo = COALESCE(excluded.cover_photo, places.cover_photo)');
  sql.push(`INSERT INTO places (${cols.join(', ')}) VALUES (${vals.map(q).join(', ')})
ON CONFLICT (trip_id, key) DO UPDATE SET ${upd.join(', ')};`);
}

for (const [n, it] of t.items.entries()) {
  sql.push(`INSERT INTO visits (trip_id, id, date, time, sort, kind, title, detail, place_key, parent_id, removed)
VALUES (${[tripId, it.id, it.date, it.time ?? null, it.sort ?? n, it.kind, it.title, it.detail ?? null, it.place ?? null, it.parent ?? null].map(q).join(', ')}, 0)
ON CONFLICT (trip_id, id) DO UPDATE SET date = excluded.date, time = excluded.time, sort = excluded.sort, kind = excluded.kind,
  title = excluded.title, detail = excluded.detail, place_key = excluded.place_key, parent_id = excluded.parent_id, removed = 0;`);
}
// Items gone from the plan are hidden, not deleted, so a review or photos on them are never lost.
sql.push(`UPDATE visits SET removed = 1 WHERE trip_id = ${q(tripId)} AND id NOT IN (${t.items.map((i) => q(i.id)).join(', ')});`);

for (const mo of t.moments ?? []) {
  sql.push(`INSERT INTO moments (trip_id, id, date, time, caption, visit_id, include_in_guides, by_person)
VALUES (${[tripId, mo.id, mo.date, mo.time ?? null, mo.caption ?? null, mo.item ?? null, mo.include_in_guides === false ? 0 : 1, mo.by ?? null].map(q).join(', ')})
ON CONFLICT (trip_id, id) DO UPDATE SET date = excluded.date, time = excluded.time, caption = excluded.caption,
  visit_id = excluded.visit_id, include_in_guides = excluded.include_in_guides, by_person = excluded.by_person;`);
}

for (const p of photos) {
  sql.push(`INSERT INTO photos (id, trip_id, file_name, taken_local, tz_offset, taken_utc, camera, width, height, visit_id, moment_id, alt, caption, by_person, hidden, complete)
VALUES (${[p.id, tripId, p.file, p.taken, p.offset, p.utc, p.camera, p.w, p.h, p.visit, p.moment, p.alt, p.caption, p.by, p.hidden].map(q).join(', ')}, ${mode === 'dry' ? 0 : 1})
ON CONFLICT (id) DO UPDATE SET file_name = excluded.file_name, taken_local = excluded.taken_local, tz_offset = excluded.tz_offset,
  taken_utc = excluded.taken_utc, camera = excluded.camera, width = COALESCE(excluded.width, photos.width),
  height = COALESCE(excluded.height, photos.height), visit_id = excluded.visit_id, moment_id = excluded.moment_id,
  alt = excluded.alt, caption = excluded.caption, by_person = excluded.by_person, hidden = excluded.hidden,
  complete = MAX(photos.complete, excluded.complete);`);
}

const sqlFile = path.join(work, 'load.sql');
await writeFile(sqlFile, sql.join('\n') + '\n');
if (mode === 'dry') {
  const out = path.join(folder, 'load.sql');
  await writeFile(out, sql.join('\n') + '\n');
  console.log(`Dry run: ${photos.length} photos checked, SQL written to ${out}`);
} else {
  wrangler(['d1', 'execute', DB, `--${mode}`, '--file', sqlFile, '--yes']);
  console.log(`Loaded ${tripId}: ${photos.length} photos, ${t.items.length} items.`);
}
await rm(work, { recursive: true, force: true });

// ---------------------------------------------------------------- helpers

function check(t) {
  const errs = [];
  if (t.format !== 'trip.json' || t.version !== 1) errs.push('format must be "trip.json", version 1');
  if (!/^[a-z0-9-]+$/.test(t.trip?.id ?? '')) errs.push('trip.id must be lower-case letters, digits and dashes');
  const dates = new Set((t.days ?? []).map((d) => d.date));
  const places = new Set();
  for (const p of t.places ?? []) {
    if (places.has(p.key)) errs.push(`place key ${p.key} used twice`);
    places.add(p.key);
    if (!['eat', 'stay', 'do', 'daytrip', 'travel'].includes(p.kind)) errs.push(`place ${p.key}: kind ${p.kind}`);
    if (p.stars != null && !(p.stars >= 1 && p.stars <= 5)) errs.push(`place ${p.key}: stars must be 1-5`);
  }
  const ids = new Set();
  for (const i of t.items ?? []) {
    if (ids.has(i.id)) errs.push(`item id ${i.id} used twice`);
    ids.add(i.id);
    if (!dates.has(i.date)) errs.push(`item ${i.id}: date ${i.date} is not one of the days`);
    if (i.place && !places.has(i.place)) errs.push(`item ${i.id}: no place ${i.place}`);
    if (i.time && !/^\d{2}:\d{2}$/.test(i.time)) errs.push(`item ${i.id}: time must be HH:MM`);
  }
  for (const i of t.items ?? []) if (i.parent && !ids.has(i.parent)) errs.push(`item ${i.id}: no parent ${i.parent}`);
  for (const p of t.photos ?? []) if (p.item && !ids.has(p.item)) errs.push(`photo ${p.file}: no item ${p.item}`);
  for (const d of t.days ?? []) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: d.tz }); } catch { errs.push(`day ${d.date}: unknown time zone ${d.tz}`); }
  }
  // Every place, and every day but days at sea, names its country (the homepage groups trips by it).
  const noCountry = [
    ...(t.days ?? []).filter((d) => d.city && !/^at sea$/i.test(d.city) && !d.country).map((d) => `day ${d.date} (${d.city})`),
    ...(t.places ?? []).filter((p) => !p.country).map((p) => `place ${p.key}`),
  ];
  if (noCountry.length) errs.push(`add a "country" to:\n    ${noCountry.join('\n    ')}`);
  // Countries are spelled one way, from docs/countries.js. Places on a ship may say "At sea".
  const badCountry = [];
  const checkCountry = (c, what, sea) => {
    if (!c || COUNTRIES.includes(c) || (sea && c === AT_SEA)) return;
    const fix = COUNTRY_ALIASES[c] || COUNTRIES.find((x) => x.toLowerCase() === c.toLowerCase());
    badCountry.push(`${what}: "${c}"${fix ? ` should be "${fix}"` : ' is not in docs/countries.js (add it under its region)'}`);
  };
  for (const d of t.days ?? []) checkCountry(d.country, `day ${d.date}`, false);
  for (const p of t.places ?? []) checkCountry(p.country, `place ${p.key}`, true);
  if (badCountry.length) errs.push(`country names must match docs/countries.js:\n    ${badCountry.join('\n    ')}`);
  if (errs.length) { console.error('trip.json has problems:\n  ' + errs.join('\n  ')); process.exit(1); }
}

function q(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? '1' : '0';
  return `'${String(v).replace(/'/g, "''")}'`;
}

// "+00:00" for a wall-clock time in an IANA zone.
function tzOffset(tz, local) {
  const guess = new Date(local.slice(0, 19) + 'Z');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(guess).map((x) => [x.type, x.value]));
  const asZone = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const mins = Math.round((asZone - guess.getTime()) / 60000);
  const sign = mins < 0 ? '-' : '+';
  const a = Math.abs(mins);
  return `${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

function toUtc(local, offset) {
  const d = new Date(local.slice(0, 19) + offset);
  return isNaN(d) ? null : d.toISOString().replace('.000', '');
}

function heicToJpeg(src, work) {
  const out = path.join(work, path.basename(src).replace(/\.\w+$/, '.jpg'));
  execFileSync('heif-convert', ['-q', '95', src, out], { stdio: 'ignore' });
  return out;
}

function wrangler(argv, opts = {}) {
  return execFileSync('npx', ['wrangler', ...argv], { cwd: workerDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts });
}

function r2Put(key, file) {
  wrangler(['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', file, '--content-type', 'image/jpeg', `--${mode}`]);
}

function d1Query(sqlText) {
  const out = wrangler(['d1', 'execute', DB, `--${mode}`, '--json', '--command', sqlText]);
  const parsed = JSON.parse(out.slice(out.indexOf('[')));
  return parsed[0]?.results ?? [];
}
