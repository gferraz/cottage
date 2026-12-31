require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;
const fs = require("node:fs");
const path = require("node:path");

test("plan paint order keeps floors below walls and stair markings above floors", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../src/floor-plan.css"),
    "utf8",
  );
  const variable = (name) => {
    const match = css.match(new RegExp(`--plan-z-${name}:\\s*(\\d+)`));
    assert.ok(match, `missing semantic paint level ${name}`);
    return Number(match[1]);
  };
  assert.ok(variable("room") < variable("wall"));
  assert.ok(variable("room") < variable("room-annotation"));
  assert.ok(variable("room") < variable("stair-headroom"));
  assert.ok(variable("stair-headroom") < variable("stair-outline"));
  assert.ok(variable("stair-outline") < variable("room-annotation"));
  assert.ok(variable("room-annotation") < variable("roof"));
  assert.ok(variable("room") < variable("roof"));
  assert.ok(variable("roof") < variable("wall"));
  assert.ok(variable("room") < variable("access"));
  assert.ok(variable("access") < variable("item"));
  assert.match(css, /\.stair-flight::after\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset:\s*0;/);
  assert.match(css, /\.stair-flight::after\s*\{[\s\S]*?pointer-events:\s*none;/);
});

test("plan 2D paint levels use named semantic values where they leave the overlap stack", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../src/floor-plan.css"),
    "utf8",
  );
  const fixedPaintLevels = [...css.matchAll(/z-index:\s*(\d+)\s*;/g)]
    .map((match) => Number(match[1]));
  assert.deepEqual(fixedPaintLevels, []);
});

test("legacy visibility controls stay functional but hidden while the new tree remains available", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../src/floor-plan.css"),
    "utf8",
  );
  const html = fs.readFileSync(
    path.join(__dirname, "../src/floor-plan.html"),
    "utf8",
  );
  assert.match(css, /\.legacy-visibility-tree\s*\{\s*display:\s*none;/);
  assert.match(html, /class="[^"]*legacy-visibility-tree[^"]*" id="floor-selector"/);
  assert.match(html, /id="visibility-v2-tree"/);
});

test("room annotations cap their text width to the represented room geometry", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../src/floor-plan.css"),
    "utf8",
  );
  const dom = fs.readFileSync(
    path.join(__dirname, "../src/views/dom.js"),
    "utf8",
  );
  assert.match(dom, /setProperty\("--annotation-w",\s*Number\(w\)\)/);
  assert.match(css, /\.room-annotation\s*\{[\s\S]*?max-width:\s*calc\(var\(--annotation-w,\s*1000\)\s*\*\s*var\(--m\)\)/);
  assert.match(css, /\.room-annotation \.part-dimensions\s*\{[\s\S]*?overflow-wrap:\s*anywhere;/);
});

test("above-zero hides the base while keeping all upper layers", () => {
  const layers = [0, 1, 2, 3];
  assert.deepEqual(
    layers.filter((layer) =>
      FloorPlanLayers.isLayerVisible(layer, "above-zero"),
    ),
    [1, 2, 3],
  );
  assert.deepEqual(
    layers.filter((layer) => FloorPlanLayers.isLayerVisible(layer, null)),
    layers,
  );
  assert.deepEqual(
    layers.filter((layer) => FloorPlanLayers.isLayerVisible(layer, 0)),
    [0],
  );
  assert.deepEqual(
    layers.filter((layer) => FloorPlanLayers.isLayerVisible(layer, 1)),
    [0, 1],
  );
});

test("layer visibility applies the owning room layer to openings", () => {
  const states = new Map();
  const element = (id, dataset) => ({
    dataset,
    classList: {
      toggle(name, value) {
        states.set(`${id}:${name}`, value);
      },
    },
  });
  const base = element("base", { layer: "0" });
  const upper = element("upper", { layer: "2" });
  const opening = element("opening", { layer: "0", openingRoomId: "room" });
  const plan = {
    layerCutoff: "above-zero",
    roomElements: [{ dataset: { id: "room", layer: "2" } }],
    stairElements: [],
    root: {
      querySelectorAll: (selector) =>
        selector === ".plan-generated, [data-layer]"
          ? [base, upper, opening]
          : [],
    },
  };
  FloorPlanLayerView.updateLayerVisibility(plan);
  assert.equal(states.get("base:layer-hidden"), true);
  assert.equal(states.get("upper:layer-hidden"), false);
  assert.equal(states.get("opening:layer-hidden"), false);
});

