require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

function fakeItem(floorId, itemClass = "") {
  const classes = new Set(itemClass ? [itemClass] : []);
  return {
    dataset: { floorId },
    classList: {
      toggle(name, force) {
        if (force) classes.add(name);
        else classes.delete(name);
      },
      contains(name) {
        return classes.has(name);
      },
    },
  };
}

test("item visibility can be toggled independently by floor", () => {
  const groundItem = fakeItem("ground-front", "plan-furniture");
  const upperItem = fakeItem("upper");
  const groundRailing = fakeItem("ground-rear", "plan-railing");
  const plan = {
    allItems: [
      { floorId: "ground-front" },
      { floorId: "upper" },
      { floorId: "ground-rear" },
    ],
    itemElements: [groundItem, upperItem, groundRailing],
    hiddenItemFloorIds: new Set(["ground-front", "ground-rear"]),
  };

  FloorPlanVisibilityControls.updateItemVisibility(plan);

  assert.equal(groundItem.classList.contains("item-hidden"), true);
  assert.equal(upperItem.classList.contains("item-hidden"), false);
  assert.equal(groundRailing.classList.contains("item-hidden"), true);
  assert.deepEqual(FloorPlanVisibilityControls.itemFloorIds(plan), [
    "ground-front",
    "upper",
    "ground-rear",
  ]);
});

test("toggling item visibility updates 3D objects without redrawing elevations", () => {
  const item = fakeItem("ground");
  let facadeRenders = 0;
  let facadeObjectUpdates = 0;
  let optionUpdates = 0;
  const plan = {
    currentConfig: { floors: [{ id: "ground" }] },
    selectedFloorIds: new Set(["ground"]),
    allItems: [{ floorId: "ground" }],
    itemElements: [item],
    hiddenItemFloorIds: new Set(),
    renderFacades() {
      facadeRenders += 1;
    },
    updateFacadeObjectVisibility() {
      facadeObjectUpdates += 1;
    },
  };
  const originalRenderOptions = FloorPlanVisibilityControls.renderVisibilityOptions;
  const originalStairProjection = window.FloorPlanStairProjectionView;
  FloorPlanVisibilityControls.renderVisibilityOptions = () => {
    optionUpdates += 1;
  };
  window.FloorPlanStairProjectionView = { update() {} };

  try {
    FloorPlanVisibilityControls.toggleItems(plan, ["ground"], false);
    assert.equal(item.classList.contains("item-hidden"), true);
    assert.equal(facadeRenders, 0);
    assert.equal(facadeObjectUpdates, 1);
    assert.equal(optionUpdates, 1);
  } finally {
    FloorPlanVisibilityControls.renderVisibilityOptions = originalRenderOptions;
    window.FloorPlanStairProjectionView = originalStairProjection;
  }
});

test("visibility controls synchronize existing checkboxes without replacing them", () => {
  const inputs = [
    { dataset: { visibilityType: "all" }, checked: true, indeterminate: false },
    { dataset: { visibilityType: "floor", visibilityId: "upper" }, checked: true },
    { dataset: { visibilityType: "path", visibilityId: "walk" }, checked: false },
  ];
  const plan = {
    currentConfig: { floors: [{ id: "ground" }, { id: "upper" }] },
    selectedFloorIds: new Set(["ground"]),
    allItems: [{ floorId: "ground" }],
    allPaths: [{ id: "walk", type: "sidewalk" }],
    hiddenPaths: new Set(),
    floorOptions: {
      dataset: { visibilityBuilt: "true" },
      querySelectorAll(selector) {
        assert.equal(selector, "input[data-visibility-type]");
        return inputs;
      },
      replaceChildren() {
        assert.fail("visibility changes must retain the existing controls");
      },
    },
  };

  FloorPlanVisibilityControls.renderVisibilityOptions(plan);

  assert.equal(inputs[0].checked, false);
  assert.equal(inputs[0].indeterminate, true);
  assert.equal(inputs[1].checked, false);
  assert.equal(inputs[1].indeterminate, false);
  assert.equal(inputs[2].checked, true);
  assert.equal(inputs[2].indeterminate, false);
});

