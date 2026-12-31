require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;
const volume = (solids) =>
  solids.reduce(
    (total, solid) =>
      total +
      Math.abs(
        solid.reduce((sum, face) => {
          const a = face[0];
          for (let i = 1; i < face.length - 1; i++) {
            const b = face[i],
              c = face[i + 1];
            sum +=
              a[0] * (b[1] * c[2] - b[2] * c[1]) +
              a[1] * (b[2] * c[0] - b[0] * c[2]) +
              a[2] * (b[0] * c[1] - b[1] * c[0]);
          }
          return sum;
        }, 0),
      ) /
        6,
    0,
  );
const reference = (axis) => ({
  frontStart: { x: 10, y: 20 },
  grading: FloorPlanTerrainGeometry.profile({
    profile: [
      { [axis]: 0, z: -0.45 },
      { [axis]: 2, z: -0.45 },
      { [axis]: 4, z: -0.9 },
    ],
  }),
});

test("terrain-based walls follow plateaus and slopes in both axes after building translation", () => {
  for (const axis of ["x", "y"]) {
    const bounds =
      axis === "x" ? [0, 0, -6, 4, 0.12, 0] : [0, 0, -6, 0.12, 4, 0];
    const site = reference(axis);
    const solids = FloorPlanWallGeometry.terrainSolids(
      FloorPlanWallGeometry.boxFaces(...bounds),
      site,
      { x: 10, y: 20 },
    );
    assert.equal(solids.length, 2);
    assert.ok(
      Math.abs(volume(solids) - (2 * 0.45 + (2 * (0.45 + 0.9)) / 2) * 0.12) <
        1e-8,
    );
    for (const [x, y, z] of solids.flat(2)) {
      assert.ok(z <= 1e-9);
      assert.ok(
        z >= FloorPlanTerrainGeometry.elevationAt(site, x + 10, y + 20) - 1e-9,
      );
    }
  }
});

test("terrain at or above the wall top hides the wall", () => {
  const site = { frontY: 0, rearY: 4, frontZ: 0.1, rearZ: 0.1 };
  assert.deepEqual(
    FloorPlanWallGeometry.terrainSolids(
      FloorPlanWallGeometry.boxFaces(0, 0, -6, 4, 0.12, 0),
      site,
    ),
    [],
  );
});

test("terrain clipping retains clamped ends and legacy cadastral slopes", () => {
  const site = { frontY: 1, rearY: 3, frontZ: -1, rearZ: -3 };
  const solids = FloorPlanWallGeometry.terrainSolids(
    FloorPlanWallGeometry.boxFaces(0, 0, -6, 0.12, 4, 0),
    site,
  );
  assert.equal(solids.length, 3);
  assert.ok(Math.abs(volume(solids) - 0.12 * (1 + 4 + 3)) < 1e-8);
});

test("facade base includes intermediate terrain breaks rather than a straight endpoint ramp", () => {
  const polygons = FloorPlanWallGeometry.wallElevation(
    {
      from: [0, 0],
      to: [0, 4],
      thickness: 0.12,
      baseStart: -6,
      baseEnd: -6,
      top: 0,
      terrainReference: reference("y"),
      terrainOffset: { x: 10, y: 20 },
    },
    [],
    true,
  );
  assert.ok(
    polygons
      .flat()
      .some(([y, z]) => Math.abs(y - 2) < 1e-8 && Math.abs(z + 0.45) < 1e-8),
  );
  assert.ok(
    polygons
      .flat()
      .some(([y, z]) => Math.abs(y - 4) < 1e-8 && Math.abs(z + 0.9) < 1e-8),
  );
});

