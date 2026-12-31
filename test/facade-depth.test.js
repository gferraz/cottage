require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;

test("front and rear SVG projections reflect geometry and keep labels readable", () => {
  assert.equal(FloorPlanFacadeGeometry.reflectsFront("front", "legacy"), true);
  assert.equal(
    FloorPlanFacadeGeometry.reflectsFront("front", "cartesian"),
    false,
  );
  assert.equal(FloorPlanFacadeGeometry.reflectsFront("rear", "legacy"), true);
  assert.equal(
    FloorPlanFacadeGeometry.reflectsFront("rear", "cartesian"),
    true,
  );
  assert.equal(
    FloorPlanFacadeGeometry.frontProjection(120),
    "translate(120 0) scale(-1 1)",
  );
  assert.deepEqual(
    FloorPlanFacadeGeometry.frontLabelProjection(15, "rotate(90)", "start"),
    {
      transform: "rotate(90) translate(30 0) scale(-1 1)",
      anchor: "end",
    },
  );
  assert.deepEqual(
    FloorPlanFacadeGeometry.frontLabelProjection(-5, "", "middle"),
    {
      transform: "translate(-10 0) scale(-1 1)",
      anchor: "middle",
    },
  );
});

test("2D elevations use all floors and ignore plan visibility filters", () => {
  const source = {
    currentConfig: { floors: [{ id: "ground" }, { id: "upper" }] },
    selectedFloorIds: new Set(["upper"]),
    hiddenRoofs: new Set(["main-roof"]),
    hiddenStairs: new Set(["stair"]),
    hiddenTerrainWallIds: new Set(["plinth"]),
    hiddenItemFloorIds: new Set(["ground"]),
    showRoofs: false,
  };

  const elevationPlan = FloorPlanFacades.elevationView(source);

  assert.equal(elevationPlan.showRoofs, false);
  assert.deepEqual([...elevationPlan.selectedFloorIds], ["ground", "upper"]);
  assert.deepEqual([...elevationPlan.hiddenRoofs], ["main-roof"]);
  assert.deepEqual([...elevationPlan.hiddenStairs], []);
  assert.deepEqual([...elevationPlan.hiddenTerrainWallIds], []);
  assert.deepEqual([...elevationPlan.hiddenItemFloorIds], []);
  assert.equal(
    FloorPlanVisibilityControls.itemFloorVisible(elevationPlan, "ground"),
    true,
  );
  assert.equal(source.showRoofs, false);
  assert.deepEqual([...source.selectedFloorIds], ["upper"]);
});

test("elevation view preserves individual roof visibility from the plan", () => {
  const hiddenRoofs = new Set(["main-roof"]);
  const source = {
    currentConfig: { floors: [{ id: "ground" }] },
    showRoofs: true,
    hiddenRoofs,
  };

  const elevationPlan = FloorPlanFacades.elevationView(source);

  assert.deepEqual([...elevationPlan.hiddenRoofs], ["main-roof"]);
  assert.notEqual(elevationPlan.hiddenRoofs, hiddenRoofs);
  assert.equal(elevationPlan.showRoofs, true);
});

test("updating facade roof visibility preserves each roof's tree state", () => {
  const states = new Map();
  const makeElement = (id) => ({
    dataset: { id },
    classList: {
      toggle(name, hidden) {
        states.set(`${id}:${name}`, hidden);
      },
    },
  });
  const elements = [
    makeElement("main-roof"),
    makeElement("porch-roof"),
  ];
  const plan = {
    showRoofs: true,
    hiddenRoofs: new Set(["main-roof"]),
    facadeLayer: {
      querySelectorAll() { return elements; },
    },
  };

  FloorPlanFacades.updateRoofVisibility(plan);

  assert.equal(states.get("main-roof:roof-hidden"), true);
  assert.equal(states.get("porch-roof:roof-hidden"), false);
});

test("slab at foundation top remains visible over the foundation at either depth", () => {
  for (const edge of ["min", "max"]) {
    const slab = { depth: 1, slabZ: 0.45, occluder: {} };
    const foundation = { depth: 0, foundationTop: 0.45, occluder: {} };
    assert.deepEqual(
      FloorPlanFacadeGeometry.occludingFaces(slab, [slab, foundation], edge),
      [],
    );
    assert.deepEqual(
      FloorPlanFacadeGeometry.occludingFaces(
        foundation,
        [slab, foundation],
        edge,
      ),
      [slab],
    );
  }
});

