require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;

const walls = FloorPlanWalls;
const fixture = (definitions) => ({
  currentConfig: { floors: [{ id: "ground", z0: 0, rooms: definitions }] },
  roomDefinitions: new Map(definitions.map((entry) => [entry.id, entry])),
  partReferenceStack: [],
  references: new Map(),
  currentFloorHeight: 0,
  resolve: FloorPlanGeometry.resolve,
  resolveExpression: FloorPlanGeometry.resolveExpression,
  normalizeGeometry(data) {
    return FloorPlanGeometryDomain.normalizeGeometry(this, data);
  },
  normalizeGeometryAtFloor(data, floor) {
    return FloorPlanGeometryDomain.normalizeGeometryAtFloor(this, data, floor);
  },
});
const height = (limit, x, y) => {
  const [a, b, c, d] = limit.slopes[0];
  return -(a * x + b * y + d) / c;
};
const stair = (from, to, orientation = "longitudinal") => ({
  id: "flight",
  from,
  to,
  orientation,
  classes: "stair-flight",
});
const volume = (solids) =>
  solids.reduce(
    (total, solid) =>
      total +
      Math.abs(
        solid.reduce((sum, face) => {
          const a = face[0];
          for (let i = 1; i < face.length - 1; i++) {
            const b = face[i],
              c = face[i + 1];
            sum +=
              a[0] * (b[1] * c[2] - b[2] * c[1]) +
              a[1] * (b[2] * c[0] - b[0] * c[2]) +
              a[2] * (b[0] * c[1] - b[1] * c[0]);
          }
          return sum;
        }, 0),
      ) /
        6,
    0,
  );

test("underside follows stair ascent for either axis and reversed endpoints", () => {
  for (const [from, to, orientation] of [
    [[0, 0, 1], [1, 2, 3], "longitudinal"],
    [[1, 2, 3], [0, 0, 1], "longitudinal"],
    [[2, 0, 1], [0, 1, 3], "transverse"],
    [[0, 1, 3], [2, 0, 1], "transverse"],
  ]) {
    const plan = fixture([stair(from, to, orientation)]);
    const [limit] = walls.undersideLimits(plan, {
      under: "flight",
      offset: 0.15,
    });
    assert.ok(Math.abs(height(limit, ...from) - (from[2] - 0.15)) < 1e-9);
    assert.ok(Math.abs(height(limit, ...to) - (to[2] - 0.15)) < 1e-9);
  }
});

test("landing and generic overhead volumes use their bottom elevation", () => {
  const plan = fixture([{ id: "slab", pos: [0, 0, 2], size: [3, 2, 0.2] }]);
  const [limit] = walls.undersideLimits(plan, { under: "slab" });
  assert.equal(height(limit, 1, 1), 2);
  const solids = FloorPlanWallGeometry.wallSolids(
    FloorPlanWallGeometry.boxFaces(0, 0, 0, 3, 1, 4),
    [],
    false,
    [limit],
  );
  assert.ok(Math.abs(volume(solids) - 6) < 1e-8);
});

test("partial footprints preserve uncovered wall and overlapping objects use the lowest underside", () => {
  const plan = fixture([
    { id: "a", pos: [0, 0, 2], size: [2, 1, 0] },
    { id: "b", pos: [1, 0, 1], size: [2, 1, 0] },
  ]);
  const face = FloorPlanWallGeometry.boxFaces(0, 0, 0, 4, 1, 4);
  const limits = walls.undersideLimits(plan, { under: ["a", "b"] });
  for (const values of [limits, [...limits].reverse()]) {
    assert.ok(
      Math.abs(
        volume(FloorPlanWallGeometry.wallSolids(face, [], false, values)) - 8,
      ) < 1e-8,
    );
  }
});

test("roof and underside limits both apply and elevations share the same sloping cut", () => {
  const plan = fixture([stair([0, 0, 1], [2, 1, 3], "transverse")]);
  const limits = walls.undersideLimits(plan, { under: "flight" }, 0.1);
  const polygons = FloorPlanWallGeometry.wallElevation(
    {
      from: [0, 0.5],
      to: [2, 0.5],
      thickness: 0.1,
      baseStart: 0,
      baseEnd: 0,
      top: 4,
      undersideLimits: limits,
    },
    [],
    false,
  );
  assert.ok(polygons.flat().some(([x, z]) => x === 0 && z === 1));
  assert.ok(polygons.flat().some(([x, z]) => x === 2 && z === 3));
  const roof = { bounds: limits[0].bounds, slopes: [[0, 0, 1, -2]] };
  const solids = FloorPlanWallGeometry.wallSolids(
    FloorPlanWallGeometry.boxFaces(0, 0, 0, 2, 1, 4),
    [roof],
    false,
    limits,
  );
  assert.ok(Math.abs(volume(solids) - 3.5) < 1e-8);
});

test("unknown references, invalid offsets and rotated volumes report errors", () => {
  const plan = fixture([
    { id: "rotated", pos: [0, 0, 2], size: [2, 1], rotation: 45 },
  ]);
  assert.throws(
    () => walls.undersideLimits(plan, { under: "missing" }),
    /desconhecido/,
  );
  assert.throws(
    () => walls.undersideLimits(plan, { under: [] }),
    /referências/,
  );
  assert.throws(
    () => walls.undersideLimits(plan, { under: "missing", offset: -1 }),
    /offset/,
  );
  assert.throws(
    () => walls.undersideLimits(plan, { under: "rotated" }),
    /sem rotação/,
  );
});

