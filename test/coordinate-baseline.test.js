require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

window.FloorPlanWindowLibrary = FloorPlanParser.parse(
  fs.readFileSync("test/fixtures/lib/windows.json5", "utf8"),
);

const round = (value) => Math.round(value * 1e6) / 1e6 || 0;
const slabArea = (slab) =>
  round(
    slab.parts.reduce((sum, part) => {
      if (!part.polygon) return sum + part.w * part.l;
      const area = part.polygon.reduce((total, point, index) => {
        const next = part.polygon[(index + 1) % part.polygon.length];
        return total + point[0] * next[1] - next[0] * point[1];
      }, 0);
      return sum + Math.abs(area) / 2;
    }, 0),
  );
const prepare = (config, expectedFloorErrors = []) => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  const prepared = plan.prepareProject(config);
  assert.deepEqual(prepared.errors, []);
  assert.deepEqual(
    [...prepared.floorErrors.values()]
      .flat()
      .map((error) => [error.category, error.message]),
    expectedFloorErrors,
  );
  return plan;
};

test("legacy reflection transforms terrain paths and walls", () => {
  const reflected = FloorPlanLegacyCoordinateReflection.reflectX({
    terrain: {
      paths: [
        { id: "drive", edges: { a: [[1, 0], [2, 0]], b: [[1, 1], [2, 1]] } },
      ],
      walls: [
        { id: "fence", type: "fence", edge: [[3, 0], [4, 0]] },
        { id: "wall", x0: 1, x1: 2, y0: 0, y1: 1 },
      ],
    },
  });
  assert.deepEqual(reflected.terrain.paths[0].edges.a, [[-1, 0], [-2, 0]]);
  assert.deepEqual(reflected.terrain.walls[0].edge, [[-3, 0], [-4, 0]]);
  assert.deepEqual(
    [reflected.terrain.walls[1].x0, reflected.terrain.walls[1].x1],
    [-2, -1],
  );
});
// Transitional adapter: express the current internal X axis in physical Cartesian coordinates.
// When the domain itself becomes Cartesian, remove this reflection while keeping the expectations.
const cartesianRoom = (plan, id) => {
  const room = plan.getRoomGeometry(id);
  return [
    id,
    ...[
      ...(plan.model.coordinateFrame === "cartesian"
        ? [room.x0(), room.x1()]
        : [-room.x1(), -room.x0()]),
      room.y0(),
      room.y1(),
      room.z0(),
    ].map(round),
  ];
};

test("Cartesian bounds preserve negative coordinates and asymmetric references", () => {
  const plan = prepare({
    floors: [
      {
        id: "ground",
        z0: 1.25,
        ceiling_height: 3,
        rooms: [
          { id: "west", rectangle: [-7, -3, -2, 1], walls: [] },
          { id: "east", rectangle: [1, -2, 4, 3], walls: [] },
        ],
      },
    ],
  });
  assert.deepEqual(
    ["west", "east"].map((id) => cartesianRoom(plan, id)),
    [
      ["west", -7, -2, -3, 1, 1.25],
      ["east", 1, 4, -2, 3, 1.25],
    ],
  );
});

test("asymmetric terrain grid preserves cadastral elevations", () => {
  const reference = {
    frontStart: { x: 10, y: 20 },
    grading: {
      grid: {
        x: [0, 4],
        rows: [
          { y: 0, z: [1, 3] },
          { y: 6, z: [2, 7] },
        ],
      },
    },
  };
  const at = (x, y) =>
    round(FloorPlanTerrainGeometry.elevationAt(reference, x, y));
  assert.deepEqual(
    [at(10, 20), at(14, 20), at(10, 26), at(14, 26)],
    [1, 3, 2, 7],
  );
});

