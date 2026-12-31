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

test("Rooms sort by each storey's maximum floor elevation, then floor name", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [
      { id: "ground-zeta", storey: "ground", label: "Zeta", z0: 8 },
      { id: "upper-beta", storey: "upper", label: "Beta", z0: 5 },
      { id: "ground-alpha", storey: "ground", label: "Alpha", z0: 0 },
      { id: "attic-gamma", storey: "attic", label: "Gamma", z0: 10 },
      { id: "independent-delta", label: "Delta", z0: 7 },
    ],
  });
  const names = FloorPlanVisibilityControlsV2View.treeSections(tree)
    .rooms[0].children.map((floor) => floor.label);

  assert.deepEqual(names, ["Beta", "Delta", "Alpha", "Zeta", "Gamma"]);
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

test("saved tree disclosures override the defaults for collapsed groups", () => {
  const tree = fixture();
  const collapsed = FloorPlanVisibilityControlsV2View.collapsedByDefault(tree, {
    "items-root": true,
    "floor-group:ground-front": false,
  });

  assert.equal(collapsed.has("items-root"), false);
  assert.equal(collapsed.has("floor-group:ground-front"), true);
});

test("all tree disclosure controls expand and collapse every group", () => {
  const details = [
    { dataset: { visibilityNodeId: "rooms-root" }, open: false },
    { dataset: { visibilityNodeId: "items-root" }, open: true },
  ];
  let saves = 0;
  const plan = {
    visibilityTreeDisclosureState: {},
  };
  const container = {
    querySelectorAll: () => details,
  };
  const collapsed = new Set(["rooms-root"]);
  const previousSession = global.window.FloorPlanSession;
  global.window.FloorPlanSession = { saveVisibility: () => saves++ };
  try {
    FloorPlanVisibilityControlsV2View.setAllDisclosures(
      container,
      plan,
      collapsed,
      true,
    );
    assert.deepEqual(details.map((entry) => entry.open), [true, true]);
    assert.deepEqual([...collapsed], []);
    assert.deepEqual(plan.visibilityTreeDisclosureState, {
      "rooms-root": true,
      "items-root": true,
    });
    FloorPlanVisibilityControlsV2View.setAllDisclosures(
      container,
      plan,
      collapsed,
      false,
    );
    assert.deepEqual(details.map((entry) => entry.open), [false, false]);
    assert.deepEqual([...collapsed].sort(), ["items-root", "rooms-root"]);
    assert.equal(saves, 2);
  } finally {
    global.window.FloorPlanSession = previousSession;
  }
});

test("Rooms disclosure controls expand and collapse the group and its descendants", () => {
  const details = [
    { dataset: { visibilityNodeId: "floor-one" }, open: false },
    { dataset: { visibilityNodeId: "floor-two" }, open: true },
  ];
  let saves = 0;
  const plan = {};
  const roomsDetails = {
    dataset: { visibilityNodeId: "rooms-root" },
    open: false,
    querySelectorAll: () => details,
  };
  const collapsed = new Set(["floor-one"]);
  const previousSession = global.window.FloorPlanSession;
  global.window.FloorPlanSession = { saveVisibility: () => saves++ };
  try {
    FloorPlanVisibilityControlsV2View.setGroupDisclosures(
      roomsDetails,
      plan,
      collapsed,
      false,
    );
    assert.equal(roomsDetails.open, false);
    assert.deepEqual(details.map((entry) => entry.open), [false, false]);
    assert.deepEqual([...collapsed].sort(), ["floor-one", "floor-two", "rooms-root"]);
    assert.deepEqual(plan.visibilityTreeDisclosureState, {
      "rooms-root": false,
      "floor-one": false,
      "floor-two": false,
    });
    FloorPlanVisibilityControlsV2View.setGroupDisclosures(
      roomsDetails,
      plan,
      collapsed,
      true,
    );
    assert.equal(roomsDetails.open, true);
    assert.deepEqual(details.map((entry) => entry.open), [true, true]);
    assert.deepEqual([...collapsed], []);
    assert.equal(saves, 2);
  } finally {
    global.window.FloorPlanSession = previousSession;
  }
});

