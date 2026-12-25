const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
require("./helpers/load-modules");

window.FloorPlanWindowLibrary = FloorPlanParser.parse(
  fs.readFileSync("test/fixtures/lib/windows.json5", "utf8"),
);
const create = (bay = {}, projectOptions = {}) => {
  const { roof, ...roomOptions } = bay;
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    ...projectOptions,
    roofs:
      roof === undefined || roof === false
        ? []
        : [
            {
              id: "bay-roof",
              type: "bay-hipped",
              base: "bay",
              z0: 3.45,
              ...(roof === true ? {} : roof),
            },
          ],
    floors: [
      {
        id: "ground",
        z0: 0.45,
        ceiling_height: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          {
            id: "bay",
            type: "bay-window",
            pos: [0.8, 0],
            size: [2.4, 0.6],
            ...roomOptions,
          },
        ],
      },
    ],
  });
  return plan;
};

test("bay-window geometry uses z0 from local and library models", () => {
  const modelId = "test-raised-bay-window";
  const previous = FloorPlanWindowLibrary[modelId];
  FloorPlanWindowLibrary[modelId] = {
    w: 1,
    h: 1.2,
    z0: 1.5,
    sashes: ["fixed"],
  };
  try {
    for (const [id, model] of [
      ["local", { type: "window", w: 1, h: 1.2, z0: 1.5, sashes: ["fixed"] }],
      [modelId, undefined],
    ]) {
      const plan = create(
        { windows: [{ wall: "bay-front", model: id }] },
        {
          config: { windows: { dz: 0.9 } },
          ...(model ? { models: { [id]: model } } : {}),
        },
      );
      const window = plan.allWindows.find((entry) => entry.baySide === "bay-front");
      assert.ok(window, JSON.stringify(plan.errors));
      assert.equal(window.z0, 1.95);
    }
  } finally {
    if (previous === undefined) delete FloorPlanWindowLibrary[modelId];
    else FloorPlanWindowLibrary[modelId] = previous;
  }
});

test("bay window generates exact floor area, three windows and a full-height shared opening", () => {
  const plan = create();
  assert.deepEqual(plan.errors, []);
  assert.deepEqual([...plan.preparedProject.floorErrors.values()].flat(), []);
  const bay = plan.getRoomGeometry("bay");
  assert.ok(Math.abs(bay.area() - 1.08) < 1e-8);
  assert.ok(Math.abs(plan.netRoomAreas.get("bay") - 1.08) < 1e-8);
  assert.equal(bay.w(), 2.4);
  assert.equal(bay.normalizedParts[0].polygon.length, 4);
  assert.deepEqual(
    FloorPlanBayWindow.faces(bay.normalizedParts[0]).map((face) => face.side),
    ["bay-left", "bay-front", "bay-right", "bay-rear"],
  );
  assert.equal(
    [...plan.walls.values()].filter((wall) =>
      wall.sourceRoomIds.includes("bay"),
    ).length,
    3,
  );
  assert.equal(plan.allWindows.length, 3);
  assert.equal(plan.allWindows.filter((window) => window.diagonal).length, 2);
  for (const window of plan.allWindows) {
    assert.equal(window.framing.sill, 0.06);
    assert.equal(window.framing.casing, 0.05);
    assert.equal(
      window.components.filter((part) => part.kind === "glass").length,
      1,
    );
    assert.equal(
      window.components.filter((part) => part.kind === "sill").length,
      1,
    );
    assert.equal(
      window.components.filter((part) => part.kind === "casing").length,
      3,
    );
  }
  const opening = plan.allOpenings.find(
    (opening) => opening.id === "bay-opening-rear",
  );
  assert.equal(opening.to, "living");
  assert.equal(opening.z0, 0.45);
  assert.equal(opening.h, 3);
  assert.ok(Math.abs(opening.w - 2.4) < 1e-8);
  const cuts = FloorPlanWallGeometry.coincidentOpeningCuts(
    plan.walls.get("living-front"),
    [opening],
  );
  assert.equal(cuts.length, 1);
  assert.equal(cuts[0].element, null);
  const slabArea = plan.allSlabs[0].parts.reduce(
    (sum, part) =>
      sum +
      FloorPlanGeometryOperations.area(
        FloorPlanGeometryOperations.footprint(part),
      ),
    0,
  );
  assert.ok(Math.abs(slabArea - 17.08) < 1e-8);
});

