const fs = require("node:fs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

window.FloorPlanWindowLibrary = FloorPlanParser.parse(
  fs.readFileSync("lib/windows.json5", "utf8"),
);
// Compare physical DXF entities independent of ordering, line direction and
// insignificant floating point differences; retain duplicates and layer names.
const normalize = (dxf) => {
  const tokens = dxf.trim().split("\n");
  const entities = [];
  let entity;
  for (let i = 0; i < tokens.length; i += 2) {
    const [key, value] = tokens.slice(i, i + 2);
    if (key === "0") {
      entity = { type: value };
      entities.push(entity);
    } else if (entity) entity[key] = value;
  }
  return entities
    .filter((entry) => ["LINE", "ARC", "TEXT"].includes(entry.type))
    .map((entry) => {
      const number = (key) => Math.round(Number(entry[key]) * 1e5) / 1e5;
      if (entry.type === "LINE") {
        let a = ["10", "20", "30"].map(number),
          b = ["11", "21", "31"].map(number);
        if (JSON.stringify(a) > JSON.stringify(b)) [a, b] = [b, a];
        return JSON.stringify([entry.type, entry["8"], a, b]);
      }
      if (entry.type === "ARC")
        return JSON.stringify([
          entry.type,
          entry["8"],
          ...["10", "20", "30", "40", "50", "51"].map(number),
        ]);
      return JSON.stringify([
        entry.type,
        entry["8"],
        entry["1"],
        ...["10", "20", "30", "40"].map(number),
      ]);
    })
    .sort();
};
test("archived plans retain Cartesian DXF entities and opening IDs after reload", () => {
  for (const file of [
    "plans/archive/cottage-ferraz-cesar-2-level-floors.json5",
    "test/fixtures/archive/cottage-ferraz-cesar-v1.0.json5",
    "plans/archive/cottage-ferraz-cesar-pisos-livres.json5",
    "test/fixtures/archive/cottage-left-living.json5",
    "plans/archive/kitnets-balneario-camboriu.json5",
  ]) {
    const source = FloorPlanParser.parse(fs.readFileSync(file, "utf8"));
    const make = (input) => {
      const plan = Object.assign(Object.create(FloorPlan.prototype), {
        catalog: FloorPlanCatalog,
      });
      plan.prepareProject(input);
      assert.equal(plan.model.coordinateFrame, "cartesian");
      return {
        config: plan.model.config,
        entities: normalize(FloorPlanExport.toDxf(plan)),
        openings: [...plan.allOpenings, ...plan.allWindows]
          .map((opening) => opening.id)
          .sort(),
      };
    };
    const first = make(source);
    const second = make(first.config);
    assert.deepEqual(second.entities, first.entities, file);
    assert.deepEqual(second.openings, first.openings, file);
  }
});

test("legacy input is converted on loading before Cartesian DXF export", () => {
  const cartesian = {
    coordinate_system: "cartesian",
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [
          {
            id: "room",
            rectangle: [-7, -3, 2, 4],
            walls: ["front", "rear", "left", "right"],
          },
        ],
      },
    ],
  };
  const legacy = FloorPlanCoordinates.reflectX(cartesian);
  legacy.coordinate_system = "legacy";
  const make = (source) => {
    const plan = Object.assign(Object.create(FloorPlan.prototype), {
      catalog: FloorPlanCatalog,
    });
    plan.prepareProject(source);
    assert.equal(plan.model.coordinateFrame, "cartesian");
    return normalize(FloorPlanExport.toDxf(plan));
  };
  assert.deepEqual(make(legacy), make(cartesian));
});
