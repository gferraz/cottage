const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

test("visibility defaults preserve JSON visible flags without changing definitions", () => {
  const plan = {
    currentConfig: {
      terrain: { points: [] },
      floors: [
        { id: "ground", visible: true },
        { id: "upper", visible: false },
      ],
    },
    allRoofs: [{ id: "roof-hidden", visible: false }, { id: "roof" }],
    allStairs: [
      { id: "stair-hidden", stair: { visible: false } },
      { id: "stair" , stair: {} },
    ],
    allPaths: [{ id: "path-hidden", visible: false }, { id: "path" }],
    allSlabs: [{ key: "slab-hidden", visible: false }, { key: "slab" }],
    independentWalls: new Map([
      ["wall-hidden", { id: "wall-hidden", terrainOwned: true, visible: false }],
      ["wall", { id: "wall", terrainOwned: true }],
    ]),
  };
  const original = structuredClone({
    config: plan.currentConfig,
    roofs: plan.allRoofs,
    stairs: plan.allStairs,
    paths: plan.allPaths,
    slabs: plan.allSlabs,
  });

  FloorPlanVisibilityState.reset(plan);

  assert.deepEqual([...plan.selectedFloorIds], ["ground"]);
  assert.equal(plan.showAllFloors, false);
  assert.equal(plan.showTerrain, true);
  assert.deepEqual([...plan.hiddenRoofs], ["roof-hidden"]);
  assert.deepEqual([...plan.hiddenStairs], ["stair-hidden"]);
  assert.deepEqual([...plan.hiddenPaths], ["path-hidden"]);
  assert.deepEqual([...plan.hiddenTerrainWallIds], ["wall-hidden"]);
  assert.deepEqual([...plan.hiddenSlabs], ["slab-hidden"]);
  assert.deepEqual(
    {
      config: plan.currentConfig,
      roofs: plan.allRoofs,
      stairs: plan.allStairs,
      paths: plan.allPaths,
      slabs: plan.allSlabs,
    },
    original,
  );
});

test("visibility predicates are independent of DOM and respect selected floor state", () => {
  const plan = {
    currentConfig: { floors: [{ id: "ground" }, { id: "upper" }] },
    selectedFloorIds: new Set(["ground"]),
    currentFloorId: "ground",
    showAllFloors: false,
    hiddenStairs: new Set(["stair-hidden"]),
    hiddenItemFloorIds: new Set(["upper"]),
    hiddenPaths: new Set(["path-hidden"]),
    hiddenTerrainWallIds: new Set(["wall-hidden"]),
    invalidRoomIds: new Set(),
    allStairs: [
      { id: "stair", floorId: "ground" },
      { id: "stair-hidden", floorId: "ground" },
    ],
  };

  assert.deepEqual(
    FloorPlanVisibilityState.visibleFloors(plan).map(({ id }) => id),
    ["ground"],
  );
  assert.deepEqual(
    FloorPlanVisibilityState.visibleStairs(plan).map(({ id }) => id),
    ["stair"],
  );
  assert.equal(FloorPlanVisibilityState.itemFloorVisible(plan, "ground"), true);
  assert.equal(FloorPlanVisibilityState.itemFloorVisible(plan, "upper"), false);
  assert.equal(FloorPlanVisibilityState.pathVisible(plan, { id: "path" }), true);
  assert.equal(
    FloorPlanVisibilityState.pathVisible(plan, { id: "path-hidden" }),
    false,
  );
  assert.equal(
    FloorPlanVisibilityState.terrainWallVisible(plan, {
      id: "wall-hidden",
      terrainOwned: true,
    }),
    false,
  );
});
