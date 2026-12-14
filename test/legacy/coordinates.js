const { test } = require("node:test");
const assert = require("node:assert/strict");

test("legacy coordinates preserve the old orientation and emit a migration warning", () => {
  const source = {
    coordinate_system: "legacy",
    rooms: [{ id: "room", pos: [2, 0], size: [3, 2] }],
  };
  const model = FloorPlanModel.fromConfig(source);
  const expected = model.coordinateFrame === "cartesian" ? [-5, 0] : [2, 0];
  assert.deepEqual(model.floors[0].rooms[0].pos, expected);
  assert.ok(
    model.warnings.some(
      (warning) => warning.code === "legacy-coordinate-system",
    ),
  );
  assert.deepEqual(
    FloorPlanModel.fromConfig(model.config).floors[0].rooms[0].pos,
    expected,
  );
});
