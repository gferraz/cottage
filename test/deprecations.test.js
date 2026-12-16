require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;
const model = FloorPlanModel;

test("legacy terrain front and rear positions warn at their original fields", () => {
  const config = FloorPlanParser.parse(
    `{
    terrain: {
      front: { position: "top" },
      rear: { position: "bottom" }
    }
  }`,
    { filename: "terrain-position.json5" },
  );
  const warnings = model
    .fromConfig(config)
    .warnings.filter((warning) => warning.code === "terrain-position");
  assert.deepEqual(
    warnings.map((warning) => warning.path),
    ["$.terrain.front.position", "$.terrain.rear.position"],
  );
  assert.ok(
    warnings.every(
      (warning) => warning.location.file === "terrain-position.json5",
    ),
  );
});

test("botton is rejected as a terrain position typo", () => {
  const config = FloorPlanParser.parse(`{
    terrain: { rear: { position: "botton" } }
  }`);
  assert.throws(
    () => model.fromConfig(config),
    /Valor inválido em terrain\.rear\.position: "botton"/,
  );
});

test("current terrain front and rear positions do not warn", () => {
  const config = FloorPlanParser.parse(`{
    terrain: {
      front: { position: "frente" },
      rear: { position: "rear" }
    }
  }`);
  assert.equal(
    model
      .fromConfig(config)
      .warnings.some((warning) => warning.code === "terrain-position"),
    false,
  );
});

test("independent stair overlaps and overlays warn once at their original properties, including parts and defaults", () => {
  const config = FloorPlanParser.parse(
    `{
    config: { stairs: { overlays: ["room"] } },
    stairs: [{ id: "access", overlaps: ["room"], overlays: ["room"],
      parts: [{ id: "run", overlaps: [], overlays: ["room"] }] }],
    floors: [{ id: "ground", stairs: [{ id: "old", overlaps: [] }] }],
    rooms: [{ id: "room", overlaps: ["other"], overlays: ["other"],
      parts: [{ overlaps: ["other"], overlays: ["other"] }] }],
    items: [{ overlaps: ["room"], overlays: ["room"] }]
  }`,
    { filename: "stair-overlaps.json5" },
  );
  const original = JSON.stringify(config);
  const first = model.fromConfig(config);
  const warnings = first.warnings.filter((warning) =>
    ["stair-overlaps", "stair-overlays"].includes(warning.code),
  );
  assert.equal(warnings.length, 6);
  assert.deepEqual(
    warnings.map((warning) => warning.path).sort(),
    [
      "$.config.stairs.overlays",
      "$.floors[0].stairs[0].overlaps",
      "$.stairs[0].overlaps",
      "$.stairs[0].overlays",
      "$.stairs[0].parts[0].overlaps",
      "$.stairs[0].parts[0].overlays",
    ].sort(),
  );
  warnings.forEach((warning) => {
    assert.equal(warning.location.file, "stair-overlaps.json5");
    assert.equal(warning.location.path, warning.path.slice(2));
    assert.match(warning.message, /não tem efeito.*Remova a propriedade/);
  });
  assert.deepEqual(model.fromConfig(first.config).warnings, first.warnings);
  assert.equal(JSON.stringify(config), original);
});

test("room and item overlaps remain current, including legacy room-style stairs and arbitrary parameter names", () => {
  assert.deepEqual(
    model.collectDeprecations({
      parameters: { stairs: { overlaps: 1, overlays: 2 } },
      rooms: [
        {
          id: "stairs",
          classes: "stair-flight",
          overlaps: ["hallway"],
          overlays: ["hallway"],
          parts: [{ overlaps: [], overlays: [] }],
        },
      ],
      items: [{ overlaps: [], overlays: [] }],
      stairs: [{ id: "access", parts: [{}] }],
    }),
    [],
  );
});

