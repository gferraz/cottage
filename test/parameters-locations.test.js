require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
globalThis.window = globalThis;
const parser = globalThis.FloorPlanParser;
const model = globalThis.FloorPlanModel;

test("metadata copying preserves nested locations and symbol descriptors without sharing structures", () => {
  const source = parser.parse(
    '{\n  parameters: { height: 3 },\n  rooms: [{ id: "room" }]\n}',
    { filename: "copy.json5" },
  );
  const key = Symbol("internal");
  Object.defineProperty(source.rooms[0], key, {
    value: { nested: [1] },
    enumerable: false,
    configurable: true,
  });
  const copy = parser.cloneWithMetadata(source);
  assert.deepEqual(copy, source);
  assert.notEqual(copy.rooms, source.rooms);
  assert.notEqual(copy.rooms[0][key], source.rooms[0][key]);
  assert.equal(
    Object.getOwnPropertyDescriptor(copy.rooms[0], key).enumerable,
    false,
  );
  assert.deepEqual(
    parser.location(copy.parameters, "height"),
    parser.location(source.parameters, "height"),
  );
  assert.deepEqual(
    parser.location(copy.rooms[0]),
    parser.location(source.rooms[0]),
  );
  copy.rooms[0][key].nested.push(2);
  assert.deepEqual(source.rooms[0][key].nested, [1]);
});

test("parameters resolve arithmetic and dependent values before defaults and keep input intact", () => {
  const config = {
    parameters: { thickness: 0.12, height: 3, double: "params.height * 2" },
    config: {
      walls: { thickness: "params.thickness" },
      floors: { h: "params.height" },
    },
    floors: [
      {
        id: "upper",
        z0: "params.double",
        rooms: [{ id: "office", from: [0, 0], to: ["x0 + params.height", 4] }],
      },
    ],
  };
  const original = structuredClone(config);
  const prepared = model.fromConfig(config);
  const normalized = prepared.config;
  assert.equal(normalized.config.walls.thickness, 0.12);
  assert.equal(normalized.floors[0].z0, 6);
  assert.equal(normalized.floors[0].h, 3);
  assert.equal(
    normalized.floors[0].rooms[0].to[0],
    prepared.coordinateFrame === "cartesian" ? "x0 + (3)" : "x0 - (3)",
  );
  assert.deepEqual(config, original);
});

test("parameter cycles, missing parameters and nonnumeric values fail without evaluating code", () => {
  for (const parameters of [
    { a: "params.b", b: "params.a" },
    { a: "params.unknown" },
    { a: "office.x0" },
    { a: "1 / 0" },
    { a: "process.exit()" },
  ])
    assert.throws(() => model.fromConfig({ parameters }));
});

test("domain errors retain file, line and path after defaults and local opening expansion", () => {
  const text =
    '{\n  parameters: { height: 3 },\n  config: { floors: { h: "params.height" } },\n  floors: [{ id: "ground", z0: 0, rooms: [{\n    id: "office",\n    doors: [\n      { from: "left" }\n    ]\n  }] }]\n}';
  const parsed = parser.parse(text, { filename: "house.json5" });
  const prepared = model.fromConfig(parsed);
  const expanded = prepared.config;
  const [opening] = globalThis.FloorPlanOpenings.roomOpenings(
    {},
    expanded.floors[0],
  );
  assert.equal(
    opening.from,
    prepared.coordinateFrame === "cartesian" ? "office.left" : "office.right",
  );
  const location = parser.errorLocation({ opening }, expanded);
  assert.deepEqual(location, {
    file: "house.json5",
    line: 7,
    column: 7,
    path: "floors[0].rooms[0].doors[0]",
  });
  assert.equal(
    parser.errorLocation({ id: "office" }, expanded).path,
    "floors[0].rooms[0]",
  );
  assert.match(parser.formatLocation(location), /house.json5:7:7/);
  assert.equal(JSON.stringify(parsed).includes("house.json5"), false);
});

test("syntax and parameter errors report their source location", () => {
  assert.throws(
    () => parser.parse("{\n floors: [ { id: } ]\n}", { filename: "bad.json5" }),
    /bad.json5:2:.*floors\[0\].id/,
  );
  const config = parser.parse(
    '{\n parameters: {\n   height: "params.height"\n }\n}',
    { filename: "cycle.json5" },
  );
  assert.throws(
    () => model.fromConfig(config),
    /cycle.json5:3:.*parameters.height/,
  );
});

test("parser locations keep exact line and column offsets across many lines", () => {
  const parsed = parser.parse(
    "{\n  first: [\n    { id: 'café' },\n    { id: 'second' },\n  ],\n}",
    { filename: "many-lines.json5" },
  );
  assert.deepEqual(parser.location(parsed), {
    file: "many-lines.json5",
    line: 1,
    column: 1,
    path: "",
  });
  assert.deepEqual(parser.location(parsed, "first"), {
    file: "many-lines.json5",
    line: 2,
    column: 3,
    path: "first",
  });
  assert.deepEqual(parser.location(parsed.first[1]), {
    file: "many-lines.json5",
    line: 4,
    column: 5,
    path: "first[1]",
  });
});

