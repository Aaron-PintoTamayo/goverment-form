import express from 'express';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { submitAbandonedVehicleReport } from './playwright/abandonedVehicle.js';
import { submitAnimalBiteReport } from './playwright/animalBite.js';
import {
  ALLOWED_TAGS,
  createRating,
  nearbyRatings,
  validateRatingInput,
} from './store/ratings.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4000);

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use('/public', express.static(join(__dirname, 'public')));

app.get('/health', (_req, res) => res.json({ ok: true }));

// Front-end validation duplicated server-side. Never trust the client.
function validateAbandonedVehicle(body) {
  const errors = {};
  const required = ['plate', 'plateState', 'vehicle', 'location', 'daysObserved'];
  for (const k of required) {
    if (body[k] === undefined || body[k] === null || String(body[k]).trim() === '') {
      errors[k] = 'Required';
    }
  }
  if (body.plate && !/^[A-Z0-9- ]{2,10}$/i.test(body.plate)) {
    errors.plate = 'Plate format looks wrong';
  }
  const days = Number(body.daysObserved);
  if (!Number.isFinite(days) || days < 1 || days > 365) {
    errors.daysObserved = 'Must be between 1 and 365';
  }
  return errors;
}

function validateAnimalBite(body) {
  const errors = {};
  const required = [
    'victimName',
    'victimPhone',
    'biteDate',
    'location',
    'animalType',
    'ownerKnown',
    'biteDescription',
    'medicalSought',
  ];
  for (const k of required) {
    if (body[k] === undefined || body[k] === null || String(body[k]).trim() === '') {
      errors[k] = 'Required';
    }
  }
  if (body.victimPhone && !/^\+?[0-9\-\s().]{7,20}$/.test(body.victimPhone)) {
    errors.victimPhone = 'Phone number looks wrong';
  }
  if (body.biteDate && !/^\d{4}-\d{2}-\d{2}$/.test(body.biteDate)) {
    errors.biteDate = 'Use YYYY-MM-DD';
  }
  const animalTypes = new Set(['DOG', 'CAT', 'WILDLIFE', 'OTHER']);
  if (body.animalType && !animalTypes.has(body.animalType)) {
    errors.animalType = 'Pick a valid option';
  }
  const ownerKnown = new Set(['YES', 'NO', 'UNKNOWN']);
  if (body.ownerKnown && !ownerKnown.has(body.ownerKnown)) {
    errors.ownerKnown = 'Pick a valid option';
  }
  const medical = new Set(['YES', 'NO', 'PLAN_TO']);
  if (body.medicalSought && !medical.has(body.medicalSought)) {
    errors.medicalSought = 'Pick a valid option';
  }
  return errors;
}

app.post('/submit/abandoned-vehicle', async (req, res) => {
  const errors = validateAbandonedVehicle(req.body ?? {});
  if (Object.keys(errors).length) {
    return res.status(400).json({ kind: 'validation-error', errors });
  }

  // Form URL = our own stub today. Replace with the real gov URL in production.
  const formUrl = `http://localhost:${PORT}/public/stub-form.html`;

  try {
    const { caseId, elapsedMs } = await submitAbandonedVehicleReport({
      formUrl,
      fields: req.body,
    });
    return res.json({ kind: 'success', caseId, elapsedMs });
  } catch (err) {
    console.error('[submit/abandoned-vehicle] failed:', err);
    return res.status(502).json({
      kind: 'automation-error',
      message:
        'We could not submit the report on your behalf. Please use the website or phone number listed.',
      // Don't leak internal error details to the client.
    });
  }
});

app.post('/submit/animal-bite', async (req, res) => {
  const errors = validateAnimalBite(req.body ?? {});
  if (Object.keys(errors).length) {
    return res.status(400).json({ kind: 'validation-error', errors });
  }

  const formUrl = `http://localhost:${PORT}/public/animal-bite.html`;

  try {
    const { caseId, elapsedMs } = await submitAnimalBiteReport({
      formUrl,
      fields: req.body,
    });
    return res.json({ kind: 'success', caseId, elapsedMs });
  } catch (err) {
    console.error('[submit/animal-bite] failed:', err);
    return res.status(502).json({
      kind: 'automation-error',
      message:
        'We could not submit the report on your behalf. Please use the website or phone number listed.',
    });
  }
});

// --- Ratings (in-memory for now) -------------------------------------------

// Naive per-IP rate limit so a single device can't flood the demo store.
// In-memory; resets on worker restart. Real production: Redis or a sliding-log.
const RATE_LIMIT_MS = 30_000;
const lastPostByIp = new Map();

app.get('/ratings/tags', (_req, res) => {
  res.json({ tags: ALLOWED_TAGS });
});

app.get('/ratings/nearby', (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  const radiusM = Math.min(Number(req.query.radiusM ?? 500), 5000);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ kind: 'validation-error', errors: { lat: 'Required', lon: 'Required' } });
  }
  res.json({ ratings: nearbyRatings({ lat, lon, radiusM }) });
});

app.post('/ratings', (req, res) => {
  const errors = validateRatingInput(req.body ?? {});
  if (Object.keys(errors).length) {
    return res.status(400).json({ kind: 'validation-error', errors });
  }
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const last = lastPostByIp.get(ip) ?? 0;
  if (now - last < RATE_LIMIT_MS) {
    const waitS = Math.ceil((RATE_LIMIT_MS - (now - last)) / 1000);
    return res
      .status(429)
      .json({ kind: 'rate-limit', message: `Please wait ${waitS}s before posting again.` });
  }
  lastPostByIp.set(ip, now);

  const rating = createRating({
    lat: Number(req.body.lat),
    lon: Number(req.body.lon),
    stars: Number(req.body.stars),
    tags: req.body.tags ?? [],
    comment: req.body.comment ?? '',
  });
  res.status(201).json({ kind: 'success', rating });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[worker] listening on http://0.0.0.0:${PORT}`);
  console.log(`[worker] stub form at  http://localhost:${PORT}/public/stub-form.html`);
});
