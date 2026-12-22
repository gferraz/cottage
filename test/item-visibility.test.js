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

test("selecting all floors also restores every storey's items", () => {
  let rendered = false;
  const plan = {
    currentConfig: { floors: [{ id: "ground" }, { id: "upper" }] },
    allItems: [{ floorId: "ground" }, { floorId: "upper" }],
    visibleFloors: () => [],
    renderView() {
      rendered = true;
    },
  };
  plan.toggleFloor = (id, checked) =>
    FloorPlanSession.toggleFloor(plan, id, checked);

  FloorPlanSession.toggleFloor(plan, "__all_floors__", false);
  assert.deepEqual([...plan.hiddenItemFloorIds], ["ground", "upper"]);
  FloorPlanSession.toggleFloor(plan, "__all_floors__", true);

  assert.deepEqual([...plan.hiddenItemFloorIds], []);
  assert.equal(rendered, true);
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
    activateFacade3D() {
      perspectives += 1;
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
  assert.equal(elevations, 1);
  assert.equal(perspectives, 1);
  FloorPlanVisibilityControls.togglePaths(plan, paths, false);
  assert.deepEqual([...plan.hiddenPaths], ["walk", "drive", "fence"]);
  FloorPlanVisibilityControls.togglePaths(plan, paths, true);
  assert.deepEqual([...plan.hiddenPaths], []);
});
