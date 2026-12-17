require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("view style reader caches computed styles for one render pass", () => {
  const original = globalThis.getComputedStyle;
  let reads = 0;
  globalThis.getComputedStyle = (root) => {
    reads += 1;
    assert.equal(root.id, "plan-root");
    return {
      getPropertyValue(name) {
        return (
          {
            "--building-offset-x": " 12.5 ",
            "--theme-wall-fill": " #e8dfd1 ",
          }[name] ?? ""
        );
      },
    };
  };
  try {
    const style = FloorPlanViewStyle.read({ root: { id: "plan-root" } });
    assert.equal(style.number("--building-offset-x"), 12.5);
    assert.equal(style.number("--missing-offset", 3), 3);
    assert.equal(style.value("--theme-wall-fill", "#fff"), "#e8dfd1");
    assert.equal(style.value("--missing-color", "#fff"), "#fff");
    assert.equal(reads, 1);
  } finally {
    globalThis.getComputedStyle = original;
  }
});

test("empty guide and roof renders do not read styles or require a plan root", () => {
  const original = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => {
    throw new Error("empty renders should not read computed styles");
  };
  try {
    const plan = { guidesLayer: {} };
    assert.doesNotThrow(() => FloorPlanGuides.render(plan));
    assert.doesNotThrow(() => FloorPlanRoofs.render(plan));
  } finally {
    if (original === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = original;
  }
});