test("Items, Roofs and Stairs are separate trees after Terrain", () => {
  const sections = FloorPlanVisibilityControlsV2View.treeSections(fixture());

  assert.deepEqual(
    sections.rooms.map(({ kind }) => kind),
    ["rooms"],
  );
  assert.deepEqual(
    sections.rooms[0].children.map(({ kind }) => kind),
    ["floor", "floor", "floor"],
  );
  assert.deepEqual(
    sections.itemsRoofsStairs.map(({ kind }) => kind),
    ["roofs", "stairs", "items"],
  );
  assert.deepEqual(sections.terrain.map(({ kind }) => kind), ["terrain"]);
});

test("Rooms group controls every floor and room beneath it", () => {
  const tree = fixture();
  const hidden = FloorPlanVisibilityControlsV2.setChecked(
    tree,
    "rooms-root",
    false,
  );

  assert.equal(FloorPlanVisibilityControlsV2.status(
    FloorPlanVisibilityControlsV2.find(hidden, "rooms-root"),
  ).checked, false);
  for (const id of ["room:living", "room:bedroom", "room:upper-room"])
    assert.equal(FloorPlanVisibilityControlsV2.find(hidden, id).checked, false);
});

test("Rooms group item control covers dependent items across every floor", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [{ id: "ground" }, { id: "upper" }],
    rooms: [
      { id: "living", floorId: "ground" },
      { id: "bedroom", floorId: "upper" },
    ],
    items: [
      { id: "table", floorId: "ground", sourceRoomId: "living" },
      { id: "bed", floorId: "upper", sourceRoomId: "bedroom" },
      { id: "free-item", floorId: "upper" },
    ],
  });
  const status = FloorPlanVisibilityControlsV2.roomGroupItemsStatus(
    tree,
    "rooms-root",
  );
  assert.equal(status.checked, true);
  assert.equal(status.disabled, false);

  const hidden = FloorPlanVisibilityControlsV2.setRoomGroupItemsChecked(
    tree,
    "rooms-root",
    false,
  );
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "item:table").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "item:bed").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "item:free-item").checked, true);
  assert.equal(
    FloorPlanVisibilityControlsV2.roomGroupItemsStatus(hidden, "rooms-root")
      .checked,
    false,
  );
});

test("Rooms group header renders bulk room and dependent item controls", (t) => {
  const originalDocument = global.document;
  global.document = {
    createElement(tagName) {
      return {
        tagName,
        children: [],
        attributes: {},
        listeners: {},
        append(...children) { this.children.push(...children); },
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(name, callback) { this.listeners[name] = callback; },
      };
    },
  };
  t.after(() => {
    if (originalDocument === undefined) delete global.document;
    else global.document = originalDocument;
  });

  const tree = fixture();
  const rooms = FloorPlanVisibilityControlsV2.find(tree, "rooms-root");
  const row = FloorPlanVisibilityControlsV2View.renderRoomGroupHeader(
    rooms,
    tree,
    () => {},
    () => {},
  );
  assert.equal(row.className.includes("visibility-v2-room-group-header"), true);
  assert.equal(row.children[0].textContent, "All floors");
  assert.equal(row.children[1].children[0].attributes["aria-label"], "All rooms visibility");
  assert.equal(row.children[2].children[0].attributes["aria-label"], "All dependent items visibility");
});

test("terrain section omits its duplicate heading while keeping its tree row", (t) => {
  const originalDocument = global.document;
  global.document = {
    createElement(tagName) {
      return {
        tagName,
        children: [],
        append(...children) { this.children.push(...children); },
      };
    },
  };
  t.after(() => {
    if (originalDocument === undefined) delete global.document;
    else global.document = originalDocument;
  });
  t.mock.method(FloorPlanVisibilityControlsV2View, "renderNode", () => ({
    tagName: "li",
  }));

  const section = FloorPlanVisibilityControlsV2View.renderSection(
    "",
    [{ kind: "terrain" }],
    {},
    () => {},
    () => {},
    new Set(),
  );

  assert.deepEqual(section.children.map(({ tagName }) => tagName), ["ul"]);
  assert.equal(section.children[0].children[0].tagName, "li");
});

test("Terrain puts Surface, Paths and Walls directly under its group", () => {
  const tree = fixture();
  const terrain = FloorPlanVisibilityControlsV2.find(tree, "terrain");
  assert.deepEqual(terrain.children.map((node) => node.kind), [
    "paths",
    "surface",
    "walls",
  ]);
  assert.equal(FloorPlanVisibilityControlsV2View.nodeLabel(terrain.children[0]), "Paths & Driveways");
  assert.equal(FloorPlanVisibilityControlsV2.find(tree, "terrain:items"), null);
});