test("stair meshes leave the inclined underside clear instead of filling down to the landing", () => {
  const vm = require("node:vm");
  const fs = require("node:fs");
  const elements = vm.runInNewContext(
    fs.readFileSync("src/views/3d/elements.js", "utf8") +
      "\nFloorPlan3DElements;",
    {
      FloorPlanWalls: walls,
      FloorPlanWallGeometry,
      FloorPlanGeometry,
      FloorPlanColors,
    },
  );
  class BufferGeometry {
    setAttribute(_name, value) {
      this.vertices = value.values;
    }
    computeVertexNormals() {}
  }
  class Float32BufferAttribute {
    constructor(values) {
      this.values = values;
    }
  }
  class Mesh {
    constructor(geometry) {
      this.geometry = geometry;
      this.userData = {};
    }
  }
  for (const definition of [
    stair([0, 0, 1], [1, 2, 3]),
    stair([2, 0, 1], [0, 1, 3], "transverse"),
    { ...stair([0, 0, 1], [1, 1.86, 1 + 7 / 6]), risers: 7 },
    { ...stair([1.86, 0, 1 + 7 / 6], [0, 1, 1], "transverse"), risers: 7 },
  ]) {
    const plan = fixture([definition]);
    const geometry = plan.normalizeGeometry(definition);
    const meshes = [];
    elements.render({
      plan: {},
      THREE: { BufferGeometry, Float32BufferAttribute, Mesh },
      scene: { add: (mesh) => meshes.push(mesh) },
      stairFlights: [geometry],
      stairLandings: [],
      finite: (...values) => values.every(Number.isFinite),
      reportInvalid: () => assert.fail("invalid stair"),
    });
    assert.ok(meshes.length > 1);
    if (definition.risers) {
      assert.equal(meshes.length, definition.risers);
      const top = Math.max(
        ...meshes.flatMap((mesh) =>
          mesh.geometry.vertices.filter((_, i) => i % 3 === 2),
        ),
      );
      assert.ok(Math.abs(top - geometry.z1) < 1e-8);
      const arrival = meshes.at(-1);
      assert.equal(arrival.userData.stairFace, "arrival-riser");
      const bottom = Math.min(
        ...arrival.geometry.vertices.filter((_, i) => i % 3 === 2),
      );
      assert.ok(
        Math.abs(bottom - (geometry.z1 - geometry.h / definition.risers)) <
          1e-8,
      );
    }
    const plane = walls.stairUndersidePlane(geometry);
    for (const mesh of meshes) {
      assert.ok(mesh.geometry.vertices.length > 0);
      for (let i = 0; i < mesh.geometry.vertices.length; i += 3) {
        const [x, y, z] = mesh.geometry.vertices.slice(i, i + 3);
        assert.ok(plane[0] * x + plane[1] * y + z + plane[3] >= -1e-8);
      }
    }
  }
});

const prepare = (source) => {
  const model = FloorPlanModel.fromConfig(source);
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    model,
    currentConfig: model.config,
    errors: [],
    invalidRoomIds: new Set(),
    partReferenceStack: [],
    currentFloorHeight: 0,
    catalog: {},
    walls: new Map(),
    independentWalls: new Map(),
  });
  plan.prepareRoomReferences(model.config);
  return plan;
};

const sideId = (plan, id) =>
  plan.model.coordinateFrame === "cartesian"
    ? id.replace(/-(left|right)$/, (_, side) =>
        side === "left" ? "-right" : "-left",
      )
    : id;

test("active room walls resolve stair parts and independent walls accept overhead objects", () => {
  const fs = require("node:fs");
  const source = FloorPlanParser.parse(
    fs.readFileSync(
      "test/fixtures/archive/cottage-ferraz-cesar-front-gables.json5",
      "utf8",
    ),
  );
  source.walls.push({
    id: "under-test-wall",
    scope: "ground",
    base: { level: 0 },
    top: { under: ["upper-flight", "upper-landing"], offset: 0.1 },
    from: ["upper-flight.x0", "upper-flight.y0"],
    to: ["upper-flight.x0", "upper-landing.y1"],
  });
  const plan = prepare(source);
  assert.deepEqual(
    plan.errors.filter((entry) => entry.category === "wall"),
    [],
  );
  for (const id of ["powder-left", "laundry-left"]) {
    assert.equal(plan.walls.get(sideId(plan, id)).undersideLimits.length, 5);
  }
  const independent = plan.independentWalls.get("under-test-wall");
  assert.equal(independent.undersideLimits.length, 2);
  assert.ok(
    independent.geometryParts.every(
      (part) => part.undersideLimits.length === 2,
    ),
  );
  assert.ok(independent.geometryParts.every((part) => part.solids.length > 0));
  const compound = walls.undersideLimits(plan, { under: "stairs" });
  assert.equal(compound.length, 5);
});

test("invalid room overhead references become located wall errors instead of uncapped walls", () => {
  const plan = prepare({
    ceiling_height: 3,
    rooms: [
      {
        id: "room",
        pos: [0, 0],
        size: [2, 2],
        top: { under: "missing" },
        walls: ["left"],
      },
    ],
  });
  assert.ok(
    plan.errors.some(
      (entry) =>
        entry.category === "wall" && /desconhecido/.test(entry.message),
    ),
  );
  assert.equal(plan.walls.size, 0);
});

