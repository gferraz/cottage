const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

const prepare = (config) => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(config);
  return plan;
};
const source = () => ({
  floors: [
    {
      id: "upper",
      z0: 3,
      ceiling_height: 3,
      rooms: [
        {
          id: "room",
          pos: [4, 6, 3.2],
          size: [8, 8, 2.8],
          walls: [],
          items: [{ id: "bed", type: "queen-bed", pos: [1, 2] }],
        },
      ],
      items: [{ id: "outside", pos: [0, 0], size: [1, 1, 0.5] }],
    },
  ],
});
const item = (plan, id) => plan.allItems.find((entry) => entry.id === id);
const xFor = (plan, cartesian, legacy) =>
  plan.model.coordinateFrame === "cartesian" ? cartesian : legacy;

test("local item types inherit catalog defaults while overriding only explicit fields", () => {
  const config = {
    "item-types": {
      "water-tank-1000l": {
        label: "Caixa local",
        size: [1.2, 1.2, 0.9],
      },
    },
    floors: [
      {
        id: "attic",
        z0: 6,
        h: 3,
        rooms: [],
        items: [{ id: "tank", type: "water-tank-1000l", pos: [0, 0] }],
      },
    ],
  };
  const plan = prepare(config);
  assert.deepEqual(plan.errors, []);
  const tank = item(plan, "tank");
  assert.equal(tank.label, "Caixa local");
  assert.equal(tank.color, "#1e3a5f");
  assert.equal(tank.classes, "water-tank");
  assert.deepEqual([tank.w, tank.l, tank.h], [1.2, 1.2, 0.9]);
});

test("items crossing another floor are projected based on their geometry", () => {
  const lower = {
    id: "lower",
    z0: 0,
    items: [
      { id: "shaft", pos: [1, 2, 1], size: [0.35, 0.35, 3] },
      { id: "second-shaft", pos: [2, 2, 1], size: [0.3, 0.3, 3] },
    ],
  };
  const upper = { id: "upper", z0: 3, items: [] };
  const plan = {
    currentConfig: { floors: [lower, upper] },
    resolve: (value) => Number(value),
    resolveItemType: (item) => item,
    normalizeGeometryAtFloor: (item) => ({
      z0: item.pos[2],
      z1: item.pos[2] + item.size[2],
    }),
    itemTypes: {},
  };
  const projected = FloorPlanItems.items(plan, upper);
  assert.ok(projected.some((item) => item.id === "shaft"));
  assert.ok(projected.some((item) => item.id === "second-shaft"));
});

test("cross-floor projection geometry is resolved once per source item and floor", () => {
  const itemDefinition = { id: "shaft", pos: [1, 2, 1], size: [1, 1, 3] };
  const lower = { id: "lower", z0: 0, items: [itemDefinition] };
  const middle = { id: "middle", z0: 2, items: [] };
  const upper = { id: "upper", z0: 3, items: [] };
  let resolutions = 0;
  let normalizations = 0;
  const plan = {
    currentConfig: { floors: [lower, middle, upper] },
    projectedItemGeometryCache: new WeakMap(),
    resolve: (value) => Number(value),
    resolveItemType(item) {
      resolutions += 1;
      return item;
    },
    normalizeGeometryAtFloor(item) {
      normalizations += 1;
      return { z0: item.pos[2], z1: item.pos[2] + item.size[2] };
    },
    itemTypes: {},
  };
  assert.ok(FloorPlanItems.items(plan, middle).some((item) => item.id === "shaft"));
  assert.ok(FloorPlanItems.items(plan, upper).some((item) => item.id === "shaft"));
  assert.ok(FloorPlanItems.items(plan, middle).some((item) => item.id === "shaft"));
  assert.equal(resolutions, 1);
  assert.equal(normalizations, 1);
});

test("prepared expanded item lists are reused without sharing mutable arrays", () => {
  const floor = { id: "ground", items: [{ id: "plain", pos: [0, 0], size: [1, 1] }] };
  const plan = {
    currentConfig: { floors: [floor] },
    preparedItemLists: new WeakMap(),
    itemTypes: {},
    resolve: (value) => Number(value),
  };
  const first = FloorPlanItems.items(plan, floor);
  first.push({ id: "caller-only" });
  const second = FloorPlanItems.items(plan, floor);
  assert.deepEqual(second.map((item) => item.id), ["plain"]);
  assert.notEqual(first, second);
});

test("tables resolve chairs after their referenced independent wall is registered", () => {
  const plan = prepare({
    walls: [
      {
        id: "line",
        from: [0, 0],
        to: [4, 0],
        base: { level: 0 },
        top: { level: 3 },
        thickness: 0.2,
      },
    ],
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [],
        items: [
          { id: "table", type: "table", pos: ["line.x0", 1], size: [1.2, 0.8, 0.75] },
        ],
      },
    ],
  });
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.allItems.filter((entry) => entry.type === "chair").length, 6);
  assert.deepEqual(
    plan.preparedProject.floorErrors.get(plan.model.floors[0]),
    [],
  );
});