test("items in floors hidden by default start unchecked", () => {
  const plan = {
    currentConfig: {
      floors: [
        { id: "ground" },
        { id: "attic", storey: "attic", visible: false },
      ],
    },
    allItems: [{ floorId: "ground" }, { floorId: "attic" }],
    allRoofs: [],
    allStairs: [],
    allPaths: [],
    allSlabs: [],
  };

  FloorPlanVisibilityControls.resetVisibility(plan);

  assert.deepEqual([...plan.selectedFloorIds], ["ground"]);
  assert.deepEqual([...plan.hiddenItemFloorIds], []);
  assert.equal(FloorPlanVisibilityControls.itemFloorVisible(plan, "attic"), false);
});

test("selecting all floors preserves explicit item visibility preferences", () => {
  let rendered = false;
  const plan = {
    currentConfig: {
      floors: [{ id: "ground" }, { id: "upper" }],
      terrain: {},
    },
    allItems: [{ floorId: "ground" }, { floorId: "upper" }],
    visibleFloors: () => [],
    renderView() {
      rendered = true;
    },
    observeFacade3D() {},
  };
  plan.toggleFloor = (id, checked) =>
    FloorPlanSession.toggleFloor(plan, id, checked);

  plan.hiddenItemFloorIds = new Set(["ground"]);
  FloorPlanSession.toggleFloor(plan, "__all_floors__", false);
  assert.deepEqual([...plan.hiddenItemFloorIds], ["ground"]);
  assert.equal(plan.showTerrain, false);
  FloorPlanSession.toggleFloor(plan, "__all_floors__", true);

  assert.deepEqual([...plan.hiddenItemFloorIds], ["ground"]);
  assert.equal(plan.showTerrain, true);
  assert.equal(rendered, true);
});

test("terrain visibility hides survey marks without hiding paths", () => {
  const attributes = new Map();
  const terrainMark = {
    toggleAttribute(name, hidden) {
      if (hidden) attributes.set(name, true);
      else attributes.delete(name);
    },
  };
  let observed = 0;
  let selector = "";
  const plan = {
    showTerrain: false,
    terrainLayer: {
      querySelectorAll: (value) => {
        selector = value;
        return [terrainMark];
      },
    },
    observeFacade3D: () => observed++,
    floorOptions: null,
  };

  FloorPlanVisibilityControls.updateTerrainVisibility(plan);

  assert.equal(attributes.has("hidden"), true);
  assert.equal(selector.includes("terrain-paths"), false);
  assert.equal(observed, 0);
});

test("terrain group toggles paths and terrain walls together", () => {
  const paths = [{ id: "walk" }, { id: "fence" }];
  const walls = [
    { id: "perimeter-plinth", terrainOwned: true },
    { id: "interior-wall", terrainOwned: false },
  ];
  const hiddenElements = new Map();
  const plan = {
    currentConfig: { terrain: {} },
    allPaths: paths,
    independentWalls: new Map(walls.map((wall) => [wall.id, wall])),
    wallElements: [
      {
        dataset: { wallId: "perimeter-plinth" },
        toggleAttribute: (name, value) =>
          hiddenElements.set("perimeter-plinth", value),
      },
    ],
    hiddenPaths: new Set(),
    hiddenTerrainWallIds: new Set(),
    showTerrain: true,
    floorOptions: null,
    terrainLayer: null,
    renderFacades() {},
    observeFacade3D() {},
  };
  const originalRenderPaths = FloorPlanPathView.render;
  FloorPlanPathView.render = () => {};

  try {
    FloorPlanVisibilityControls.toggleTerrainGroup(plan, false);
    assert.equal(plan.showTerrain, false);
    assert.deepEqual([...plan.hiddenPaths], ["walk", "fence"]);
    assert.deepEqual([...plan.hiddenTerrainWallIds], ["perimeter-plinth"]);
    assert.equal(hiddenElements.get("perimeter-plinth"), true);

    FloorPlanVisibilityControls.toggleTerrainGroup(plan, true);
    assert.equal(plan.showTerrain, true);
    assert.deepEqual([...plan.hiddenPaths], []);
    assert.deepEqual([...plan.hiddenTerrainWallIds], []);
    assert.equal(hiddenElements.get("perimeter-plinth"), false);
  } finally {
    FloorPlanPathView.render = originalRenderPaths;
  }
});

