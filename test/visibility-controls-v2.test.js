const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

function fixture() {
  return FloorPlanVisibilityControlsV2View.createTree({
    model: {
      floors: [
        { id: "ground-front", storey: "ground", label: "Front Floor" },
        { id: "ground-rear", storey: "ground", label: "Rear Floor", visible: false },
        { id: "upper", storey: "upper", label: "Upper Floor" },
      ],
      config: {
        terrain: {
          paths: [{ id: "walk" }, { id: "fence", visible: false }],
          walls: [{ id: "plinth" }],
        },
      },
    },
    allRooms: [
      { id: "living", label: "Living", floorId: "ground-front" },
      { id: "bedroom", label: "Bedroom", floorId: "ground-rear" },
      { id: "upper-room", label: "Upper room", floorId: "upper" },
    ],
    allSlabs: [
      { key: "ground-front:slab", floorId: "ground-front" },
      { key: "upper:slab", floorId: "upper", visible: false },
    ],
    allItems: [
      { id: "table", label: "Table", floorId: "ground-front", sourceRoomId: "living" },
      { id: "lamp", label: "Lamp", floorId: "ground-front", sourceRoomId: "living" },
      { id: "desk", label: "Desk", floorId: "upper", sourceRoomId: "upper-room" },
    ],
    allStairs: [{ id: "stair", stair: {} }],
    allRoofs: [{ id: "roof" }],
  });
}

function allNodes(tree) {
  return [
    tree,
    ...(tree.type === "group" ? tree.children.flatMap(allNodes) : []),
  ];
}

test("room tree keeps room rows under combined storey and floor nodes", () => {
  const tree = fixture();
  const groundFloor = FloorPlanVisibilityControlsV2.find(
    tree,
    "floor-group:ground-front",
  );

  assert.equal(groundFloor.kind, "floor");
  assert.equal(groundFloor.label, "Front Floor");
  assert.equal(groundFloor.sortLabel, "ground - Front Floor");
  assert.deepEqual(groundFloor.children.map(({ kind }) => kind), ["room"]);
  assert.equal(FloorPlanVisibilityControlsV2.find(groundFloor, "room:living").label, "Living");
  assert.equal(FloorPlanVisibilityControlsV2.find(tree, "slab:ground-front:slab").view, "3d");
  assert.equal(FloorPlanVisibilityControlsV2.find(tree, "items:ground-front").kind, "floor-items");
});

test("groups sort labels while preserving combined storey and floor order", () => {
  const tree = fixture();
  const groups = allNodes(tree).filter((node) => node.type === "group");

  for (const group of groups) {
    const labels = group.children.map(
      (node) => node.sortLabel ?? FloorPlanVisibilityControlsV2View.nodeLabel(node),
    );
    const sortedLabels = [...labels].sort((left, right) =>
      left.localeCompare(right, "en", { sensitivity: "base" }),
    );
    assert.deepEqual(labels, sortedLabels, `${group.id} children should be sorted`);
  }
});

test("Items groups start collapsed while other groups start open", () => {
  const tree = fixture();
  const collapsed = FloorPlanVisibilityControlsV2View.collapsedByDefault(tree);

  assert.ok(collapsed.has("items-root"));
  assert.equal(collapsed.has("items:ground-front"), false);
  assert.equal(collapsed.has("floor-group:ground-front"), false);
});

test("Items, Roofs and Stairs are separated from the room tree", () => {
  const sections = FloorPlanVisibilityControlsV2View.treeSections(fixture());

  assert.deepEqual(
    sections.rooms.map(({ kind }) => kind),
    ["floor", "floor", "floor"],
  );
  assert.deepEqual(
    sections.itemsRoofsStairs.map(({ kind }) => kind),
    ["items", "roofs", "stairs"],
  );
  assert.deepEqual(sections.terrain.map(({ kind }) => kind), ["terrain"]);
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

test("room item controls update only items associated with that room", () => {
  const tree = fixture();
  const living = FloorPlanVisibilityControlsV2.find(tree, "room:living");

  assert.deepEqual(living.itemIds, [
    "item:ground-front:table",
    "item:ground-front:lamp",
  ]);
  assert.deepEqual(FloorPlanVisibilityControlsV2.roomItemsStatus(tree, "living"), {
    checked: true,
    indeterminate: false,
    disabled: false,
  });

  const hidden = FloorPlanVisibilityControlsV2.setRoomItemsChecked(
    tree,
    "living",
    false,
  );
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "room:living").checked, true);
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "item:ground-front:table").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "item:ground-front:lamp").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "item:upper:desk").checked, true);
  assert.deepEqual(FloorPlanVisibilityControlsV2.roomItemsStatus(hidden, "living"), {
    checked: false,
    indeterminate: false,
    disabled: false,
  });

  const oneVisible = FloorPlanVisibilityControlsV2.setChecked(
    hidden,
    "item:ground-front:lamp",
    true,
  );
  assert.deepEqual(FloorPlanVisibilityControlsV2.roomItemsStatus(oneVisible, "living"), {
    checked: false,
    indeterminate: true,
    disabled: false,
  });
  assert.deepEqual(FloorPlanVisibilityControlsV2.roomItemsStatus(tree, "bedroom"), {
    checked: false,
    indeterminate: false,
    disabled: true,
  });
});