test("slab projection follows polygon edges instead of their bounding boxes", () => {
  const parts = [
    {
      x: 0,
      y: 0,
      w: 2,
      l: 2,
      polygon: [
        [0, 0],
        [2, 1],
        [0, 2],
      ],
    },
  ];
  assert.deepEqual(FloorPlanFacadeGeometry.slabProjection(parts, true, "max"), [
    { start: 0, end: 1, depth: 2 },
    { start: 1, end: 2, depth: 2 },
    { start: 0, end: 2, depth: 0 },
  ]);
});

test("independent wall elevation spans stop at their authored path endpoints", () => {
  const polygons = [
    [
      [-0.06, -1],
      [2.06, -1],
      [2.06, 0],
      [-0.06, 0],
    ],
  ];
  const clipped = FloorPlanFacadeGeometry.clipProjectionToSpan(polygons, 0, 2);
  assert.deepEqual(clipped, [
    [
      [0, -1],
      [2, -1],
      [2, 0],
      [0, 0],
    ],
  ]);
});

test("bounded wall silhouettes select and clip each projected path segment", () => {
  const wall = {
    path: {
      points: [
        [0, 0],
        [2, 0],
        [2, 3],
      ],
    },
    geometryParts: [
      {
        pathSegment: 0,
        solids: [FloorPlanWallGeometry.boxFaces(-0.06, 0, -1, 2.06, 0.12, 0)],
      },
      {
        pathSegment: 1,
        solids: [FloorPlanWallGeometry.boxFaces(1.9, -0.06, -2, 2.1, 3.06, 0)],
      },
    ],
  };

  const horizontal = FloorPlanFacadeGeometry.boundedWallSilhouettes(
    wall,
    0,
    false,
  );
  const vertical = FloorPlanFacadeGeometry.boundedWallSilhouettes(
    wall,
    1,
    true,
  );
  assert.deepEqual(
    [
      Math.min(...horizontal.flat().map(([span]) => span)),
      Math.max(...horizontal.flat().map(([span]) => span)),
    ],
    [0, 2],
  );
  assert.deepEqual(
    [
      Math.min(...vertical.flat().map(([span]) => span)),
      Math.max(...vertical.flat().map(([span]) => span)),
    ],
    [0, 3],
  );
});

test("facade room wall index preserves the first wall for each source", () => {
  const roomWall = { sourceSides: [{ roomId: "living", side: "front" }] };
  const duplicateRoomWall = {
    sourceSides: [{ roomId: "living", side: "front" }],
  };
  const partWall = {
    sourceSides: [{ roomId: "living", side: "front", partId: "wing" }],
  };
  const index = FloorPlanFacadeElevation.roomWallIndex(
    new Map([
      ["room", roomWall],
      ["duplicate", duplicateRoomWall],
      ["part", partWall],
    ]),
  );
  assert.equal(index.room("living", "front"), roomWall);
  assert.equal(index.part("living", "front", "wing"), partWall);
  assert.equal(index.part("living", "front", "missing"), undefined);
});

test("independent facade walls pass the supplied terrain offset to projection", () => {
  const terrainOffset = { x: 4, y: 7 };
  const original = FloorPlanFacadeGeometry.boundedWallSilhouettes;
  let receivedOptions;
  FloorPlanFacadeGeometry.boundedWallSilhouettes = (
    _wall,
    _segment,
    _side,
    options,
  ) => {
    receivedOptions = options;
    return [];
  };
  try {
    FloorPlanFacadeElevation.renderIndependentWalls({
      plan: {
        independentWalls: new Map([
          [
            "garden-wall",
            {
              id: "garden-wall",
              base: "terrain",
              path: {
                points: [
                  [0, 0],
                  [2, 0],
                ],
              },
            },
          ],
        ]),
        walls: new Map(),
        terrainReference: { profile: true },
      },
      facadeWall: "front",
      side: false,
      facadeEdge: "min",
      edge: 0,
      facadeDepth: 1,
      explicitDepth: false,
      terrainOffset,
    });
    assert.deepEqual(receivedOptions, {
      terrainReference: { profile: true },
      terrainOffset,
    });
  } finally {
    FloorPlanFacadeGeometry.boundedWallSilhouettes = original;
  }
});