test("the cottage plan retains its bay roof in the single top-level roof list", () => {
  const config = FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
  );
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(config);

  const roof = plan.allRoofs.find((entry) => entry.id === "bay-suite-roof");
  assert.ok(roof, "bay-suite-roof remains in the parsed plan");
  assert.equal(roof.type, "bay-hipped");
  assert.equal(roof.base, "bay-suite");
  assert.ok(
    !plan.errors.some((error) => error.id === "bay-suite-roof"),
    "the bay roof resolves without a self-reference",
  );
  assert.equal(FloorPlanBayWindow.roofGeometry(plan, roof).polygons.length, 3);
});

test("the archived and legacy cottage plans keep the fixture bay roof elevation", () => {
  for (const path of [
    "test/fixtures/archive/cottage-left-living.json5",
    "test/fixtures/legacy/site/cottage-left-living.json5",
  ]) {
    const plan = Object.assign(Object.create(FloorPlan.prototype), {
      catalog: FloorPlanCatalog,
    });
    plan.prepareProject(FloorPlanParser.parse(fs.readFileSync(path, "utf8")));
    const roof = plan.allRoofs.find((entry) => entry.id === "bay-suite-roof");
    assert.ok(roof, `${path} contains the bay-suite roof`);
    assert.ok(
      Math.abs(FloorPlanBayWindow.roofGeometry(plan, roof).z0 - 2.54) < 1e-8,
      `${path} resolves the roof to 2.54 m`,
    );
  }
});

test("omitting coordinate_system keeps Cartesian bay 3D geometry", () => {
  const config = (coordinate_system) => ({
    ...(coordinate_system ? { coordinate_system } : {}),
    roofs: [{ id: "bay-roof", type: "bay-hipped", base: "bay", z0: 3 }],
    floors: [
      {
        id: "ground",
        z0: 0,
        h: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          {
            id: "bay",
            type: "bay-window",
            pos: [3.4, 1.4],
            size: [0.6, 2.4],
            facing: "right",
          },
        ],
      },
    ],
  });
  const prepare = (coordinate_system) => {
    const plan = Object.assign(Object.create(FloorPlan.prototype), {
      catalog: FloorPlanCatalog,
    });
    plan.prepareProject(config(coordinate_system));
    const bay = plan.getRoomGeometry("bay").normalizedParts[0];
    const roof = FloorPlanBayWindow.roofGeometry(plan, plan.allRoofs[0]);
    const walls = [...plan.walls.values()].filter((wall) =>
      wall.sourceRoomIds.includes("bay"),
    );
    for (const wall of walls.filter((entry) => entry.axis === "path")) {
      const dx = wall.to[0] - wall.from[0];
      const dy = wall.to[1] - wall.from[1];
      const length = Math.hypot(dx, dy);
      const normal = [-dy / length, dx / length];
      for (const [x, y] of wall.solids.flat(2)) {
        const offset =
          (x - wall.from[0]) * normal[0] + (y - wall.from[1]) * normal[1];
        assert.ok(
          Math.abs(offset) <= wall.thickness / 2 + 1e-8,
          `wall ${wall.id} exceeds its diagonal thickness`,
        );
      }
    }
    return {
      frame: plan.model.coordinateFrame,
      polygon: bay.polygon,
      roof: roof.polygons,
      walls: walls.map(({ id, from, to, solids }) => ({
        id,
        from,
        to,
        thickness: plan.walls.get(id).thickness,
        solids,
      })),
    };
  };

  const implicitCartesian = prepare(undefined);
  const explicitCartesian = prepare("cartesian");
  assert.equal(implicitCartesian.frame, "cartesian");
  assert.deepEqual(implicitCartesian, explicitCartesian);
});

test("bay geometry supports all orientations and angles measured from the facade", () => {
  for (const facing of ["front", "rear", "left", "right"]) {
    const side = facing === "left" || facing === "right";
    const plan = create({
      facing,
      size: side ? [0.6, 2.4] : [2.4, 0.6],
      angle: 60,
    });
    assert.equal(plan.invalidRoomIds.has("bay"), false);
    const expected = 2.4 * 0.6 - 0.36 / Math.tan(Math.PI / 3);
    assert.ok(Math.abs(plan.getRoomGeometry("bay").area() - expected) < 1e-8);
  }
  for (const angle of [0, 90, -1])
    assert.equal(create({ angle }).invalidRoomIds.has("bay"), true);
  assert.equal(create({ size: [1, 0.6] }).invalidRoomIds.has("bay"), true);
});

