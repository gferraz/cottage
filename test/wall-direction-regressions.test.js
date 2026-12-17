require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
globalThis.window = globalThis;

function svgNode(name) {
  const node = {
    nodeName: name,
    style: {},
    children: [],
    attributes: {},
    dataset: {},
    classList: {
      add(...values) {
        node.className = [
          ...new Set([
            ...(node.className || "").split(/\s+/).filter(Boolean),
            ...values,
          ]),
        ].join(" ");
      },
      contains(value) {
        return (node.className || "").split(/\s+/).includes(value);
      },
    },
    setAttribute(key, value) {
      node.attributes[key] = String(value);
    },
    getAttribute(key) {
      return node.attributes[key] ?? null;
    },
    removeAttribute(key) {
      delete node.attributes[key];
    },
    cloneNode() {
      const clone = svgNode(name);
      clone.attributes = { ...node.attributes };
      clone.className = node.className;
      return clone;
    },
    append(...items) {
      node.children.push(...items);
      items.forEach((item) => {
        item.parentNode = node;
      });
    },
    appendChild(item) {
      this.append(item);
      return item;
    },
    remove() {
      if (this.parentNode)
        this.parentNode.children = this.parentNode.children.filter(
          (item) => item !== this,
        );
    },
    get firstChild() {
      return this.children[0] ?? null;
    },
    replaceChildren(...items) {
      node.children = [];
      this.append(...items);
    },
    querySelectorAll(selector) {
      const classes = selector
        .split(",")
        .map((entry) => entry.trim().replace(/^\./, ""));
      return node.children.flatMap((child) => [
        ...(classes.some((name) => child.classList.contains(name))
          ? [child]
          : []),
        ...child.querySelectorAll(selector),
      ]);
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    },
    get innerHTML() {
      return "";
    },
    set innerHTML(_value) {
      this.children = [];
    },
    set textContent(value) {
      node.text = String(value);
    },
  };
  return node;
}

test("front and rear elevation render their rooms, windows, and doors", () => {
  globalThis.document = {
    createElementNS: (_namespace, name) => svgNode(name),
    createElement: (name) => svgNode(name),
  };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });
  const root = svgNode("div");
  const plan = {
    roomDefinitions: new Map([
      ["room-front", { id: "room-front" }],
      ["room-rear", { id: "room-rear" }],
    ]),
    normalizeWalls: (walls) => FloorPlanGeometryDomain.normalizeWalls(walls),
    allRoofs: [],
    independentWalls: new Map(),
    currentConfig: { coordinate_system: "cartesian" },
    coordinateSystem: "cartesian",
    formatMeters: String,
    formatFixed: String,
    resolve: Number,
    floorConfig: () => ({ h: 3 }),
    facadeLayer: root,
    secondaryFacadeLayer: root,
    model: { coordinateSystem: "cartesian" },
    themeFillColor: () => "#ddd",
    themeColor: (color) => color,
    floors: [],
  };
  const rooms = ["front", "rear"].map((direction) => ({
    dataset: { id: `room-${direction}`, label: direction },
    geometryParts: [],
    x0: () => 0,
    x1: () => 4,
    y0: () => 0,
    y1: () => 4,
    z0: () => 0,
    z1: () => 3,
    w: () => 4,
    l: () => 4,
    wallState: (side) => (side === direction ? "solid" : "open"),
    querySelector: () => null,
  }));
  const openings = ["front", "rear"].flatMap((wall) => [
    {
      id: `window-${wall}`,
      type: "window",
      wall,
      to: "exterior",
      roomId: `room-${wall}`,
      floorId: "ground",
      x: 1,
      y: wall === "front" ? 0 : 3,
      w: 1,
      h: 1,
      z0: 1,
    },
    {
      id: `door-${wall}`,
      type: "door",
      wall,
      to: "exterior",
      roomId: `room-${wall}`,
      floorId: "ground",
      x: 2,
      y: wall === "front" ? 0 : 3,
      w: 1,
      h: 2,
      z0: 0,
    },
  ]);
  plan.roomElements = rooms;
  plan.currentConfig = {
    coordinate_system: "cartesian",
    floors: [{ id: "ground", z0: 0, h: 3, rooms: [] }],
  };
  plan.visibleStairs = () => [];
  plan.allStairs = [];
  plan.invalidRoomIds = new Set();
  plan.allOpenings = openings.filter((opening) => opening.type !== "window");
  plan.allWindows = openings.filter((opening) => opening.type === "window");
  plan.allRooms = [];
  plan.roomFloorConfigs = new Map();
  plan.getRoomGeometry = () => ({
    normalizedParts: [],
    nominalGeometry: { x: 0, y: 0, w: 4, l: 4, z0: 0, z1: 3 },
  });
  plan.windows = plan.allWindows;
  plan.openings = plan.allOpenings;
  plan.facadeLayer = root;
  plan.currentFloorId = "ground";
  plan.renderedOpenings = () => openings;
  plan.walls = new Map();
  plan.allItems = [];
  plan.itemElements = [];
  plan.allPaths = [];
  plan.allSlabs = [];
  plan.hiddenRoofs = new Set();
  // Use the actual renderer's public entry point and its supplied room context.
  for (const direction of ["front", "rear"]) {
    root.replaceChildren();
    FloorPlanFacadeElevation.render(
      plan,
      { direction, label: direction, depth: 3 },
      0,
      {
        svgNamespace: "http://www.w3.org/2000/svg",
        scale: 56,
        stairs: [],
        rooms,
        floorHeight: 3,
        roofSurfaces: [],
      },
    );
    const classes = root
      .querySelectorAll(".facade-room, .facade-window, .facade-opening")
      .map((node) => node.className);
    assert.ok(
      classes.some((value) => value.includes("facade-room")),
      direction,
    );
    assert.ok(
      classes.some((value) => value.includes("facade-window")),
      direction,
    );
    assert.ok(
      classes.some((value) => value.includes("facade-opening")),
      direction,
    );
  }
  delete globalThis.document;
  delete globalThis.getComputedStyle;
});