test("independent stairs do not collide with rooms or validate legacy overlay targets", () => {
  const element = (id, kind) => ({
    dataset: { id, kind },
    geometryParts: [{ id, x: 0, y: 0, w: 2, l: 2 }],
    allowedOverlaps: [],
    allowedOverlays: kind === "stair" ? ["missing"] : [],
    classList: { remove() {}, add() {} },
    style: { setProperty() {} },
  });
  const room = element("hallway", "room"),
    stair = element("access", "stair");
  const plan = {
    roomElements: [room],
    stairElements: [stair],
    itemElements: [],
    errors: [],
    stairSourceLayers: new Map([["access.access", 1]]),
    updateLayerVisibility() {},
  };
  FloorPlanLayerView.updateOverlaps(plan);
  assert.deepEqual(plan.errors, []);
  assert.equal(room.dataset.layer, "0");
  assert.equal(stair.dataset.layer, "1");
  plan.roomElements.push(element("other-room", "room"));
  FloorPlanLayerView.updateOverlaps(plan);
  assert.ok(plan.errors.some((error) => error.category === "collision"));
});

test("hidden retained stairs do not participate in room collision layers", () => {
  const element = (id, hidden = false) => ({
    dataset: { id, floorId: "ground", layer: "0" },
    geometryParts: [{ id, x: 0, y: 0, w: 2, l: 2 }],
    allowedOverlaps: [],
    allowedOverlays: [],
    classList: {
      contains: (name) => hidden && name === "plan-hidden",
      remove() {},
      add() {},
    },
    style: { setProperty() {} },
  });
  const room = element("room");
  const stair = element("stairs", true);
  stair.dataset.kind = "stair";
  const plan = {
    roomElements: [room],
    stairElements: [stair],
    itemElements: [],
    errors: [],
    updateLayerVisibility() {},
  };

  FloorPlanLayerView.updateOverlaps(plan);
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.maxLayer, 0);
});
test("projected stairs keep source layers without validating source dependencies against the destination floor", () => {
  const styles = new Map();
  const element = (id, projected = false) => ({
    dataset: {
      id,
      floorId: "upper",
      ...(projected ? { spanningStair: "true" } : {}),
    },
    geometryParts: [
      { id: projected ? "lower-flight" : id, x: 0, y: 0, w: 2, l: 2 },
    ],
    allowedOverlaps: [],
    allowedOverlays: projected ? ["powder", "laundry"] : [],
    classList: { remove() {}, add() {} },
    style: {
      setProperty(name, value) {
        styles.set(`${id}:${name}`, value);
      },
    },
  });
  const stair = element("stairs", true);
  const room = element("stair-arrival");
  const layerVars = new Map();
  const layer = (name) => ({
    style: {
      setProperty(property, value) {
        layerVars.set(`${name}:${property}`, value);
      },
    },
  });
  const plan = {
    roomElements: [room],
    stairElements: [stair],
    itemElements: [],
    errors: [],
    stairSourceLayers: new Map([["stairs.lower-flight", 2]]),
    roofLayer: layer("roof"),
    annotationLayer: layer("annotation"),
    updateLayerVisibility() {},
  };
  FloorPlanLayerView.updateOverlaps(plan);
  assert.deepEqual(plan.errors, []);
  assert.equal(stair.dataset.layer, "2");
  assert.equal(styles.get("stairs:--layer"), "2");
  assert.equal(plan.maxLayer, 2);
  assert.equal(layerVars.get("roof:--layer"), 2);
  assert.equal(layerVars.get("annotation:--layer"), 2);
  plan.roomElements.push(element("other-room"));
  FloorPlanLayerView.updateOverlaps(plan);
  assert.equal(plan.errors.length, 1);
  assert.equal(plan.errors[0].category, "collision");
});

test("compound staircase stacking context follows its highest declared overlay layer", () => {
  const styles = new Map();
  const element = (id, parts, overlays = []) => ({
    dataset: { id, floorId: "ground" },
    geometryParts: parts.map((part) => ({ x: 0, y: 0, w: 1, l: 1, ...part })),
    allowedOverlaps: ["hallway"],
    allowedOverlays: overlays,
    classList: { remove() {}, add() {} },
    style: {
      setProperty(name, value) {
        styles.set(`${id}:${name}`, value);
      },
    },
  });
  const hallway = element("hallway", [{ id: "hallway" }]);
  const lower = { dataset: {}, style: { setProperty() {} } };
  const upper = { dataset: {}, style: { setProperty() {} } };
  const stairs = element("stairs", [
    { id: "lower-flight", element: lower, overlayTargets: [] },
    { id: "upper-flight", element: upper, overlayTargets: ["hallway"] },
  ]);
  const plan = {
    roomElements: [hallway],
    stairElements: [stairs],
    itemElements: [],
    errors: [],
    updateLayerVisibility() {},
  };
  FloorPlanLayerView.updateOverlaps(plan);
  assert.equal(styles.get("hallway:--layer"), "0");
  assert.equal(styles.get("stairs:--layer"), "1");
  assert.equal(lower.dataset.layer, "0");
  assert.equal(upper.dataset.layer, "1");
});