test("window list overrides each generated face and validates dimensions", () => {
  const plan = create({
    windows: [
      {
        from: "bay-front",
        model: "cottage-fixed",
        h: 1,
        dz: 0.7,
        glazing: { columns: 2, rows: 1 },
      },
    ],
  });
  const front = plan.allWindows.find(
    (window) => window.baySide === "bay-front",
  );
  assert.equal(front.windowType, "fixed");
  assert.ok(Math.abs(front.z0 - 1.15) < 1e-8);
  assert.equal(front.h, 1);
  assert.deepEqual(front.glazing, { columns: 2, rows: 1 });
  assert.equal(plan.allWindows.length, 3);
  const invalid = create({ windows: [{ from: "bay-front", w: 5 }] });
  assert.ok(
    [...invalid.preparedProject.floorErrors.values()]
      .flat()
      .some((error) => /fora da face/.test(error.message)),
  );
  assert.throws(
    () => create({ windows: [{ from: "front", w: 0.9 }] }),
    /Face inválida.*bay-front/,
  );
});

test("empty corners of a bay envelope do not collide or contribute floor area", () => {
  const plan = create();
  const part = plan.getRoomGeometry("bay").normalizedParts[0];
  const corner = { x: 0.8, y: 0, w: 0.1, l: 0.1 };
  const result = FloorPlanOverlapAnalysis.analyze({
    rooms: [
      { id: "bay", parts: [part] },
      { id: "corner", parts: [corner] },
    ],
  });
  assert.deepEqual(result.errors, []);
});

test("cottage suite bay prepares on the right side with a shared opening", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(
    FloorPlanParser.parse(
      fs.readFileSync("test/fixtures/cottage-left-living.json5", "utf8"),
    ),
  );
  assert.deepEqual(plan.errors, []);
  const errors = [...plan.preparedProject.floorErrors.values()].flat();
  assert.deepEqual(
    errors.filter((error) => error.opening?.bayRoomId === "bay-suite"),
    [],
  );
  assert.equal(
    plan.allWindows.filter((window) => window.roomId === "bay-suite").length,
    3,
  );
  assert.equal(
    plan.allOpenings.find((opening) => opening.id === "bay-suite-opening-rear")
      .to,
    "master-bedroom",
  );
  const roof = plan.allRoofs.find((entry) => entry.id === "bay-suite-roof");
  assert.ok(
    Math.abs(FloorPlanBayWindow.roofGeometry(plan, roof).z0 - 2.54) < 1e-8,
  );
});

test("an explicit bay-hipped roof produces three planes and exterior eaves", () => {
  assert.equal(create().allRoofs.length, 0);
  assert.equal(create({ roof: false }).allRoofs.length, 0);
  for (const facing of ["front", "rear", "left", "right"]) {
    const side = ["left", "right"].includes(facing);
    const plan = create({
      facing,
      size: side ? [0.6, 2.4] : [2.4, 0.6],
      roof: true,
    });
    assert.deepEqual(plan.errors, []);
    const [roof] = plan.allRoofs;
    assert.equal(roof.id, "bay-roof");
    assert.equal(roof.floorId, "ground");
    assert.equal(roof.thickness, 0.12);
    const g = FloorPlanBayWindow.roofGeometry(plan, roof);
    assert.equal(g.polygons.length, 3);
    // Facade depth filtering needs the nominal support span, without eaves.
    const nominal = plan.getRoomGeometry("bay").nominalGeometry;
    assert.deepEqual(
      [g.baseX0, g.baseX1, g.baseY0, g.baseY1],
      [nominal.x, nominal.x + nominal.w, nominal.y, nominal.y + nominal.l],
    );
    assert.ok(Math.abs(g.z0 - 3.45) < 1e-8);
    assert.ok(Math.abs(g.peakZ - g.z0 - 0.6 * Math.tan(Math.PI / 6)) < 1e-8);
    assert.ok(Math.abs(g.minZ - g.z0 + 0.15 * Math.tan(Math.PI / 6)) < 1e-8);
    const footprint = plan.getRoomGeometry("bay").normalizedParts[0].polygon;
    for (const point of g.polygons.flat()) {
      const normal = g.nominalBounds[3];
      assert.ok(
        normal[0] * point[0] + normal[1] * point[1] + normal[3] <= 1e-8,
        "no overhang through the house",
      );
    }
    const roofArea = g.polygons.reduce(
      (sum, polygon) => sum + FloorPlanGeometryOperations.area(polygon),
      0,
    );
    assert.ok(roofArea > FloorPlanGeometryOperations.area(footprint));
    assert.ok(
      Math.abs(g.surfaceArea - roofArea / Math.cos(Math.PI / 6)) < 1e-8,
    );
    const surfaces = FloorPlanRoofGeometry.intersectingSurfaces(plan);
    assert.equal(surfaces[0].polygons.length, 3);
    const walls = [...plan.walls.values()].filter((wall) =>
      wall.sourceRoomIds.includes("bay"),
    );
    assert.ok(walls.every((wall) => wall.undersideLimits.length === 1));
    assert.ok(walls.every((wall) => Math.abs(wall.z1 - g.peakZ) < 1e-8));
    // The connecting opening fits below the low roof edge.
    assert.ok(
      Math.abs(
        plan.allOpenings.find((opening) => opening.baySide === "bay-rear").h -
          3,
      ) < 1e-8,
    );
    assert.ok(plan.allWindows.every((window) => window.z1 < g.z0));
  }
});