test("room-defined items retain their room association through preparation", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    floors: [
      {
        id: "ground",
        z0: 0,
        z1: 3,
        rooms: [
          {
            id: "living",
            pos: [0, 0],
            size: [4, 4],
            walls: [],
            items: [{ id: "table", pos: [1, 1], size: [1, 1, 0.75] }],
          },
        ],
      },
    ],
  });
  const tree = FloorPlanVisibilityControlsV2View.createTree(plan);
  const room = FloorPlanVisibilityControlsV2.find(tree, "room:living");

  assert.ok(
    plan.allItems.some(
      (item) => item.id === "table" && item.sourceRoomId === "living",
    ),
  );
  assert.deepEqual(room.itemIds, ["item:ground:table"]);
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

test("every group has a label, including floors without a storey field", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [{ id: "a" }],
    rooms: [{ id: "room-a", floorId: "a" }],
  });
  const groups = allNodes(tree).filter((node) => node.type === "group");

  for (const group of groups) {
    const label = FloorPlanVisibilityControlsV2View.nodeLabel(group);
    assert.ok(typeof label === "string" && label.trim(), `${group.id} should have a visible label`);
  }
  assert.equal(
    FloorPlanVisibilityControlsV2View.nodeLabel(
      FloorPlanVisibilityControlsV2.find(tree, "floor-group:a"),
    ),
    "a",
  );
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

test("room rows retain the column header even when a floor has one room", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [{ id: "upper", storey: "upper" }],
    rooms: [{ id: "upper-room", label: "upper", floorId: "upper" }],
  });
  const floor = FloorPlanVisibilityControlsV2.find(tree, "floor-group:upper");
  const room = FloorPlanVisibilityControlsV2.find(tree, "room:upper-room");

  assert.equal(FloorPlanVisibilityControlsV2View.singleLeafPath(floor), null);
  assert.equal(FloorPlanVisibilityControlsV2View.nodeLabel(room, true), "upper room");

  const treeWithSlab = FloorPlanVisibilityControlsV2.create({
    floors: [{ id: "upper", storey: "upper" }],
    slabs: [{ key: "upper:slab", floorId: "upper" }],
  });
  const floorItems = FloorPlanVisibilityControlsV2.find(treeWithSlab, "items:upper");
  assert.equal(FloorPlanVisibilityControlsV2View.singleLeafPath(floorItems), null);
});

