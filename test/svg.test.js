const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

test("shared SVG factory creates namespaced elements and applies attributes", () => {
  const originalDocument = globalThis.document;
  const attributes = new Map();
  let namespace;
  let name;
  globalThis.document = {
    createElementNS(elementNamespace, elementName) {
      namespace = elementNamespace;
      name = elementName;
      return { setAttribute: (key, value) => attributes.set(key, value) };
    },
  };
  try {
    FloorPlanSvg.create("polygon", {
      class: "terrain-boundary",
      points: "0,0 1,1",
    });
    assert.equal(namespace, "http://www.w3.org/2000/svg");
    assert.equal(name, "polygon");
    assert.deepEqual(
      [...attributes],
      [
        ["class", "terrain-boundary"],
        ["points", "0,0 1,1"],
      ],
    );
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});