test("bay faces and their windows share a depth in every elevation", () => {
  const wall = {
    bayFace: "left",
    sourceSides: [{ side: "left" }],
    from: [0, 0],
    to: [0.6, 0.6],
  };
  const opening = {
    bayRoomId: "bay",
    diagonal: true,
    x: 0.1,
    y: 0.1,
    ux: Math.SQRT1_2,
    uy: Math.SQRT1_2,
    w: 0.4,
  };
  assert.equal(FloorPlanFacadeGeometry.includesWall(wall, "left"), true);
  for (const side of [false, true])
    assert.equal(
      FloorPlanFacadeGeometry.openingDepth(opening, wall, side),
      0.3,
    );
  assert.equal(
    FloorPlanFacadeGeometry.includesWall(
      { sourceSides: [{ side: "left" }] },
      "left",
    ),
    false,
  );
});

test("diagonal opening projects its span and void height on each facade axis", () => {
  const opening = {
    x: 4,
    y: 2,
    ux: -0.6,
    uy: 0.8,
    w: 5,
    diagonal: true,
    components: [],
    void: { x: 99, y: 99, w: 99, z0: 1, z1: 3 },
  };
  assert.deepEqual(
    FloorPlanFacadeGeometry.projectOpening(opening, { side: false }),
    {
      start: 1,
      z0: 1,
      height: 2,
      width: 3,
      depth: 4,
      clipPolygons: [[[1, 1], [4, 1], [4, 3], [1, 3]]],
    },
  );
  const side = FloorPlanFacadeGeometry.projectOpening(opening, { side: true });
  assert.deepEqual([side.start, side.width, side.depth], [2, 4, 2.5]);
  assert.deepEqual(
    FloorPlanFacadeGeometry.projectOpeningComponent(
      opening,
      { x: 4, w: 5 },
      false,
    ),
    { start: 1, width: 3 },
  );
  assert.equal(
    FloorPlanFacadeGeometry.projectOpening(
      { ...opening, ux: 0 },
      { side: false },
    ),
    null,
  );
});

test("opening clipping uses the matching independent wall segment", () => {
  const opening = { x: 2, y: 4, w: 1, h: 2, wallId: "wall", wallSegment: 1 };
  const independentWalls = new Map([
    ["wall", { geometryParts: [{ pathSegment: 0 }, { pathSegment: 1, solids: [] }] }],
  ]);
  const projection = FloorPlanFacadeGeometry.projectOpening(opening, {
    side: false,
    independentWalls,
  });
  assert.deepEqual(projection.clipPolygons, []);
  assert.equal(projection.depth, 4);
});

for (const edge of ["min", "max"]) {
  test(`facade at ${edge} depth paints nearby faces last and preserves openings on their wall`, () => {
    const sign = edge === "min" ? 1 : -1;
    const faces = [
      { id: "wall", depth: sign * 2 },
      { id: "rear-roof", depth: sign * 8 },
      { id: "window", depth: sign * 2 },
      { id: "porch-shed", depth: sign },
      { id: "rear-room-label", depth: sign * 6 },
    ];
    const original = [...faces];
    assert.deepEqual(
      FloorPlanFacadeGeometry.depthOrderedFaces(faces, edge).map(
        (face) => face.id,
      ),
      ["rear-roof", "rear-room-label", "wall", "window", "porch-shed"],
    );
    assert.deepEqual(faces, original);
  });
}

for (const edge of ["min", "max"]) {
  test(`facade at ${edge} masks rear contours and labels only with closer opaque faces`, () => {
    const sign = edge === "min" ? 1 : -1;
    const rear = { depth: sign * 8, occluder: {} };
    const front = { depth: sign * 2, occluder: {} };
    const window = { depth: sign * 2 };
    const label = { depth: sign * 6 };
    const samePlane = { depth: sign * 8, occluder: {} };
    const faces = [rear, front, window, label, samePlane];
    assert.deepEqual(
      FloorPlanFacadeGeometry.occludingFaces(rear, faces, edge),
      [front],
    );
    assert.deepEqual(
      FloorPlanFacadeGeometry.occludingFaces(label, faces, edge),
      [front],
    );
    assert.deepEqual(
      FloorPlanFacadeGeometry.occludingFaces(window, faces, edge),
      [],
    );
    assert.deepEqual(
      FloorPlanFacadeGeometry.occludingFaces(front, faces, edge),
      [],
    );
  });
}

