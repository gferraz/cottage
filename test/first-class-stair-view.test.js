require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const geometry = { x: 0, y: 0, w: 3, l: 0.68, z0: -0.3, z1: 0, h: 0.3 };
const domContext = {
  window: {},
  FloorPlanGeometryDomain: {
    normalizeRoomGeometry: () => ({
      nominalGeometry: geometry,
      normalizedParts: [geometry],
    }),
  },
};
const dom = vm.runInNewContext(
  `${fs.readFileSync("src/views/dom.js", "utf8")}\nFloorPlanDom;`,
  domContext,
);

test("a single compound part does not repeat the parent dimensions", () => {
  const createElement = () => ({
    dataset: {},
    style: { setProperty() {} },
    classList: { add() {} },
    children: [],
    append(...children) { this.children.push(...children); },
  });
  domContext.document = { createElement };
  const layer = { children: [], append(child) { this.children.push(child); } };
  const annotation = dom.addRoomAnnotation(
    { annotationLayer: layer, formatMeters: String },
    {
      roomId: "main-stairs",
      label: "Principal",
      x: 0,
      y: 0,
      w: 1.2,
      l: 5.1,
      part: true,
      dimensions: false,
    },
  );
  assert.equal(annotation.children.length, 1);
  assert.equal(annotation.children[0].className, "room-label");
});
test("first-class stair plan elements keep references but do not add room count, area or area labels", () => {
  let removed = 0;
  const areaLabel = {
    remove() {
      removed++;
    },
  };
  const annotation = {
    dataset: { roomId: "entry" },
    querySelector: () => null,
    querySelectorAll: () => [areaLabel],
  };
  const element = {
    dataset: {},
    x0: () => 0,
    y0: () => 0,
    w: () => 3,
    l: () => 0.68,
    area: () => 2.04,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const root = {};
  const plan = {
    root,
    annotationLayer: { querySelectorAll: () => [annotation] },
    roomElements: [],
    stairElements: [],
    roomCount: 4,
    roomArea: 45,
    roomDefinitions: new Map(),
    rooms: new Map(),
    references: new Map(),
    add: () => element,
    normalizeOverlapTargets: () => [],
    formatMeters: String,
    updateOverlaps: () =>
      assert.fail("individual staircase must not update room metrics"),
    updateSummary: () =>
      assert.fail("individual staircase must not update room summary"),
  };
  const result = dom.addRoom(plan, {
    id: "entry",
    label: "Escada frontal",
    firstClassStair: true,
  });
  assert.equal(result.dataset.kind, "stair");
  assert.equal(plan.stairElements[0], element);
  assert.equal(plan.roomElements.length, 0);
  assert.equal(plan.roomCount, 4);
  assert.equal(plan.roomArea, 45);
  assert.equal(plan.references.get("entry"), element);
  assert.equal(removed, 1);
});

test("room insertion updates layers immediately unless it is part of a batch", () => {
  let updates = 0;
  const plan = {
    roomElements: [],
    rooms: new Map(),
    references: new Map(),
    roomCount: 0,
    roomArea: 0,
    add: () => ({
      dataset: {},
      x0: () => 0,
      y0: () => 0,
      w: () => 3,
      l: () => 2,
      area: () => 6,
      querySelector: () => null,
    }),
    normalizeOverlapTargets: () => [],
    formatMeters: String,
    updateOverlaps() {
      assert.equal(this.references.get("single"), this.roomElements[0]);
      updates++;
    },
    updateSummary() {},
  };
  dom.addRoom(plan, { id: "single" });
  assert.equal(updates, 1);
  dom.addRoom(plan, { id: "batch" }, { updateLayers: false });
  assert.equal(updates, 1);
  assert.equal(plan.references.get("batch"), plan.roomElements[1]);
  assert.equal(plan.roomCount, 2);
});
