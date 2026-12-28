#!/usr/bin/env node
const { performance } = require("node:perf_hooks");
const fs = require("node:fs");
const vm = require("node:vm");
require("../test/helpers/load-modules");

const samples = Number(process.argv[2] ?? 7);
const rounds = Number(process.argv[3] ?? 100);
if (!Number.isInteger(samples) || samples < 1 || !Number.isInteger(rounds) || rounds < 1) {
  throw new Error("Uso: node bin/benchmark-plan-and-perspective.js [amostras] [renderizações por amostra]");
}

const walls = Array.from({ length: 30 }, (_, wallIndex) => ({
  id: `wall-${wallIndex}`,
  axis: "x",
  pos: [wallIndex * 0.4, 0, 0],
  size: [3, 0.12, 2.7],
  from: [wallIndex * 0.4, 0, 0],
  to: [wallIndex * 0.4 + 3, 0, 0],
  thickness: 0.12,
  z0: 0,
  z1: 2.7,
  h: 2.7,
  solids: [FloorPlanWallGeometry.boxFaces(wallIndex * 0.4, 0, 0, wallIndex * 0.4 + 3, 0.12, 2.7)],
}));
const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

function benchmarkPlan() {
  const plan = {
    wallElements: [],
    independentWalls: new Map(walls.map((wall) => [wall.id, {
      ...wall,
      path: { points: [wall.from.slice(0, 2), wall.to.slice(0, 2)] },
      base: "floor",
      terrainOwned: false,
    }])),
    selectedFloorIds: new Set(["ground"]),
    currentFloorId: "ground",
    currentConfig: { floors: [{ id: "ground", z0: 0 }] },
    showAllFloors: true,
    hiddenTerrainWallIds: new Set(),
    resolve: (value) => Number(value),
    add: () => ({ projectionGeometry: {}, style: { transform: "", transformOrigin: "" }, dataset: {} }),
  };
  const run = () => {
    for (let round = 0; round < rounds; round++) {
      FloorPlanWallView.renderIndependentWalls(plan);
    }
  };
  run();
  const times = [];
  for (let sample = 0; sample < samples; sample++) {
    const start = performance.now();
    run();
    times.push(performance.now() - start);
  }
  return median(times);
}

class ShapePath {
  constructor() { this.points = []; }
  moveTo(x, y) { this.points.push({ x, y }); }
  lineTo(x, y) { this.points.push({ x, y }); }
  closePath() {}
  getPoints() { return this.points; }
}
class Shape extends ShapePath { constructor() { super(); this.holes = []; } }
class BufferGeometry {
  setAttribute(_name, attribute) { this.attribute = attribute; }
  computeVertexNormals() {}
}
class Float32BufferAttribute { constructor(array) { this.array = array; } }
class Mesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; this.position = { set() {} }; this.userData = {}; } }
class LineSegments extends Mesh {}
const THREE = { Shape, Path: ShapePath, BufferGeometry, Float32BufferAttribute, Mesh, LineSegments, DoubleSide: 2 };
const scene = { add() {} };
const context = {
  THREE,
  scene,
  plan: { allSlabs: [] },
  openings: [],
  material: {},
  wallLineMaterial: {},
  windowMaterial: {},
  doorMaterial: {},
  colorTools: { createMaterial: () => ({}) },
  finite: (...values) => values.every(Number.isFinite),
  reportInvalid() {},
  terrainProfile: null,
  buildingOffsetX: 0,
  buildingOffsetY: 0,
};
const walls3d = vm.runInThisContext(`${fs.readFileSync("src/views/3d/walls.js", "utf8")}\nFloorPlan3DWalls;`);

function benchmarkLoadPlan() {
  const fixturePath = "test/fixtures/cottage-left-living.json5";
  const source = fs.readFileSync(fixturePath, "utf8");
  const createPlan = () => Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
    resolutionContext: null,
  });
  const time = (callback) => {
    const startedAt = performance.now();
    callback();
    return performance.now() - startedAt;
  };
  const run = (phase) => {
    let duration = 0;
    for (let round = 0; round < rounds; round++) {
      if (phase === "loading") {
        duration += time(() => fs.readFileSync(fixturePath, "utf8"));
      } else if (phase === "parsing") {
        duration += time(() => FloorPlanParser.parse(source));
      } else if (phase === "preparation") {
        const config = FloorPlanParser.parse(source);
        const plan = createPlan();
        duration += time(() => plan.prepareProject(config));
      } else {
        duration += time(() => {
          const loadedSource = fs.readFileSync(fixturePath, "utf8");
          const config = FloorPlanParser.parse(loadedSource);
          const plan = createPlan();
          plan.prepareProject(config);
        });
      }
    }
    return duration;
  };
  const originalLog = console.log;
  const originalInfo = console.info;
  console.log = () => {};
  console.info = () => {};
  try {
    const measure = (phase) => {
      run(phase);
      const times = [];
      for (let sample = 0; sample < samples; sample++) times.push(run(phase));
      return median(times);
    };
    return {
      loading: measure("loading"),
      parsing: measure("parsing"),
      preparation: measure("preparation"),
      loadParsePrepare: measure("combined"),
    };
  } finally {
    console.log = originalLog;
    console.info = originalInfo;
  }
}

function benchmarkPerspective() {
  const run = () => {
    for (let round = 0; round < rounds; round++) {
      for (const wall of walls) walls3d.renderRoomWall({ ...context, wall });
    }
  };
  run();
  const times = [];
  for (let sample = 0; sample < samples; sample++) {
    const start = performance.now();
    run();
    times.push(performance.now() - start);
  }
  return median(times);
}

console.log(JSON.stringify({
  workload: { samples, rendersPerSample: rounds, walls: walls.length, solidsPerWall: 1 },
  medianMs: {
    ...Object.fromEntries(
      Object.entries(benchmarkLoadPlan()).map(([phase, value]) => [
        `plan${phase[0].toUpperCase()}${phase.slice(1)}`,
        value,
      ]),
    ),
    floorPlanIndependentWalls: benchmarkPlan(),
    perspective3DWallMeshes: benchmarkPerspective(),
  },
  planFixture: "test/fixtures/cottage-left-living.json5",
  note: "Mede separadamente leitura, parse e preparação da planta, além do fluxo combinado, paredes independentes da planta baixa e geração de malhas de parede 3D. Exclui DOM real, demais elementos, GPU e apresentação do quadro.",
}, null, 2));
