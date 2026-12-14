const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "src/module-manifest.json"), "utf8"),
);
const manifestIndex = (modulePath) =>
  manifest.findIndex(({ src }) => src.split("?")[0] === modulePath);

test("the shared module manifest drives the page and the Node test harness", () => {
  const html = fs.readFileSync(path.join(root, "src/floor-plan.html"), "utf8");
  const appBootstrap = fs.readFileSync(
    path.join(root, "src/config/app.js"),
    "utf8",
  );
  const portableHtml = fs.readFileSync(
    path.join(root, "dist/index.html"),
    "utf8",
  );
  const harnessModules = require("./helpers/load-modules");
  assert.deepEqual(
    harnessModules,
    manifest
      .filter((entry) => entry.nodeSafe)
      .map((entry) => entry.src.split("?")[0]),
  );
  assert.match(
    html,
    /<script src="config\/module-loader\.js" defer><\/script>/,
  );
  assert.equal([...html.matchAll(/<script\s+src="/g)].length, 1);
  const htmlIds = new Set(
    [...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id),
  );
  const bootstrapIdSelectors = [
    ...appBootstrap.matchAll(
      /document\.querySelector\(\s*["']#([^"']+)["']\s*\)/g,
    ),
  ].map(([, id]) => id);
  assert.ok(bootstrapIdSelectors.length > 0);
  assert.deepEqual(
    bootstrapIdSelectors.filter((id) => !htmlIds.has(id)),
    [],
  );
  assert.match(portableHtml, /data-bootstrap-handler/);
  assert.match(portableHtml, /window\.addEventListener\("error"/);
  assert.match(portableHtml, /window\.addEventListener\("unhandledrejection"/);
  assert.match(portableHtml, /window\.FloorPlanBootstrap\?\.ready\(\)/);
  assert.match(
    portableHtml,
    /window\.FloorPlanWindowLibraryReady = Promise\.resolve\(\)/,
  );
  assert.match(
    portableHtml,
    /window\.FloorPlanItemLibraryReady = Promise\.resolve\(\)/,
  );
  assert.equal(
    new Set(manifest.map((entry) => entry.src)).size,
    manifest.length,
  );
  const parserIndex = manifestIndex("config/parser.js");
  const windowLibraryIndex = manifestIndex("config/window-library.js");
  const mainIndex = manifestIndex("main.js");
  const catalogIndex = manifestIndex("config/catalog.js");
  const appIndex = manifestIndex("config/app.js");
  assert.ok(
    [parserIndex, windowLibraryIndex, mainIndex, catalogIndex, appIndex].every(
      (index) => index >= 0,
    ),
  );
  assert.ok(parserIndex < windowLibraryIndex);
  assert.ok(mainIndex < appIndex);
  assert.ok(catalogIndex < appIndex);
  manifest.forEach(({ src }) => {
    assert.ok(fs.existsSync(path.join(root, "src", src.split("?")[0])), src);
  });
  for (const asset of [
    "src/config/window-library.js",
    "src/config/catalog.js",
    "lib/windows.json5",
    "lib/items.json",
  ])
    assert.ok(fs.existsSync(path.join(root, asset)), asset);
});