test("terrain tree controls treat fences as walls and apply terrain visibility", () => {
  const plan = {
    model: {
      floors: [{ id: "ground" }],
      config: {
        terrain: {
          paths: [{ id: "walk", type: "path" }],
          walls: [
            { id: "fence", type: "fence" },
            { id: "perimeter", type: "retaining-wall" },
          ],
        },
      },
    },
    allRooms: [],
    allPaths: [
      { id: "walk", type: "path" },
      { id: "fence", type: "fence" },
    ],
    independentWalls: new Map([
      ["retaining", { id: "retaining", terrainOwned: true }],
    ]),
    hiddenPaths: new Set(),
    hiddenTerrainWallIds: new Set(),
    wallElements: [],
  };
  const controls = FloorPlanVisibilityControlsV2;
  const view = FloorPlanVisibilityControlsV2View;
  let tree = view.createTree(plan);
  assert.ok(controls.find(tree, "wall:perimeter"));
  assert.equal(controls.find(tree, "path:fence"), null);
  assert.equal(controls.find(tree, "wall:fence")?.kind, "wall");
  tree = controls.setChecked(tree, "terrain:surface", false);
  tree = controls.setChecked(tree, "path:walk", false);
  tree = controls.setChecked(tree, "wall:fence", false);
  tree = controls.setChecked(tree, "wall:retaining", false);
  tree = controls.setChecked(tree, "wall:perimeter", false);

  view.applyTerrainVisibility(plan, tree);

  assert.equal(plan.showTerrain, false);
  assert.deepEqual([...plan.hiddenPaths].sort(), ["walk"]);
  assert.deepEqual(
    [...plan.hiddenTerrainWallIds].sort(),
    ["fence", "perimeter", "retaining"],
  );
  assert.equal(
    FloorPlanVisibilityState.pathVisible(plan, { id: "fence", type: "fence" }),
    false,
  );
});

test("roof tree markers apply visibility to plan and perspective state", () => {
  const plan = {
    model: { floors: [{ id: "ground" }] },
    allRooms: [],
    allRoofs: [{ id: "main-roof" }, { id: "porch-roof" }],
    hiddenRoofs: new Set(),
    showRoofs: true,
    updateRoofVisibilityCalls: 0,
    observeFacade3DCalls: 0,
    updateRoofVisibility() { this.updateRoofVisibilityCalls += 1; },
    observeFacade3D() { this.observeFacade3DCalls += 1; },
  };
  const controls = FloorPlanVisibilityControlsV2;
  const view = FloorPlanVisibilityControlsV2View;
  let tree = view.createTree(plan);

  assert.ok(view.containsRoofNodes(controls.find(tree, "roofs")));
  tree = controls.setChecked(tree, "roof:main-roof", false);
  view.applyRoofVisibility(plan, tree);
  assert.deepEqual([...plan.hiddenRoofs], ["main-roof"]);
  assert.equal(plan.showRoofs, true);

  tree = controls.setChecked(tree, "roof:porch-roof", false);
  view.applyRoofVisibility(plan, tree);
  assert.deepEqual([...plan.hiddenRoofs].sort(), ["main-roof", "porch-roof"]);
  assert.equal(plan.showRoofs, false);

  tree = controls.setChecked(tree, "roof:main-roof", true);
  view.applyRoofVisibility(plan, tree);
  assert.deepEqual([...plan.hiddenRoofs], ["porch-roof"]);
  assert.equal(plan.showRoofs, true);
  assert.equal(plan.updateRoofVisibilityCalls, 3);
  assert.equal(plan.observeFacade3DCalls, 3);
});

test("roof visibility is applied before refreshing room projection occlusion", () => {
  const plan = {
    model: { floors: [{ id: "ground" }] },
    allRooms: [],
    allItems: [],
    allStairs: [],
    allSlabs: [],
    allRoofs: [{ id: "transverse-roof" }],
    hiddenRoofs: new Set(),
    updateRoofVisibility() {},
    observeFacade3D() {},
    updateLayerVisibility() {
      this.hiddenRoofsSeenDuringProjection = [...this.hiddenRoofs];
    },
  };
  const controls = FloorPlanVisibilityControlsV2;
  const view = FloorPlanVisibilityControlsV2View;
  const initial = view.createTree(plan);
  const changed = controls.setChecked(initial, "roof:transverse-roof", false);

  view.applyVisibilityChange(
    plan,
    changed,
    controls.find(changed, "roof:transverse-roof"),
  );

  assert.deepEqual(plan.hiddenRoofsSeenDuringProjection, ["transverse-roof"]);
});

