const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

function fixture() {
  return FloorPlanVisibilityControlsV2.create({
    floors: [
      { id: "ground-front", storey: "ground" },
      { id: "ground-rear", storey: "ground", visible: false },
      { id: "upper", storey: "upper" },
    ],
    rooms: [
      { id: "living", label: "Living", floorId: "ground-front" },
      { id: "bedroom", label: "Bedroom", floorId: "ground-rear" },
      { id: "upper-room", label: "Upper room", floorId: "upper" },
    ],
    slabs: [
      { key: "ground-front:slab", floorId: "ground-front" },
      { key: "upper:slab", floorId: "upper", visible: false },
    ],
    items: [
      { id: "table", label: "Table", floorId: "ground-front" },
      { id: "desk", label: "Desk", floorId: "upper" },
    ],
    terrain: true,
    paths: [{ id: "walk" }, { id: "fence", visible: false }],
    walls: [{ id: "plinth" }],
    stairs: [{ id: "stair", stair: {} }],
    roofs: [{ id: "roof" }],
  });
}

function allNodes(tree) {
  return [
    tree,
    ...(tree.type === "group" ? tree.children.flatMap(allNodes) : []),
  ];
}

test("visibility tree groups rooms under floor and keeps slabs in Items", () => {
  const tree = fixture();
  const groundStorey = FloorPlanVisibilityControlsV2.find(
    tree,
    "storey-group:storey:ground",
  );
  const floors = FloorPlanVisibilityControlsV2.find(
    groundStorey,
    "floors:storey:ground",
  );
  const groundFloor = FloorPlanVisibilityControlsV2.find(
    floors,
    "floor-group:ground-front",
  );

  assert.deepEqual(groundStorey.children.map(({ kind }) => kind), ["floors"]);
  assert.equal(groundFloor.kind, "floor");
  assert.deepEqual(groundFloor.children.map(({ kind }) => kind), ["rooms", "items"]);
  assert.equal(FloorPlanVisibilityControlsV2.find(groundFloor, "room:living").label, "Living");
  assert.equal(FloorPlanVisibilityControlsV2.find(groundFloor, "slab:ground-front:slab").view, "3d");
  assert.equal(FloorPlanVisibilityControlsV2.find(groundFloor, "items:ground-front").kind, "items");
});

test("visibility tree lists an item only under its authored floor", () => {
  const railing = { id: "porch-railing", type: "railing" };
  const floors = [
    { id: "porch", storey: "ground", items: [railing] },
    { id: "garage", storey: "ground", items: [] },
  ];
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    model: { stairs: [] },
    stairDefinitions: new Map(),
    roomDefinitions: new Map(),
    roomReferences: new Map(),
    resolve: (value) => value,
  });
  FloorPlanFloorFeatures.prepareGlobalLists(
    plan,
    { floors },
    new Map([
      [floors[0], { items: [railing], openings: [] }],
      [floors[1], { items: [railing], openings: [] }],
    ]),
  );
  const tree = FloorPlanVisibilityControlsV2View.createTree({
    model: { floors },
    allItems: plan.allItems,
  });

  assert.ok(
    FloorPlanVisibilityControlsV2.find(tree, "item:porch:porch-railing"),
  );
  assert.deepEqual(
    plan.allItems.map(({ floorId, sourceFloorId }) => [floorId, sourceFloorId]),
    [
      ["porch", "porch"],
      ["garage", "porch"],
    ],
  );
  assert.equal(
    FloorPlanVisibilityControlsV2.find(tree, "floor-group:garage").children.length,
    0,
  );
});

test("projected items keep their source floor and create one visibility leaf", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    floors: [
      {
        id: "source",
        z0: 0,
        z1: 2,
        items: [{ id: "tall-item", pos: [0, 0], size: [1, 1, 2] }],
      },
      { id: "target", z0: 1, z1: 3, items: [] },
    ],
  });
  const tree = FloorPlanVisibilityControlsV2View.createTree(plan);

  assert.deepEqual(
    plan.allItems.map(({ floorId, sourceFloorId }) => [floorId, sourceFloorId]),
    [
      ["source", "source"],
      ["target", "source"],
    ],
  );
  assert.equal(
    allNodes(tree).filter((node) => node.id === "item:source:tall-item").length,
    1,
  );
  assert.equal(
    FloorPlanVisibilityControlsV2.find(tree, "item:target:tall-item"),
    null,
  );
});

test("items with the same ID on different floors have independent controls", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [
      { id: "ground", storey: "ground" },
      { id: "upper", storey: "upper" },
    ],
    items: [
      { id: "shared-item-id", floorId: "ground" },
      { id: "shared-item-id", floorId: "upper" },
      { floorId: "ground" },
      { floorId: "upper" },
    ],
  });
  const next = FloorPlanVisibilityControlsV2.setChecked(
    tree,
    "item:ground:shared-item-id",
    false,
  );

  assert.equal(
    FloorPlanVisibilityControlsV2.find(next, "item:ground:shared-item-id").checked,
    false,
  );
  assert.equal(
    FloorPlanVisibilityControlsV2.find(next, "item:upper:shared-item-id").checked,
    true,
  );
  const ids = allNodes(tree).map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
});

test("unnamed items use numbered type labels instead of floor IDs", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [{ id: "ground-front", storey: "ground" }],
    items: [
      { type: "railing", floorId: "ground-front" },
      { type: "railing", floorId: "ground-front" },
      { type: "post", floorId: "ground-front" },
    ],
  });
  const items = FloorPlanVisibilityControlsV2.descendants(tree).filter(
    (node) => node.kind === "item",
  );

  assert.deepEqual(items.map((item) => item.label), ["railing-1", "railing-2", "post-1"]);
  assert.deepEqual(
    items.map((item) => FloorPlanVisibilityControlsV2View.nodeLabel(item)),
    ["railing-1", "railing-2", "post-1"],
  );
  assert.ok(items.every((item) => !item.label.includes("ground-front")));
});

