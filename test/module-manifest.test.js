const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "src/module-manifest.json"), "utf8"));

test("the shared module manifest drives the page and the Node test harness", () => {
  const html = fs.readFileSync(path.join(root, "src/floor-plan.html"), "utf8");
  const portableHtml = fs.readFileSync(path.join(root, "dist/index.html"), "utf8");
  const harnessModules = require("./helpers/load-modules");
  assert.deepEqual(harnessModules, manifest.filter((entry) => entry.nodeSafe).map((entry) => entry.src.split("?")[0]));
  assert.match(html, /<script src="config\/module-loader\.js" defer><\/script>/);
  assert.equal([...html.matchAll(/<script\s+src="/g)].length, 1);
  assert.match(portableHtml, /data-bootstrap-handler/);
  assert.match(portableHtml, /window\.FloorPlanBootstrap\?\.ready\(\)/);
  assert.equal(new Set(manifest.map((entry) => entry.src)).size, manifest.length);
  manifest.forEach(({ src }) => {
    assert.ok(fs.existsSync(path.join(root, "src", src.split("?")[0])), src);
  });
});