test("reference plan retains room, stair, slab and placement geometry", () => {
  const source = FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/cottage-left-living.json5", "utf8"),
  );
  const expectedSide =
    FloorPlanCoordinateAdapters.cartesian.coordinateFrame === "cartesian"
      ? "right"
      : "left";
  const plan = prepare(source, [
    [
      "window",
      `Opening position is outside wall master-bathroom.${expectedSide}`,
    ],
  ]);
  assert.deepEqual(
    ["master-bedroom", "east-room", "south-room"].map((id) =>
      cartesianRoom(plan, id),
    ),
    [
      ["master-bedroom", 11, 14.2, 6.3, 10.1, 0.11],
      ["east-room", 4, 8.84, 5.557611, 8.137611, 3.51],
      ["south-room", 4, 7.7, 8.137611, 10.842389, 3.51],
    ],
  );
  const stair = plan
    .getRoomGeometry("main-stairs")
    .normalizedParts.map((part) => [
      part.id,
      ...[
        plan.model.coordinateFrame === "cartesian" ? part.x : -part.x - part.w,
        part.y,
        part.w,
        part.l,
        part.z0,
        part.z1,
      ].map(round),
    ]);
  assert.deepEqual(stair, [
    ["lower-flight", 8.84, 4.1, 1.2, 3.6, 0.45, 2.66],
    ["first-landing", 8.84, 7.7, 1.2, 1.2, 2.66, 2.66],
    ["upper-flight", 10.04, 7.7, 1.2, 1.2, 2.66, 3.51],
  ]);
  assert.deepEqual(
    plan.allSlabs.map((slab) => [slab.floorId, slabArea(slab)]),
    [
      ["ground-center", 58.04],
      ["ground-front", 56.22],
      ["ground-rear", 18],
      ["upper", 69.56847],
    ],
  );
  assert.deepEqual(source.building, {
    anchor: "terrain.front-start",
    position: { x: 4, y: 3 },
    reference: "envelope",
  });
});

test("reference plan resolves rooms and stairs directly in Cartesian coordinates", () => {
  const source = FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/cottage-left-living.json5", "utf8"),
  );
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  const prepared = plan.prepareProject(source, {
    coordinateAdapter: {
      coordinateFrame: "cartesian",
      normalize: (config) => FloorPlanParser.cloneWithMetadata(config),
    },
  });
  assert.deepEqual(prepared.errors, []);
  const bounds = (id) => {
    const room = plan.getRoomGeometry(id);
    return [
      id,
      ...[room.x0(), room.x1(), room.y0(), room.y1(), room.z0()].map(round),
    ];
  };
  assert.deepEqual(["master-bedroom", "east-room", "south-room"].map(bounds), [
    ["master-bedroom", 11, 14.2, 6.3, 10.1, 0.11],
    ["east-room", 4, 8.84, 5.557611, 8.137611, 3.51],
    ["south-room", 4, 7.7, 8.137611, 10.842389, 3.51],
  ]);
  const stair = plan
    .getRoomGeometry("main-stairs")
    .normalizedParts.map((part) => [
      part.id,
      ...[part.x, part.y, part.w, part.l, part.z0, part.z1].map(round),
    ]);
  assert.deepEqual(stair, [
    ["lower-flight", 8.84, 4.1, 1.2, 3.6, 0.45, 2.66],
    ["first-landing", 8.84, 7.7, 1.2, 1.2, 2.66, 2.66],
    ["upper-flight", 10.04, 7.7, 1.2, 1.2, 2.66, 3.51],
  ]);
  assert.deepEqual(
    plan.allSlabs.map((slab) => [slab.floorId, slabArea(slab)]),
    [
      ["ground-center", 58.04],
      ["ground-front", 56.22],
      ["ground-rear", 18],
      ["upper", 69.56847],
    ],
  );
});

test("doors on all four sides retain their Cartesian positions and hinges", () => {
  const doors = [
    { id: "front-door", wall: "front", dx: 1, w: 0.8 },
    { id: "rear-door", wall: "rear", dx: 2, w: 0.8 },
    { id: "left-door", wall: "left", dy: 1, w: 0.8 },
    { id: "right-door", wall: "right", dy: 1, w: 0.8 },
  ];
  const plan = prepare({
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [
          {
            id: "room",
            rectangle: [2, 3, 8, 7],
            walls: ["front", "rear", "left", "right"],
            doors,
          },
        ],
      },
    ],
  });
  const direct = plan.model.coordinateFrame === "cartesian";
  const sides = {
    front: "front",
    rear: "rear",
    left: direct ? "left" : "right",
    right: direct ? "right" : "left",
  };
  const actual = plan.allOpenings.map((door) => [
    door.id,
    sides[door.wall],
    round(direct ? door.x : -door.x - (door.horizontal ? door.w : 0)),
    round(door.y),
    round(door.w),
    round(door.h),
    !direct && door.horizontal
      ? door.hinge === "end"
        ? "start"
        : "end"
      : door.hinge,
  ]);
  assert.deepEqual(actual, [
    ["front-door", "front", 3, 3, 0.8, 2.1, "start"],
    ["rear-door", "rear", 4, 7, 0.8, 2.1, "start"],
    ["left-door", "left", 2, 4, 0.8, 2.1, "start"],
    ["right-door", "right", 8, 4, 0.8, 2.1, "start"],
  ]);
});

