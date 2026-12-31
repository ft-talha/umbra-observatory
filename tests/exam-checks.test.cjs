const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const sky = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'sky.json'), 'utf8'));
const nights = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'nights.json'), 'utf8'));
const meridian = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'meridian.json'), 'utf8'));

function contactMs(x, y, c, R, v) {
  const d = Math.abs(y - c);
  if (d >= R) return { hit: false };
  const L = Math.sqrt(R * R - d * d);
  const roundHalfUp = (n) => Math.floor(n + 0.5 + 1e-9);
  return {
    hit: true,
    first: roundHalfUp((1000 * (x - L)) / v),
    last: roundHalfUp((1000 * (x + L)) / v),
    durationKm: 2 * L,
  };
}

function normalizePriors(items) {
  const sum = items.reduce((a, b) => a + b.weight, 0);
  return items.map((i) => ({ id: i.id, p: i.weight / sum }));
}

function brierScore(preds, labels) {
  return preds.reduce((s, q, i) => s + (q - labels[i]) ** 2, 0) / preds.length;
}

function validCampaignName(name) {
  return /^[a-z0-9-]{1,40}$/.test(name);
}

test('catalogue has 6 to 18 stations', () => {
  assert.ok(sky.stations.length >= 6 && sky.stations.length <= 18);
});

test('catalogue has 3 to 10 candidate disks', () => {
  const cands = sky.candidates || sky.disks || sky.shadows || sky.models || Object.values(sky).find(v => Array.isArray(v) && v.length > 0 && v[0].radius !== undefined);
  assert.ok(cands.length >= 3 && cands.length <= 10);
});

test('station identifiers are unique', () => {
  const ids = sky.stations.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('candidate identifiers are unique', () => {
  const cands = sky.candidates || sky.disks || sky.shadows || sky.models || Object.values(sky).find(v => Array.isArray(v) && v.length > 0 && v[0].radius !== undefined);
  const ids = cands.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('all station costs are positive finite numbers', () => {
  for (const s of sky.stations) {
    assert.ok(Number.isFinite(s.cost) && s.cost > 0);
  }
});

test('all candidate weights and radii are positive finite', () => {
  const cands = sky.candidates || sky.disks || sky.shadows || sky.models || Object.values(sky).find(v => Array.isArray(v) && v.length > 0 && v[0].radius !== undefined);
  for (const c of cands) {
    assert.ok(Number.isFinite(c.radius) && c.radius > 0);
    assert.ok(Number.isFinite(c.weight) && c.weight > 0);
  }
});

test('priors normalize to 1 within 1e-6', () => {
  const cands = sky.candidates || sky.disks || sky.shadows || sky.models || Object.values(sky).find(v => Array.isArray(v) && v.length > 0 && v[0].radius !== undefined);
  const total = normalizePriors(cands).reduce((a, b) => a + b.p, 0);
  assert.ok(Math.abs(total - 1) < 1e-6);
});

test('reference central chord gives 1000 ms duration', () => {
  const res = contactMs(0, 0, 0, 4, 8);
  assert.equal(res.hit, true);
  assert.equal(res.first, -500);
  assert.equal(res.last, 500);
  assert.equal(res.last - res.first, 1000);
});

test('tangent contact d == R is classified as MISS', () => {
  const res = contactMs(0, 4, 0, 4, 8);
  assert.equal(res.hit, false);
});

test('half-integer rounding resolves toward +infinity', () => {
  const res = contactMs(0.004, 0, 0, 4, 8);
  assert.equal(res.first, -499);
  assert.equal(res.last, 501);
});

test('nights dataset has 120 nights x 12 stations = 1440 rows', () => {
  assert.equal(nights.length, 1440);
});

test('nights split 1-75 / 76-90 / 91-120 is disjoint and complete', () => {
  const train = nights.filter((r) => r.night >= 1 && r.night <= 75);
  const dev = nights.filter((r) => r.night >= 76 && r.night <= 90);
  const final = nights.filter((r) => r.night >= 91 && r.night <= 120);
  assert.equal(train.length, 900);
  assert.equal(dev.length, 180);
  assert.equal(final.length, 360);
  assert.equal(train.length + dev.length + final.length, nights.length);
});

test('weather features are finite and labels are binary', () => {
  for (const r of nights) {
    assert.ok(r.usable === 0 || r.usable === 1);
    assert.ok(Number.isFinite(r.cloud));
    assert.ok(Number.isFinite(r.humidity));
    assert.ok(Number.isFinite(r.wind));
  }
});

test('brier score is 0 for perfect predictions', () => {
  assert.equal(brierScore([1, 0, 1, 0], [1, 0, 1, 0]), 0);
});

test('brier score for constant 0.5 forecast is 0.25', () => {
  assert.equal(brierScore([0.5, 0.5, 0.5, 0.5], [1, 0, 1, 0]), 0.25);
});

test('campaign name validator enforces lowercase/digits/hyphens 1..40', () => {
  assert.equal(validCampaignName('meridian-2026'), true);
  assert.equal(validCampaignName('Invalid_Name'), false);
  assert.equal(validCampaignName(''), false);
  assert.equal(validCampaignName('a'.repeat(41)), false);
});

test('posterior likelihood normalization handles extreme values stably', () => {
  const logW = [-500, -500, -502];
  const m = Math.max(...logW);
  const exps = logW.map((x) => Math.exp(x - m));
  const sum = exps.reduce((a, b) => a + b, 0);
  const probs = exps.map((e) => e / sum);
  assert.ok(probs.every((p) => Number.isFinite(p) && p >= 0 && p <= 1));
  assert.ok(Math.abs(probs.reduce((a, b) => a + b, 0) - 1) < 1e-6);
});

test('meridian fixture JSON parses cleanly', () => {
  assert.ok(meridian && typeof meridian === 'object');
});