test("facade surface selection respects room walls and compound-part overrides", () => {
  const definitions = [
    { id: "ordinary", walls: { front: "solid" } },
    { id: "open-room", walls: { front: "open" } },
    {
      id: "compound",
      walls: { front: "solid" },
      parts: [
        { id: "a", walls: { front: "virtual" } },
        { id: "b", walls: { front: "open" } },
        { id: "c" },
      ],
    },
  ];
  const normalizedParts = [
    { id: "a", z0: 3, z1: 4 },
    { id: "b", z0: 3, z1: 5 },
    { id: "c", z0: 3, z1: 6 },
  ];
  const nominalGeometry = { x: 0, y: 0, w: 5, l: 6, z0: 3, z1: 3 };
  const plan = {
    roomDefinitions: new Map(definitions.map((room) => [room.id, room])),
    getRoomGeometry: () => ({ nominalGeometry, normalizedParts }),
    normalizeWalls: (walls) => walls ?? {},
  };
  const rooms = definitions.map((room) =>
    FloorPlanFacades.roomProjection(plan, room, { h: 2.8 }),
  );
  const surfaces = FloorPlanFacadeGeometry.surfaceRooms(rooms, "front");
  assert.equal(surfaces[0].geometry.z1, 5.8);
  assert.equal(nominalGeometry.z1, 3);
  assert.equal(surfaces[1].geometry, normalizedParts[0]);
  assert.equal(surfaces[2].geometry, normalizedParts[2]);
  assert.deepEqual(
    surfaces.map(({ room, geometry, compoundPart }) => [
      room.id,
      geometry.id ?? null,
      compoundPart,
    ]),
    [
      ["ordinary", null, false],
      ["compound", "a", true],
      ["compound", "c", true],
    ],
  );
});

test("facade datum ignores stair flights unless they are the only rooms", () => {
  const room = (classes, x, y, w, l) => ({
    classes,
    geometry: { x, y, w, l },
  });
  const rooms = [
    room("stair-flight", -5, 1, 1, 1),
    room("living-room", 0, 0, 6, 8),
  ];
  assert.equal(FloorPlanFacadeGeometry.facadeDatumEdge(rooms, "x", "min"), 0);
  assert.equal(
    FloorPlanFacadeGeometry.facadeDatumEdge([rooms[0]], "x", "min"),
    -5,
  );
  assert.equal(FloorPlanFacadeGeometry.facadeDatumEdge(rooms, "y", "max"), 8);
});

test("facade span coordinates combine projected rooms and stairs along the view axis", () => {
  const room = { geometry: { x: 1, y: 2, w: 4, l: 6 } };
  const stairs = [{ x: 0, y: 3, w: 1, l: 2 }];
  assert.deepEqual(
    FloorPlanFacadeGeometry.projectionCoordinates([room], stairs, false),
    [1, 5, 0, 1],
  );
  assert.deepEqual(
    FloorPlanFacadeGeometry.projectionCoordinates([room], stairs, true),
    [2, 8, 3, 5],
  );
});