test("padding covers perimeter wall thickness without extending slopes into adjacent landings", () => {
  const plan = fixture([
    stair([0, 0, 1], [1, 2, 3]),
    { id: "landing", pos: [0, 2, 3], size: [1, 1, 0] },
  ]);
  const [flight, landing] = walls.undersideLimits(
    plan,
    { under: ["flight", "landing"] },
    0.06,
  );
  assert.equal(flight.bounds[3][3], -2);
  assert.equal(landing.bounds[2][3], 2);
  const faces = FloorPlanWallGeometry.boxFaces(0, 2, 0, 1, 3.06, 4);
  assert.ok(
    Math.abs(
      volume(
        FloorPlanWallGeometry.wallSolids(faces, [], false, [flight, landing]),
      ) - 3.18,
    ) < 1e-8,
  );
});

test("room top accepts the same level and roof forms as independent walls", () => {
  const levelPlan = prepare({
    ceiling_height: 3,
    rooms: [
      {
        id: "room",
        pos: [0, 0],
        size: [2, 2],
        top: { level: 2.4 },
        walls: ["left"],
      },
    ],
  });
  assert.equal(levelPlan.walls.get(sideId(levelPlan, "room-right")).z1, 2.4);
  const roofPlan = prepare({
    ceiling_height: 3,
    roofs: [
      {
        id: "roof",
        type: "gable",
        orientation: "longitudinal",
        pitch: 45,
        z0: 3,
        rectangle: [0, 0, 2, 2],
      },
    ],
    rooms: [
      { id: "room", pos: [0, 0], size: [2, 2], top: "roof", walls: ["left"] },
    ],
  });
  assert.deepEqual(
    roofPlan.errors.filter((entry) => entry.category === "wall"),
    [],
  );
  assert.equal(
    roofPlan.walls.get(sideId(roofPlan, "room-right")).roofOnly,
    true,
  );
  assert.equal(roofPlan.walls.get(sideId(roofPlan, "room-right")).z1, 4);
});

test("direct object IDs and ID lists work for room and independent tops", () => {
  const source = {
    ceiling_height: 3,
    roofs: [
      {
        id: "gable",
        type: "gable",
        orientation: "longitudinal",
        pitch: 45,
        z0: 3,
        rectangle: [0, 0, 2, 2],
      },
    ],
    rooms: [
      { id: "slab", pos: [0, 0, 2], size: [2, 2, 0.2], walls: [] },
      { id: "room", pos: [0, 0], size: [2, 2], top: "slab", walls: ["left"] },
    ],
    walls: [
      {
        id: "direct-wall",
        base: { level: 0 },
        top: ["slab"],
        thickness: 0.1,
        from: [0, 0],
        to: [2, 0],
      },
    ],
  };
  const plan = prepare(source);
  assert.deepEqual(
    plan.errors.filter((entry) => entry.category === "wall"),
    [],
  );
  assert.equal(
    plan.walls.get(sideId(plan, "room-right")).undersideLimits[0].id,
    "slab",
  );
  assert.deepEqual(plan.independentWalls.get("direct-wall").top, ["slab"]);
  assert.equal(height(walls.undersideLimits(plan, "slab")[0], 1, 1), 2);
  const [roof] = walls.undersideLimits(plan, "gable");
  assert.equal(roof.peakZ, 4);
  assert.equal(roof.slopes.length, 2);
  assert.equal(walls.undersideLimits(plan, "roof").length, 0);
});

test("a named roof caps the full thickness of a wall at its lateral edge", () => {
  const plan = prepare({
    ceiling_height: 3,
    roofs: [
      {
        id: "garage-roof",
        type: "gable",
        orientation: "longitudinal",
        pitch: 45,
        z0: 3,
        rectangle: [0, 0, 4, 6.5],
      },
    ],
    rooms: [
      {
        id: "garage",
        pos: [0, 0],
        size: [4, 6.5],
        top: "garage-roof",
        walls: ["right"],
      },
    ],
  });
  const wall = plan.walls.get(sideId(plan, "garage-left"));
  const faces = FloorPlanWallGeometry.boxFaces(
    ...wall.pos,
    ...wall.pos.map((value, index) => value + wall.size[index]),
  );
  const solids = FloorPlanWallGeometry.wallSolids(
    faces,
    [],
    false,
    wall.undersideLimits,
  );
  assert.ok(solids.length > 0);
  for (const point of solids.flat(2)) {
    assert.ok(
      point[2] <=
        3 +
          (plan.model.coordinateFrame === "cartesian"
            ? Math.min(point[0], 4 - point[0])
            : Math.min(-point[0], 4 + point[0])) +
          1e-8,
      `wall protrudes above roof at ${point}`,
    );
  }
});