test("direct Cartesian model places doors on all four physical sides", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  const prepared = plan.prepareProject(
    {
      floors: [
        {
          id: "ground",
          z0: 0,
          ceiling_height: 3,
          rooms: [
            {
              id: "room",
              rectangle: [2, 3, 8, 7],
              walls: ["front", "rear", "left", "right"],
              doors: [
                { id: "front-door", wall: "front", dx: 1, w: 0.8 },
                { id: "rear-door", wall: "rear", dx: 2, w: 0.8 },
                { id: "left-door", wall: "left", dy: 1, w: 0.8 },
                { id: "right-door", wall: "right", dy: 1, w: 0.8 },
              ],
            },
          ],
        },
      ],
    },
    {
      coordinateAdapter: {
        coordinateFrame: "cartesian",
        normalize: (config) => FloorPlanParser.cloneWithMetadata(config),
      },
    },
  );
  assert.deepEqual(prepared.errors, []);
  assert.deepEqual([...prepared.floorErrors.values()].flat(), []);
  assert.deepEqual(
    plan.allOpenings.map(({ id, wall, x, y, w, hinge }) => [
      id,
      wall,
      round(x),
      round(y),
      round(w),
      hinge,
    ]),
    [
      ["front-door", "front", 3, 3, 0.8, "start"],
      ["rear-door", "rear", 4, 7, 0.8, "start"],
      ["left-door", "left", 2, 4, 0.8, "start"],
      ["right-door", "right", 8, 4, 0.8, "start"],
    ],
  );
});

test("direct Cartesian item and asymmetric roof match physical geometry of historical model", () => {
  const source = {
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [{ id: "room", rectangle: [-7, -3, 2, 4], walls: [] }],
        items: [
          {
            id: "table",
            type: "table",
            pos: [-5, -1],
            size: [2.7, 1.1, 0.75],
            rotation: 37,
          },
        ],
      },
    ],
    roofs: [
      {
        id: "roof",
        type: "gable",
        orientation: "longitudinal",
        base: "room",
        pitch: 30,
        eaves: { left: 0.3, right: 0.8 },
        rake: [0.2, 0.4],
        z0: 3,
      },
    ],
  };
  const historical = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  historical.prepareProject(source, {
    coordinateAdapter: {
      normalize: (config) =>
        FloorPlanLegacyCoordinateReflection.reflectX(config),
    },
  });
  const direct = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  const prepared = direct.prepareProject(source, {
    coordinateAdapter: {
      coordinateFrame: "cartesian",
      normalize: (config) => FloorPlanParser.cloneWithMetadata(config),
    },
  });
  assert.deepEqual(prepared.errors, []);
  assert.deepEqual([...prepared.floorErrors.values()].flat(), []);
  const item = (plan) =>
    plan.normalizeGeometry(
      plan.resolveItemType(plan.allItems.find((entry) => entry.id === "table")),
    );
  const a = item(historical),
    b = item(direct);
  assert.deepEqual(
    [round(-a.x - a.w), round(a.y), round(a.w), round(a.l)],
    [round(b.x), round(b.y), round(b.w), round(b.l)],
  );
  const roof = (plan) =>
    FloorPlanExport.roofMetrics(plan, plan.currentConfig.roofs[0]);
  const oldRoof = roof(historical),
    newRoof = roof(direct);
  assert.deepEqual(
    [
      round(-oldRoof.x1),
      round(-oldRoof.x0),
      round(oldRoof.y0),
      round(oldRoof.y1),
      round(oldRoof.rise),
    ],
    [
      round(newRoof.x0),
      round(newRoof.x1),
      round(newRoof.y0),
      round(newRoof.y1),
      round(newRoof.rise),
    ],
  );
});

test("equivalent legacy and Cartesian definitions retain the same room and opening geometry", () => {
  const source = {
    coordinate_system: "cartesian",
    floors: [
      {
        id: "ground",
        z0: -1,
        ceiling_height: 3,
        rooms: [
          {
            id: "room",
            rectangle: [-7, -3, 2, 4],
            walls: ["front", "rear", "left", "right"],
            doors: [
              { id: "front-door", wall: "front", dx: 1, w: 0.8 },
              { id: "rear-door", wall: "rear", dx: 3, w: 1 },
              { id: "left-door", wall: "left", dy: 2, w: 0.9 },
              { id: "right-door", wall: "right", dy: 4, w: 0.7 },
            ],
          },
        ],
      },
    ],
  };
  const legacy = FloorPlanCoordinates.reflectX(
    FloorPlanModel.normalizeWallSides(source),
  );
  legacy.coordinate_system = "legacy";
  const cartesianPlan = prepare(source);
  const legacyPlan = prepare(legacy);
  assert.deepEqual(
    cartesianRoom(legacyPlan, "room"),
    cartesianRoom(cartesianPlan, "room"),
  );
  const openings = (plan) =>
    plan.allOpenings.map(({ id, wall, x, y, w, h, hinge }) => [
      id,
      wall,
      ...[x, y, w, h].map(round),
      hinge,
    ]);
  assert.deepEqual(openings(legacyPlan), openings(cartesianPlan));
});