test("legacy room-level bay roof migrates into the floor roof collection", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    floors: [
      {
        id: "ground",
        z0: 0,
        h: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          {
            id: "bay",
            type: "bay-window",
            pos: [0.8, 0],
            size: [2.4, 0.6],
            roof: true,
          },
        ],
      },
    ],
  });

  assert.deepEqual(plan.errors, []);
  assert.deepEqual([...plan.preparedProject.floorErrors.values()].flat(), []);
  assert.equal(plan.allRoofs.length, 1);
  assert.equal(plan.allRoofs[0].id, "bay-roof");
  assert.equal(plan.allRoofs[0].type, "bay-hipped");
  assert.ok(Number.isFinite(plan.allRoofs[0].z0));
  assert.ok(Math.abs(plan.allRoofs[0].z0 - 2.3) < 1e-8);
  const normalizedRoof = plan.currentConfig.floors[0].roofs[0];
  assert.equal(
    Object.keys(normalizedRoof).includes("__legacyBayRoofZ0FromWindows"),
    false,
  );
  assert.equal(
    JSON.stringify(normalizedRoof).includes("legacyBayRoofZ0FromWindows"),
    false,
  );
  assert.equal(
    Object.getOwnPropertySymbols(normalizedRoof).some(
      (key) => normalizedRoof[key] === true,
    ),
    false,
  );
  assert.equal(plan.currentConfig.floors[0].roofs[0].base, "bay");
  const bay = plan.roomDefinitions.get("bay");
  const { values: windowTops, errors } = FloorPlanBayWindow.windowTopElevations(
    plan,
    bay,
  );
  assert.deepEqual(errors, []);
  const highestWindow = Math.max(...windowTops);
  assert.ok(
    Math.abs(
      FloorPlanBayWindow.roofGeometry(plan, plan.allRoofs[0]).z0 -
        (highestWindow + 0.2),
    ) < 1e-8,
  );
  assert.ok(
    Math.abs(FloorPlanBayWindow.roofGeometry(plan, plan.allRoofs[0]).z0 - 2.3) <
      1e-8,
  );
  assert.equal(
    plan.currentConfig.floors[0].rooms.find((room) => room.id === "bay").roof,
    undefined,
  );
});

test("legacy bay roof z0 and pitch control migrated geometry", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    floors: [
      {
        id: "ground",
        z0: 0,
        h: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          {
            id: "bay",
            type: "bay-window",
            pos: [0.8, 0],
            size: [2.4, 0.6],
            roof: { z0: 2.6, pitch: 40 },
          },
        ],
      },
    ],
  });
  const roof = plan.allRoofs[0];
  const result = FloorPlanBayWindow.roofGeometry(plan, roof);
  assert.equal(roof.z0, 2.6);
  assert.equal(roof.pitch, 40);
  assert.ok(Math.abs(result.z0 - 2.6) < 1e-8);
  assert.equal(roof.z0, result.z0);
  assert.ok(result.peakZ > result.z0);
});