test("unchecking a fence in the new tree hides its rendered terrain polygon", () => {
  const classes = new Set();
  const polygon = {
    dataset: { path: "fence", pathType: "fence" },
    classList: {
      toggle(name, hidden) {
        if (hidden) classes.add(name);
        else classes.delete(name);
      },
      contains(name) { return classes.has(name); },
    },
  };
  const plan = {
    model: {
      floors: [{ id: "ground" }],
      config: { terrain: { walls: [{ id: "fence", type: "fence" }] } },
    },
    allRooms: [],
    allPaths: [{ id: "fence", type: "fence" }],
    independentWalls: new Map(),
    hiddenPaths: new Set(),
    hiddenTerrainWallIds: new Set(),
    terrainLayer: {
      querySelectorAll(selector) {
        return selector === ".terrain-paths [data-path]" ? [polygon] : [];
      },
    },
    wallElements: [],
  };
  const controls = window.FloorPlanVisibilityControls;
  const originalUpdateTerrain = controls.updateTerrainVisibility;
  const originalUpdateWalls = controls.updateTerrainWallVisibility;
  controls.updateTerrainVisibility = () => {};
  controls.updateTerrainWallVisibility = () => {};

  try {
    let tree = FloorPlanVisibilityControlsV2View.createTree(plan);
    tree = FloorPlanVisibilityControlsV2.setChecked(tree, "wall:fence", false);
    FloorPlanVisibilityControlsV2View.applyTerrainVisibility(plan, tree);
    assert.equal(plan.hiddenTerrainWallIds.has("fence"), true);
    assert.equal(polygon.classList.contains("path-hidden"), true);

    tree = FloorPlanVisibilityControlsV2.setChecked(tree, "wall:fence", true);
    FloorPlanVisibilityControlsV2View.applyTerrainVisibility(plan, tree);
    assert.equal(plan.hiddenTerrainWallIds.has("fence"), false);
    assert.equal(polygon.classList.contains("path-hidden"), false);
  } finally {
    controls.updateTerrainVisibility = originalUpdateTerrain;
    controls.updateTerrainWallVisibility = originalUpdateWalls;
  }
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
    FloorPlanVisibilityControlsV2.find(tree, "item:porch-railing"),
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
    allNodes(tree).filter((node) => node.id === "item:tall-item").length,
    1,
  );
  assert.equal(
    FloorPlanVisibilityControlsV2.find(tree, "item:tall-item").floorId,
    "source",
  );
});

test("room item controls update only items associated with that room", () => {
  const tree = fixture();
  const living = FloorPlanVisibilityControlsV2.find(tree, "room:living");

  assert.deepEqual(living.itemIds, [
    "item:table",
    "item:lamp",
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
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "item:table").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "item:lamp").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(hidden, "item:desk").checked, true);
  assert.deepEqual(FloorPlanVisibilityControlsV2.roomItemsStatus(hidden, "living"), {
    checked: false,
    indeterminate: false,
    disabled: false,
  });

  const oneVisible = FloorPlanVisibilityControlsV2.setChecked(
    hidden,
    "item:lamp",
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
  assert.deepEqual(room.itemIds, ["item:table"]);
});

