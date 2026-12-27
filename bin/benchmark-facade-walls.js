#!/usr/bin/env node
const { performance } = require("node:perf_hooks");
require("../test/helpers/load-modules");

const samples = Number(process.argv[2] ?? 7);
const rounds = Number(process.argv[3] ?? 100);
if (!Number.isInteger(samples) || samples < 1 || !Number.isInteger(rounds) || rounds < 1) {
  throw new Error("Uso: node bin/benchmark-facade-walls.js [amostras] [renderizações por amostra]");
}

const walls = Array.from({ length: 30 }, (_, wallIndex) => ({
  id: `wall-${wallIndex}`,
  path: { points: [[wallIndex, 0], [wallIndex + 3, 0]] },
  solids: Array.from({ length: 8 }, (_, solidIndex) => {
    const x = wallIndex + solidIndex * 0.3;
    return FloorPlanWallGeometry.boxFaces(x, 0, 0, x + 0.26, 0.12, 2.7);
  }),
}));
const projections = [
  { name: "frente", side: false, edge: "min" },
  { name: "fundos", side: false, edge: "max" },
  { name: "esquerda", side: true, edge: "min" },
  { name: "direita", side: true, edge: "max" },
];
const options = { terrainReference: null, terrainOffset: { x: 0, y: 0 } };
const original = FloorPlanFacadeGeometry.boundedWallSilhouettes;
const cacheAvailable = typeof FloorPlanFacadeGeometry.wallSilhouetteCache === "function";

function createCache() {
  if (cacheAvailable) return FloorPlanFacadeGeometry.wallSilhouetteCache();
  const cache = new WeakMap();
  return (wall, segmentIndex, side, cacheOptions) => {
    let byKey = cache.get(wall);
    if (!byKey) cache.set(wall, (byKey = new Map()));
    const key = `${segmentIndex}:${side}:${cacheOptions.terrainOffset?.x ?? 0}:${cacheOptions.terrainOffset?.y ?? 0}`;
    if (!byKey.has(key)) byKey.set(key, original.call(FloorPlanFacadeGeometry, wall, segmentIndex, side, cacheOptions));
    return byKey.get(key);
  };
}

function measure(useCache) {
  let calls = 0;
  FloorPlanFacadeGeometry.boundedWallSilhouettes = (...args) => {
    calls++;
    return original.apply(FloorPlanFacadeGeometry, args);
  };
  const start = performance.now();
  const perProjection = Object.fromEntries(projections.map(({ name }) => [name, { elapsedMs: 0, calls: 0 }]));
  for (let round = 0; round < rounds; round++) {
    const cached = useCache ? createCache() : null;
    for (const facade of projections) {
      const callStart = performance.now();
      const callsBefore = calls;
      for (const wall of walls) {
        for (let segment = 0; segment < wall.path.points.length - 1; segment++) {
          if (cached) cached(wall, segment, facade.side, options);
          else FloorPlanFacadeGeometry.boundedWallSilhouettes(wall, segment, facade.side, options);
        }
      }
      perProjection[facade.name].elapsedMs += performance.now() - callStart;
      perProjection[facade.name].calls += calls - callsBefore;
    }
  }
  const elapsedMs = performance.now() - start;
  FloorPlanFacadeGeometry.boundedWallSilhouettes = original;
  return { elapsedMs, calls, perProjection };
}

measure(false);
measure(true);
const results = Array.from({ length: samples }, () => ({
  uncached: measure(false),
  cached: measure(true),
}));
const median = (key, projectionName) => {
  const values = results
    .map((result) => result[key].perProjection[projectionName].elapsedMs)
    .sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
};
const summary = Object.fromEntries(projections.map(({ name }) => [name, {
  medianMs: {
    uncached: median("uncached", name),
    cached: median("cached", name),
  },
  callsPerRender: {
    uncached: results[0].uncached.perProjection[name].calls / rounds,
    cached: results[0].cached.perProjection[name].calls / rounds,
  },
  speedup: median("uncached", name) / median("cached", name),
}]));
console.log(JSON.stringify({
  workload: { samples, rendersPerSample: rounds, walls: walls.length, projections: projections.length, solidsPerWall: walls[0].solids.length },
  summary,
  totalMedianMs: {
    uncached: results.map((result) => result.uncached.elapsedMs).sort((a, b) => a - b)[Math.floor(samples / 2)],
  cached: results.map((result) => result.cached.elapsedMs).sort((a, b) => a - b)[Math.floor(samples / 2)],
  },
  actualSourceMode: cacheAvailable ? "cached" : "uncached",
}, null, 2));