test("rooms resolve independent wall bounds before walls are normalized", () => {
  const source = {
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [
          {
            id: "room",
            from: ["later.x0", "later.y0 - 1"],
            to: [6, 6, 3],
            walls: [],
          },
        ],
      },
    ],
    walls: [
      {
        id: "later",
        from: ["anchor.x1", 2],
        to: ["x0", "y0 + 2"],
        thickness: 0.2,
        base: { level: 0 },
        top: { level: "room.z1" },
      },
      {
        id: "anchor",
        path: {
          points: [
            [1, 0],
            [1, 4],
            [3, 4],
          ],
        },
        thickness: 0.2,
        base: { level: 0 },
        top: { level: 3 },
      },
    ],
  };
  const plan = prepare(source);
  assert.deepEqual(plan.errors, []);
  const room = plan.getRoomGeometry("room");
  assert.ok(
    Math.abs(
      plan.model.coordinateFrame === "cartesian"
        ? room.x0() - 3
        : room.x1() + 3,
    ) < 1e-9,
  );
  assert.ok(Math.abs(room.y0() - 1) < 1e-9);
  assert.equal(plan.resolve("later.z1"), 3);
  assert.ok(
    Math.abs(
      plan.resolve("anchor.xc") +
        (plan.model.coordinateFrame === "cartesian" ? -2 : 2),
    ) < 1e-9,
  );
  assert.ok(Math.abs(plan.resolve("anchor.w") - 2) < 1e-9);
});

test("wall cycles report a useful error without overflowing the stack", () => {
  const source = {
    rooms: [],
    walls: ["a", "b"].map((id, index) => ({
      id,
      from: [`${index ? "a" : "b"}.x0`, 0],
      to: [2, 2],
      base: { level: 0 },
      top: { level: 3 },
    })),
  };
  const plan = prepare(source);
  assert.ok(
    plan.errors.some((error) =>
      /Referência circular de parede/.test(error.message),
    ),
  );
  assert.ok(plan.errors.every((error) => !/call stack/i.test(error.message)));
});

test("current cottage bedroom resolves the rear knee wall reference", () => {
  const fs = require("node:fs");
  const source = FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/archive/cottage-ferraz-cesar.json5", "utf8"),
  );
  source.floors
    .flatMap((floor) => floor.rooms ?? [])
    .find((room) => room.id === "bedroom-north").from[1] =
    "knee-wall-rear.y0 - 1";
  const plan = prepare(source);
  assert.deepEqual(
    plan.errors.filter((error) => error.id === "bedroom-north"),
    [],
  );
  assert.ok(
    Math.abs(
      plan.getRoomGeometry("bedroom-north").y0() -
        Math.min(
          plan.resolve("knee-wall-rear.y0") - 1,
          plan.resolve("main.y1"),
        ),
    ) < 1e-9,
  );
});

test("declared stair overlaps cap room walls while roofs still govern uncovered spans", () => {
  for (const relation of ["overlaps", "overlays", "both", "none"]) {
    const office = {
      id: "office",
      pos: [0, 0],
      size: [4, 3],
      top: "roofs",
      walls: ["rear"],
    };
    const upper = {
      id: "flight",
      classes: "stair-flight",
      orientation: "transverse",
      from: [0, 2, 1.5],
      to: [2, 3, 2.5],
      walls: [],
    };
    if (["overlaps", "both"].includes(relation)) office.overlaps = ["flight"];
    if (["overlays", "both"].includes(relation)) upper.overlays = ["office"];
    const plan = prepare({
      z0: 0,
      ceiling_height: 3,
      rooms: [office, upper],
      roofs: [
        {
          id: "roof",
          type: "gable",
          orientation: "longitudinal",
          pitch: 45,
          z0: 3,
          rectangle: [0, 0, 4, 3],
        },
      ],
    });
    assert.deepEqual(plan.errors, []);
    const wall = plan.walls.get("office-rear");
    assert.equal(wall.undersideLimits.length, relation === "none" ? 0 : 1);
    if (relation === "none") continue;
    const faces = FloorPlanWallGeometry.boxFaces(
      ...wall.pos,
      ...wall.pos.map((value, index) => value + wall.size[index]),
    );
    const solids = FloorPlanWallGeometry.wallSolids(
      faces,
      walls.roofLimits(plan, plan.currentConfig),
      wall.roofOnly,
      wall.undersideLimits,
    );
    const vertices = solids.flat(2);
    const physical = vertices.map(([x, y, z]) => [
      plan.model.coordinateFrame === "cartesian" ? -x : x,
      y,
      z,
    ]);
    assert.ok(physical.some(([x, , z]) => x < -2.1 && z > 3));
    for (const [x, , z] of physical.filter(([x]) => x > -2 + 1e-8))
      assert.ok(
        z <= 1.5 - x / 2 + 1e-8,
        `${relation}: wall protrudes through stair`,
      );
  }
});

test("slab removes only its concrete volume and preserves walls above, below and in openings", () => {
  const slab = { z: 3, thickness: 0.2, parts: [{ x: 0, y: 0, w: 2, l: 1 }] };
  const source = FloorPlanWallGeometry.boxFaces(0, 0, 0, 2, 1, 5);
  const result = FloorPlanWallGeometry.subtractSlabs([source], [slab]);
  assert.ok(Math.abs(volume(result) - 9.6) < 1e-8);
  assert.equal(result.length, 2);
  const levels = result
    .map((solid) => {
      const zs = solid.flat().map((vertex) => vertex[2]);
      return [Math.min(...zs), Math.max(...zs)];
    })
    .sort((a, b) => a[0] - b[0]);
  assert.deepEqual(levels, [
    [0, 2.8],
    [3, 5],
  ]);
  const cutSlab = {
    ...slab,
    parts: [
      { x: 0, y: 0, w: 0.5, l: 1 },
      { x: 1.5, y: 0, w: 0.5, l: 1 },
    ],
  };
  assert.ok(
    Math.abs(
      volume(FloorPlanWallGeometry.subtractSlabs([source], [cutSlab])) - 9.8,
    ) < 1e-8,
  );
  assert.ok(
    Math.abs(
      volume(FloorPlanWallGeometry.subtractSlabs([source], [slab, slab])) - 9.6,
    ) < 1e-8,
  );
  const beside = FloorPlanWallGeometry.boxFaces(3, 0, 0, 4, 1, 5);
  assert.deepEqual(FloorPlanWallGeometry.subtractSlabs([beside], [slab]), [
    beside,
  ]);
});