test("toggling a storey changes item visibility through floor selection", () => {
  const floors = [
    { id: "attic-east", storey: "attic" },
    { id: "attic-west", storey: "attic" },
    { id: "upper", storey: "upper" },
  ];
  const plan = {
    currentConfig: { floors },
    allItems: [{ floorId: "attic-east" }, { floorId: "attic-west" }],
    selectedFloorIds: new Set(floors.map((floor) => floor.id)),
    hiddenItemFloorIds: new Set(),
    visibleFloors() {
      return floors.filter((floor) => this.selectedFloorIds.has(floor.id));
    },
  };
  const originalSetFloorSelection = FloorPlanSession.setFloorSelection;
  FloorPlanSession.setFloorSelection = (_plan, selected) => {
    plan.selectedFloorIds = selected;
    return plan;
  };

  try {
    FloorPlanVisibilityControls.toggleStorey(plan, floors.slice(0, 2), false);
    assert.deepEqual([...plan.selectedFloorIds], ["upper"]);
    assert.deepEqual([...plan.hiddenItemFloorIds], []);
    assert.equal(FloorPlanVisibilityControls.itemFloorVisible(plan, "attic-east"), false);

    FloorPlanVisibilityControls.toggleStorey(plan, floors.slice(0, 2), true);
    assert.deepEqual([...plan.selectedFloorIds], ["upper", "attic-east", "attic-west"]);
    assert.deepEqual([...plan.hiddenItemFloorIds], []);
    assert.equal(FloorPlanVisibilityControls.itemFloorVisible(plan, "attic-east"), true);
  } finally {
    FloorPlanSession.setFloorSelection = originalSetFloorSelection;
  }
});

test("selecting a floor keeps explicitly hidden items hidden", () => {
  const plan = {
    selectedFloorIds: new Set(["upper"]),
    hiddenItemFloorIds: new Set(["ground"]),
  };
  assert.equal(FloorPlanVisibilityControls.itemFloorVisible(plan, "ground"), false);
  plan.selectedFloorIds.add("ground");
  assert.equal(FloorPlanVisibilityControls.itemFloorVisible(plan, "ground"), false);
});

test("global path visibility toggles every path and preserves configured defaults", () => {
  let elevations = 0;
  let perspectives = 0;
  const paths = [
    { id: "walk", type: "sidewalk" },
    { id: "drive", type: "driveway" },
    { id: "fence", type: "fence", visible: false },
  ];
  const plan = {
    currentConfig: { floors: [{ id: "ground" }] },
    allPaths: paths,
    allRoofs: [],
    allStairs: [],
    allSlabs: [],
    resetVisibility() {
      FloorPlanVisibilityControls.resetVisibility(this);
    },
    facade3dSection: { open: false },
    renderFacades() {
      elevations += 1;
    },
    observeFacade3D() {
      if (this.facade3dSection.open) perspectives += 1;
    },
  };
  FloorPlanVisibilityControls.resetVisibility(plan);

  assert.equal(FloorPlanVisibilityControls.pathVisible(plan, paths[0]), true);
  assert.equal(FloorPlanVisibilityControls.pathVisible(plan, paths[2]), false);
  FloorPlanVisibilityControls.togglePaths(plan, [paths[0]], false);
  assert.equal(FloorPlanVisibilityControls.pathVisible(plan, paths[0]), false);
  assert.equal(elevations, 0);
  assert.equal(perspectives, 0);
  plan.facade3dSection.open = true;
  FloorPlanVisibilityControls.togglePaths(plan, [paths[0], paths[2]], true);
  assert.equal(FloorPlanVisibilityControls.pathVisible(plan, paths[0]), true);
  assert.equal(FloorPlanVisibilityControls.pathVisible(plan, paths[2]), true);
  assert.equal(elevations, 0);
  assert.equal(perspectives, 1);
  FloorPlanVisibilityControls.togglePaths(plan, paths, false);
  assert.deepEqual([...plan.hiddenPaths], ["walk", "drive", "fence"]);
  FloorPlanVisibilityControls.togglePaths(plan, paths, true);
  assert.deepEqual([...plan.hiddenPaths], []);
});