test("cross-floor items resolve projections after their referenced independent wall is registered", () => {
  const plan = prepare({
    walls: [
      {
        id: "line",
        from: [0, 0],
        to: [4, 0],
        base: { level: 0 },
        top: { level: 3 },
        thickness: 0.2,
      },
    ],
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [],
        items: [
          { id: "shaft", pos: ["line.x0", 1, 0], size: [0.3, 0.3, 3] },
        ],
      },
      { id: "upper", z0: 3, ceiling_height: 3, rooms: [], items: [] },
    ],
  });
  assert.deepEqual(plan.errors, []);
  assert.ok(
    plan.allItems.some(
      (entry) => entry.id === "shaft" && entry.floorId === "upper",
    ),
  );
  assert.deepEqual(
    [...plan.preparedProject.floorErrors.values()].flat(),
    [],
  );
});

test("room position aliases match qualified references before cartesian reflection", () => {
  for (const coordinate_system of [undefined, "cartesian"]) {
    const config = source();
    config.coordinate_system = coordinate_system;
    config.floors[0].rooms[0].items[0].pos = ["xc - 0.8", "y0 + 0.1"];
    const local = prepare(config);
    config.floors[0].rooms[0].items[0].pos = ["room.xc - 0.8", "room.y0 + 0.1"];
    const qualified = prepare(config);
    assert.deepEqual(local.errors, []);
    for (const id of ["bed", "bed-nightstand-left", "bed-nightstand-right"]) {
      assert.ok(item(local, id));
      assert.deepEqual(
        [item(local, id).x, item(local, id).y, item(local, id).z0],
        [item(qualified, id).x, item(qualified, id).y, item(qualified, id).z0],
      );
    }
    assert.deepEqual(
      local.preparedProject.floorErrors.get(local.model.floors[0]),
      [],
    );
  }
});

test("room items inherit room position and elevation and generate accessories without changing the source", () => {
  const config = source();
  const original = structuredClone(config);
  const plan = prepare(config);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(
    plan.preparedProject.floorErrors.get(plan.model.floors[0]),
    [],
  );
  assert.deepEqual(
    [item(plan, "bed").x, item(plan, "bed").y, item(plan, "bed").z0],
    [xFor(plan, 5, -6.6), 8, 3.2],
  );
  assert.equal(item(plan, "bed").floorId, "upper");
  assert.ok(
    Math.abs(item(plan, "bed-nightstand-left").x - xFor(plan, 4.45, -7.15)) <
      1e-8,
  );
  assert.equal(item(plan, "bed-nightstand-right").z0, 3.2);
  assert.equal(item(plan, "outside").x, xFor(plan, 0, -1));
  assert.equal(item(plan, "outside").z0, 3);
  assert.deepEqual(config, original);
  config.floors[0].rooms[0].pos = [10, 12, 4];
  const moved = prepare(config);
  assert.deepEqual(
    [item(moved, "bed").x, item(moved, "bed").y, item(moved, "bed").z0],
    [xFor(moved, 11, -12.6), 14, 4],
  );
  const reloaded = prepare(plan.currentConfig);
  assert.equal(item(reloaded, "bed").x, xFor(reloaded, 5, -6.6));
  assert.equal(reloaded.allItems.length, plan.allItems.length);
});

test("post plinth dimensions resolve in the item context and remain integrated", () => {
  const config = source();
  config.floors[0].items.push({
    id: "porch-post",
    type: "post",
    pos: [1, 2],
    size: [0.15, 0.15, 2.7],
    plinth: { size: [0.22, 0.22, 0.12], color: "#777777" },
  });
  const plan = prepare(config);
  assert.deepEqual(plan.errors, []);
  const post = item(plan, "porch-post");
  assert.deepEqual(
    [post.x, post.y, post.z0, post.w, post.l, post.h],
    [xFor(plan, 1, -2), 2, 3, 0.15, 0.15, 2.7],
  );
  assert.deepEqual(post.plinth, {
    w: 0.22,
    l: 0.22,
    h: 0.12,
    color: "#777777",
  });
  assert.deepEqual(plan.resolveItemType(post).plinth, post.plinth);
});

test("post plinth also accepts explicit w, l and h dimensions", () => {
  const config = source();
  config.floors[0].items.push({
    id: "porch-post-dimensions",
    type: "post",
    pos: [1, 2],
    size: [0.15, 0.15, 2.7],
    plinth: { w: 0.22, l: 0.22, h: 0.12 },
  });
  const plan = prepare(config);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(item(plan, "porch-post-dimensions").plinth, {
    w: 0.22,
    l: 0.22,
    h: 0.12,
    color: "#ffffff",
  });
});