test("item visibility IDs use the globally unique domain ID without a floor prefix", () => {
  const tree = FloorPlanVisibilityControlsV2.create({
    floors: [
      { id: "ground", storey: "ground" },
      { id: "upper", storey: "upper" },
    ],
    items: [
      { id: "ground-item", floorId: "ground" },
      { id: "upper-item", floorId: "upper" },
      { floorId: "ground" },
      { floorId: "upper" },
    ],
  });
  const next = FloorPlanVisibilityControlsV2.setChecked(
    tree,
    "item:ground-item",
    false,
  );

  assert.equal(
    FloorPlanVisibilityControlsV2.find(next, "item:ground-item").checked,
    false,
  );
  assert.equal(
    FloorPlanVisibilityControlsV2.find(next, "item:upper-item").checked,
    true,
  );
  assert.equal(
    FloorPlanVisibilityState.itemVisibilityId({ id: "same-domain-id", floorId: "ground" }),
    FloorPlanVisibilityState.itemVisibilityId({ id: "same-domain-id", floorId: "upper" }),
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

  assert.ok(FloorPlanVisibilityControlsV2.find(tree, "item:dining-table"));
  assert.equal(
    FloorPlanVisibilityControlsV2.find(tree, "item:dining-table-chair-1"),
    null,
  );
  assert.equal(
    FloorPlanVisibilityControlsV2.find(tree, "item:bed-nightstand-left"),
    null,
  );
  assert.equal(
    FloorPlanVisibilityControlsV2.find(tree, "item:bed-recamier"),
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
  assert.equal(FloorPlanVisibilityControlsV2.find(floorHidden, "item:table").checked, true);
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
  assert.equal(FloorPlanVisibilityControlsV2.find(itemsHidden, "item:table").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(itemsHidden, "slab:ground-front:slab").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(itemsHidden, "room:living").checked, true);

  const allHidden = FloorPlanVisibilityControlsV2.setChecked(tree, "all", false);
  assert.equal(FloorPlanVisibilityControlsV2.find(allHidden, "room:living").checked, false);
  assert.equal(FloorPlanVisibilityControlsV2.find(allHidden, "slab:ground-front:slab").checked, false);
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
  assert.equal(FloorPlanVisibilityControlsV2.find(tree, "item:table").checked, false);
});

test("room visibility hides exclusive walls and preserves shared walls", () => {
  const wall = (...sourceRoomIds) => ({
    sourceRoomIds,
    classList: {
      toggle(_name, hidden) { this.hidden = hidden; },
    },
  });
  const exclusive = wall("attic-room");
  const shared = wall("attic-room", "hall");
  const independent = wall();
  const door = { ...wall(), dataset: { openingRoomId: "attic-room" } };
  const window = { ...wall(), dataset: { openingRoomId: "hall" } };
  const plan = {
    model: { floors: [{ id: "attic" }] },
    allRooms: ["attic-room", "hall"].map((id) => ({ id, floorId: "attic" })),
    root: {
      querySelectorAll: (selector) => selector === "[data-opening-room-id]"
        ? [door, window]
        : selector === ".plan-wall[data-id]" ? [exclusive, shared, independent] : [],
    },
  };
  const view = FloorPlanVisibilityControlsV2View;
  const controls = FloorPlanVisibilityControlsV2;
  const initial = view.createTree(plan);
  const hidden = controls.setChecked(initial, "room:attic-room", false);
  view.applyRoomVisibility(plan, hidden);
  assert.deepEqual([...plan.hiddenRoomIds], ["attic-room"]);
  assert.equal(exclusive.classList.hidden, true);
  assert.equal(shared.classList.hidden, false);
  assert.equal(independent.classList.hidden, false);
  assert.equal(door.classList.hidden, true);
  assert.equal(window.classList.hidden, false);

  view.applyRoomVisibility(plan, controls.setChecked(hidden, "room:hall", false));
  assert.equal(shared.classList.hidden, true);
  assert.equal(window.classList.hidden, true);

  view.applyRoomVisibility(plan, initial);
  assert.deepEqual([...plan.hiddenRoomIds], []);
  assert.equal(exclusive.classList.hidden, false);
  assert.equal(door.classList.hidden, false);
  assert.equal(window.classList.hidden, false);
  assert.equal(shared.classList.hidden, false);
});

test("room item markers apply, restore and persist visibility on rendered items", () => {
  const makeItem = (id, roomId, floorId, parentId = null) => ({
    dataset: {
      id,
      sourceRoomId: roomId,
      floorId,
      ...(parentId ? { visibilityParentId: parentId } : {}),
    },
    classList: {
      toggle(_name, hidden) { this.hidden = hidden; },
    },
  });
  const table = makeItem("table", "living", "ground");
  const lamp = makeItem("lamp", "living", "ground");
  const nightstand = makeItem("table-nightstand-left", "living", "ground", "table");
  const desk = makeItem("desk", "office", "ground");
  const plan = {
    model: { floors: [{ id: "ground" }] },
    allRooms: [
      { id: "living", floorId: "ground" },
      { id: "office", floorId: "ground" },
    ],
    allItems: [
      { id: "table", floorId: "ground", sourceRoomId: "living" },
      { id: "lamp", floorId: "ground", sourceRoomId: "living" },
      { id: "desk", floorId: "ground", sourceRoomId: "office" },
    ],
    itemElements: [table, lamp, nightstand, desk],
    hiddenItemFloorIds: new Set(),
  };
  const view = FloorPlanVisibilityControlsV2View;
  const controls = FloorPlanVisibilityControlsV2;
  const initial = view.createTree(plan);
  const hidden = controls.setRoomItemsChecked(initial, "living", false);
  view.applyRoomVisibility(plan, hidden);
  assert.equal(table.classList.hidden, true);
  assert.equal(lamp.classList.hidden, true);
  assert.equal(nightstand.classList.hidden, true);
  assert.equal(desk.classList.hidden, false);

  plan.visibilityTreeState = view.captureTreeChanges(initial, hidden);
  const restored = view.restoreTreeState(view.createTree(plan), plan);
  view.applyRoomVisibility(plan, restored);
  assert.equal(table.classList.hidden, true);
  assert.equal(lamp.classList.hidden, true);
  assert.equal(nightstand.classList.hidden, true);

  const shown = controls.setRoomItemsChecked(restored, "living", true);
  view.applyRoomVisibility(plan, shown);
  assert.equal(table.classList.hidden, false);
  assert.equal(lamp.classList.hidden, false);
  assert.equal(nightstand.classList.hidden, false);
});

test("3D item visibility uses the same semantic identity and floor gates as the tree", () => {
  const bed = { id: "bed", floorId: "attic", sourceFloorId: "attic" };
  const nightstand = {
    id: "generated-bed-nightstand-left",
    floorId: "attic",
    [FloorPlanItems.nightstandSource]: { bed },
  };
  const bedId = FloorPlanVisibilityState.itemVisibilityId(bed);
  const nightstandId = FloorPlanVisibilityState.itemVisibilityId(nightstand);
  const plan = {
    selectedFloorIds: new Set(["attic"]),
    hiddenItemFloorIds: new Set(),
    visibilityTreeState: { [bedId]: false },
  };

  assert.equal(bedId, "item:bed");
  assert.equal(nightstandId, bedId);
  assert.equal(FloorPlanVisibilityState.itemVisible(plan, bedId, "attic"), false);
  assert.equal(
    FloorPlanVisibilityState.itemVisible(plan, "item:other", "attic"),
    true,
  );
  plan.selectedFloorIds.clear();
  assert.equal(FloorPlanVisibilityState.itemVisible(plan, bedId, "attic"), false);
});

test("derived furniture elements inherit their parent's visibility identity", () => {
  const previousRegister = FloorPlanStairProjectionView.register;
  FloorPlanStairProjectionView.register = () => {};
  try {
    const parent = {
      id: "generated-attic-bed-1",
      sourceRoomId: "attic-room",
      sourceFloorId: "attic",
    };
    const derived = {
      id: `${parent.id}-nightstand-left`,
      [FloorPlanItems.nightstandSource]: {
        bed: parent,
        side: "left",
        floor: { id: "attic" },
      },
    };
    const plan = {
      currentFloorId: "attic",
      resolveItemType: (item) => item,
      normalizeOverlapTargets: () => [],
      references: new Map(),
      itemElements: [],
      add: (definition) => ({
        dataset: { id: definition.id },
        classList: { add() {} },
      }),
    };
    const element = FloorPlanElements.addItem(plan, derived);
    assert.equal(element.dataset.visibilityParentId, parent.id);
    assert.equal(element.dataset.sourceRoomId, "attic-room");
    assert.equal(element.dataset.sourceFloorId, "attic");
  } finally {
    FloorPlanStairProjectionView.register = previousRegister;
  }
});

test("attic room items without authored IDs get deterministic model IDs used by the tree", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    floors: [{
      id: "attic",
      rooms: [{
        id: "attic-room",
        pos: [0, 0, 3],
        size: [5, 5, 2],
        items: [
          { type: "water-tank-1000l", pos: [0, 0] },
          { type: "water-tank-1000l", pos: [2, 2] },
        ],
      }],
    }],
  });
  assert.deepEqual(
    plan.allItems.map((item) => item.id),
    ["generated-attic-item-1", "generated-attic-item-2"],
  );
  const tree = FloorPlanVisibilityControlsV2View.createTree(plan);
  const itemElements = plan.allItems.map((item) => ({
    dataset: {
      id: item.id,
      sourceRoomId: item.sourceRoomId,
      floorId: item.floorId,
      sourceFloorId: item.sourceFloorId,
    },
    classList: { toggle(_name, hidden) { this.hidden = hidden; } },
  }));
  plan.itemElements = itemElements;
  const hidden = FloorPlanVisibilityControlsV2.setRoomItemsChecked(
    tree,
    "attic-room",
    false,
  );
  FloorPlanVisibilityControlsV2View.applyRoomVisibility(plan, hidden);
  assert.deepEqual(itemElements.map((item) => item.classList.hidden), [true, true]);
});