test("slab subtraction reuses its intersected solid pieces", () => {
  const originalClipSolid = FloorPlanWallGeometry.clipSolid;
  const source = FloorPlanWallGeometry.boxFaces(0, 0, 0, 4, 1, 3);
  const slab = { z: 2, thickness: 0.2, parts: [{ x: 1, y: 0, w: 2, l: 1 }] };
  let clipCalls = 0;
  FloorPlanWallGeometry.clipSolid = function (...args) {
    clipCalls += 1;
    return originalClipSolid.apply(this, args);
  };
  try {
    const result = FloorPlanWallGeometry.subtractSlabs([source], [slab]);
    assert.ok(result.length > 0);
    assert.equal(clipCalls, 12);
  } finally {
    FloorPlanWallGeometry.clipSolid = originalClipSolid;
  }
});

test("roof-height living walls expose the slab through the full wall thickness", () => {
  const slab = {
    key: "upper",
    z: 3.55,
    thickness: 0.15,
    parts: [
      { x: 0, y: 0, w: 3.7, l: 2.5 },
      { x: 0, y: 2.5, w: 3.7, l: 2.6 },
    ],
  };
  for (const source of [
    FloorPlanWallGeometry.boxFaces(-0.06, 0, 0.45, 0.06, 5.1, 6),
    FloorPlanWallGeometry.boxFaces(0, -0.06, 0.45, 3.7, 0.06, 6),
  ]) {
    const result = FloorPlanWallGeometry.slabWallJunction(
      [source],
      [slab],
      0.12,
    );
    const originalVolume = volume([source]);
    const length = source.flat().some((v) => v[1] === 5.1) ? 5.1 : 3.7;
    assert.ok(
      Math.abs(volume(result.walls) - (originalVolume - length * 0.12 * 0.15)) <
        1e-8,
    );
    assert.ok(
      Math.abs(
        volume(result.extensions.flatMap((entry) => entry.solids)) -
          length * 0.06 * 0.15,
      ) < 1e-8,
    );
    for (const solid of result.walls) {
      const zs = solid.flat().map((v) => v[2]);
      assert.ok(
        Math.max(...zs) <= 3.4 + 1e-8 || Math.min(...zs) >= 3.55 - 1e-8,
      );
    }
  }
});

test("stair contact caps the full wall thickness even when its edge is offset", () => {
  for (const axis of [0, 1]) {
    const source =
      axis === 0
        ? FloorPlanWallGeometry.boxFaces(-0.06, 0, 0, 0.06, 4, 3)
        : FloorPlanWallGeometry.boxFaces(0, -0.06, 0, 4, 0.06, 3);
    const limit = {
      stairWallContact: true,
      bounds:
        axis === 0
          ? [
              [-1, 0, 0, -0.02],
              [1, 0, 0, -1],
              [0, -1, 0, 1],
              [0, 1, 0, -3],
            ]
          : [
              [-1, 0, 0, 1],
              [1, 0, 0, -3],
              [0, -1, 0, -0.02],
              [0, 1, 0, -1],
            ],
      slopes: [[0, 0, 1, -2]],
    };
    const before = JSON.stringify(limit);
    const result = FloorPlanWallGeometry.wallSolids(
      source,
      [],
      false,
      [limit],
      0.12,
    );
    assert.ok(Math.abs(volume(result) - 1.2) < 1e-8);
    for (const point of result.flat(2)) {
      const along = point[1 - axis];
      if (along > 1 + 1e-8 && along < 3 - 1e-8) assert.ok(point[2] <= 2 + 1e-8);
    }
    assert.equal(JSON.stringify(limit), before);
  }
});

test("walls under stairs offset inward on all edges and keep L corners closed", () => {
  const footprints = [{ x: 0, y: 0, w: 2, l: 4 }];
  const source = [
    [0, 0],
    [0, 4],
    [2, 4],
    [2, 0],
  ];
  const before = JSON.stringify(source);
  const inset = walls.insetStairWallPath(source, footprints, 0.12);
  assert.deepEqual(inset, [
    [0.06, 0],
    [0.06, 3.94],
    [1.94, 3.94],
    [1.94, 0],
  ]);
  assert.equal(JSON.stringify(source), before);
  assert.deepEqual(
    walls.insetStairWallPath([...source].reverse(), footprints, 0.12),
    [...inset].reverse(),
  );
  assert.deepEqual(
    walls.insetStairWallPath(
      [
        [1, 0],
        [1, 4],
      ],
      footprints,
      0.12,
    ),
    [
      [1, 0],
      [1, 4],
    ],
  );
});

