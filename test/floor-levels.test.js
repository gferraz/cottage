require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("floor levels resolve arithmetic, parameters and forward references without mutating input", () => {
  const source = {
    parameters: { height: 3 },
    floors: [
      { id: "upper-rear", z0: "ground-rear.z0 + params.height" },
      { id: "ground-rear", z0: "base.z0 - 2 * 0.17" },
      { id: "base", z0: 0 },
      { id: "numeric", z0: "3.5" },
      { id: "implicit" },
      { id: "above-implicit", z0: "(implicit.z0 + 1) / 2" },
    ],
  };
  const original = structuredClone(source);
  const model = FloorPlanModel.fromConfig(source);
  assert.deepEqual(
    model.floors.map((floor) => floor.z0),
    [2.66, -0.34, 0, 3.5, undefined, 0.5],
  );
  assert.deepEqual(source, original);
  assert.equal(FloorPlanModel.fromConfig({ z0: "2 * 1.5" }).floors[0].z0, 3);
});

test("floor level dependencies reject cycles, unknown floors, other geometry and invalid arithmetic", () => {
  for (const [floors, pattern] of [
    [[{ id: "a", z0: "a.z0" }], /circular/],
    [
      [
        { id: "a", z0: "b.z0" },
        { id: "b", z0: "a.z0" },
      ],
      /circular/,
    ],
    [[{ id: "a", z0: "missing.z0 + 1" }], /Pavimento desconhecido.*missing/],
    [[{ id: "a", z0: "a.x0" }], /Referência inválida/],
    [[{ id: "a", z0: "1 / 0" }], /Division by zero/],
    [[{ id: "a", z0: "1 +" }], /Invalid geometric expression/],
    [[{ id: "a", z0: Infinity }], /finita/],
  ])
    assert.throws(() => FloorPlanModel.fromConfig({ floors }), pattern);
});

test("floor level errors retain the source file, line and property path", () => {
  const source = FloorPlanParser.parse(
    '{\n floors: [\n { id: "upper", z0: "missing.z0 + 1" }\n ]\n}',
    { filename: "levels.json5" },
  );
  assert.throws(
    () => FloorPlanModel.fromConfig(source),
    (error) => {
      assert.equal(error.location.file, "levels.json5");
      assert.equal(error.location.line, 3);
      assert.equal(error.location.path, "floors[0].z0");
      return true;
    },
  );
});

test("floor z1 overrides inherited height and follows level changes without mutating input", () => {
  const source = {
    config: { floors: { h: 3.06 } },
    floors: [
      { id: "center", z0: 0.11, z1: "upper.z0" },
      { id: "upper", z0: 3.51 },
    ],
  };
  const before = structuredClone(source);
  const model = FloorPlanModel.fromConfig(source);
  assert.ok(Math.abs(model.floors[0].h - 3.4) < 1e-9);
  assert.equal(model.floors[0].z1, 3.51);
  assert.deepEqual(source, before);
  assert.deepEqual(
    FloorPlanModel.fromConfig(model.config).floors,
    model.floors,
  );
  source.floors[0].z0 = -0.23;
  assert.ok(
    Math.abs(FloorPlanModel.fromConfig(source).floors[0].h - 3.74) < 1e-9,
  );
  assert.equal(FloorPlanModel.fromConfig({ z0: 1, z1: 4 }).floors[0].h, 3);
});

test("floor z1 participates in forward dependencies and cycles and rejects explicit height conflicts", () => {
  const model = FloorPlanModel.fromConfig({
    config: { floors: { h: 3 } },
    floors: [
      { id: "a", z0: 0, z1: "b.z1 - 1" },
      { id: "b", z0: 2 },
      { id: "c", z0: "a.z1" },
    ],
  });
  assert.equal(model.floors[0].z1, 4);
  assert.equal(model.floors[2].z0, 4);
  assert.throws(
    () =>
      FloorPlanModel.fromConfig({
        floors: [
          { id: "a", z0: 0, z1: "b.z1" },
          { id: "b", z0: 0, z1: "a.z1" },
        ],
      }),
    /circular/,
  );
  assert.throws(
    () => FloorPlanModel.fromConfig({ z0: 0, z1: 3, h: 3 }),
    /Não combine z1 com h/,
  );
  for (const z1 of [0, -1]) {
    const result = FloorPlanModel.fromConfig({ id: "bad", z0: 0, z1 });
    assert.match(
      FloorPlanValidation.validateFloors(result.config)[0].message,
      /h precisa ser positivo/,
    );
  }
  const source = FloorPlanParser.parse('{id:"bad",z0:0,z1:"missing.z0"}', {
    filename: "tops.json5",
  });
  assert.throws(
    () => FloorPlanModel.fromConfig(source),
    (error) => error.location.path === "z1",
  );
});