test("stair visibility hides the stair, its annotation and access hatching", () => {
  const stairHidden = new Set();
  const stair = {
    dataset: { id: "main-stair" },
    geometryParts: [{ element: { classList: { contains: () => false } } }],
    classList: {
      toggle(name, hidden) {
        if (hidden) stairHidden.add(name);
        else stairHidden.delete(name);
        if (name === "room-visibility-hidden") this.hidden = hidden;
      },
      contains: (name) => stairHidden.has(name),
    },
  };
  const annotation = {
    dataset: { roomId: "main-stair" },
    classList: { toggle(_name, hidden) { this.hidden = hidden; } },
  };
  const accessZone = {
    dataset: { stairAccessOwner: "main-stair", floorId: "upper" },
    style: { setProperty() {} },
    classList: {
      hidden: false,
      toggle(name, hidden) {
        if (name === "room-visibility-hidden") this.roomHidden = hidden;
        if (name === "layer-hidden") this.layerHidden = hidden;
      },
      contains(name) {
        return name === "room-visibility-hidden"
          ? Boolean(this.roomHidden)
          : name === "layer-hidden"
            ? Boolean(this.layerHidden)
            : false;
      },
    },
  };
  const plan = {
    model: { floors: [{ id: "upper" }] },
    allStairs: [{ id: "main-stair", floorId: "upper", stair: {} }],
    roomElements: [],
    stairElements: [stair],
    root: {
      querySelectorAll: (selector) =>
        selector === ".room-annotation[data-room-id]"
          ? [annotation]
          : selector === ".stair-access-zone[data-stair-access-owner]" ||
              selector === ".stair-access-zone"
            ? [accessZone]
            : [],
    },
  };
  const view = FloorPlanVisibilityControlsV2View;
  const controls = FloorPlanVisibilityControlsV2;
  const initial = view.createTree(plan);
  view.applyRoomVisibility(plan, initial);
  assert.equal(stair.classList.hidden, false);
  assert.equal(annotation.classList.hidden, false);
  assert.equal(accessZone.classList.roomHidden, false);

  const hidden = controls.setChecked(initial, "stair:main-stair", false);
  view.applyRoomVisibility(plan, hidden);
  FloorPlanStairAccessView.updateVisibility(plan);
  assert.equal(stair.classList.hidden, true);
  assert.equal(annotation.classList.hidden, true);
  assert.equal(accessZone.classList.roomHidden, true);
  assert.equal(accessZone.classList.layerHidden, true);

  view.applyRoomVisibility(plan, initial);
  FloorPlanStairAccessView.updateVisibility(plan);
  assert.equal(stair.classList.hidden, false);
  assert.equal(annotation.classList.hidden, false);
  assert.equal(accessZone.classList.roomHidden, false);
  assert.equal(accessZone.classList.layerHidden, false);
});

test("changing a room does not save the temporary visibility of another floor", () => {
  const view = FloorPlanVisibilityControlsV2View;
  const controls = FloorPlanVisibilityControlsV2;
  const plan = {
    model: { floors: [{ id: "upper" }, { id: "attic", visible: false }] },
    selectedFloorIds: new Set(["upper"]),
    allRooms: [
      { id: "bedroom", floorId: "upper" },
      { id: "attic-room", floorId: "attic" },
    ],
  };
  const initial = view.createTree(plan);
  const changed = controls.setChecked(initial, "room:bedroom", false);
  plan.visibilityTreeState = view.captureTreeChanges(initial, changed);
  assert.deepEqual(plan.visibilityTreeState, { "room:bedroom": false });

  plan.selectedFloorIds.add("attic");
  const restored = view.restoreTreeState(view.createTree(plan), plan);
  assert.equal(controls.find(restored, "room:attic-room").checked, true);
  assert.equal(controls.find(restored, "room:bedroom").checked, false);
});
