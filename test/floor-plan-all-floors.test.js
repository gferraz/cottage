require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
globalThis.window = globalThis;
const appContext = {
  window: {},
  FloorPlanSession: {
    renderView(plan, options) {
      return { plan, options };
    },
  },
  FloorPlanGeometry: globalThis.FloorPlanGeometry,
  FloorPlanVisibilityControls: globalThis.FloorPlanVisibilityControls,
  FloorPlanSolarCameraControls: globalThis.FloorPlanSolarCameraControls,
  FloorPlanViewRendering: globalThis.FloorPlanViewRendering,
  FloorPlanOpenings: globalThis.FloorPlanOpenings,
  FloorPlanItems: { items: (_plan, floor) => floor.items ?? [] },
  FloorPlanWallView: {
    renderIndependentWalls(plan) {
      plan.independentRendered = true;
    },
  },
  FloorPlanWalls: globalThis.FloorPlanWalls,
  FloorPlanMetrics: globalThis.FloorPlanMetrics,
};
appContext.FloorPlanViewRendering = vm.runInNewContext(
  `${fs.readFileSync("src/views/plan-rendering.js", "utf8")}\nFloorPlanViewRendering;`,
  appContext,
);
const FloorPlan = vm.runInNewContext(
  `${fs.readFileSync("src/main.js", "utf8")}\nFloorPlan;`,
  appContext,
);
function fixture(showAllFloors) {
  const config = {
    floors: [
      {
        id: "ground",
        z0: 0,
        rooms: [{ id: "office" }],
        items: [{ id: "bed" }],
        doors: [{ id: "door" }],
      },
      {
        id: "upper",
        z0: 3,
        rooms: [{ id: "bedroom" }],
        items: [{ id: "desk" }],
        windows: [{ id: "window" }],
      },
    ],
  };
  const calls = [];
  const layerPasses = [];
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    showAllFloors,
    currentFloorId: "upper",
    currentFloorHeight: 3,
    errors: [],
    roomDefinitions: new Map(
      config.floors.flatMap((floor) =>
        floor.rooms.map((room) => [room.id, room]),
      ),
    ),
    addRoom(room, options) {
      assert.equal(options.updateLayers, false);
      this.roomElements.push({
        id: room.id,
        floor: this.currentFloorId,
        dataset: {},
      });
    },
    addSpanningStairs() {
      calls.push("spanning");
    },
    addVisibleVerticalOpenings() {
      calls.push("projection");
    },
    updateOverlaps(options) {
      assert.equal(options.updateVisibility, false);
      layerPasses.push([this.currentFloorId, this.itemElements.length]);
      assert.equal(
        new Set(this.roomElements.map((room) => room.floor)).size,
        1,
      );
      this.errors = this.errors.filter(
        (error) => error.category !== "collision",
      );
      this.errors.push({ category: "collision", id: this.currentFloorId });
    },
    syncOverlayLayers() {
      this.finalLayerSyncs = (this.finalLayerSyncs ?? 0) + 1;
      this.finalLayerSyncRoomIds = this.roomElements.map((room) => room.id);
    },
    renderWallsForFloor(floor) {
      calls.push(floor.id);
    },
    addZones() {},
    visibleZones() {
      return [];
    },
    addItem(item) {
      this.itemElements.push({ ...item, dataset: {} });
    },
    roomOpenings() {
      return [];
    },
    isVerticalOpening() {
      return false;
    },
    addOpening(opening) {
      this.openings.push(opening);
    },
    addWindow() {},
  });
  return { plan, config, calls, layerPasses };
}

test("renderView forwards visibility-only updates to the session", () => {
  const plan = Object.create(FloorPlan.prototype);
  const result = plan.renderView({ visibilityOnly: true });
  assert.equal(result.plan, plan);
  assert.equal(result.options.visibilityOnly, true);
});

test("all floors render rooms, furniture and openings while validating each floor separately", () => {
  const { plan, config, calls, layerPasses } = fixture(true);
  plan.renderPlanFloors(config, config.floors[1]);
  assert.equal(
    plan.roomElements.map((room) => room.id).join(","),
    "office,bedroom",
  );
  assert.equal(plan.itemElements.map((item) => item.id).join(","), "bed,desk");
  assert.equal(
    plan.openings.map((opening) => opening.id).join(","),
    "door,window",
  );
  assert.equal(plan.roomElements[0].dataset.floorId, "ground");
  assert.equal(plan.errors.map((error) => error.id).join(","), "ground,upper");
  assert.deepEqual(calls, ["ground", "projection", "upper", "projection"]);
  assert.deepEqual(layerPasses, [
    ["ground", 0],
    ["ground", 1],
    ["upper", 0],
    ["upper", 1],
  ]);
  assert.equal(plan.finalLayerSyncs, 1);
  assert.equal(plan.finalLayerSyncRoomIds.join(","), "office,bedroom");
  assert.equal(plan.currentFloorId, "upper");
  assert.equal(plan.currentFloorHeight, 3);
  assert.equal(plan.independentRendered, true);
});

