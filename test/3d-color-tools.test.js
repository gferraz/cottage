require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const FloorPlan3DElements = vm.runInNewContext(
  `${fs.readFileSync("src/views/3d/elements.js", "utf8")}\nFloorPlan3DElements;`,
  { FloorPlanColors },
);

test("3D color tools cache resolved CSS colors and preserve alpha", () => {
  const values = {
    "--item-fill": "rgba(10, 20, 30, 0.4)",
    "--theme-circulation": "rgba(1, 2, 3, 0.5)",
  };
  let styleReads = 0;
  const style = {
    value(name) {
      styleReads += 1;
      return values[name] ?? "";
    },
  };
  const plan = {
    theme: {
      colors: {
        item: "var(--item-fill)",
        red: "#c94c4c",
        accent: { line: "#222222", fill: "rgba(1, 2, 3, 0.5)" },
      },
    },
  };
  const colors = FloorPlan3DElements.createColorTools(plan, style);
  const resolvedItem = colors.resolveCssColor("item");
  assert.equal(resolvedItem.color, "rgb(10, 20, 30)");
  assert.equal(resolvedItem.opacity, 0.4);
  assert.equal(colors.resolveCssColor("item"), resolvedItem);
  assert.equal(
    colors.resolveCssColor("var(--theme-circulation)", { themed: false }).color,
    "rgb(1, 2, 3)",
  );
  assert.equal(colors.resolveCssColor("red").color, "#c94c4c");
  assert.equal(FloorPlanColors.themedValue(plan, "accent", "line"), "#222222");
  assert.equal(
    FloorPlanColors.themedValue(plan, "accent", "fill"),
    "rgba(1, 2, 3, 0.5)",
  );
  assert.equal(
    colors.resolveCssColor("var(--missing, #123456)", { themed: false }).color,
    "#123456",
  );

  let appliedColor;
  const material = {
    opacity: 0.8,
    transparent: false,
    color: {
      set(value) {
        appliedColor = value;
      },
    },
  };
  colors.applyMaterialColor(material, "item");
  assert.equal(appliedColor, "rgb(10, 20, 30)");
  assert.ok(Math.abs(material.opacity - 0.32) < 1e-12);
  assert.equal(material.transparent, true);
  assert.equal(styleReads, 3);
});
