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
