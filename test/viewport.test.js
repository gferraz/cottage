require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("drag translates the rotated viewport in metres without mutating its starting origin", () => {
  const origin = [-7, 3];
  assert.deepEqual(
    FloorPlanViewport.originAfterDrag(origin, 80, -40, 20),
    [-3, 1],
  );
  assert.deepEqual(origin, [-7, 3]);
  assert.deepEqual(
    FloorPlanViewport.originAfterDrag(origin, -20, 60, 20),
    [-8, 6],
  );
  assert.deepEqual(
    FloorPlanViewport.originAfterDrag(origin, 80, -40, 20, "cartesian"),
    [-11, 1],
  );
  assert.deepEqual(
    FloorPlanViewport.originAfterDrag(origin, -20, 60, 20, "cartesian"),
    [-6, 6],
  );
});

test("resize observer responds to width changes and ignores height-only notifications", () => {
  const target = {};
  let notify;
  const frames = [];
  class ResizeObserverStub {
    constructor(callback) {
      notify = callback;
    }

    observe(observedTarget) {
      this.target = observedTarget;
    }
  }
  let resizeCalls = 0;
  const plan = {
    root: { parentElement: target },
    resizeViewport() {
      resizeCalls += 1;
    },
  };

  FloorPlanViewport.observeWidth(plan, ResizeObserverStub, (callback) => {
    frames.push(callback);
  });
  assert.equal(plan.viewportResizeObserver.target, target);

  notify([{ contentRect: { width: 900, height: 400 } }]);
  assert.equal(
    resizeCalls,
    0,
    "layout changes run after ResizeObserver delivery",
  );
  notify([{ contentRect: { width: 900, height: 500 } }]);
  assert.equal(
    frames.length,
    1,
    "height-only changes do not schedule a resize",
  );
  frames.shift()();
  assert.equal(resizeCalls, 1);

  notify([{ contentRect: { width: 900, height: 800 } }]);
  assert.equal(resizeCalls, 1);

  notify([{ contentRect: { width: 720, height: 800 } }]);
  assert.equal(resizeCalls, 1);
  frames.shift()();
  assert.equal(resizeCalls, 2);
});

test("terrain padding shifts Cartesian viewport once and preserves panning", () => {
  const styles = new Map();
  const plan = {
    model: { coordinateFrame: "cartesian" },
    viewport: { origin: [-13, -1], size: [14, 26] },
    viewportScale: 10,
    viewportSummary: {},
    formatMeters: String,
    root: { style: { setProperty: (key, value) => styles.set(key, value) } },
  };
  FloorPlanViewport.setTerrainOffset(plan, 14, 2);
  assert.deepEqual(plan.viewport.origin, [1, 1]);
  assert.match(plan.viewportSummary.textContent, /origem \(-13, -1\)/);
  FloorPlanViewport.setTerrainOffset(plan, 14, 2);
  assert.deepEqual(plan.viewport.origin, [1, 1]);
  plan.viewport.origin[0] -= 3;
  FloorPlanViewport.setTerrainOffset(plan, 15, 2);
  assert.deepEqual(plan.viewport.origin, [-1, 1]);
  FloorPlanViewport.setTerrainOffset(plan);
  assert.deepEqual(plan.viewport.origin, [-16, -1]);
  assert.equal(styles.get("--viewport-origin-x"), -16);
});

test("responsive scale stays at least 40 px per metre and redraws elevations on changes", () => {
  const styles = new Map();
  const definitions = [{ direction: "front" }];
  const calls = [];
  const plan = {
    viewport: { size: [24, 32] },
    viewportScale: 56,
    root: {
      parentElement: { clientWidth: 960 },
      style: { setProperty: (key, value) => styles.set(key, value) },
    },
    facadeDefinitions: definitions,
    facadeLayer: { querySelector: () => ({}) },
    renderFacades: (value) => calls.push([value, plan.viewportScale]),
  };
  FloorPlanViewport.resize(plan);
  assert.equal(styles.get("--m"), "40px");
  assert.deepEqual(calls, [[definitions, 40]]);
  FloorPlanViewport.resize(plan);
  assert.equal(calls.length, 1);
  plan.root.parentElement.clientWidth = 720;
  FloorPlanViewport.resize(plan);
  assert.equal(plan.viewportScale, 40);
  assert.equal(calls.length, 1);
  plan.root.parentElement.clientWidth = 1200;
  FloorPlanViewport.resize(plan);
  assert.equal(plan.viewportScale, 50);
  assert.equal(calls[1][1], 50);
});