test("invalid legacy bay windows report a floor error without aborting preparation", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    floors: [
      {
        id: "ground",
        z0: 0,
        h: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          {
            id: "bay",
            type: "bay-window",
            pos: [0.8, 0],
            size: [2.4, 0.6],
            roof: true,
            windows: [{ from: "bay-front", h: 0 }],
          },
        ],
      },
    ],
  });
  assert.deepEqual(plan.errors, []);
  assert.ok(
    [...plan.preparedProject.floorErrors.values()]
      .flat()
      .some((error) => error.category === "window"),
  );
});

test("window top elevation helper returns unexpected calculation errors", () => {
  const room = { id: "bay", type: "bay-window" };
  const plan = {
    roomDefinitions: new Map([[room.id, room]]),
    invalidRoomIds: new Set(),
    getRoomGeometry: () => ({ normalizedParts: [{}] }),
  };
  const originalWindowVertical = FloorPlanBayWindow.windowVertical;
  const originalOpenings = FloorPlanBayWindow.openings;
  FloorPlanBayWindow.windowVertical = () => {
    throw new TypeError("unexpected geometry failure");
  };
  try {
    FloorPlanBayWindow.openings = () => [
      { type: "window", baySide: "bay-front" },
    ];
    const result = FloorPlanBayWindow.windowTopElevations(plan, room);
    assert.deepEqual(result.values, []);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].opening.baySide, "bay-front");
    assert.match(result.errors[0].message, /unexpected geometry failure/);
  } finally {
    FloorPlanBayWindow.windowVertical = originalWindowVertical;
    FloorPlanBayWindow.openings = originalOpenings;
  }
});

test("room-level bay roof clearance is rejected with a z0 diagnostic", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    floors: [
      {
        id: "ground",
        z0: 0,
        h: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          {
            id: "bay",
            type: "bay-window",
            pos: [0.8, 0],
            size: [2.4, 0.6],
            roof: { clearance: 0.5 },
          },
        ],
      },
    ],
  });
  assert.ok(
    plan.errors.some((error) =>
      /remova clearance.*use z0/i.test(error.message),
    ),
  );
  assert.ok(Math.abs(plan.allRoofs[0].z0 - 2.3) < 1e-8);
});

test("explicit bay roof clearance is rejected and removed from normalized config", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    roofs: [
      {
        id: "bay-roof",
        type: "bay-hipped",
        base: "bay",
        clearance: 0.5,
        z0: 2.6,
      },
    ],
    floors: [
      {
        id: "ground",
        z0: 0,
        h: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          {
            id: "bay",
            type: "bay-window",
            pos: [0.8, 0],
            size: [2.4, 0.6],
          },
        ],
      },
    ],
  });
  assert.ok(
    plan.errors.some(
      (error) =>
        error.id === "bay-roof" &&
        /remova clearance.*use z0/i.test(error.message),
    ),
  );
  assert.equal(Object.hasOwn(plan.allRoofs[0], "clearance"), false);
  assert.equal(Object.hasOwn(plan.currentConfig.roofs[0], "clearance"), false);
  assert.equal(plan.allRoofs[0].z0, 2.6);
});

test("legacy bay roof IDs avoid collisions with explicit roofs", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    roofs: [
      {
        id: "bay-roof",
        type: "gable",
        orientation: "longitudinal",
        rectangle: [0, 0, 4, 4],
        z0: 3,
        pitch: 30,
      },
    ],
    floors: [
      {
        id: "ground",
        z0: 0,
        h: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          {
            id: "bay",
            type: "bay-window",
            pos: [0.8, 0],
            size: [2.4, 0.6],
            roof: true,
          },
        ],
      },
    ],
  });
  const ids = plan.allRoofs.map((roof) => roof.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("bay-roof"));
  assert.ok(ids.includes("bay-roof-2"));
  assert.ok(!plan.errors.some((error) => /duplicat/i.test(error.message)));
});

test("bay-hipped roofs require a bay-window room as their base", () => {
  const valid = create({ roof: true });
  const config = JSON.parse(JSON.stringify(valid.currentConfig));
  delete config.floors[0].z1;
  config.roofs[0].base = "living";
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(config);
  assert.ok(
    plan.errors.some((error) =>
      /bay-hipped precisa de base vinculada/.test(error.message),
    ),
  );
});