test("path toggles rebuild nested visibility summaries", () => {
  const path = { id: "walk", type: "sidewalk" };
  let rendered = 0;
  const plan = {
    allPaths: [path],
    hiddenPaths: new Set(),
    floorOptions: {
      closest: () => null,
      querySelector: () => null,
    },
    updateAllVisibilityOption() {},
    renderVisibilityOptions() {
      rendered += 1;
    },
    observeFacade3D() {},
  };
  const originalSave = FloorPlanSession.saveVisibility;
  const originalRender = FloorPlanPathView.render;
  const originalRenderOptions = FloorPlanVisibilityControls.renderVisibilityOptions;
  FloorPlanSession.saveVisibility = () => {};
  FloorPlanPathView.render = () => {};
  FloorPlanVisibilityControls.renderVisibilityOptions = () => {
    rendered += 1;
  };
  try {
    FloorPlanVisibilityControls.togglePaths(plan, [path], false);
    assert.equal(rendered, 1);
  } finally {
    FloorPlanSession.saveVisibility = originalSave;
    FloorPlanPathView.render = originalRender;
    FloorPlanVisibilityControls.renderVisibilityOptions = originalRenderOptions;
  }
});

test("roof visibility updates the roof controls without redrawing elevations", () => {
  const roofs = [{ id: "long" }, { id: "cross" }];
  const master = {};
  const inputs = [{}, {}];
  const hidden = new Map();
  const planRoofs = roofs.map(({ id }) => ({
    dataset: { id },
    classList: { toggle: (_, value) => hidden.set(id, value) },
  }));
  let elevations = 0;
  let perspectives = 0;
  const plan = {
    allRoofs: roofs,
    showRoofs: true,
    root: { querySelectorAll: () => planRoofs },
    floorOptions: {
      closest: () => null,
      querySelector: () => ({
        querySelector: () => master,
        querySelectorAll: () => inputs,
      }),
    },
    renderFacades: () => elevations++,
    observeFacade3D: () => perspectives++,
  };

  FloorPlanVisibilityControls.toggleRoofs(plan, [roofs[1]], false);
  assert.deepEqual([...hidden], [["long", false], ["cross", true]]);
  assert.deepEqual(inputs.map((input) => input.checked), [true, false]);
  assert.deepEqual(master, { checked: false, indeterminate: true });
  assert.equal(elevations, 0);
  assert.equal(perspectives, 1);

  FloorPlanVisibilityControls.toggleRoofs(plan, roofs, true);
  assert.deepEqual([...hidden], [["long", false], ["cross", false]]);
  assert.deepEqual(inputs.map((input) => input.checked), [true, true]);
  assert.deepEqual(master, { checked: true, indeterminate: false });
  assert.equal(elevations, 0);
});

test("items without labels still have a useful hover title", () => {
  let added;
  const element = {
    dataset: {},
    classList: { add() {} },
  };
  const plan = {
    resolveItemType: (item) => item,
    normalizeOverlapTargets: () => [],
    itemElements: [],
    references: new Map(),
    add(item) {
      added = item;
      return element;
    },
  };

  FloorPlanElements.addItem(plan, {
    type: "queen-bed",
    pos: [1, 2],
    size: [1.6, 2, 0.55],
  });

  assert.equal(added.title, "queen bed");
  assert.equal(added.showLabel, true);
});
