// In-memory ratings store. Coarse-grains coordinates to a ~50m grid on write
// so two ratings posted near each other land at the same anchor — also makes
// it harder to reverse-locate a reviewer's exact position.
//
// Persistence comes later (Postgres + PostGIS, or SQLite with R*-tree).

const GRID_DEG = 1 / 2000; // ~50m at mid-latitudes

export const ALLOWED_TAGS = [
  'friendly',
  'quiet',
  'clean',
  'busy',
  'unsafe',
  'accessible',
  'scenic',
  'dog-friendly',
];

// Tiny stoplist to reject the most obvious abuse. Real product needs a real
// moderation pipeline (provider service + manual queue + reporting flow).
const STOPLIST = ['slur1', 'slur2'];

function snap(x) {
  return Math.round(x / GRID_DEG) * GRID_DEG;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const ratings = []; // { id, lat, lon, stars, tags, comment, createdAt }
let nextId = 1;

export function createRating({ lat, lon, stars, tags = [], comment = '' }) {
  const snapped = { lat: snap(lat), lon: snap(lon) };
  const cleanedTags = tags.filter((t) => ALLOWED_TAGS.includes(t)).slice(0, 5);
  const cleanedComment = comment.trim().slice(0, 240);
  const rating = {
    id: `r-${nextId++}`,
    lat: snapped.lat,
    lon: snapped.lon,
    stars: Math.max(1, Math.min(5, Math.round(stars))),
    tags: cleanedTags,
    comment: cleanedComment,
    createdAt: new Date().toISOString(),
  };
  ratings.push(rating);
  return rating;
}

export function nearbyRatings({ lat, lon, radiusM = 500, limit = 200 }) {
  const out = [];
  for (let i = ratings.length - 1; i >= 0 && out.length < limit; i--) {
    const r = ratings[i];
    if (haversineMeters(lat, lon, r.lat, r.lon) <= radiusM) out.push(r);
  }
  return out;
}

export function validateRatingInput(body) {
  const errors = {};
  const lat = Number(body?.lat);
  const lon = Number(body?.lon);
  const stars = Number(body?.stars);

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) errors.lat = 'Invalid latitude';
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) errors.lon = 'Invalid longitude';
  if (!Number.isFinite(stars) || stars < 1 || stars > 5) errors.stars = 'Stars must be 1–5';

  if (body?.comment !== undefined) {
    const c = String(body.comment);
    if (c.length > 240) errors.comment = 'Comment must be ≤ 240 chars';
    if (STOPLIST.some((w) => c.toLowerCase().includes(w))) {
      errors.comment = 'Comment contains prohibited language';
    }
  }
  if (body?.tags !== undefined && !Array.isArray(body.tags)) {
    errors.tags = 'Tags must be an array';
  }
  return errors;
}