test("roof custom values control slopes, eaves and thickness and survive reload without duplicates", () => {
  const plan = create({ roof: { pitch: 40, eave: 0, thickness: 0.08 } });
  const [roof] = plan.allRoofs;
  const g = FloorPlanBayWindow.roofGeometry(plan, roof);
  assert.equal(roof.thickness, 0.08);
  assert.ok(Math.abs(g.rise - 0.6 * Math.tan((40 * Math.PI) / 180)) < 1e-8);
  const area = g.polygons.reduce(
    (sum, polygon) => sum + FloorPlanGeometryOperations.area(polygon),
    0,
  );
  assert.ok(Math.abs(area - 1.08) < 1e-8);
  const prepared = FloorPlanModel.fromConfig(plan.currentConfig);
  assert.equal(prepared.config.roofs.length, 1);
  assert.equal(prepared.config.roofs[0].id, "bay-roof");
  for (const roof of [
    { pitch: 0 },
    { pitch: 90 },
    { eave: -0.1 },
    { thickness: -1 },
    { z0: "unknown-roof-height" },
  ]) {
    assert.equal(
      create({ roof }).invalidRoomIds.has("bay"),
      true,
      JSON.stringify(roof),
    );
  }
});

test("bay roof proportion pitch bypasses geometric reference resolution", () => {
  const plan = create({ roof: { pitch: "7:12", eave: 0, thickness: 0.08 } });
  const [roof] = plan.allRoofs;
  const g = FloorPlanBayWindow.roofGeometry(plan, roof);
  assert.ok(Math.abs(g.pitch - FloorPlanRoofGeometry.pitchDegrees("7:12")) < 1e-8);
  assert.ok(Math.abs(g.rise - 0.6 * (7 / 12)) < 1e-8);
});

test("each bay roof geometry uses the options from its own roof definition", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    roofs: [
      {
        id: "bay-roof-first",
        type: "bay-hipped",
        base: "bay",
        z0: 3.45,
        pitch: 30,
      },
      {
        id: "bay-roof-second",
        type: "bay-hipped",
        base: "bay",
        z0: 3.45,
        pitch: 40,
      },
    ],
    floors: [
      {
        id: "ground",
        z0: 0.45,
        h: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          {
            id: "bay",
            type: "bay-window",
            pos: [0.8, 0],
            size: [2.4, 0.6],
          },
        ],
      },
    ],
  });

  const [first, second] = plan.allRoofs.map((roof) =>
    FloorPlanBayWindow.roofGeometry(plan, roof),
  );
  assert.equal(first.pitch, 30);
  assert.equal(second.pitch, 40);
  assert.ok(Math.abs(first.rise - 0.6 * Math.tan(Math.PI / 6)) < 1e-8);
  assert.ok(
    Math.abs(second.rise - 0.6 * Math.tan((40 * Math.PI) / 180)) < 1e-8,
  );
});

test("rear bay opening fits beneath the lowest of multiple bay roofs", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    roofs: [
      { id: "bay-roof-high", type: "bay-hipped", base: "bay", z0: 3.45 },
      { id: "bay-roof-low", type: "bay-hipped", base: "bay", z0: 2.55 },
    ],
    floors: [
      {
        id: "ground",
        z0: 0.45,
        h: 3,
        rooms: [
          { id: "living", pos: [0, 0.6], size: [4, 4], walls: "solid" },
          { id: "bay", type: "bay-window", pos: [0.8, 0], size: [2.4, 0.6] },
        ],
      },
    ],
  });
  const opening = plan.allOpenings.find((item) => item.baySide === "bay-rear");
  assert.ok(Math.abs(opening.z1 - 2.55) < 1e-8);
  assert.ok(Math.abs(opening.h - 2.1) < 1e-8);
});