test("stair wall alignment and inset resolve to the expected face positions", () => {
  for (const [alignment, inset, center] of [
    [undefined, undefined, 0.06],
    ["inside", 0.03, 0.09],
    ["center", 0, 0],
    ["outside", 0, -0.06],
    ["center", "0.01 + 0.02", 0.03],
  ]) {
    const plan = prepare({
      z0: 0,
      ceiling_height: 3,
      rooms: [stair([0, 0, 0], [1.2, 4, 3])],
      walls: [
        {
          id: "enclosure",
          top: "flight",
          base: { level: 0 },
          thickness: 0.12,
          alignment,
          inset,
          from: [0, 0],
          to: [0, 4],
        },
      ],
    });
    assert.deepEqual(plan.errors, []);
    const wall = plan.independentWalls.get("enclosure");
    assert.ok(
      Math.abs(
        wall.path.points[0][0] +
          (plan.model.coordinateFrame === "cartesian" ? -center : center),
      ) < 1e-8,
    );
    const elements = [];
    plan.add = (options) => {
      elements.push(options);
      return { style: {}, dataset: {} };
    };
    FloorPlanWallView.renderIndependentWalls(plan);
    assert.equal(elements.length, 1);
    assert.match(elements[0].classes, /wall-under-stair/);
  }
});

test("invalid stair wall placement options produce wall errors", () => {
  for (const options of [
    { alignment: "invalid" },
    { inset: -0.01 },
    { inset: "missing.z0" },
  ]) {
    const plan = prepare({
      z0: 0,
      ceiling_height: 3,
      rooms: [stair([0, 0, 0], [1.2, 4, 3])],
      walls: [
        {
          id: "enclosure",
          top: "flight",
          base: { level: 0 },
          from: [0, 0],
          to: [0, 4],
          ...options,
        },
      ],
    });
    assert.equal(plan.independentWalls.has("enclosure"), false);
    assert.ok(
      plan.errors.some(
        (error) => error.category === "wall" && error.id === "enclosure",
      ),
    );
  }
});

test("landing enclosure and upper walls share the flight inset and meet at the landing level", () => {
  for (const classes of ["stair-flight", "stair-landing"]) {
    const plan = prepare({
      z0: 0,
      ceiling_height: 3,
      config: { walls: { thickness: 0.12 } },
      rooms: [{ id: "hall", pos: [-1, -1], size: [4, 4, 4], walls: [] }],
      stairs: [
        {
          id: "staircase",
          parts: [
            {
              id: "platform",
              classes,
              pos: [0, 0, 2],
              size: [1.2, 2, classes === "stair-flight" ? 1 : 0],
              walls: ["left", "right", "front", "rear"],
            },
          ],
        },
      ],
      walls: [
        {
          id: "enclosure",
          top: "platform",
          base: { level: 0 },
          path: {
            points: [
              [0, 0],
              [0, 2],
              [1.2, 2],
              [1.2, 0],
            ],
          },
        },
      ],
    });
    assert.deepEqual(plan.errors, []);
    const enclosure = plan.independentWalls.get("enclosure");
    assert.deepEqual(
      enclosure.path.points,
      (plan.model.coordinateFrame === "cartesian" ? 1 : -1) === 1
        ? [
            [0.06, 0],
            [0.06, 1.94],
            [1.14, 1.94],
            [1.14, 0],
          ]
        : [
            [-0.06, 0],
            [-0.06, 1.94],
            [-1.14, 1.94],
            [-1.14, 0],
          ],
    );
    for (const side of ["left", "right", "front", "rear"]) {
      const wall = plan.walls.get(`staircase.platform-${side}`);
      assert.ok(wall, side);
      assert.ok(
        wall.x >=
          (plan.model.coordinateFrame === "cartesian" ? 0 : -1.2) - 1e-8 &&
          wall.y >= -1e-8,
      );
      assert.ok(
        wall.x + wall.w <=
          (plan.model.coordinateFrame === "cartesian" ? 1.2 : 0) + 1e-8 &&
          wall.y + wall.l <= 2 + 1e-8,
      );
      if (classes === "stair-landing") {
        assert.equal(wall.z0, 2);
        assert.equal(
          height(
            enclosure.undersideLimits[0],
            plan.model.coordinateFrame === "cartesian" ? 0.6 : -0.6,
            1,
          ),
          wall.z0,
        );
        assert.equal(wall.basePlane, undefined);
      } else {
        assert.ok(wall.basePlane, "flight walls retain their inclined base");
      }
    }
  }
});

test("central floor z1 raises room walls to the upper slab underside", () => {
  const source = FloorPlanParser.parse(
    require("node:fs").readFileSync(
      "test/fixtures/cottage-left-living.json5",
      "utf8",
    ),
  );
  const plan = prepare(source);
  const floor = plan.currentConfig.floors.find((f) => f.id === "ground-center");
  assert.ok(Math.abs(floor.h - 3.4) < 1e-8);
  const wall = plan.walls.get("master-bedroom-right");
  assert.ok(Math.abs(wall.z1 - 3.51) < 1e-8);
  const [x, y, z] = wall.pos,
    [w, l, h] = wall.size;
  const solids = FloorPlanWallGeometry.wallSolids(
    FloorPlanWallGeometry.boxFaces(x, y, z, x + w, y + l, z + h),
    [],
    false,
    wall.undersideLimits,
    wall.thickness,
    wall.basePlane,
  );
  assert.ok(
    Math.abs(Math.max(...solids.flat(2).map((p) => p[2])) - 3.36) < 1e-8,
  );
});

