require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;
const validation = globalThis.FloorPlanValidation;
const roof = {
  id: "roof",
  label: "Escritório",
  type: "gable",
  orientation: "longitudinal",
};

test("bay roof clearance validation covers project, floor and legacy room definitions", () => {
  const topLevelRoof = {
    id: "top-bay-roof",
    type: "bay-hipped",
    clearance: 0.4,
  };
  const floorRoof = {
    id: "floor-bay-roof",
    type: "bay-hipped",
    clearance: 0.5,
  };
  const room = {
    id: "bay",
    type: "bay-window",
    roof: { clearance: 0.6 },
  };
  const errors = validation.validateBayRoofClearance({
    roofs: [topLevelRoof],
    floors: [
      {
        roofs: [floorRoof],
        rooms: [room],
      },
    ],
  });

  assert.deepEqual(
    errors.map(({ id, opening }) => [id, opening]),
    [
      ["top-bay-roof", topLevelRoof],
      ["floor-bay-roof", floorRoof],
      ["bay", room],
    ],
  );
  assert.ok(
    errors.every((error) => /remova clearance.*use z0/i.test(error.message)),
  );
  assert.deepEqual(
    validation.validateBayRoofClearance({
      roofs: [{ type: "gable", clearance: 0.4 }],
      floors: [
        { rooms: [{ id: "room", type: "room", roof: { clearance: 0.6 } }] },
      ],
    }),
    [],
  );
});

test("single-floor top-level bay roof clearance is reported once", () => {
  const errors = validation.validateBayRoofClearance({
    id: "single",
    z0: 0,
    h: 3,
    roofs: [
      { id: "bay-roof", type: "bay-hipped", base: "bay", clearance: 0.5 },
    ],
    rooms: [{ id: "bay", type: "bay-window" }],
  });
  assert.deepEqual(
    errors.map(({ id }) => id),
    ["bay-roof"],
  );
});

test("reports windows, doors and passages on removed roof gables", () => {
  for (const type of ["window", "door", "opening"]) {
    const opening = { type, from: "front" };
    const errors = validation.validateRoofOpenings({
      roofs: [{ ...roof, openings: [opening] }],
    });
    assert.equal(errors.length, 1);
    assert.deepEqual(errors[0].opening, opening);
    assert.match(errors[0].message, /Escritório/);
    assert.match(errors[0].message, /essa superfície não existe/);
    assert.match(errors[0].message, /defina uma parede/);
  }
});

test("surface existence follows roof orientation", () => {
  assert.equal(validation.roofOpeningSurfaceError(roof, "left"), null);
  assert.equal(validation.roofOpeningSurfaceError(roof, "roof.right"), null);
  assert.match(validation.roofOpeningSurfaceError(roof, "top"), /não existe/);
  const transverse = { ...roof, orientation: "transverse" };
  assert.equal(validation.roofOpeningSurfaceError(transverse, "front"), null);
  assert.equal(validation.roofOpeningSurfaceError(transverse, "rear"), null);
  assert.match(
    validation.roofOpeningSurfaceError(transverse, "bottom"),
    /não existe/,
  );
  assert.match(
    validation.roofOpeningSurfaceError(transverse, "left"),
    /não existe/,
  );
});

test("validates global and floor roof openings regardless of active floor", () => {
  const errors = validation.validateRoofOpenings({
    roofs: [{ ...roof, openings: [{ from: "rear" }] }],
    floors: [
      { roofs: [{ ...roof, id: "upper-roof", windows: [{ from: "front" }] }] },
    ],
  });
  assert.equal(errors.length, 2);
  assert.equal(errors[1].category, "window");
  assert.equal(errors[1].id, "upper-roof-opening-1");
});

test("handles absent, invalid and foreign roof surfaces and configurations without openings", () => {
  for (const from of [undefined, "ridge", "other.top"]) {
    assert.match(validation.roofOpeningSurfaceError(roof, from), /não existe/);
  }
  assert.deepEqual(validation.validateRoofOpenings({}), []);
  assert.deepEqual(validation.validateRoofOpenings({ roofs: [roof] }), []);
});