test("bay roof exports exact metrics and diagonal roof edges to DXF", () => {
  const plan = create({ roof: true });
  const [roof] = plan.allRoofs;
  const metrics = FloorPlanExport.roofMetrics(plan, roof);
  assert.equal(metrics.pitch, 30);
  assert.ok(metrics.surfaceArea > 1.08);
  const dxf = FloorPlanExport.toDxf(plan);
  assert.match(dxf, /ROOFS/);
  assert.doesNotMatch(dxf, /NaN|Infinity/);
  const g = FloorPlanBayWindow.roofGeometry(plan, roof);
  for (const wall of [...plan.walls.values()].filter((wall) => wall.bayFace)) {
    let faces;
    if (wall.axis === "path") {
      const dx = wall.to[0] - wall.from[0],
        dy = wall.to[1] - wall.from[1],
        length = Math.hypot(dx, dy);
      faces = FloorPlanWallGeometry.boxFaces(
        0,
        -wall.thickness / 2,
        wall.z0,
        length,
        wall.thickness / 2,
        wall.z1,
      ).map((face) =>
        face.map(([x, y, z]) => [
          wall.from[0] + (x * dx) / length - (y * dy) / length,
          wall.from[1] + (x * dy) / length + (y * dx) / length,
          z,
        ]),
      );
    } else
      faces = FloorPlanWallGeometry.boxFaces(
        wall.x,
        wall.y,
        wall.z0,
        wall.x + wall.w,
        wall.y + wall.l,
        wall.z1,
      );
    const solids = FloorPlanWallGeometry.wallSolids(
      faces,
      [],
      false,
      wall.undersideLimits,
    );
    assert.ok(solids.length);
    for (const vertex of solids.flat(2)) {
      for (const [a, b, c, d] of g.slopes)
        assert.ok(a * vertex[0] + b * vertex[1] + c * vertex[2] + d < 1e-7);
    }
  }
});

test("bay roof z0 is an absolute elevation independent of its windows", () => {
  const plan = create({
    roof: { z0: 3.2 },
    windows: [
      { from: "bay-front", dz: 1.1, h: 1.4 },
      { from: "bay-left", z0: 1.3, h: 1 },
    ],
  });
  const geometry = FloorPlanBayWindow.roofGeometry(plan, plan.allRoofs[0]);
  assert.ok(Math.abs(geometry.z0 - 3.2) < 1e-8);
  const opening = plan.allOpenings.find(
    (opening) => opening.baySide === "bay-rear",
  );
  assert.ok(Math.abs(opening.z1 - geometry.z0) < 1e-8);
  assert.ok(opening.h < 3);
  const defaultRoof = create({ roof: true });
  const config = JSON.parse(JSON.stringify(defaultRoof.currentConfig));
  delete config.floors[0].z1;
  delete config.roofs[0].z0;
  defaultRoof.prepareProject(config);
  const base = FloorPlanRoofGeometry.resolveBase(
    defaultRoof,
    "bay",
    defaultRoof.roomFloorConfigs.get("bay"),
  );
  const defaultZ0 = FloorPlanRoofGeometry.baseCeilingZ(
    defaultRoof,
    base,
    0,
    defaultRoof.roomFloorConfigs.get("bay"),
  );
  const roof = FloorPlanBayWindow.roofGeometry(
    defaultRoof,
    defaultRoof.allRoofs[0],
  );
  assert.ok(Math.abs(roof.z0 - defaultZ0) < 1e-8);
});

test("low bay roof keeps the parent wall above the connecting opening at full height", () => {
  const plan = create({ roof: { z0: 2.75 } });
  const wall = plan.walls.get("living-front");
  const opening = plan.allOpenings.find(
    (opening) => opening.baySide === "bay-rear",
  );
  assert.ok(opening.z1 < wall.z1);
  const roofs = FloorPlanWalls.roofLimits(plan);
  assert.equal(roofs[0].bayRoomId, "bay");
  const parentLimits = FloorPlanWallGeometry.roofLimitsForWall(roofs, wall);
  assert.deepEqual(parentLimits, []);
  const faces = FloorPlanWallGeometry.boxFaces(
    wall.x,
    wall.y,
    opening.z1,
    wall.x + wall.w,
    wall.y + wall.l,
    wall.z1,
  );
  assert.deepEqual(
    FloorPlanWallGeometry.wallSolids(
      faces,
      parentLimits,
      false,
      wall.undersideLimits,
    ),
    [faces],
  );
  const elevation = FloorPlanWallGeometry.wallElevation(
    {
      from: wall.from,
      to: wall.to,
      thickness: wall.thickness,
      baseStart: opening.z1,
      baseEnd: opening.z1,
      top: wall.z1,
      sourceRoomIds: wall.sourceRoomIds,
    },
    roofs,
    false,
  );
  const area = elevation.reduce(
    (sum, polygon) => sum + FloorPlanGeometryOperations.area(polygon),
    0,
  );
  assert.ok(Math.abs(area - wall.w * (wall.z1 - opening.z1)) < 1e-7);
  for (const own of [...plan.walls.values()].filter((wall) => wall.bayFace))
    assert.equal(FloorPlanWallGeometry.roofLimitsForWall(roofs, own).length, 1);
});
