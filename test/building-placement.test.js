require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const prepare = (config) => {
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
  return plan;
};
test("cottage placement remains tied to the full house footprint across split floors and exterior stair changes", () => {
  const config = FloorPlanParser.parse(
    fs.readFileSync(
      path.resolve(
        __dirname,
        "../test/fixtures/cottage-ferraz-cesar-2-level-floors.json5",
      ),
      "utf8",
    ),
  );
  const plan = prepare(config);
  const bounds = FloorPlanMetrics.buildingReferenceBounds(plan);
  assert.equal(bounds.x0, plan.model.coordinateFrame === "cartesian" ? -14 : 0);
  assert.equal(bounds.y0, 0);
  assert.equal(bounds.x1, plan.model.coordinateFrame === "cartesian" ? 0 : 14);
  assert.ok(Math.abs(bounds.y1 - 18.2) < 1e-8);
  const changed = structuredClone(config);
  changed.floors.reverse();
  const stair = changed.floors
    .flatMap((floor) => floor.stairs ?? [])
    .find((stair) => stair.id === "front-stairs");
  stair.from = [-30, -10, -0.6];
  stair.to = [-20, 0, 0];
  assert.deepEqual(
    FloorPlanMetrics.buildingReferenceBounds(prepare(changed)),
    bounds,
  );
  assert.deepEqual(config.building.position, { x: 4, y: 3 });
});
test("unknown explicit placement references fail clearly", () => {
  assert.throws(
    () =>
      FloorPlanMetrics.buildingReferenceBounds({
        model: { config: { building: { reference: "missing" } } },
        references: new Map(),
      }),
    /Unknown building placement reference: missing/,
  );
});

test("front-left and deprecated top-left building anchors preserve placement", (t) => {
  const originalGetComputedStyle = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({
    getPropertyValue: () => "0",
  });
  t.after(() => {
    globalThis.getComputedStyle = originalGetComputedStyle;
  });

  const placement = (anchor) => {
    const values = new Map();
    const plan = {
      root: {
        style: {
          removeProperty() {},
          setProperty(key, value) {
            values.set(key, value);
          },
        },
      },
      terrainReference: null,
      buildingReferenceBounds: () => ({ x0: 2, y0: 3 }),
    };
    FloorPlanTerrain.applyBuildingPlacement(plan, {
      anchor,
      position: { x: 4, y: 5 },
    });
    return [...values];
  };

  assert.deepEqual(
    placement("bounds.front-left"),
    placement("bounds.top-left"),
  );
});