test("the shared schema has no duplicate JSON keys and validates supported room types", () => {
  const assertUniqueKeys = (source) => {
    const objects = [];
    for (let index = 0; index < source.length; index += 1) {
      if (source[index] === "{") {
        objects.push(new Set());
      } else if (source[index] === "}") {
        objects.pop();
      } else if (source[index] === '"') {
        let end = index + 1;
        for (; end < source.length; end += 1) {
          if (source[end] === "\\") end += 1;
          else if (source[end] === '"') break;
        }
        const token = source.slice(index, end + 1);
        let next = end + 1;
        while (/\s/.test(source[next] ?? "")) next += 1;
        if (source[next] === ":" && objects.length) {
          const key = JSON.parse(token);
          assert.ok(
            !objects.at(-1).has(key),
            `Duplicate JSON object key: ${JSON.stringify(key)}`,
          );
          objects.at(-1).add(key);
        }
        index = end;
      }
    }
  };
  assert.throws(
    () => assertUniqueKeys('{"type":"room","type":"stair"}'),
    /Duplicate JSON object key/,
  );
  const schemaSource = fs.readFileSync("src/floor-plan.schema.json", "utf8");
  assertUniqueKeys(schemaSource);
  const schema = JSON.parse(schemaSource);
  assert.equal(schema.properties.paths.type, "array");
  assert.equal(schema.properties.terrain.properties.paths.type, "array");
  assert.deepEqual(schema.properties.terrain.properties.paths.items, {
    $ref: "#/definitions/path",
  });
  const terrainWallItems = schema.properties.terrain.properties.walls.items;
  assert.equal(terrainWallItems.oneOf.length, 2);
  const terrainWallBase = terrainWallItems.oneOf[0].allOf[1];
  assert.deepEqual(terrainWallBase.if, { required: ["base"] });
  assert.deepEqual(terrainWallBase.then.properties.base, { const: "terrain" });
  const genericWall = schema.definitions.wall;
  assert.equal(genericWall.properties.type, undefined);
  assert.equal(genericWall.properties.edge, undefined);
  assert.equal(genericWall.properties.height, undefined);
  assert.deepEqual(terrainWallItems.oneOf[1], {
    $ref: "#/definitions/terrain-fence",
  });
  const terrainFence = schema.definitions["terrain-fence"];
  assert.deepEqual(terrainFence.properties.type, { const: "fence" });
  assert.deepEqual(terrainFence.properties.base, { const: "terrain" });
  const path = schema.definitions.path;
  assert.deepEqual(path.oneOf[0], {
    required: ["edges"],
    not: { required: ["edge"] },
  });
  assert.deepEqual(path.oneOf[1].required, ["edge", "type"]);
  assert.deepEqual(path.oneOf[1].not, { required: ["edges"] });
  for (const definition of [path, terrainFence]) {
    const edgeThickness = definition.allOf[0].then;
    assert.deepEqual(edgeThickness.required, ["thickness"]);
    assert.deepEqual(edgeThickness.properties.thickness.anyOf[0], {
      type: "number",
      exclusiveMinimum: 0,
    });
    assert.deepEqual(edgeThickness.properties.thickness.anyOf[1], {
      type: "string",
      minLength: 1,
    });
  }
  for (const field of ["visible", "z0", "edge", "edges"])
    assert.ok(terrainFence.properties[field], `terrain fence supports ${field}`);
  const roomType = schema.definitions.room.properties.type;
  assert.deepEqual(roomType.enum, [
    "bedroom",
    "bathroom",
    "circulation",
    "storage",
    "social",
    "intimate",
    "service",
    "work",
    "other",
    "outdoor",
    "bay-window",
  ]);
  assert.equal(roomType.enum.includes("unknown-category"), false);
  assert.match(roomType.description, /bay-window/);
  const legacyBayRoof = schema.definitions.room.properties.roof;
  assert.equal(legacyBayRoof.deprecated, true);
  assert.ok(legacyBayRoof.anyOf[1].properties.z0);
  assert.equal(legacyBayRoof.anyOf[1].properties.clearance, undefined);
  assert.equal(schema.definitions.roof.properties.clearance, undefined);
  assert.equal(schema.definitions.roof.additionalProperties, false);
  const stairPartType = schema.definitions["stair-part"].properties.type;
  assert.deepEqual(stairPartType.enum, ["solid-flared"]);
});

test("editor example and active file parse and all schema references exist", () => {
  const schema = JSON.parse(
    fs.readFileSync("src/floor-plan.schema.json", "utf8"),
  );
  const visit = (value) => {
    if (!value || typeof value !== "object") return;
    if (value.$ref) {
      const target = value.$ref
        .slice(2)
        .split("/")
        .reduce(
          (node, key) => node?.[key.replace(/~1/g, "/").replace(/~0/g, "~")],
          schema,
        );
      assert.ok(target, value.$ref);
    }
    Object.values(value).forEach(visit);
  };
  visit(schema);
  for (const file of [
    "test/fixtures/examples/parametros-e-aberturas.json5",
    "test/fixtures/archive/cottage-ferraz-cesar.json5",
  ]) {
    const config = parser.parse(fs.readFileSync(file, "utf8"), {
      filename: file,
    });
    assert.ok(model.fromConfig(config).floors.length);
  }
});
