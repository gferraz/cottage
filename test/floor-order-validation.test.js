require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;

test("floor validation accepts descending and equal elevations regardless of storey or declaration order", () => {
  const floors = [
    { id: "upper", z0: 3.51, z1: 6.57, storey: "upper", h: 3.06 },
    { id: "front", z0: 0.45, z1: 3.51, storey: "ground", h: 3.06 },
    { id: "center", z0: 0.11, z1: 3.17, storey: "ground", h: 3.06 },
    { id: "rear", z0: -0.34, z1: 2.72, storey: "ground", h: 3.06 },
    { id: "same-level", z0: -0.34, z1: 2.72, h: 3.06 },
  ];
  const original = structuredClone(floors);
  assert.deepEqual(FloorPlanValidation.validateFloors({ floors }), []);
  assert.deepEqual(
    FloorPlanValidation.validateFloors({ floors: [...floors].reverse() }),
    [],
  );
  assert.deepEqual(floors, original);
});

test("unordered floors still reject non-finite elevations and non-positive ceiling heights", () => {
  const errors = FloorPlanValidation.validateFloors({
    floors: [
      { id: "valid", z0: 4, z1: 7, h: 3 },
      { id: "invalid-level", z0: "invalid", z1: 4, h: 3 },
      { id: "invalid-height", z0: -1, z1: -1, h: 0 },
    ],
  });
  assert.deepEqual(
    errors.map((error) => error.id),
    ["invalid-level", "invalid-height"],
  );
  assert.match(errors[0].message, /z0 precisa ser numérico/);
  assert.match(errors[1].message, /h precisa ser positivo/);
});