test("facade stair rendering creates a filled polygon using the plan color", () => {
  const originalDocument = globalThis.document;
  const created = [];
  const element = (tag) => ({
    tag,
    classList: { add() {} },
    setAttribute(name, value) {
      this[name] = value;
    },
    style: {},
  });
  globalThis.document = {
    createElementNS: (_namespace, tag) => {
      const node = element(tag);
      created.push(node);
      return node;
    },
  };
  try {
    const faces = [];
    FloorPlanFacadeElevation.renderStairs(
      [
        {
          id: "front-stairs",
          classes: "stair-flight",
          type: "solid-flared",
          x: -6,
          y: -0.68,
          w: 3,
          l: 0.68,
          z0: 0,
          z1: 0.3,
          h: 0.3,
          stairAxis: "vertical",
          steps: { widths: [3, 1.8] },
        },
      ],
      {
        plan: { themeFillColor: (color) => color },
        svgNamespace: "svg",
        side: false,
        facadeEdge: "min",
        min: -7,
        padding: 0.5,
        scale: 56,
        floorHeight: 3,
        addFace: (depth, elements) => {
          faces.push({ depth, elements });
          return {};
        },
      },
    );
    const polygon = created.find((node) => node.tag === "polygon");
    assert.ok(polygon);
    assert.equal(polygon.fill, "#c5bba9");
    assert.equal(faces.length, 2);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

for (const facadeEdge of ["min", "max"]) {
  test(`facade depth comparisons preserve the 0.01 m tolerance at ${facadeEdge}`, () => {
    const frontDepth = facadeEdge === "min" ? 2.995 : 3.005;
    const clearlyFrontDepth = facadeEdge === "min" ? 2.97 : 3.03;
    const behindDepth = facadeEdge === "min" ? 3.02 : 2.98;
    assert.equal(
      FloorPlanFacadeGeometry.isAtOrInFront(frontDepth, 3, facadeEdge),
      true,
    );
    assert.equal(
      FloorPlanFacadeGeometry.isStrictlyInFront(frontDepth, 3, facadeEdge),
      false,
    );
    assert.equal(
      FloorPlanFacadeGeometry.isStrictlyInFront(
        clearlyFrontDepth,
        3,
        facadeEdge,
      ),
      true,
    );
    assert.equal(
      FloorPlanFacadeGeometry.isAtOrInFront(behindDepth, 3, facadeEdge),
      false,
    );
  });
}

for (const facadeEdge of ["min", "max"]) {
  test(`roof base visibility requires a projected solid wall at ${facadeEdge}`, () => {
    const roomDepth = facadeEdge === "min" ? 2 : 8;
    const roofDepth = facadeEdge === "min" ? 1 : 9;
    const room = {
      span: [1, 5],
      depth: roomDepth,
      walls: { front: "solid" },
    };
    const roof = { span: [2, 4], depth: roofDepth };
    const options = {
      facadeWall: "front",
      facadeEdge,
      roomFacadeSpan: (entry) => entry.span,
      roomFacadeDepth: (entry) => entry.depth,
      roofFacadeSpan: (entry) => entry.span,
      roofFacadeDepth: (entry) => entry.depth,
    };
    const isVisible = (entry, rooms = [room]) =>
      FloorPlanFacadeGeometry.roofIsInFrontAtBase(entry, rooms, options);
    assert.equal(isVisible(roof), true);
    assert.equal(isVisible({ ...roof, span: [5.1, 6] }), false);
    assert.equal(
      isVisible(roof, [{ ...room, walls: { front: "open" } }]),
      false,
    );
    assert.equal(
      isVisible({ ...roof, depth: facadeEdge === "min" ? 3 : 7 }),
      false,
    );
    assert.equal(isVisible(null), false);
  });
}

for (const side of [false, true]) {
  for (const facadeEdge of ["min", "max"]) {
    test(`facade roof sorting uses ${side ? "X" : "Y"} depth at ${facadeEdge}`, () => {
      const roofs = [{ id: "far" }, { id: "near" }, { id: "invalid" }];
      const geometry = new Map([
        ["far", { x0: 8, x1: 9, y0: 8, y1: 9 }],
        ["near", { x0: 2, x1: 3, y0: 2, y1: 3 }],
        ["invalid", null],
      ]);
      const expected =
        facadeEdge === "min"
          ? ["invalid", "near", "far"]
          : ["far", "near", "invalid"];
      const ordered = FloorPlanFacadeGeometry.orderRoofsByDepth(
        roofs,
        (roof) => geometry.get(roof.id),
        side,
        facadeEdge,
      );
      assert.deepEqual(
        ordered.map((roof) => roof.id),
        expected,
      );
      assert.deepEqual(
        roofs.map((roof) => roof.id),
        ["far", "near", "invalid"],
      );
    });
  }
}

for (const side of [false, true]) {
  for (const facadeEdge of ["min", "max"]) {
    test(`facade coordinate mapping uses ${side ? "X" : "Y"} depth at ${facadeEdge}`, () => {
      const room = { geometry: { x: 1, y: 2, w: 3, l: 6 } };
      const geometry = {
        baseX0: 10,
        baseX1: 14,
        baseY0: 20,
        baseY1: 28,
      };
      const expectedDepth = side
        ? facadeEdge === "min"
          ? 1
          : 4
        : facadeEdge === "min"
          ? 2
          : 8;
      const expectedRoofDepth = side
        ? facadeEdge === "min"
          ? 10
          : 14
        : facadeEdge === "min"
          ? 20
          : 28;
      assert.equal(
        FloorPlanFacadeGeometry.roomDepthCoordinate(room, side, facadeEdge),
        expectedDepth,
      );
      assert.deepEqual(
        FloorPlanFacadeGeometry.roomSpanCoordinates(room, side),
        side ? [2, 8] : [1, 4],
      );
      assert.equal(
        FloorPlanFacadeGeometry.roofBaseDepthCoordinate(
          geometry,
          side,
          facadeEdge,
        ),
        expectedRoofDepth,
      );
      assert.deepEqual(
        FloorPlanFacadeGeometry.roofBaseSpanCoordinates(geometry, side),
        side ? [20, 28] : [10, 14],
      );
    });
  }
}

test("facade roof top uses visible supported roofs and includes thickness", () => {
  const roofs = [
    { id: "gable", type: "gable", thickness: "0.2" },
    { id: "shed", type: "shed" },
    { id: "ignored", type: "flat" },
    { id: "recessed", type: "bay-hipped" },
  ];
  const geometries = new Map([
    ["gable", { peakZ: 4 }],
    ["shed", { z0: 2, rise: 1 }],
    ["ignored", { peakZ: 20 }],
    ["recessed", { peakZ: 10 }],
  ]);
  const roofTop = FloorPlanFacadeGeometry.highestVisibleRoofElevation(
    roofs,
    (roof) => geometries.get(roof.id),
    (geometry) => geometry?.peakZ !== 10,
    Number,
  );
  assert.equal(roofTop, 4.2);
});

for (const side of [false, true]) {
  test(`facade roof drop follows the visible orientation for ${side ? "side" : "front"} views`, () => {
    const visibleOrientation = side ? "transverse" : "longitudinal";
    const hiddenOrientation = side ? "longitudinal" : "transverse";
    const roofs = [
      { id: "visible", type: "gable", orientation: visibleOrientation },
      { id: "hidden", type: "shed", orientation: hiddenOrientation },
      { id: "recessed", type: "bay-hipped", orientation: visibleOrientation },
      { id: "unsupported", type: "flat", orientation: visibleOrientation },
    ];
    const geometries = new Map([
      ["visible", { eave0: 2, eave1: 3, pitch: 30 }],
      ["hidden", { eave0: 10, eave1: 10, pitch: 60 }],
      ["recessed", { eave0: 8, eave1: 8, pitch: 45 }],
      ["unsupported", { eave0: 20, eave1: 20, pitch: 60 }],
    ]);
    const drop = FloorPlanFacadeGeometry.visibleRoofElevationDrop(
      roofs,
      side,
      (roof) => geometries.get(roof.id),
      (geometry) => geometry?.eave0 !== 8,
    );
    assert.ok(Math.abs(drop - 3 * Math.tan(Math.PI / 6)) < 1e-12);
  });
}

test("terrain facade profile maps section breaks and keeps the facade frame fixed", () => {
  const profile = FloorPlanFacadeGeometry.terrainProfile({
    side: false,
    edge: 2,
    start: 0,
    end: 10,
    buildingOffsetX: 1,
    buildingOffsetY: 2,
    facadeMin: 1,
    facadeMax: 4,
    sectionBreaks: (axis, fixed) => {
      assert.equal(axis, "x");
      assert.equal(fixed, 4);
      return [1, 3, 5, 9];
    },
    elevationAt: (x, y) => -x - y,
  });
  assert.deepEqual(profile.coordinates, [0, 2, 4, 8, 10]);
  assert.deepEqual(profile.points, [
    [0, -2],
    [2, -4],
    [4, -6],
    [8, -10],
    [10, -12],
  ]);
  assert.equal(profile.drop, 6);
});

test("facade viewport frame preserves cadastral alignment and side fit", () => {
  const base = {
    coordinates: [2, 8],
    configuredWidth: 4,
    padding: 0.5,
    viewportOriginX: 20,
    buildingOffsetX: 3,
  };
  const front = FloorPlanFacadeGeometry.viewportFrame({
    ...base,
    direction: "front",
  });
  assert.deepEqual(
    {
      viewportWidth: front.viewportWidth,
      frontAligned: front.frontAligned,
      min: front.min,
    },
    {
      viewportWidth: 4,
      frontAligned: true,
      min: 17.5,
    },
  );
  const rear = FloorPlanFacadeGeometry.viewportFrame({
    ...base,
    direction: "rear",
  });
  assert.equal(rear.frontAligned, false);
  assert.equal(rear.min, front.min);
  const side = FloorPlanFacadeGeometry.viewportFrame({
    ...base,
    direction: "left",
  });
  assert.equal(side.frontAligned, false);
  assert.equal(side.viewportWidth, 7);
  assert.equal(side.min, 2);
});

test("facade vertical frame includes the highest roof and deepest lower element", () => {
  const frame = FloorPlanFacadeGeometry.verticalFrame({
    floorHeight: 3,
    roofTop: 5,
    roofDrop: 0.7,
    terrainDrop: 1,
    slabs: [{ thickness: 0.4, z: 0.2 }],
    rooms: [{ geometry: { z0: -0.5 } }],
    stairs: [{ z0: -1 }],
    padding: 0.5,
    dimensionGap: 0.35,
    scale: 10,
  });
  assert.deepEqual(frame, {
    roofRise: 2,
    facadeDrop: 1,
    viewY: -20,
    viewHeight: 73.5,
  });
  assert.equal(
    FloorPlanFacadeGeometry.verticalFrame({
      floorHeight: 3,
      roofTop: 2,
      roofDrop: 0,
      terrainDrop: 0,
      slabs: [],
      rooms: [],
      stairs: [],
      padding: 0.5,
      dimensionGap: 0.35,
      scale: 10,
    }).roofRise,
    0,
  );
});

test("side terrain facade profile samples the lateral axis and ignores missing elevations", () => {
  const profile = FloorPlanFacadeGeometry.terrainProfile({
    side: true,
    edge: 5,
    start: 2,
    end: 8,
    buildingOffsetX: 1,
    buildingOffsetY: 2,
    facadeMin: 3,
    facadeMax: 7,
    sectionBreaks: (axis, fixed) => {
      assert.equal(axis, "y");
      assert.equal(fixed, 6);
      return [2, 5, 10];
    },
    elevationAt: (_x, y) => (y === 3 ? null : -y),
  });
  assert.deepEqual(profile.coordinates, [2, 3, 8]);
  assert.deepEqual(profile.points, [
    [2, -2],
    [3, null],
    [8, -8],
  ]);
  assert.equal(profile.drop, 7);
});

for (const facadeEdge of ["min", "max"]) {
  test(`facade room projection respects depth, walls, and bay defaults at ${facadeEdge}`, () => {
    const isMin = facadeEdge === "min";
    const near = isMin ? 0 : 10;
    const far = isMin ? 10 : 0;
    const makeRoom = (id, position, wallState) => ({
      id,
      geometry: { x: position, y: position, w: 1, l: 1 },
      walls: { front: wallState },
      bay: id === "bay",
    });
    const rooms = [
      makeRoom("near", near, "open"),
      makeRoom("far", far, "open"),
      makeRoom("solid", far, "solid"),
      makeRoom("virtual", far, "virtual"),
      makeRoom("bay", far, "open"),
    ];
    const options = {
      side: false,
      facadeEdge,
      edge: near,
      depth: 1,
      explicitDepth: false,
      facadeWall: "front",
    };
    assert.deepEqual(
      FloorPlanFacadeGeometry.roomsWithinFacade(rooms, options).map(
        (room) => room.id,
      ),
      ["near", "solid", "virtual", "bay"],
    );
    assert.deepEqual(
      FloorPlanFacadeGeometry.roomsWithinFacade(rooms, {
        ...options,
        explicitDepth: true,
      }).map((room) => room.id),
      ["near", "solid", "virtual"],
    );
  });
}

for (const facadeEdge of ["min", "max"]) {
  test(`closer room coverage respects span, height, and ${facadeEdge} depth`, () => {
    const makeRoom = (id, span, depth, z0 = 0, z1 = 3) => ({
      id,
      span,
      depth,
      geometry: { z0, z1 },
    });
    const near = facadeEdge === "min" ? 0 : 10;
    const far = facadeEdge === "min" ? 10 : 0;
    const covered = makeRoom("covered", [2, 4], far, 0, 3);
    const occluder = makeRoom("occluder", [1, 5], near, 1, 4);
    const partial = makeRoom("partial", [3, 5], near, 0, 3);
    const above = makeRoom("above", [1, 5], near, 3.1, 5);
    const surfaceRooms = [covered, occluder, partial, above].map((room) => ({
      room,
    }));
    assert.deepEqual(
      [
        ...FloorPlanFacadeGeometry.coveredRoomIds(
          surfaceRooms,
          (room) => room.span,
          (room) => room.depth,
          facadeEdge,
        ),
      ],
      ["covered"],
    );
  });

  test(`roof facade reach includes projected walls at ${facadeEdge} depth`, () => {
    const geometry = {
      x0: 0,
      x1: 4,
      y0: 0,
      y1: 4,
      baseX0: 0,
      baseX1: 4,
      baseY0: 0,
      baseY1: 4,
    };
    const side = false;
    const rooms = [{ geometry: { x: 0, y: 0, w: 4, l: 4 } }];
    const surfaceRooms = [
      {
        compoundPart: false,
        room: rooms[0],
        geometry: rooms[0].geometry,
      },
    ];
    assert.equal(
      FloorPlanFacadeGeometry.roofReachesFacade(geometry, {
        side,
        facadeEdge,
        edge: facadeEdge === "min" ? 0 : 4,
        depth: 0,
        explicitDepth: false,
        surfaceRooms,
        rooms,
      }),
      true,
    );
    assert.equal(
      FloorPlanFacadeGeometry.roofReachesFacade(geometry, {
        side,
        facadeEdge,
        edge: facadeEdge === "min" ? -1 : 5,
        depth: 0,
        explicitDepth: true,
        surfaceRooms: [],
        rooms,
      }),
      false,
    );
  });

  test(`a recessed bay roof projects into the ${facadeEdge} facade unless an explicit depth excludes it`, () => {
    const geometry = {
      bayRoomId: "bay-suite",
      x0: 10,
      x1: 10.75,
      y0: 6,
      y1: 9,
    };
    const options = {
      side: false,
      facadeEdge,
      edge: facadeEdge === "min" ? 0 : 16,
      depth: 3,
      explicitDepth: false,
      coversProjectedWall: false,
    };
    assert.equal(
      FloorPlanFacadeGeometry.roofWithinDepth(geometry, options),
      true,
    );
    assert.equal(
      FloorPlanFacadeGeometry.roofWithinDepth(geometry, {
        ...options,
        explicitDepth: true,
      }),
      false,
    );
    assert.equal(
      FloorPlanFacadeGeometry.roofWithinDepth(
        { ...geometry, bayRoomId: undefined },
        options,
      ),
      false,
    );
    assert.equal(
      FloorPlanFacadeGeometry.roofWithinDepth(geometry, {
        ...options,
        explicitDepth: true,
        coversProjectedWall: true,
      }),
      true,
    );
  });
}

test("front window symbols retain their visual direction in both model frames", () => {
  const points = [0.15, 0.5, 0.85, 0.5];
  assert.deepEqual(
    FloorPlanFacadeGeometry.windowSymbolPoints(
      points,
      "opening",
      "front",
      "cartesian",
    ),
    [0.85, 0.5, 0.15000000000000002, 0.5],
  );
  for (const [kind, direction, frame] of [
    ["grid", "front", "cartesian"],
    ["opening", "rear", "cartesian"],
    ["opening", "front", "legacy"],
  ])
    assert.deepEqual(
      FloorPlanFacadeGeometry.windowSymbolPoints(
        points,
        kind,
        direction,
        frame,
      ),
      points,
    );
  assert.deepEqual(points, [0.15, 0.5, 0.85, 0.5]);
});

test("side elevations fit a building wider than the plan viewport without clipping", () => {
  assert.equal(
    FloorPlanFacadeGeometry.viewportWidth("left", 14, 14.45, 0.5),
    15.45,
  );
  assert.equal(
    FloorPlanFacadeGeometry.viewportWidth("right", 14, 14.45, 0.5),
    15.45,
  );
  assert.equal(
    FloorPlanFacadeGeometry.viewportWidth("left", 24, 14.45, 0.5),
    24,
  );
  assert.equal(
    FloorPlanFacadeGeometry.viewportWidth("front", 14, 14.45, 0.5),
    14,
  );
});