test("DXF retains the physical perimeter of a Cartesian room", () => {
  const plan = prepare({
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [
          {
            id: "room",
            rectangle: [2, 3, 8, 7],
            walls: ["front", "rear", "left", "right"],
          },
        ],
      },
    ],
  });
  const tokens = FloorPlanExport.toDxf(plan).trim().split("\n");
  const entities = [];
  let entity;
  for (let index = 0; index < tokens.length; index += 2) {
    const [code, value] = tokens.slice(index, index + 2);
    if (code === "0") {
      entity = { type: value };
      entities.push(entity);
    } else if (entity) entity[code] = value;
  }
  const walls = entities
    .filter((entry) => entry.type === "LINE" && entry["8"] === "WALLS")
    .map((entry) => [
      round(Number(entry["10"])),
      round(Number(entry["20"])),
      round(Number(entry["11"])),
      round(Number(entry["21"])),
    ]);
  const canonical = walls.map(([x1, y1, x2, y2]) => [x1, y1, x2, y2].join(","));
  assert.deepEqual(
    new Set(canonical),
    new Set(
      (plan.model.coordinateFrame === "cartesian"
        ? [
            [2, 3, 8, 3],
            [2, 7, 8, 7],
            [2, 3, 2, 7],
            [8, 3, 8, 7],
          ]
        : [
            [8, 3, 2, 3],
            [8, 7, 2, 7],
            [8, 3, 8, 7],
            [2, 3, 2, 7],
          ]
      ).map((line) => line.join(",")),
    ),
  );
});

test("DXF door geometry respects end hinge, outside swing and a 45-degree angle", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(
    {
      floors: [
        {
          id: "ground",
          z0: 0,
          ceiling_height: 3,
          rooms: [
            {
              id: "room",
              rectangle: [0, 0, 6, 4],
              walls: ["front"],
              doors: [
                {
                  id: "door",
                  wall: "front",
                  dx: 1,
                  w: 1,
                  hinge: "end",
                  opens: "outside",
                  angle: 45,
                },
              ],
            },
          ],
        },
      ],
    },
    { coordinateAdapter: FloorPlanCoordinateAdapters.cartesianDirect },
  );
  const tokens = FloorPlanExport.toDxf(plan).trim().split("\n"),
    entities = [];
  let entity;
  for (let i = 0; i < tokens.length; i += 2) {
    const [code, value] = tokens.slice(i, i + 2);
    if (code === "0") {
      entity = { type: value };
      entities.push(entity);
    } else if (entity) entity[code] = value;
  }
  const arc = entities.find(
    (entry) => entry.type === "ARC" && entry["8"] === "DOORS",
  );
  const doorPanel = entities.find(
    (entry) => entry.type === "LINE" && entry["8"] === "DOORS",
  );
  assert.deepEqual(
    ["10", "20", "40", "50", "51"].map((key) => round(Number(arc[key]))),
    [2, 0, 1, 180, 225],
  );
  assert.deepEqual(
    ["10", "20", "11", "21"].map((key) => round(Number(doorPanel[key]))),
    [2, 0, 1.292893, round(-Math.SQRT1_2)],
  );
});

test("DXF writes direct Cartesian wall coordinates without reflection", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(
    {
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
    },
    {
      coordinateAdapter: {
        coordinateFrame: "cartesian",
        normalize: (config) => FloorPlanParser.cloneWithMetadata(config),
      },
    },
  );
  const tokens = FloorPlanExport.toDxf(plan).trim().split("\n"),
    entities = [];
  let entity;
  for (let i = 0; i < tokens.length; i += 2) {
    const [code, value] = tokens.slice(i, i + 2);
    if (code === "0") {
      entity = { type: value };
      entities.push(entity);
    } else if (entity) entity[code] = value;
  }
  const walls = entities
    .filter((entry) => entry.type === "LINE" && entry["8"] === "WALLS")
    .map((entry) =>
      ["10", "20", "11", "21"].map((key) => round(Number(entry[key]))),
    );
  assert.deepEqual(walls, [
    [-7, -3, 2, -3],
    [-7, 4, 2, 4],
    [-7, -3, -7, 4],
    [2, -3, 2, 4],
  ]);
});