test("single floor keeps its existing stairs and vertical opening projections", () => {
  const { plan, config, calls } = fixture(false);
  plan.renderPlanFloors(config, config.floors[1]);
  assert.equal(plan.roomElements.map((room) => room.id).join(","), "bedroom");
  assert.equal(plan.itemElements.map((item) => item.id).join(","), "desk");
  assert.deepEqual(calls, ["spanning", "upper", "projection"]);
});

test("first-class stairs render in their scoped floor without becoming rooms", () => {
  const { plan, config } = fixture(true);
  plan.allStairs = [
    { id: "entry", floorId: "ground", stair: { id: "entry" } },
    { id: "upper-flight", floorId: "upper", stair: { id: "upper-flight" } },
    { id: "invalid", floorId: "upper", stair: { id: "invalid" } },
  ];
  plan.invalidRoomIds = new Set(["invalid"]);
  plan.addRoom = function (stair) {
    if (!stair.firstClassStair) {
      this.roomElements.push({
        id: stair.id,
        floor: this.currentFloorId,
        dataset: {},
      });
      return;
    }
    assert.equal(stair.firstClassStair, true);
    this.stairElements.push({ id: stair.id, dataset: {} });
  };
  plan.renderPlanFloors(config, config.floors[1]);
  assert.equal(
    plan.roomElements.map((room) => room.id).join(","),
    "office,bedroom",
  );
  assert.equal(
    plan.stairElements
      .map((stair) => `${stair.id}:${stair.dataset.floorId}`)
      .join(","),
    "entry:ground,upper-flight:upper",
  );
});

test("stairs remain visible without their floors and individual selection never changes floor selection", () => {
  const { plan, config } = fixture(true);
  plan.selectedFloorIds = new Set();
  plan.allStairs = [
    {
      id: "entry",
      floorId: "ground",
      floor: config.floors[0],
      stair: { id: "entry" },
    },
    {
      id: "access",
      floorId: "upper",
      floor: config.floors[1],
      stair: { id: "access" },
    },
  ];
  plan.addRoom = function (stair) {
    if (!stair.firstClassStair) {
      this.roomElements.push({
        id: stair.id,
        floor: this.currentFloorId,
        dataset: {},
      });
      return;
    }
    assert.equal(
      stair.derived,
      !this.selectedFloorIds.has(this.currentFloorId),
    );
    assert.equal(stair.visible, !this.hiddenStairs?.has(stair.id));
    this.stairElements.push({ id: stair.id, dataset: {} });
  };
  plan.currentConfig = config;
  plan.updateOverlaps = () => {};
  plan.renderView = function (options = {}) {
    if (options.selectedFloorIds)
      this.selectedFloorIds = options.selectedFloorIds;
    this.renderPlanFloors(config, config.floors[0]);
  };
  plan.renderView();
  assert.equal(plan.roomElements.length, 0);
  assert.equal(plan.itemElements.length, 0);
  assert.equal(
    plan.stairElements.map((entry) => entry.id).join(","),
    "entry,access",
  );
  const selection = plan.selectedFloorIds;
  plan.renderStairVisibility = () =>
    plan.renderPlanFloors(config, config.floors[0]);
  plan.toggleStairs(["access"], false);
  assert.equal(plan.stairElements.map((entry) => entry.id).join(","), "entry,access");
  assert.equal(plan.selectedFloorIds, selection);
  plan.toggleStairs(["entry"], false);
  assert.equal(plan.stairElements.length, 2);
  plan.toggleStairs(["entry", "access"], true);
  assert.equal(plan.stairElements.length, 2);
  plan.toggleFloor("__all_floors__", false);
  assert.equal(plan.hiddenStairs.size, 2);
  plan.toggleFloor("__all_floors__", true);
  assert.equal(plan.hiddenStairs.size, 0);
});

test("independent selections render exactly the requested floors, including none", () => {
  const { plan, config } = fixture(true);
  config.floors.push({
    id: "roof",
    z0: 6,
    rooms: [{ id: "attic" }],
    items: [],
  });
  plan.roomDefinitions.set("attic", config.floors[2].rooms[0]);
  plan.selectedFloorIds = new Set(["ground", "roof"]);
  plan.renderPlanFloors(config, config.floors[0]);
  assert.equal(
    plan.roomElements.map((room) => room.id).join(","),
    "office,attic",
  );
  assert.equal(plan.itemElements.map((item) => item.id).join(","), "bed");
  plan.selectedFloorIds.clear();
  plan.renderPlanFloors(config, config.floors[0]);
  assert.equal(plan.roomElements.length, 0);
  assert.equal(plan.itemElements.length, 0);
  assert.equal(plan.openings.length, 0);
});