test("subordinate furniture items do not get visibility leaves", () => {
  const tree = FloorPlanVisibilityControlsV2View.createTree({
    model: { floors: [{ id: "ground", storey: "ground" }] },
    allItems: [
      { id: "dining-table", floorId: "ground" },
      {
        id: "dining-table-chair-1",
        floorId: "ground",
        isSubordinateItem: true,
      },
      {
        id: "bed-nightstand-left",
        floorId: "ground",
        isSubordinateItem: true,
      },
      {
        id: "bed-recamier",
        floorId: "ground",
        isSubordinateItem: true,
      },
    ],
  });

  assert.ok(FloorPlanVisibilityControlsV2.find(tree, "item:ground:dining-table"));
  assert.equal(
    FloorPlanVisibilityControlsV2.find(tree, "item:ground:dining-table-chair-1"),
    null,
  );
  assert.equal(
    FloorPlanVisibilityControlsV2.find(tree, "item:ground:bed-nightstand-left"),
    null,
  );
  assert.equal(
    FloorPlanVisibilityControlsV2.find(tree, "item:ground:bed-recamier"),
    null,
  );
});

test("every group has a label, including storeys derived from floors without a storey field", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [{ id: "a" }],
    rooms: [{ id: "room-a", floorId: "a" }],
  });
  const groups = allNodes(tree).filter((node) => node.type === "group");

  for (const group of groups) {
    const label = FloorPlanVisibilityControlsV2View.nodeLabel(group);
    assert.ok(typeof label === "string" && label.trim(), `${group.id} should have a visible label`);
  }
  assert.equal(FloorPlanVisibilityControlsV2View.nodeLabel(FloorPlanVisibilityControlsV2.find(tree, "storey-group:floor:a")), "a");
});

test("all tree IDs are unique and a floor ID resolves only to its aggregate group", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [{ id: "a" }],
    rooms: [{ id: "room-a", floorId: "a" }],
    slabs: [{ key: "a:slab", floorId: "a" }],
    items: [{ id: "item-a", floorId: "a" }],
  });
  const ids = allNodes(tree).map(({ id }) => id);

  assert.equal(new Set(ids).size, ids.length);
  assert.equal(FloorPlanVisibilityControlsV2.find(tree, "floor:a"), null);
  assert.equal(FloorPlanVisibilityControlsV2.find(tree, "floor-group:a").kind, "floor");
});

test("single paths can render their room leaf directly, with its type in the label", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [{ id: "upper", storey: "upper" }],
    rooms: [{ id: "upper-room", label: "upper", floorId: "upper" }],
  });
  const floors = FloorPlanVisibilityControlsV2.find(tree, "floors:storey:upper");
  const rooms = FloorPlanVisibilityControlsV2.find(tree, "rooms:upper");
  const room = FloorPlanVisibilityControlsV2.find(tree, "room:upper-room");

  assert.equal(FloorPlanVisibilityControlsV2View.singleLeafPath(floors), room);
  assert.equal(FloorPlanVisibilityControlsV2View.nodeLabel(room, true), "upper room");

  const treeWithSlab = FloorPlanVisibilityControlsV2.create({
    floors: [{ id: "upper", storey: "upper" }],
    slabs: [{ key: "upper:slab", floorId: "upper" }],
  });
  const floorItems = FloorPlanVisibilityControlsV2.find(treeWithSlab, "items:upper");
  assert.equal(FloorPlanVisibilityControlsV2View.singleLeafPath(floorItems), null);
});

test("floor and storey aggregate controls propagate to their room descendants", () => {
  const tree = fixture();
  const floorHidden = FloorPlanVisibilityControlsV2.setChecked(
    tree,
    "floor-group:ground-front",
    false,
  );
  assert.equal(FloorPlanVisibilityControlsV2.find(floorHidden, "room:living").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(floorHidden, "slab:ground-front:slab").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(floorHidden, "room:upper-room").checked, true);

  const storeyHidden = FloorPlanVisibilityControlsV2.setChecked(
    tree,
    "storey-group:storey:ground",
    false,
  );
  assert.ok(
    FloorPlanVisibilityControlsV2.descendants(
      FloorPlanVisibilityControlsV2.find(storeyHidden, "storey-group:storey:ground"),
    ).every(({ checked }) => !checked),
  );
  assert.equal(Object.isFrozen(tree), true);
  assert.equal(FloorPlanVisibilityControlsV2.find(tree, "room:living").checked, true);
});

test("changing a room updates its floor aggregate status", () => {
  const tree = fixture();
  const next = FloorPlanVisibilityControlsV2.setChecked(tree, "room:living", false);
  assert.deepEqual(
    FloorPlanVisibilityControlsV2.status(FloorPlanVisibilityControlsV2.find(next, "floor-group:ground-front")),
    { checked: false, indeterminate: true },
  );
});

test("slabs and rooms remain distinct under Items and All updates both", () => {
  const tree = fixture();
  const itemsGroup = FloorPlanVisibilityControlsV2.find(tree, "items:ground-front");
  const itemsHidden = FloorPlanVisibilityControlsV2.setChecked(tree, itemsGroup.id, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(itemsHidden, "item:ground-front:table").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(itemsHidden, "slab:ground-front:slab").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(itemsHidden, "room:living").checked, true);

  const allHidden = FloorPlanVisibilityControlsV2.setChecked(tree, "all", false);
  assert.equal(FloorPlanVisibilityControlsV2.find(allHidden, "room:living").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(allHidden, "slab:ground-front:slab").checked, false);
});