test("multi-floor underlay fragments with canonical front and rear walls", () => {
  const plan = {
    multiFloorLayer: { replaceChildren() {}, querySelector: () => null },
    multiFloorMode: true,
    multiFloorSwitch: null,
    showAllFloors: false,
    currentFloorId: "upper",
    currentFloorHeight: 3,
    currentConfig: {
      floors: [
        {
          id: "ground",
          z0: 0,
          h: 3,
          rooms: [
            {
              id: "lower",
              pos: [0, 0, 0],
              size: [4, 4, 3],
              walls: ["front", "rear"],
            },
          ],
        },
        { id: "upper", z0: 3, h: 3, rooms: [] },
      ],
    },
    roomElements: [],
    projectionLayer: { querySelector: () => null },
    roomDefinitions: new Map(),
    errors: [],
    updateVisibilityHeading() {},
    resolve: Number,
    normalizeGeometry: (definition) => ({
      x: definition.pos[0],
      y: definition.pos[1],
      w: definition.size[0],
      l: definition.size[1],
      z0: definition.pos[2],
      h: definition.size[2],
      walls: FloorPlanGeometryDomain.normalizeWalls(definition.walls),
    }),
    normalizeParts: () => [],
    normalizeWalls: (walls) => FloorPlanGeometryDomain.normalizeWalls(walls),
    subtractRectangles: FloorPlanMetrics.subtractRectangles,
    fragmentWalls: FloorPlanMetrics.fragmentWalls,
    add(definition) {
      FloorPlanGeometryDomain.normalizeWalls(definition.walls);
      this.projected = definition;
      return { querySelectorAll: () => [] };
    },
    resolveItemType: (item) => item,
    addRoom() {},
    currentFloorX: 0,
    currentFloorY: 0,
  };
  const method = FloorPlanVisibilityControls.renderMultiFloorUnderlay;
  method.call(FloorPlanVisibilityControls, plan, plan.currentConfig.floors[1]);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(Object.keys(plan.projected.walls), [
    "front",
    "right",
    "rear",
    "left",
  ]);
});

test("portable bundle includes navigation binding from its bundled entry module", () => {
  const portable = fs.readFileSync("dist/index.html", "utf8");
  const main = fs.readFileSync("src/main.js", "utf8");
  assert.match(main, /FloorPlanNavigation\.bind\(/);
  assert.match(portable, /FloorPlanNavigation\.bind\(/);
  assert.doesNotMatch(portable, /src="config\/module-loader\.js"/);
});