test("local arithmetic and vertical offsets coexist with absolute forward item references", () => {
  const config = source();
  config.parameters = { offset: 0.5 };
  config.floors[0].rooms[0].items = [
    {
      id: "a",
      pos: ["later.x1", "params.offset + 0.5", 0.3],
      size: [1, 1, 0.5],
    },
    { id: "later", pos: [2, 3], size: [1, 1, 0.5] },
    { id: "rect", rectangle: [0, 0, "x0 + 1", "y0 + 1"], h: 0.5 },
    { id: "ends", from: [1, 1], to: [2, 2, 1] },
  ];
  const plan = prepare(config);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(
    [item(plan, "a").x, item(plan, "a").y, item(plan, "a").z0],
    [xFor(plan, 7, -8), 7, 3.5],
  );
  assert.equal(item(plan, "rect").x, xFor(plan, 4, -5));
  assert.equal(item(plan, "rect").w, 1);
  assert.equal(item(plan, "ends").z0, 3.2);
  assert.equal(item(plan, "ends").z1, 4.2);
});

test("implicit and explicit cartesian items match, including rotated items and automatic chairs", () => {
  const config = source();
  config.floors[0].rooms[0].items = [
    { id: "table", type: "table", pos: [1, 2], rotation: 90 },
  ];
  const normal = prepare(config);
  config.coordinate_system = "cartesian";
  const reflected = prepare(config);
  assert.deepEqual(reflected.errors, []);
  for (const entry of normal.allItems) {
    const mirror = reflected.allItems.find(
      (candidate) =>
        candidate.classes === entry.classes &&
        Math.abs(candidate.x + candidate.w / 2 - entry.x - entry.w / 2) <
          1e-8 &&
        Math.abs(candidate.y + candidate.l / 2 - entry.y - entry.l / 2) < 1e-8,
    );
    assert.ok(mirror, entry.id);
    assert.equal(mirror.z0, entry.z0);
  }
  assert.ok(item(reflected, "table-chair-1"));
});

test("single-floor compound rooms use their envelope and nested IDs stay globally unique", () => {
  const config = {
    z0: 0,
    ceiling_height: 3,
    rooms: [
      {
        id: "room",
        walls: [],
        parts: [
          { pos: [2, 3], size: [2, 2] },
          { pos: [4, 3], size: [2, 3] },
        ],
        items: [{ id: "local", pos: [1, 1], size: [0.5, 0.5, 0.5] }],
      },
    ],
  };
  const plan = prepare(config);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(
    [item(plan, "local").x, item(plan, "local").y],
    [xFor(plan, 3, -3.5), 4],
  );
  config.items = [{ id: "local", pos: [0, 0], size: [1, 1] }];
  assert.ok(
    prepare(config).errors.some((error) =>
      error.message.includes("ID global duplicado: local"),
    ),
  );
});

test("room items retain inner wall offsets, alternate coordinates and source diagnostics", () => {
  const config = source();
  const room = config.floors[0].rooms[0];
  room.walls = ["left", "right", "front", "rear"];
  room.items = [{ id: "local", x: 1, y: 1, w: 0.5, l: 0.5, h: 0.5 }];
  const plan = prepare(config);
  const inner = FloorPlanWalls.itemRoomBounds(plan, "room");
  assert.equal(
    item(plan, "local").x,
    plan.model.coordinateFrame === "cartesian"
      ? inner.x0() + 1
      : inner.x1() - 1.5,
  );
  assert.equal(item(plan, "local").y, inner.y0() + 1);
  config.coordinate_system = "cartesian";
  const reflected = prepare(config);
  assert.equal(item(reflected, "local").x, item(plan, "local").x);
  const parsed = FloorPlanParser.parse(
    `{
    z0: 0, ceiling_height: 3,
    rooms: [{id: "r", pos: [0, 0], size: [4, 4, 3],
      items: [{id: "bad", pos: ["missing.x0", 0], size: [1, 1]}]
    }]
  }`,
    { filename: "local.json5" },
  );
  const invalid = prepare(parsed);
  const errors = [...invalid.preparedProject.floorErrors.values()].flat();
  const error = errors.find((error) => error.opening?.id === "bad");
  assert.ok(error);
  assert.equal(
    FloorPlanParser.errorLocation(error, invalid.currentConfig).path,
    "rooms[0].items[0]",
  );
});

test("fogão usa burners para selecionar dimensões e valida valores", () => {
  for (const [burners, size] of [
    [4, [0.65, 0.52, 0.97]],
    [6, [0.681, 0.778, 0.976]],
  ]) {
    const plan = prepare(source());
    const range = plan.resolveItemType({ type: "range", burners });
    assert.deepEqual(range.size, size);
    assert.ok(range.classes.includes(`kitchen-range-${burners}`));
    assert.equal(range.burners, burners);
  }
  const plan = prepare(source());
  assert.throws(
    () => plan.resolveItemType({ type: "range", burners: 5 }),
    /4 ou 6/,
  );
  assert.throws(
    () => plan.resolveItemType({ type: "table", burners: 4 }),
    /fogões/,
  );
});

test("kitchen sink and fridge resolve from types without classes", () => {
  const fs = require("node:fs");
  const config = FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/cottage-left-living.json5", "utf8"),
  );
  const plan = prepare(config);
  for (const [id, type] of [
    ["kitchen-fridge", "fridge"],
    ["kitchen-sink-left", "sink"],
    ["kitchen-sink-right", "sink"],
  ]) {
    assert.equal(item(plan, id)?.type, type);
    assert.equal(item(plan, id)?.classes, undefined);
  }
});