test("adjacent split-level slabs do not create a second divider inside the bedroom elevation", () => {
  const source = FloorPlanParser.parse(
    require("node:fs").readFileSync(
      "test/fixtures/cottage-left-living.json5",
      "utf8",
    ),
  );
  const plan = prepare(source);
  const office = plan.getRoomGeometry("office");
  const bedroom = plan.getRoomGeometry("master-bedroom");
  assert.ok(Math.abs(office.y1() - bedroom.y0()) < 1e-8);
  for (const side of ["left", "right"]) {
    const wall = plan.walls.get(`master-bedroom-${side}`);
    if (!wall) continue;
    const polygons = FloorPlanWallGeometry.wallElevation(
      {
        from: wall.from.slice(0, 2),
        to: wall.to.slice(0, 2),
        thickness: wall.thickness,
        baseStart: wall.z0,
        baseEnd: wall.z0,
        top: wall.z1,
        undersideLimits: wall.undersideLimits,
      },
      [],
      true,
    );
    const edges = FloorPlanWallGeometry.elevationOutline(polygons);
    const divider = bedroom.y0();
    for (let i = 0; i < edges.length; i += 2) {
      const [a, b] = [edges[i], edges[i + 1]];
      if (Math.abs(a[0] - b[0]) < 1e-8) {
        assert.ok(
          Math.abs(a[0] - divider - 0.06) > 1e-8,
          "no parallel divider at half-wall offset",
        );
      }
    }
    assert.ok(
      polygons.flat().some(([y, z]) => Math.abs(y - divider) < 1e-8 && z > 3),
    );
  }
});

test("plan walls omit only sections under visible stairs", () => {
  const wall = {
    axis: "x",
    undersideLimits: [
      { id: "flight", stairFootprint: { x: 2, y: 0, w: 2, l: 1 } },
    ],
  };
  const part = { pos: [0, 0.4, 0], size: [6, 0.12, 3] };
  const visible = walls.planPartsOutsideStairs(part, wall, new Set(["flight"]));
  assert.deepEqual(
    visible.map(({ pos, size }) => [pos[0], size[0]]),
    [
      [0, 2],
      [4, 2],
    ],
  );
  assert.deepEqual(walls.planPartsOutsideStairs(part, wall, new Set()), [part]);
});

test("a prepared wall retains its slope, landing cap and uncovered height", () => {
  const plan = prepare({
    coordinate_system: "cartesian",
    z0: 0,
    h: 4,
    rooms: [{ id: "hall", pos: [0, 0], size: [2, 6], walls: ["left"] }],
    stairs: [
      {
        id: "stairs",
        parts: [
          stair([0, 0, 1], [1, 2, 2]),
          {
            id: "landing",
            classes: "stair-landing",
            pos: [0, 2, 2],
            size: [1, 2, 0],
          },
        ],
      },
    ],
  });
  assert.deepEqual(plan.errors, []);
  const wall = plan.walls.get("hall-left");
  const topAt = (y) =>
    Math.max(
      ...wall.solids.flatMap((solid) =>
        FloorPlanWallGeometry.clipSolid(
          FloorPlanWallGeometry.clipSolid(solid, [0, -1, 0, y - 0.0001]),
          [0, 1, 0, -y],
        )
          .flat()
          .map(([, , z]) => z),
      ),
    );
  assert.ok(Math.abs(topAt(0.5) - 1.25) < 1e-8);
  assert.ok(Math.abs(topAt(1.5) - 1.75) < 1e-8);
  assert.equal(topAt(3), 2);
  assert.equal(topAt(5), 4);

  const elevation = FloorPlanWallGeometry.wallElevation(
    {
      from: wall.from,
      to: wall.to,
      thickness: wall.thickness,
      baseStart: wall.z0,
      baseEnd: wall.z0,
      top: wall.z1,
      solids: wall.solids,
    },
    [],
    true,
  );
  const vertices = elevation.flat();
  for (const [y, z] of [
    [0, 1],
    [2, 2],
    [6, 4],
  ]) {
    assert.ok(
      vertices.some(
        ([py, pz]) => Math.abs(py - y) < 1e-8 && Math.abs(pz - z) < 1e-8,
      ),
    );
  }
});