test("combined upper sectors draw a vertical opening once on its source floor", () => {
  const opening = { from: "upper-rear", to: "ground", rectangle: [0, 0, 2, 3] };
  const config = {
    floors: [
      { id: "ground" },
      { id: "upper-front" },
      { id: "upper-rear", openings: [opening] },
    ],
  };
  const rendered = [];
  const plan = {
    showAllFloors: true,
    errors: [],
    isVerticalOpening: () => true,
    addVerticalOpening: (value, floor) => rendered.push([value, floor.id]),
  };
  for (const floor of config.floors)
    FloorPlanOpeningView.addVisibleVerticalOpenings(plan, config, floor);
  assert.deepEqual(rendered, [[{ ...opening, type: "opening" }, "upper-rear"]]);
});

test("combined floors clip projected stairs to the opening without adding lower-floor duplicates", () => {
  const stair = {
    style: {},
    x0: () => 0,
    y0: () => 0,
    w: () => 5,
    l: () => 2.4,
  };
  let projections = 0;
  const plan = {
    currentConfig: {
      floors: [
        { id: "ground", z0: 0 },
        { id: "upper", z0: 3 },
      ],
    },
    showAllFloors: true,
    normalizeGeometryAtFloor: () => ({ x: 0, y: 0, w: 3, l: 2.4 }),
    add: () => ({ dataset: {} }),
    root: { querySelectorAll: () => [stair] },
    clipProjection: (...args) =>
      FloorPlanOpeningView.clipProjection(plan, ...args),
    renderLowerFloorProjection: () => {
      projections++;
    },
  };
  FloorPlanOpeningView.addVerticalOpening(
    plan,
    { from: "upper", to: "ground" },
    { id: "upper" },
  );
  assert.equal(
    stair.style.clipPath,
    "inset(calc(0 * var(--m)) calc(2 * var(--m)) calc(0 * var(--m)) calc(0 * var(--m)))",
  );
  assert.equal(projections, 0);
});

test("configured visibility initializes selections and resets session overrides", () => {
  const plan = Object.create(FloorPlan.prototype);
  plan.currentConfig = {
    floors: [
      { id: "shown" },
      { id: "hidden", visible: false },
      { id: "explicit", visible: true },
    ],
  };
  plan.allRoofs = [
    { id: "roof-a", visible: false },
    { id: "roof-b", visible: true },
  ];
  plan.allSlabs = [{ key: "shown:a", visible: false }, { key: "shown:b" }];
  plan.allStairs = [
    { id: "entry", stair: { visible: false } },
    { id: "access", stair: {} },
  ];
  plan.resetVisibility();
  assert.deepEqual([...plan.selectedFloorIds], ["shown", "explicit"]);
  assert.deepEqual([...plan.hiddenRoofs], ["roof-a"]);
  assert.deepEqual([...plan.hiddenSlabs], ["shown:a"]);
  assert.equal(plan.showRoofs, true);
  assert.equal([...plan.hiddenStairs].join(","), "entry");
  assert.equal(
    plan
      .visibleStairs()
      .map((entry) => entry.id)
      .join(","),
    "access",
  );
  plan.selectedFloorIds.clear();
  plan.hiddenSlabs.clear();
  plan.hiddenRoofs.clear();
  plan.resetVisibility();
  assert.equal(plan.selectedFloorIds.size, 2);
  assert.equal(plan.hiddenSlabs.size, 1);
  assert.equal(plan.hiddenRoofs.size, 1);
});

test("selecting only the lower floor does not draw a slab opening from above", () => {
  const lower = { id: "ground", z0: 0 };
  const upper = {
    id: "upper", z0: 3,
    slab: { openings: [{ id: "laundry-chute-opening", rectangle: [0, 0, 1, 1] }] },
  };
  const config = { floors: [lower, upper] };
  const rendered = [];
  const plan = {
    currentConfig: config,
    selectedFloorIds: new Set(["ground"]),
    isVerticalOpening: () => true,
    addVerticalOpening: (value) => rendered.push(value.id),
  };

  FloorPlanOpeningView.addVisibleVerticalOpenings(plan, config, lower);
  assert.deepEqual(rendered, []);
  plan.selectedFloorIds.add("upper");
  FloorPlanOpeningView.addVisibleVerticalOpenings(plan, config, upper);
  assert.deepEqual(rendered, ["laundry-chute-opening"]);
});