test("project plinth closes the ground outline at floor level and follows the current terrain", () => {
  const fs = require("node:fs");
  const config = FloorPlanParser.parse(
    fs.readFileSync(
      require("node:path").resolve(
        __dirname,
        "../test/fixtures/archive/cottage-ferraz-cesar.json5",
      ),
      "utf8",
    ),
  );
  const model = FloorPlanModel.fromConfig(config);
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    model,
    currentConfig: model.config,
    errors: [],
    invalidRoomIds: new Set(),
    partReferenceStack: [],
    currentFloorHeight: 0,
    catalog: FloorPlanCatalog,
    walls: new Map(),
    independentWalls: new Map(),
  });
  plan.prepareRoomReferences(model.config);
  assert.deepEqual(
    plan.errors.filter((error) => error.id === "perimeter-plinth"),
    [],
  );
  const wall = plan.independentWalls.get("perimeter-plinth");
  assert.ok(wall);
  assert.equal(wall.terrainOwned, true);
  assert.ok(wall.geometryParts.every((part) => part.terrainOwned));
  assert.equal(wall.base, "terrain");
  assert.equal(wall.topZ, 0);
  assert.equal(wall.thickness, 0.12);
  assert.equal(wall.scopeFloorId, "ground");
  assert.deepEqual(wall.path.points[0], wall.path.points.at(-1));
  assert.equal(wall.geometryParts.length, 10);
  assert.ok(wall.geometryParts.every((part) => part.base === "terrain"));
  const bounds = FloorPlanMetrics.buildingReferenceBounds(plan);
  const offset = {
    x: model.config.building.position.x - bounds.x0,
    y: model.config.building.position.y - bounds.y0,
  };
  const site = {
    frontStart: { x: 0, y: 0 },
    grading: FloorPlanTerrainGeometry.profile(model.config.terrain.grading),
  };
  const [from, to] = wall.path.points;
  assert.equal(
    -FloorPlanTerrainGeometry.elevationAt(
      site,
      from[0] + offset.x,
      from[1] + offset.y,
    ),
    0.45,
  );
  assert.equal(
    -FloorPlanTerrainGeometry.elevationAt(
      site,
      to[0] + offset.x,
      to[1] + offset.y,
    ),
    0.45,
  );
  const rearY =
    Math.max(...wall.path.points.map((point) => point[1])) + offset.y;
  // The garage setback moves the rear outline forward along the existing slope.
  assert.ok(rearY > 12 && rearY < 23.8);
  const rearElevation = -0.45 + ((rearY - 12) / (23.8 - 12)) * (-0.9 + 0.45);
  assert.ok(
    Math.abs(
      FloorPlanTerrainGeometry.elevationAt(site, offset.x, rearY) -
        rearElevation,
    ) < 1e-8,
  );
});

test("hidden terrain walls remain in the plan DOM so visibility can be restored", () => {
  const wall = {
    id: "retaining-wall",
    terrainOwned: true,
    scopeFloorId: "ground",
    path: { points: [[0, 0], [2, 0]] },
    thickness: 0.12,
    z0: -1,
    z1: 1,
    h: 2,
    color: "stone",
  };
  const element = {
    style: {},
    dataset: {},
    toggleAttribute(_name, hidden) { this.hidden = hidden; },
  };
  const plan = {
    selectedFloorIds: new Set(["ground"]),
    currentFloorId: "ground",
    currentConfig: { floors: [{ id: "ground", z0: 0 }] },
    independentWalls: new Map([[wall.id, wall]]),
    hiddenTerrainWallIds: new Set([wall.id]),
    wallElements: [],
    resolve: (value) => value,
    add: () => element,
  };

  FloorPlanWallView.renderIndependentWalls(plan);
  assert.equal(plan.wallElements.length, 1);
  assert.equal(element.hidden, true);

  plan.hiddenTerrainWallIds.clear();
  FloorPlanVisibilityControls.updateTerrainWallVisibility(plan);
  assert.equal(element.hidden, false);
});

test("terrain plinths ending at floor level are rendered in the plan", () => {
  const wall = {
    id: "perimeter-plinth",
    terrainOwned: true,
    scopeFloorId: "ground",
    path: { points: [[0, 0], [2, 0]] },
    thickness: 0.12,
    z0: -1,
    z1: 0,
    h: 1,
    color: "stone",
  };
  const plan = {
    selectedFloorIds: new Set(["ground"]),
    currentFloorId: "ground",
    currentConfig: { floors: [{ id: "ground", z0: 0 }] },
    independentWalls: new Map([[wall.id, wall]]),
    hiddenTerrainWallIds: new Set(),
    wallElements: [],
    resolve: Number,
    add: (definition) => ({
      style: {},
      dataset: {},
      id: definition.id,
    }),
  };

  FloorPlanWallView.renderIndependentWalls(plan);
  assert.equal(plan.wallElements.length, 1);
  assert.equal(plan.wallElements[0].dataset.wallId, wall.id);
});

test("terrain walls follow both lateral profiles", () => {
  const site = {
    frontStart: { x: 0, y: 0 },
    grading: FloorPlanTerrainGeometry.profile({
      profiles: [
        {
          x: 0,
          profile: [
            { y: 0, z: -1 },
            { y: 4, z: -1 },
          ],
        },
        {
          x: 4,
          profile: [
            { y: 0, z: -3 },
            { y: 4, z: -3 },
          ],
        },
      ],
    }),
  };
  const solids = FloorPlanWallGeometry.terrainSolids(
    FloorPlanWallGeometry.boxFaces(0, 0, -5, 4, 0.1, 0),
    site,
  );
  assert.ok(Math.abs(volume(solids) - 0.8) < 1e-8);
  for (const [x, y, z] of solids.flat(2))
    assert.ok(z >= FloorPlanTerrainGeometry.elevationAt(site, x, y) - 1e-8);
});