test("wall views do not resolve overhead limits or recut wall height", () => {
  const fs = require("node:fs");
  for (const file of ["3d/walls.js", "facade-elevation.js", "facades.js"]) {
    const source = fs.readFileSync(`src/views/${file}`, "utf8");
    assert.doesNotMatch(
      source,
      /FloorPlan(?:Walls|WallGeometry)\.(?:roofLimits|roofLimitsForWall|undersideLimits|wallSolids|wallElevation|roofSection)\(/,
      file,
    );
  }
});

test("independent wall segments are automatically capped under stairs and preserve exposed spans", () => {
  const plan = prepare({
    coordinate_system: "cartesian",
    z0: 0,
    h: 4,
    stairs: [
      {
        id: "stairs",
        parts: [
          stair([0, 0, 1], [1, 2, 2]),
          {
            id: "landing",
            classes: "stair-landing",
            pos: [0, 2, 2],
            size: [1, 2, 0],
          },
        ],
      },
    ],
    walls: [
      {
        id: "divider",
        base: 0,
        path: {
          points: [
            [0.5, 0.2],
            [0.5, 3],
            [3, 3],
          ],
        },
      },
      { id: "fixed", base: 0, top: 3, from: [0.25, 0.2], to: [0.25, 3] },
    ],
  });
  assert.deepEqual(plan.errors, []);
  const [underStairs, acrossLanding] =
    plan.independentWalls.get("divider").geometryParts;
  assert.equal(Math.max(...underStairs.solids.flat(2).map(([, , z]) => z)), 2);
  assert.ok(
    underStairs.solids.flat(2).some(([, y, z]) => y < 1 && z > 1 && z < 1.5),
  );
  assert.ok(acrossLanding.solids.flat(2).some(([x, , z]) => x > 2 && z === 4));
  assert.ok(
    acrossLanding.solids.flat(2).some(([x, , z]) => x < 0.6 && z === 2),
  );
  const [fixed] = plan.independentWalls.get("fixed").geometryParts;
  assert.equal(Math.max(...fixed.solids.flat(2).map(([, , z]) => z)), 3);
});

test("independent stair limits are cached for automatic walls even when empty", (t) => {
  const original = walls.independentStairLimits;
  let calls = 0;
  walls.independentStairLimits = () => {
    calls += 1;
    return [];
  };
  t.after(() => {
    walls.independentStairLimits = original;
  });
  const config = {
    floors: [{ id: "ground", z0: 0, h: 3, rooms: [] }],
    walls: [
      { id: "automatic-a", base: { level: 0 }, from: [0, 0], to: [4, 0] },
      { id: "automatic-b", base: { level: 0 }, from: [0, 1], to: [4, 1] },
    ],
  };
  const plan = {
    currentConfig: config,
    catalog: { walls: { thickness: 0.12 } },
    references: new Map(),
    roomDefinitions: new Map(),
    invalidRoomIds: new Set(),
    errors: [],
    allRoofs: [],
    resolve: Number,
  };

  walls.normalizeRoomWalls(plan, config);

  assert.equal(calls, 1);
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.independentWalls.size, 2);
});

test("automatic wall height reaches the first overhead solid above nominal height", () => {
  const geometry = FloorPlanWallGeometry;
  const limit = (start, end, z) => ({
    peakZ: z,
    bounds: [
      [-1, 0, 0, start],
      [1, 0, 0, -end],
    ],
    slopes: [[0, 0, 1, -z]],
  });
  const solids = geometry.automaticWallSolids(
    (top) => geometry.boxFaces(0, 0, 0, 4, 1, top),
    3,
    [limit(0, 2, 5), limit(1, 3, 4)],
    1,
  );
  const topBetween = (start, end) =>
    Math.max(
      ...solids.flatMap((solid) =>
        geometry
          .clipSolid(geometry.clipSolid(solid, [-1, 0, 0, start]), [
            1,
            0,
            0,
            -end,
          ])
          .flat()
          .map(([, , z]) => z),
      ),
    );
  assert.equal(topBetween(0.2, 0.8), 5);
  assert.equal(topBetween(1.2, 1.8), 4);
  assert.equal(topBetween(3.2, 3.8), 3);
});

test("roof splitting preserves internal, external and cutting plane results", () => {
  const geometry = FloorPlanWallGeometry;
  const part = geometry.boxFaces(0, 0, 0, 2, 2, 2);
  const roofs = [
    { bounds: [[0, 0, 1, -3]], slopes: [] },
    { bounds: [[0, 0, 1, 1]], slopes: [] },
    { bounds: [[1, 0, 0, -1]], slopes: [[0, 0, 1, -1]] },
  ];
  const referenceRoofParts = (source, roofList, roofOnly) => {
    const split = (piece, planes) => {
      let inside = piece;
      const outside = [];
      for (const plane of planes) {
        const next = geometry.clipSolid(inside, plane);
        const remainder = geometry.clipSolid(inside, plane, true);
        if (remainder.length && !(next === inside && remainder === inside))
          outside.push(remainder);
        inside = next;
        if (!inside.length) break;
      }
      return { inside, outside };
    };
    const result = [];
    const previous = [];
    let uncovered = [source];
    roofList.forEach((roof) => {
      const planes = [...roof.bounds, ...roof.slopes];
      const candidate = split(source, planes).inside;
      let additions = candidate.length ? [candidate] : [];
      previous.forEach((earlier) => {
        additions = additions.flatMap((piece) => split(piece, earlier).outside);
      });
      result.push(...additions);
      previous.push(planes);
      uncovered = uncovered.flatMap((piece) => split(piece, roof.bounds).outside);
    });
    return roofOnly ? result : [...result, ...uncovered];
  };

  for (const roofOnly of [false, true]) {
    assert.deepEqual(
      geometry.roofParts(
        part,
        roofs,
        (solid, plane, flip) => geometry.clipSolid(solid, plane, flip),
        roofOnly,
      ),
      referenceRoofParts(part, roofs, roofOnly),
    );
    assert.deepEqual(
      geometry.roofParts(
        part,
        roofs,
        (solid, plane, flip) => geometry.clipSolid(solid, plane, flip),
        roofOnly,
        (solid, plane) => FloorPlanGeometryOperations.splitSolid(solid, plane),
      ),
      referenceRoofParts(part, roofs, roofOnly),
    );
  }

  for (const [plane, expectedCalls] of [
    [[0, 0, 1, -3], 2],
    [[0, 0, 1, 1], 2],
    [[1, 0, 0, -1], 4],
  ]) {
    let calls = 0;
    geometry.roofParts(
      part,
      [{ bounds: [plane], slopes: [] }],
      (solid, currentPlane, flip) => {
        calls += 1;
        return geometry.clipSolid(solid, currentPlane, flip);
      },
      true,
    );
    assert.equal(calls, expectedCalls);
  }
});
