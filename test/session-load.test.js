require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("a successful session load clears a previous recoverable notice", (t) => {
  const previousBootstrap = window.FloorPlanBootstrap;
  const previousDocument = globalThis.document;
  t.after(() => {
    window.FloorPlanBootstrap = previousBootstrap;
    globalThis.document = previousDocument;
  });

  let clearCalls = 0;
  window.FloorPlanBootstrap = {
    clear() {
      clearCalls += 1;
    },
  };
  globalThis.document = {
    querySelector(selector) {
      assert.equal(selector, "#project-source");
      return null;
    },
  };
  const config = { title: "Projeto válido" };
  const plan = {
    prepareProject(value) {
      this.currentConfig = value;
    },
    resetVisibility() {},
    configureViewport() {},
    model: { viewport: {} },
    renderView() {
      return this;
    },
  };

  const result = FloorPlanSession.load(plan, config);

  assert.equal(result, plan);
  assert.equal(plan.currentConfig, config);
  assert.equal(clearCalls, 1);
});

test("session measurements preserve return values and record thrown callbacks", (t) => {
  const originalPerformance = globalThis.performance;
  const measured = [];
  globalThis.performance = {
    now: (() => {
      let time = 0;
      return () => ++time;
    })(),
    measure(name, options) {
      measured.push({ name, options });
    },
  };
  t.after(() => {
    globalThis.performance = originalPerformance;
  });
  FloorPlanSession.measurements = [];

  const value = FloorPlanSession.measure("test value", () => 42);
  assert.equal(value, 42);
  assert.equal(FloorPlanSession.measurements.at(-1).name, "test value");
  assert.equal(measured.at(-1).name, "floor-plan:test value");

  assert.throws(
    () =>
      FloorPlanSession.measure("test failure", () => {
        throw new Error("expected failure");
      }),
    /expected failure/,
  );
  assert.equal(FloorPlanSession.measurements.at(-1).name, "test failure");
  assert.equal(measured.length, 2);
});

test("session measurements stay within their rolling history limit", (t) => {
  const originalInfo = console.info;
  console.info = () => {};
  t.after(() => {
    console.info = originalInfo;
  });
  FloorPlanSession.measurements = [];
  for (let index = 0; index < 105; index += 1)
    FloorPlanSession.record(`measurement ${index}`, index);
  assert.equal(FloorPlanSession.measurements.length, 100);
  assert.equal(FloorPlanSession.measurements[0].name, "measurement 5");
  assert.equal(FloorPlanSession.measurements.at(-1).duration, 104);
});
