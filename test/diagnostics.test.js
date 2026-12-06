require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../src/config/parser.js");
require("../src/config/catalog.js");
require("../src/models/model.js");
require("../src/models/metrics.js");
require("../src/views/lists.js");
require("../src/exports/text.js");

test("warning presentation handles deprecations, other warnings and source fallback", () => {
  const deprecation = { code: "legacy-coordinate-system", message: "Use cartesian", path: "coordinate_system" };
  const stairs = { code: "stair-path-risers", message: "Ajuste a escada", path: "stairs",
    location: { file: "casa.json5", line: 4, column: 5, path: "stairs[0]" } };
  assert.equal(FloorPlanDiagnostics.warningsTitle([deprecation]), "Avisos de depreciação");
  assert.equal(FloorPlanDiagnostics.warningsTitle([deprecation, stairs]), "Avisos");
  assert.deepEqual(FloorPlanDiagnostics.presentWarning(deprecation), { message: "Use cartesian", source: "coordinate_system" });
  assert.deepEqual(FloorPlanDiagnostics.presentWarning(stairs), { message: "Ajuste a escada", source: "casa.json5:4:5 · stairs[0]" });
});

test("error list and both Markdown exports retain the original source location", (t) => {
  const config = FloorPlanParser.parse('{\n rooms: [{ id: "r", windows: [{ from: "front" }] }]\n}', { filename: "casa.json5" });
  const original = config.rooms[0].windows[0];
  const opening = FloorPlanParser.copyLocation(original, { ...original, from: "r.top" });
  const error = { category: "window", index: 0, opening, message: "Opening position is outside wall r.top" };
  const plan = {
    currentConfig: config, errors: [error], warnings: [], allRooms: [], roomElements: [],
    allRoofs: [], allStairs: [], roomDefinitions: new Map(), roomReferences: new Map(),
    independentWalls: new Map(), communicationResults: [], naturalCommunications: [],
    model: { floors: [] }, roomCount: 0, roomArea: 0,
    formatMeters: String, markdownText: String, asciiLayout: () => "planta",
  };
  const node = () => ({ children: [], textContent: "", append(child) { this.children.push(child); },
    replaceChildren() { this.children = []; } });
  const previousDocument = globalThis.document;
  const previousExport = globalThis.FloorPlanExport;
  t.after(() => { globalThis.document = previousDocument; globalThis.FloorPlanExport = previousExport; });
  globalThis.document = { createElement: node };
  const list = node();
  FloorPlanLists.updateErrorList(plan, list);
  const entry = list.children[0];
  assert.match(entry.textContent, /Janela 1:.*r\.front/);
  assert.match(entry.children[0].textContent, /casa\.json5:2:.*rooms\[0\]\.windows\[0\]/);
  assert.match(entry.children[1].textContent, /r\.front/);
  assert.equal(error.opening.from, "r.top");

  let output = "";
  globalThis.FloorPlanExport = { downloadText: value => { output = value; } };
  t.mock.method(FloorPlanOpenings, "rendered", () => []);
  t.mock.method(FloorPlanTextExport, "asciiLayout", () => "planta");
  for (const method of ["downloadMarkdownLegacy", "downloadMarkdown"]) {
    FloorPlanTextExport[method](plan);
    assert.match(output, /Janela 1/);
    assert.match(output, /r\.front/);
    assert.match(output, /casa\.json5:2:.*rooms\[0\]\.windows\[0\]/);
  }
});
