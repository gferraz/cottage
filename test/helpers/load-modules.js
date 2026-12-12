const path = require("node:path");

// The source files are Classic browser scripts: they define globals via
// `window.FloorPlan* = ...` and reference each other as bare identifiers.
// In non-strict CommonJS a bare identifier resolves through `globalThis`,
// so aliasing `window` to the Node global object lets the files load
// unchanged in tests. No DOM modules are loaded here.
globalThis.window = globalThis;

const src = (module) =>
  require(path.resolve(__dirname, "../../src", `${module}.js`));

// Keep this list in the same relative order as src/floor-plan.html.
src("config/parser");
src("models/opening-definitions");
src("models/opening-geometry");
src("models/items");
src("models/floor-features");
src("models/openings");
src("views/openings");
src("models/diagnostics");
src("legacy/coordinate-reflection");
src("config/coordinates");
src("models/expressions");
src("models/geometry-operations");
src("models/wall-geometry");
src("views/facade-geometry");
src("views/layers");
src("models/room-area");
src("models/geometry-box");
src("models/bay-window");
src("models/roof-geometry");
src("models/headroom-analysis");
src("models/communications");
src("models/stair-connectivity");
src("models/stair-path");
src("models/derived-zones");
src("models/overlap-analysis");
src("models/stair-projection");
src("models/stair-headroom");
src("views/stair-headroom");
src("models/stair-access");
src("views/stair-access");
src("models/paths");
src("models/metrics");

src("models/project");