test("floor stairs warn at the collection while global stairs and defaults remain current", () => {
  const config = FloorPlanParser.parse(
    `{
    config: { stairs: { width: 1.2 } },
    stairs: [{ id: 'global', pos: [0, 0, 0], size: [1, 3, 3] }],
    floors: [
      { id: 'ground', z0: 0, ceiling_height: 3, stairs: [{ id: 'old', pos: [2, 0, 0], size: [1, 3, 3] }] },
      { id: 'upper', z0: 3, ceiling_height: 3, visible: false, stairs: [] }
    ]
  }`,
    { filename: "old-stairs.json5" },
  );
  const original = JSON.stringify(config);
  const first = model.fromConfig(config);
  assert.equal(first.warnings.length, 4);
  assert.deepEqual(
    first.stairs.map((entry) => entry.stair.id),
    ["global", "old"],
  );
  const stairWarnings = first.warnings.filter(
    (warning) => warning.code === "floor-stairs",
  );
  const heightWarnings = first.warnings.filter(
    (warning) => warning.code === "floor-ceiling-height",
  );
  assert.equal(stairWarnings.length, 2);
  assert.equal(heightWarnings.length, 2);
  stairWarnings.forEach((warning, index) => {
    assert.equal(warning.code, "floor-stairs");
    assert.equal(warning.path, `$.floors[${index}].stairs`);
    assert.equal(warning.location.path, `floors[${index}].stairs`);
    assert.equal(warning.location.file, "old-stairs.json5");
    assert.equal(warning.location.line, index + 5);
    assert.match(warning.message, /stairs na raiz/);
    assert.match(warning.message, /scope/);
  });
  heightWarnings.forEach((warning, index) => {
    assert.equal(warning.path, `$.floors[${index}].ceiling_height`);
    assert.match(warning.message, /Use h/);
  });
  assert.equal(JSON.stringify(config), original);
  assert.deepEqual(model.fromConfig(first.config).warnings, first.warnings);
  assert.deepEqual(
    model.collectDeprecations({
      stairs: [],
      config: { stairs: { width: 1.2 } },
    }),
    [],
  );
});

test("reports original locations, defaults and inactive floors without mutating source", () => {
  const source = FloorPlanParser.parse(
    `{
    config: { floors: { wall_max_height: 3 }, roofs: { eave: 0.4 } },
    floors: [{ id: 'upper', wall_max_height: 2.8, rooms: [
      { id: 'room', top: { under: ['stairs'] } }
    ] }]
  }`,
    { filename: "old.json5" },
  );
  const before = JSON.stringify(source);
  const warnings = model.collectDeprecations(source);
  assert.equal(warnings.length, 4);
  assert.equal(warnings[0].location.file, "old.json5");
  assert.equal(warnings[0].location.line, 2);
  assert.equal(warnings[2].path, "$.floors[0].wall_max_height");
  assert.equal(JSON.stringify(source), before);
});

test("keeps supported alternatives and arbitrary user names free of warnings", () => {
  assert.deepEqual(
    model.collectDeprecations({
      parameters: { wall_max_height: 3, eave: 1 },
      floors: [
        {
          h: 3,
          rooms: [
            { top: 3, doors: [{ wall: "left" }] },
            { top: { under: "stairs", offset: 0.2 } },
          ],
          roofs: [{ eaves: { left: 0.4, right: 0.4 } }],
        },
      ],
    }),
    [],
  );
});

test("reloads preserve original warnings without reporting expanded defaults", () => {
  const first = model.fromConfig({
    config: { roofs: { eave: 0.4 } },
    floors: [{ roofs: [{ id: "a" }, { id: "b" }] }],
  });
  assert.equal(first.warnings.length, 1);
  const reloaded = model.fromConfig({ ...first.config });
  assert.deepEqual(reloaded.warnings, first.warnings);
  assert.equal(
    JSON.stringify(first.config).includes("deprecationWarnings"),
    false,
  );
  assert.deepEqual(model.fromConfig({}).warnings, []);
});

test("legacy opening syntax warns in every supported context with migration and source location", () => {
  for (const type of ["door", "window", "opening"]) {
    const destination = {
      door: "doors",
      window: "windows",
      opening: "openings",
    }[type];
    const entry = `{ openings: [{ type: '${type}', from: 'room.left' }] }`;
    for (const text of [
      entry,
      `{ floors: [${entry}] }`,
      `{ rooms: [${entry}] }`,
      `{ roofs: [${entry}] }`,
    ]) {
      const source = FloorPlanParser.parse(text, { filename: "legacy.json5" });
      const first = model.fromConfig(source);
      assert.equal(first.warnings.length, 2);
      const warning = first.warnings[0];
      assert.equal(warning.code, "opening-type");
      assert.equal(warning.location.file, "legacy.json5");
      assert.match(warning.location.path, /openings\[0\]\.type$/);
      assert.ok(
        warning.message.includes(
          destination === "openings"
            ? "Mantenha"
            : `Mova a entrada para ${destination}`,
        ),
      );
      assert.match(warning.message, /remova type/);
      assert.equal(first.warnings[1].code, "opening-from");
      assert.deepEqual(
        model.fromConfig({ ...first.config }).warnings,
        first.warnings,
      );
    }
  }
});

