const path = require("node:path");
const fs = require("node:fs");

// The source files are Classic browser scripts: they define globals via
// `window.FloorPlan* = ...` and reference each other as bare identifiers.
// In non-strict CommonJS a bare identifier resolves through `globalThis`,
// so aliasing `window` to the Node global object lets the files load
// unchanged in tests.
globalThis.window = globalThis;

// The shared manifest marks a DOM-free baseline; individual tests can import
// extra modules when they need a narrower or more focused module graph.
const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../src/module-manifest.json"), "utf8"));
const loadedModules = manifest.filter((entry) => entry.test).map(({ src }) => src.split("?")[0]);

// Run the manifest's test-safe classic scripts in browser order; the browser
// loader and portable build consume the same manifest.
loadedModules.forEach((module) => {
  require(path.resolve(__dirname, "../../src", module));
});
window.FloorPlanWindowLibrary = FloorPlanParser.parse(
  fs.readFileSync(path.resolve(__dirname, "../../lib/windows.json5"), "utf8"),
);

module.exports = loadedModules;
