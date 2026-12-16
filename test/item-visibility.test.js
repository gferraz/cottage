require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

function fakeItem(floorId) {
  const classes = new Set();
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
  const groundItem = fakeItem("ground-front");
  const upperItem = fakeItem("upper");
  const plan = {
    allItems: [
      { floorId: "ground-front" },
      { floorId: "upper" },
      { floorId: "ground-rear" },
    ],
    itemElements: [groundItem, upperItem],
    hiddenItemFloorIds: new Set(["ground-front", "ground-rear"]),
  };

  FloorPlanVisibilityControls.updateItemVisibility(plan);

  assert.equal(groundItem.classList.contains("item-hidden"), true);
  assert.equal(upperItem.classList.contains("item-hidden"), false);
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
