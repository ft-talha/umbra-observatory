import { readFileSync } from "node:fs";
import { BadRequestException } from "@nestjs/common";

export type Station = {
  id: string;
  x: number;
  y: number;
  zone: string;
  cost: number;
  clock: number;
  cloud: number;
  humidity: number;
  wind: number;
};

export type Body = {
  id: string;
  centre: number;
  radius: number;
  weight: number;
};

export type Sky = {
  speed: number;
  budget: number;
  limit: number;
  stations: Station[];
  hypotheses: Body[];
};

export type Report = {
  station: string;
  kind: "HIT" | "MISS" | "CLOUD";
  start?: number;
  end?: number;
  revision: number;
};

export const read = (name: string) =>
  JSON.parse(readFileSync("data/" + name + ".json", "utf8"));

export function validateSky(world: Sky): Sky {
  const fail = (message: string): never => {
    throw new BadRequestException(message);
  };
  if (!Number.isFinite(world.speed) || world.speed <= 0) fail("Invalid speed");
  if (!Number.isFinite(world.budget) || world.budget <= 0)
    fail("Invalid budget");
  if (!Number.isInteger(world.limit) || world.limit < 1 || world.limit > 6)
    fail("Invalid deployment limit");
  if (world.stations.length < 6 || world.stations.length > 18)
    fail("Station count must be 6 to 18");
  if (world.hypotheses.length < 3 || world.hypotheses.length > 10)
    fail("Candidate count must be 3 to 10");
  const stationIds = new Set<string>();
  for (const s of world.stations) {
    if (!s.id || stationIds.has(s.id))
      fail("Duplicate or missing station identifier");
    stationIds.add(s.id);
    if (
      ![s.x, s.y, s.cost, s.clock, s.cloud, s.humidity, s.wind].every(
        Number.isFinite,
      )
    )
      fail("Non-finite station measurement: " + s.id);
    if (
      s.cost <= 0 ||
      !s.zone ||
      s.cloud < 0 ||
      s.cloud > 100 ||
      s.humidity < 0 ||
      s.humidity > 100 ||
      s.wind < 0
    )
      fail("Invalid station values: " + s.id);
  }
  const bodyIds = new Set<string>();
  for (const h of world.hypotheses) {
    if (!h.id || bodyIds.has(h.id))
      fail("Duplicate or missing candidate identifier");
    bodyIds.add(h.id);
    if (
      ![h.centre, h.radius, h.weight].every(Number.isFinite) ||
      h.radius <= 0 ||
      h.weight <= 0
    )
      fail("Invalid candidate values: " + h.id);
  }
  if (!world.stations.some((s) => s.cost <= world.budget))
    fail("No station is affordable");
  return world;
}

export const sky: Sky = validateSky(read("sky"));
export const model = read("model");

export function probability(s: Station) {
  const x = [1, s.cloud / 100, s.humidity / 100, s.wind / 20];
  const z = x.reduce((a, b, i) => a + b * model.w[i], 0);
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

export function chord(s: Station, h: Body, v: number) {
  const distance = Math.abs(s.y - h.centre);
  if (distance >= h.radius) return null;
  const half = Math.sqrt(h.radius ** 2 - distance ** 2);
  return {
    start: Math.round((1000 * (s.x - half)) / v),
    end: Math.round((1000 * (s.x + half)) / v),
  };
}

export function evaluate(world: Sky, ids: string[]) {
  const selected = [...ids].sort();
  const sites = world.stations.filter((s) => selected.includes(s.id));
  const cost = sites.reduce((n, s) => n + s.cost, 0);
  if (
    !sites.length ||
    sites.length !== ids.length ||
    new Set(ids).size !== ids.length ||
    cost > world.budget ||
    sites.length > world.limit
  ) {
    throw new BadRequestException(
      "Invalid deployment: check station IDs, duplicates, budget and limit",
    );
  }
  const total = world.hypotheses.reduce((n, h) => n + h.weight, 0);
  let score = 0;
  const pairs = [];
  const candidates = [...world.hypotheses].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i];
      const b = candidates[j];
      const distinguishing = sites.filter(
        (s) =>
          Boolean(chord(s, a, world.speed)) !==
          Boolean(chord(s, b, world.speed)),
      );
      const zones = new Map<string, number>();
      for (const s of distinguishing)
        zones.set(s.zone, Math.max(zones.get(s.zone) ?? 0, probability(s)));
      const zoneDetails = [...zones.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([zone, forecast]) => ({ zone, forecast }));
      const p = 1 - zoneDetails.reduce((m, z) => m * (1 - z.forecast), 1);
      const gain = (p * a.weight * b.weight) / (total * total);
      pairs.push({
        left: a.id,
        right: b.id,
        sites: distinguishing.map((s) => s.id),
        zones: zoneDetails,
        probability: p,
        gain,
      });
      score += gain;
    }
  }
  return { sites: selected, cost, score, pairs };
}