test("floor and All controls propagate to their room descendants", () => {
  const tree = fixture();
  const floorHidden = FloorPlanVisibilityControlsV2.setChecked(
    tree,
    "floor-group:ground-front",
    false,
  );
  assert.equal(FloorPlanVisibilityControlsV2.find(floorHidden, "room:living").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(floorHidden, "slab:ground-front:slab").checked, true);
  assert.equal(FloorPlanVisibilityControlsV2.find(floorHidden, "item:ground-front:table").checked, true);
  assert.equal(FloorPlanVisibilityControlsV2.find(floorHidden, "room:upper-room").checked, true);

  const allHidden = FloorPlanVisibilityControlsV2.setChecked(tree, "all", false);
  assert.ok(
    FloorPlanVisibilityControlsV2.descendants(
      allHidden,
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
    { checked: false, indeterminate: false },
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

test("plan visibility applies room and item leaves independently", () => {
  const classes = () => {
    const values = new Set();
    return {
      values,
      toggle(name, force) {
        if (force) values.add(name);
        else values.delete(name);
      },
    };
  };
  const roomA = { dataset: { id: "living" }, classList: classes() };
  const roomB = { dataset: { id: "bedroom" }, classList: classes() };
  const itemA = {
    dataset: { id: "table", floorId: "ground" },
    classList: classes(),
  };
  const itemB = {
    dataset: { id: "lamp", floorId: "ground" },
    classList: classes(),
  };
  const plan = {
    model: { floors: [{ id: "ground" }] },
    allRooms: [
      { id: "living", floorId: "ground" },
      { id: "bedroom", floorId: "ground" },
    ],
    allItems: [
      { id: "table", floorId: "ground", sourceRoomId: "living" },
      { id: "lamp", floorId: "ground", sourceRoomId: "bedroom" },
    ],
    roomElements: [roomA, roomB],
    itemElements: [itemA, itemB],
  };
  let tree = FloorPlanVisibilityControlsV2View.createTree(plan);
  tree = FloorPlanVisibilityControlsV2.setChecked(tree, "room:living", false);
  tree = FloorPlanVisibilityControlsV2.setChecked(tree, "item:ground:table", false);

  FloorPlanVisibilityControlsV2View.applyPlanVisibility(plan, tree);

  assert.equal(roomA.classList.values.has("plan-hidden"), true);
  assert.equal(roomB.classList.values.has("plan-hidden"), false);
  assert.equal(itemA.classList.values.has("item-hidden"), true);
  assert.equal(itemB.classList.values.has("item-hidden"), false);
});

test("tree state restoration keeps saved choices over JSON defaults", () => {
  const plan = {
    model: { floors: [{ id: "ground" }] },
    allRooms: [{ id: "living", floorId: "ground" }],
    allItems: [{ id: "table", floorId: "ground" }],
    visibilityTreeState: {
      "room:living": false,
      "item:ground:table": false,
    },
  };
  const tree = FloorPlanVisibilityControlsV2View.restoreTreeState(
    FloorPlanVisibilityControlsV2View.createTree(plan),
    plan,
  );

  assert.equal(FloorPlanVisibilityControlsV2.find(tree, "room:living").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(tree, "item:ground:table").checked, false);
});

test("2D terrain, roof, and stair controls update their visibility state", () => {
  const originalTerrainVisibility =
    FloorPlanVisibilityControls.updateTerrainVisibility;
  const originalTerrainWallVisibility =
    FloorPlanVisibilityControls.updateTerrainWallVisibility;
  const originalPathVisibility = FloorPlanPathView.updateVisibility;
  let terrainUpdates = 0;
  let wallUpdates = 0;
  let pathUpdates = 0;
  FloorPlanVisibilityControls.updateTerrainVisibility = () => {
    terrainUpdates += 1;
  };
  FloorPlanVisibilityControls.updateTerrainWallVisibility = () => {
    wallUpdates += 1;
  };
  FloorPlanPathView.updateVisibility = () => {
    pathUpdates += 1;
  };
  const plan = {
    model: {
      floors: [{ id: "ground" }],
      config: {
        terrain: {
          paths: [{ id: "walk" }],
          walls: [{ id: "retaining-wall" }],
        },
      },
    },
    allRooms: [],
    allItems: [],
    allStairs: [{ id: "stair", stair: {} }],
    allRoofs: [{ id: "roof" }],
    allSlabs: [],
    hiddenPaths: new Set(),
    hiddenTerrainWallIds: new Set(),
    hiddenStairs: new Set(),
    hiddenRoofs: new Set(),
    hiddenSlabs: new Set(),
    showTerrain: true,
    showRoofs: true,
    terrainLayer: {},
    updateRoofVisibility() {},
  };
  try {
    let tree = FloorPlanVisibilityControlsV2View.createTree(plan);
    for (const id of [
      "terrain:surface",
      "path:walk",
      "wall:retaining-wall",
      "stair:stair",
      "roof:roof",
    ]) {
      tree = FloorPlanVisibilityControlsV2.setChecked(tree, id, false);
    }

    FloorPlanVisibilityControlsV2View.applyPlanVisibility(plan, tree);

    assert.equal(plan.showTerrain, false);
    assert.deepEqual([...plan.hiddenPaths], ["walk"]);
    assert.deepEqual([...plan.hiddenTerrainWallIds], ["retaining-wall"]);
    assert.deepEqual([...plan.hiddenStairs], ["stair"]);
    assert.deepEqual([...plan.hiddenRoofs], ["roof"]);
    assert.equal(plan.showRoofs, false);
    assert.deepEqual([terrainUpdates, wallUpdates, pathUpdates], [1, 1, 1]);
  } finally {
    FloorPlanVisibilityControls.updateTerrainVisibility =
      originalTerrainVisibility;
    FloorPlanVisibilityControls.updateTerrainWallVisibility =
      originalTerrainWallVisibility;
    FloorPlanPathView.updateVisibility = originalPathVisibility;
  }
});