test("wall references through from are deprecated and wall references are current", () => {
  const warnings = model.collectDeprecations({
    rooms: [{ id: "room", windows: [{ from: "left" }, { wall: "right" }] }],
  });
  assert.deepEqual(
    warnings.map((warning) => [warning.code, warning.path]),
    [["opening-from", "$.rooms[0].windows[0].from"]],
  );
});

test("top-left building anchor warns and recommends front-left", () => {
  const warnings = model.collectDeprecations({
    building: {
      anchor: "bounds.top-left",
      position: { x: 4, y: 3 },
    },
  });
  assert.deepEqual(
    warnings.map((warning) => [warning.code, warning.path]),
    [["building-anchor-top-left", "$.building.anchor"]],
  );
  assert.match(warnings[0].message, /bounds\.front-left/);
  assert.deepEqual(
    model.collectDeprecations({
      building: { anchor: "bounds.front-left", position: { x: 4, y: 3 } },
    }),
    [],
  );
});

test("all old default categories warn even when new defaults override them", () => {
  const source = FloorPlanParser.parse(
    `{ config: {
    openings: { door: { w: 1 }, window: { w: 1 }, opening: { w: 1 }, w: 2 },
    doors: { w: 2 }, windows: { w: 2 }
  } }`,
    { filename: "defaults.json5" },
  );
  const warnings = model.collectDeprecations(source);
  assert.equal(warnings.length, 3);
  for (const [index, category] of ["door", "window", "opening"].entries()) {
    assert.equal(warnings[index].code, "opening-defaults");
    assert.equal(warnings[index].location.path, `config.openings.${category}`);
    assert.match(warnings[index].message, /têm prioridade por propriedade/);
  }
});

test("legacy top roof reports migration to roofs while explicit roof IDs remain supported", () => {
  const warnings = model.collectDeprecations({
    walls: [
      { id: "old", top: "roof" },
      { id: "new", top: "roofs" },
      { id: "specific", top: "main-roof" },
    ],
  });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].code, "top-roof");
  assert.equal(warnings[0].path, "$.walls[0].top");
});

test("top level wrapper warns while direct numeric and expression levels stay current", () => {
  const warnings = model.collectDeprecations({
    walls: [
      { top: { level: 2.66 } },
      { top: 2.66 },
      { top: "upper-rear.z0 - 0.15" },
    ],
  });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].code, "top-level");
});

test("wall base wrapper warns for walls and defaults, while direct levels stay current", () => {
  const warnings = model.collectDeprecations({
    config: { walls: { base: { level: 0 } } },
    walls: [
      { base: { level: "upper.z0" } },
      { base: 0 },
      { base: "upper.z0" },
      { base: "terrain" },
    ],
    roofs: [{ base: { level: 0 } }],
  });
  assert.deepEqual(
    warnings.map((warning) => warning.path),
    ["$.config.walls.base", "$.walls[0].base"],
  );
  assert.ok(warnings.every((warning) => warning.code === "base-level"));
});

test("floor-to-floor openings warn with source location; slab openings are current", () => {
  const config = FloorPlanParser.parse(
    `{ floors: [
    { id: 'ground', z0: 0 },
    { id: 'upper', z0: 3, openings: [{ from: 'upper', to: 'ground', rectangle: [0,0,1,1] }] }
  ] }`,
    { filename: "legacy.json5" },
  );
  const warnings = model.collectDeprecations(config);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].code, "floor-opening");
  assert.equal(warnings[0].location.file, "legacy.json5");
  assert.match(warnings[0].message, /slab\.openings/);
  config.floors[1].slab = {
    openings: [{ parts: [{ rectangle: [0, 0, 1, 1] }] }],
  };
  delete config.floors[1].openings;
  assert.deepEqual(model.collectDeprecations(config), []);
});

test("slabs warns at the original location while slab is current", () => {
  const source = FloorPlanParser.parse(
    `{ floors: [{ id: 'upper', slabs: [{}], slab: {} }] }`,
    { filename: "slab.json5" },
  );
  const warnings = model.collectDeprecations(source);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].code, "floor-slabs");
  assert.equal(warnings[0].location.file, "slab.json5");
  assert.match(warnings[0].message, /slab tem prioridade/);
  assert.deepEqual(
    model.collectDeprecations({ slab: false, floors: [{ slab: {} }] }),
    [],
  );
  const first = model.fromConfig(source);
  assert.deepEqual(model.fromConfig(first.config).warnings, first.warnings);
});
