const path = require("node:path");
const fs = require("node:fs");

// The source files are Classic browser scripts: they define globals via
// `window.FloorPlan* = ...` and reference each other as bare identifiers.
// In non-strict CommonJS a bare identifier resolves through `globalThis`,
// so aliasing `window` to the Node global object lets the files load
// unchanged in tests.
globalThis.window = globalThis;

// nodeSafe means the classic script can be evaluated in Node. It does not
// promise that every method is DOM-free; callers provide a DOM fixture when
// invoking methods that use browser APIs.
const manifest = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, "../../src/module-manifest.json"),
    "utf8",
  ),
);
const loadedModules = manifest
  .filter((entry) => entry.nodeSafe)
  .map(({ src }) => src.split("?")[0]);

// Run the manifest's Node-safe classic scripts in browser order; the browser
// loader and portable build consume the same manifest.
loadedModules.forEach((module) => {
  require(path.resolve(__dirname, "../../src", module));
});
window.FloorPlanWindowLibrary = FloorPlanParser.parse(
  fs.readFileSync(path.resolve(__dirname, "../../lib/windows.json5"), "utf8"),
);

module.exports = loadedModules;
