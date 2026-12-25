require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;
const model = globalThis.FloorPlanModel;

test("roof and floor defaults cover global and floor roofs without mutating input", () => {
  const source = {
    config: {
      roofs: { type: "gable", pitch: 51, eave: 0.5, rake: 0.5 },
      floors: { h: 3 },
    },
    roofs: [{ id: "main", eave: 0 }],
    floors: [
      { id: "ground", roofs: [{ id: "porch", pitch: 30, rake: [0, 1] }] },
      { id: "upper", h: 2.5 },
    ],
  };
  const original = structuredClone(source);
  const result = model.fromConfig(source);
  assert.equal(result.config.roofs[0].type, "gable");
  assert.equal(result.config.roofs[0].eave, 0);
  assert.equal(result.floors[0].h, 3);
  assert.equal(result.floors[1].h, 2.5);
  assert.equal(result.floors[0].roofs[0].pitch, 30);
  assert.deepEqual(
    result.floors[0].roofs[0].rake,
    result.coordinateFrame === "cartesian" ? [0, 1] : [1, 0],
  );
  assert.deepEqual(source, original);
  assert.deepEqual(
    JSON.parse(JSON.stringify(model.applyDefaults(result.config))),
    JSON.parse(JSON.stringify(result.config)),
  );
});

test("legacy single-floor configurations support defaults and existing configs stay compatible", () => {
  const legacy = { rooms: [], config: { floors: { ceiling_height: 3 } } };
  assert.equal(model.fromConfig(legacy).floors[0].h, 3);
  const explicit = {
    floors: [{ id: "ground", h: 3 }],
    roofs: [{ type: "gable", pitch: 45 }],
  };
  assert.equal(model.fromConfig(explicit).floors[0].h, 3);
  const legacyExplicit = model.fromConfig({
    floors: [{ id: "ground", ceiling_height: 3 }],
  });
  assert.equal(legacyExplicit.floors[0].h, 3);
  assert.equal(legacyExplicit.warnings[0].code, "floor-ceiling-height");
});

test("opening defaults merge per property and preserve unspecified catalog settings", () => {
  const plan = {
    catalog: { openings: { door: { w: 0.8, h: 2.1, z0: 0 } } },
    currentConfig: {
      config: { openings: { door: { w: 1, z0: 0 }, window: { h: 1.2 } } },
    },
  };
  const before = structuredClone(plan);
  const values = globalThis.FloorPlanOpeningDefinitions.verticalDefaults(plan);
  assert.deepEqual(values.door, { w: 1, h: 2.1, z0: 0 });
  assert.deepEqual(values.window, { w: 0.9, h: 1.2, z0: 0.9 });
  assert.deepEqual(values.opening, { w: 1, h: 2.1, z0: 0 });
  assert.deepEqual(plan, before);
});

test("h takes precedence over the legacy name, with local settings before defaults", () => {
  const result = model.fromConfig({
    config: { floors: { h: 3, wall_max_height: 4 } },
    floors: [
      { id: "both", h: 2.8, wall_max_height: 5 },
      { id: "legacy", wall_max_height: 2.6 },
      { id: "default" },
    ],
  });
  assert.deepEqual(
    result.floors.map((floor) => floor.h),
    [2.8, 2.6, 3],
  );
  assert.equal(model.fromConfig({ wall_max_height: 2.7 }).floors[0].h, 2.7);
  assert.equal(
    model.fromConfig({ config: { floors: { wall_max_height: 3.2 } } }).floors[0]
      .h,
    3.2,
  );
});

test("invalid h is reported instead of falling back to a valid legacy value", () => {
  for (const h of [0, -1, "invalid"]) {
    const errors = globalThis.FloorPlanValidation.validateFloors({
      z0: 0,
      z1: 3,
      h,
      wall_max_height: 3,
    });
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /h precisa ser positivo/);
  }
  assert.deepEqual(
    globalThis.FloorPlanValidation.validateFloors({ z0: 0, z1: 3, h: 3 }),
    [],
  );
  const legacy = model.fromConfig({ z0: 0, wall_max_height: 3 });
  assert.deepEqual(
    globalThis.FloorPlanValidation.validateFloors(legacy.config),
    [],
  );
});

test("eaves defaults merge per property and local legacy widths still override defaults", () => {
  const source = {
    config: {
      roofs: { pitch: 51, eaves: { left: 0.5, right: 0.6, pitch: 30 } },
    },
    roofs: [{ eaves: { left: 0 } }, { eave: [1, 2] }],
  };
  const result = model.applyDefaults(source);
  assert.deepEqual(result.roofs[0].eaves, { left: 0, right: 0.6, pitch: 30 });
  assert.deepEqual(result.roofs[1].eaves, { left: 1, right: 2, pitch: 30 });
  assert.equal(source.roofs[0].eaves.pitch, undefined);
});

test("terrain wall bases default to terrain and reject explicit alternatives", () => {
  const source = {
    terrain: {
      walls: [
        { id: "site-wall", from: [0, 0], to: [1, 0] },
        { id: "site-wall-explicit", base: "terrain", from: [0, 1], to: [1, 1] },
      ],
    },
  };
  const result = model.applyDefaults(source);
  assert.deepEqual(result.terrain.walls.map((wall) => wall.base), ["terrain", "terrain"]);
  assert.equal(source.terrain.walls[0].base, undefined);
  assert.deepEqual(model.applyDefaults(result), result);
  for (const base of [4, "level", "ground.z0"])
    assert.throws(
      () => model.applyDefaults({ terrain: { walls: [{ id: "invalid", base }] } }),
      /terrain\.walls\[\]\.base deve ser "terrain"/,
    );
});

test("house wall sides preserve the named side for rooms and parts", () => {
  const source = {
    config: { room_wall_sides: "house" },
    floors: [
      {
        rooms: [
          {
            walls: ["front", "left"],
            openings: [{ from: "left" }],
            parts: [{ walls: { right: "virtual", left: "open" } }],
          },
        ],
      },
    ],
  };
  const result = model.applyDefaults(source);
  const [room] = result.floors[0].rooms;
  assert.deepEqual(room.walls, ["front", "left"]);
  assert.deepEqual(room.parts[0].walls, { right: "virtual", left: "open" });
  assert.deepEqual(room.openings, [{ from: "left" }]);
  assert.deepEqual(source.floors[0].rooms[0].walls, ["front", "left"]);
  assert.deepEqual(model.applyDefaults(result), result);
});

test("front and rear aliases preserve legacy walls and openings in both coordinate systems", () => {
  const legacy = {
    rooms: [
      {
        id: "room",
        pos: [0, 0],
        size: [5, 4],
        walls: ["front", "rear", "left"],
        parts: [{ walls: { front: "solid", rear: "open" } }],
        openings: [
          { from: "front", dx: 0.5, w: 1 },
          { from: "room.rear", w: 1 },
        ],
      },
    ],
    openings: [{ from: "room.front", dx: 1, w: 1 }],
    windows: [{ from: "room.rear", w: 1 }],
  };
  const aliases = JSON.parse(
    JSON.stringify(legacy)
      .replaceAll("top", "front")
      .replaceAll("bottom", "rear"),
  );
  const original = structuredClone(aliases);
  for (const coordinate_system of [undefined, "cartesian"]) {
    assert.deepEqual(
      model.fromConfig({ ...aliases, coordinate_system }),
      model.fromConfig({ ...legacy, coordinate_system }),
    );
  }
  assert.deepEqual(aliases, original);
});
