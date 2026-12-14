require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;

test("wall aliases preserve qualified IDs and do not change lateral or unrelated names", () => {
  for (const [external, internal] of [
    ["front", "top"],
    ["rear", "bottom"],
    ["room.front", "room.top"],
    ["room.rear", "room.bottom"],
    ["room.left", "room.left"],
    ["room.right", "room.right"],
    ["front-room", "front-room"],
  ]) {
    assert.equal(FloorPlanCoordinates.internalWall(external), internal);
    assert.equal(FloorPlanCoordinates.publicWall(internal), external);
  }
  assert.equal(FloorPlanCoordinates.internalWall(null), null);
});

test("coordinate state selects the default and prevents repeated reflection", () => {
  const source = {
    coordinate_system: "cartesian",
    rooms: [{ id: "room", pos: [2, 0], size: [3, 2] }],
  };
  const state = FloorPlanCoordinates.readState(source);
  assert.deepEqual(state, { system: "cartesian", normalized: false });
  const adapter = FloorPlanCoordinates.adapterFor(state);
  const normalized = FloorPlanCoordinates.markNormalized(
    FloorPlanCoordinates.normalize(source, state),
    state,
    adapter.coordinateFrame,
  );
  const expected = adapter.coordinateFrame === "cartesian" ? [2, 0] : [-5, 0];
  assert.deepEqual(normalized.rooms[0].pos, expected);
  assert.equal(source.coordinate_system, "cartesian");
  assert.deepEqual(source.rooms[0].pos, [2, 0]);
  assert.deepEqual(FloorPlanCoordinates.readState(normalized), {
    system: "cartesian",
    normalized: true,
  });
  assert.deepEqual(
    FloorPlanCoordinates.normalize(
      normalized,
      FloorPlanCoordinates.readState(normalized),
    ).rooms[0].pos,
    expected,
  );
  assert.equal(
    JSON.stringify(normalized).includes("normalized-coordinate-system"),
    false,
  );
  assert.throws(
    () => FloorPlanCoordinates.readState({ coordinate_system: "invalid" }),
    /Sistema de coordenadas desconhecido/,
  );
});

test("coordinate adapters select the source convention and leave source unchanged", () => {
  assert.equal(
    FloorPlanCoordinates.adapterFor({ system: "cartesian" }),
    FloorPlanCoordinateAdapters.cartesian,
  );
  assert.equal(
    FloorPlanCoordinates.adapterFor({ system: "legacy" }),
    FloorPlanCoordinateAdapters.legacy,
  );
  const source = {
    coordinate_system: "legacy",
    rooms: [{ id: "room", pos: [2, 0], size: [3, 2] }],
  };
  const result = FloorPlanCoordinates.normalize(
    source,
    FloorPlanCoordinates.readState(source),
  );
  assert.deepEqual(
    result.rooms[0].pos,
    FloorPlanCoordinateAdapters.legacy.coordinateFrame === "cartesian"
      ? [-5, 0]
      : [2, 0],
  );
  assert.equal(source.coordinate_system, "legacy");
  assert.notEqual(result.rooms[0], source.rooms[0]);
  assert.throws(
    () => FloorPlanCoordinates.adapterFor({ system: "unknown" }),
    /Sistema de coordenadas desconhecido/,
  );
});

test("an injected adapter is called once and receives symbolic geometry", () => {
  const source = {
    rooms: [{ id: "room", pos: ["params.x", 0], size: [3, 2] }],
  };
  const state = FloorPlanCoordinates.readState(source);
  let calls = 0;
  const adapter = {
    normalize(config) {
      calls++;
      assert.equal(config.rooms[0].pos[0], "params.x");
      return FloorPlanParser.cloneWithMetadata(config);
    },
  };
  const result = FloorPlanCoordinates.markNormalized(
    FloorPlanCoordinates.normalize(source, state, adapter),
    state,
  );
  assert.equal(
    FloorPlanCoordinates.normalize(
      result,
      FloorPlanCoordinates.readState(result),
      adapter,
    ),
    result,
  );
  assert.equal(calls, 1);
});

test("transitional X boundary resolves both bounds and terrain placement", () => {
  const ref = { x0: () => -8, x1: () => -3, xc: () => -5.5 };
  const bounds = { x0: -10, x1: -2 };
  assert.deepEqual(
    ["x0", "xc", "x1"].map((field) =>
      FloorPlanCoordinates.authoredX(ref, "cartesian", field),
    ),
    [3, 5.5, 8],
  );
  assert.deepEqual(
    ["x0", "xc", "x1"].map((field) =>
      FloorPlanCoordinates.terrainX(ref, bounds, 4, "cartesian", field),
    ),
    [5, 7.5, 10],
  );
  assert.deepEqual(
    ["x0", "xc", "x1"].map((field) =>
      FloorPlanCoordinates.terrainX(ref, bounds, 4, "legacy", field),
    ),
    [6, 8.5, 11],
  );
});

test("input and internal coordinate frames determine whether X differs", () => {
  assert.equal(FloorPlanCoordinates.axesDiffer("cartesian", "legacy"), true);
  assert.equal(FloorPlanCoordinates.axesDiffer("legacy", "cartesian"), true);
  assert.equal(
    FloorPlanCoordinates.axesDiffer("cartesian", "cartesian"),
    false,
  );
  assert.equal(FloorPlanCoordinates.axesDiffer("legacy", "legacy"), false);
});

test("reflection records the resulting X anchor for rotated positions", () => {
  const source = {
    items: [{ id: "table", pos: [2, 1], size: [3, 1], rotation: 30 }],
  };
  const result = FloorPlanCoordinates.reflectX(source);
  assert.deepEqual(result.items[0].pos, [-5, 1]);
  assert.equal(result.items[0][FloorPlanCoordinates.positionAnchorX], "max");
  assert.equal(
    source.items[0][FloorPlanCoordinates.positionAnchorX],
    undefined,
  );
});

test("Symbolic reflection preserves local origins, asymmetric insets and roof defaults", () => {
  const config = {
    config: {
      roofs: {
        eaves: { left: "params.a", right: "params.b", pitch: 30 },
        rake: [0.1, 0.4],
      },
    },
    zones: [
      { id: "box", rectangle: [2, 1, "x0 + 4", "y0 + 6"] },
      { id: "inside", inset: ["box", "params.a", 0, "params.b", 0] },
    ],
    roofs: [
      { id: "a", base: "box", orientation: "longitudinal" },
      { id: "b", base: "box", orientation: "transverse" },
    ],
  };
  const result = FloorPlanCoordinates.reflectX(config);
  assert.deepEqual(result.zones[0].rectangle, [-6, 1, -2, "y0 + 6"]);
  assert.deepEqual(result.zones[1].inset, [
    "box",
    "params.b",
    0,
    "params.a",
    0,
  ]);
  assert.deepEqual(result.roofs[0].eaves, {
    left: "params.b",
    right: "params.a",
    pitch: 30,
  });
  assert.deepEqual(result.roofs[1].eaves, {
    left: "params.a",
    right: "params.b",
    pitch: 30,
  });
  assert.deepEqual(result.roofs[1].rake, [0.4, 0.1]);
  const roundtrip = FloorPlanCoordinates.reflectX(result);
  assert.deepEqual(
    roundtrip.zones,
    config.zones.map((zone, i) =>
      i ? zone : { ...zone, rectangle: [2, 1, 6, "y0 + 6"] },
    ),
  );
  assert.deepEqual(roundtrip.roofs[0].eaves, config.config.roofs.eaves);
});