function lexEarlier(a: string[], b: string[]) {
  const left = [...a].sort();
  const right = [...b].sort();
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] < right[i]) return true;
    if (left[i] > right[i]) return false;
  }
  return left.length < right.length;
}

export function search(world: Sky, excluded: string[] = []) {
  const pool = world.stations
    .filter((s) => !excluded.includes(s.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let best: ReturnType<typeof evaluate> | undefined;
  let examined = 0;
  function visit(from: number, ids: string[], cost: number) {
    if (ids.length) {
      const result = evaluate(world, ids);
      examined++;
      const betterScore = !best || result.score > best.score + 1e-9;
      const tiedScore = best && Math.abs(result.score - best.score) <= 1e-9;
      const betterTie =
        Boolean(tiedScore) &&
        (result.cost < best!.cost ||
          (result.cost === best!.cost &&
            result.sites.length < best!.sites.length) ||
          (result.cost === best!.cost &&
            result.sites.length === best!.sites.length &&
            lexEarlier(result.sites, best!.sites)));
      if (betterScore || betterTie) best = result;
    }
    if (ids.length === world.limit) return;
    for (let i = from; i < pool.length; i++) {
      const s = pool[i];
      if (s.cost + cost <= world.budget)
        visit(i + 1, [...ids, s.id], cost + s.cost);
    }
  }
  visit(0, [], 0);
  if (!best)
    throw new BadRequestException(
      "No feasible deployment remains after exclusions",
    );
  return { ...best, examined };
}

export function infer(world: Sky, reports: Report[]) {
  const rows = world.hypotheses.map((h) => {
    let logValue = Math.log(h.weight);
    const factors = reports.map((r) => {
      const station = world.stations.find((s) => s.id === r.station);
      if (!station)
        throw new BadRequestException("Unknown report station: " + r.station);
      const prediction = chord(station, h, world.speed);
      let logLikelihood = 0;
      if (r.kind === "HIT" && prediction) {
        const a = (r.start ?? 0) + station.clock - prediction.start;
        const b = (r.end ?? 0) + station.clock - prediction.end;
        logLikelihood = Math.log(0.98) - (a * a + b * b) / (2 * 200 ** 2);
      } else if (r.kind === "HIT") {
        logLikelihood = Math.log(0.02);
      } else if (r.kind === "MISS") {
        logLikelihood = Math.log(prediction === null ? 0.98 : 0.02);
      }
      logValue += logLikelihood;
      return { station: r.station, likelihood: Math.exp(logLikelihood) };
    });
    return { ...h, logValue, factors };
  });
  const maximum = Math.max(...rows.map((h) => h.logValue));
  const scaled = rows.map((h) => ({
    ...h,
    value: Math.exp(h.logValue - maximum),
  }));
  const sum = scaled.reduce((a, h) => a + h.value, 0);
  return scaled
    .map((h) => ({
      id: h.id,
      centre: h.centre,
      radius: h.radius,
      weight: h.weight,
      value: h.value,
      factors: h.factors,
      p: Number((h.value / sum).toFixed(12)),
    }))
    .sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
