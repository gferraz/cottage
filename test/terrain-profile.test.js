require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;
const terrain = FloorPlanTerrainGeometry;
const reference = (profile) => ({
  frontStart: { x: 10, y: 20 },
  grading: terrain.profile({ profile }),
});

test("longitudinal profile interpolates ramps, plateaus and clamped ends in terrain coordinates", () => {
  const input = [
    { y: 0, z: 0 },
    { y: 3, z: -0.45 },
    { y: 18, z: -0.45 },
    { y: 24, z: -1.5 },
  ];
  const copy = structuredClone(input);
  const site = reference(input);
  for (const [y, expected] of [
    [-2, 0],
    [0, 0],
    [1.5, -0.225],
    [3, -0.45],
    [10, -0.45],
    [18, -0.45],
    [21, -0.975],
    [24, -1.5],
    [40, -1.5],
  ]) {
    assert.ok(
      Math.abs(terrain.elevationAt(site, 500, y + 20) - expected) < 1e-9,
    );
  }
  assert.deepEqual(terrain.breaks(site, "y"), [20, 23, 38, 44]);
  assert.deepEqual(terrain.breaks(site, "x"), []);
  assert.deepEqual(input, copy);
});

test("transverse profile varies only with local X and permits negative coordinates", () => {
  const site = reference([
    { x: -2, z: -1 },
    { x: 2, z: 1 },
    { x: 8, z: 1 },
  ]);
  assert.equal(terrain.elevationAt(site, 10, -100), 0);
  assert.equal(terrain.elevationAt(site, 10, 900), 0);
  assert.equal(terrain.elevationAt(site, 14, 20), 1);
  assert.deepEqual(terrain.breaks(site, "x"), [8, 12, 18]);
});

test("missing grading retains the cadastral front/rear interpolation", () => {
  assert.equal(terrain.profile(undefined), null);
  assert.equal(terrain.elevationAt(null, 0, 0), null);
  assert.equal(terrain.elevationAt({}, 0, 0), null);
  const site = { frontY: 2, rearY: 42, frontZ: 0, rearZ: -6 };
  assert.equal(terrain.elevationAt(site, 200, 22), -3);
  assert.equal(terrain.elevationAt(site, 200, -10), 0);
  assert.equal(terrain.elevationAt(site, 200, 60), -6);
});

test("invalid profiles fail explicitly instead of silently reverting to the cadastral slope", () => {
  for (const profile of [
    null,
    [],
    [{ y: 0, z: 0 }],
    [
      { x: 0, z: 0 },
      { y: 1, z: 0 },
    ],
    [
      { y: 0, z: 0 },
      { y: 0, z: -1 },
    ],
    [
      { y: 1, z: 0 },
      { y: 0, z: -1 },
    ],
    [
      { y: 0, z: 0 },
      { y: "1", z: -1 },
    ],
    [
      { y: 0, z: 0 },
      { y: 1, z: NaN },
    ],
    [
      { y: 0, z: 0 },
      { y: Infinity, z: 0 },
    ],
    [
      { y: 0, z: 0 },
      { x: 1, y: 1, z: 0 },
    ],
    [
      { y: 0, z: 0 },
      { at: "terrain.rear", z: -6 },
    ],
  ])
    assert.throws(
      () => terrain.profile({ profile }),
      /terrain.grading.profile/,
    );
  assert.throws(() => terrain.profile(null), /terrain.grading.profile/);
});

test("terrain mesh retains every interior break after building translation on either axis", () => {
  for (const axis of ["x", "y"]) {
    const site = reference([
      { [axis]: 0, z: 0 },
      { [axis]: 3, z: -0.45 },
      { [axis]: 8, z: -0.45 },
      { [axis]: 12, z: -2 },
    ]);
    const offset = { x: 12, y: 22 };
    const { vertices, indices } = terrain.surface(
      site,
      { x0: -4, x1: 12, y0: -4, y1: 12 },
      offset,
    );
    const points = Array.from({ length: vertices.length / 3 }, (_, i) =>
      vertices.slice(i * 3, i * 3 + 3),
    );
    assert.deepEqual(
      [...new Set(points.map((p) => p[axis === "x" ? 0 : 1]))],
      [-4, -2, 1, 6, 10, 12],
    );
    for (const [x, y, z] of points)
      assert.equal(z, terrain.elevationAt(site, x + offset.x, y + offset.y));
    assert.equal(indices.length, 30);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.slice(i, i + 3).map((index) => points[index]);
      assert.ok(
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0,
      );
    }
  }
});

test("model loading validates grading without changing cadastral elevations", () => {
  const source = {
    terrain: {
      corners: { A: { z: 0 }, B: { z: -6 } },
      grading: {
        profile: [
          { y: 0, z: -0.45 },
          { y: 20, z: -1 },
        ],
      },
    },
    floors: [],
  };
  const original = structuredClone(source);
  assert.deepEqual(
    FloorPlanModel.fromConfig(source).config.terrain,
    original.terrain,
  );
  assert.deepEqual(source, original);
  source.terrain.grading.profile[1].y = 0;
  assert.throws(
    () => FloorPlanModel.fromConfig(source),
    /terrain.grading.profile/,
  );
});

test("optional IDs survive normalization without changing interpolation", () => {
  const points = [
    { id: "tp-01", y: 0, z: 0 },
    { id: "tp-02", y: 3, z: -0.45 },
  ];
  const site = reference(points);
  assert.deepEqual(site.grading.points, points);
  assert.equal(terrain.elevationAt(site, 10, 21.5), -0.225);
  for (const id of ["", "  ", 123, null, "tp-01"]) {
    assert.throws(
      () => terrain.profile({ profile: [points[0], { ...points[1], id }] }),
      /IDs/,
    );
  }
});

test("cottage study profile has editable IDs and preserves the declared study levels", () => {
  const fs = require("node:fs");
  const config = FloorPlanParser.parse(
    fs.readFileSync(
      require("node:path").resolve(
        __dirname,
        "../test/fixtures/archive/cottage-ferraz-cesar.json5",
      ),
      "utf8",
    ),
  );
  const profile = terrain.profile(config.terrain.grading);
  assert.equal(profile.axis, "y");
  assert.equal(profile.points.length, 6);
  assert.equal(new Set(profile.points.map((point) => point.id)).size, 6);
  assert.equal(terrain.interpolate(profile.points, "y", 3), -0.45);
  assert.equal(terrain.interpolate(profile.points, "y", 12), -0.45);
  assert.equal(terrain.interpolate(profile.points, "y", 23.8), -0.9);
  assert.equal(terrain.interpolate(profile.points, "y", 47.32), -6);
});

test("local flat areas expose the entire stair base and preserve the surrounding profile", () => {
  const site = reference([
    { y: 0, z: 0 },
    { y: 3, z: -0.45 },
    { y: 12, z: -0.45 },
  ]);
  site.flatAreas = [
    { x0: 14, x1: 17, y0: 21.5, y1: 23, z: -0.6, transition: 0.5 },
  ];
  for (const x of [14, 15.5, 17])
    for (const y of [21.5, 22, 23]) {
      assert.equal(terrain.elevationAt(site, x, y), -0.6);
    }
  assert.equal(terrain.elevationAt(site, 13, 23), -0.45);
  assert.equal(terrain.elevationAt(site, 13.75, 23), -0.525);
  const mesh = terrain.surface(site, { x0: 10, x1: 20, y0: 20, y1: 25 });
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    const [x, y, z] = mesh.vertices.slice(i, i + 3);
    if (x >= 14 && x <= 17 && y >= 21.5 && y <= 23) assert.equal(z, -0.6);
  }
  assert.deepEqual(terrain.breaks(site, "x"), [13.5, 14, 17, 17.5]);
});

test("two lateral profiles interpolate continuously and preserve mesh vertices", () => {
  const profiles = [
    {
      x: 0,
      profile: [
        { y: 0, z: 0 },
        { y: 10, z: -1 },
      ],
    },
    {
      x: 10,
      profile: [
        { y: 0, z: 0 },
        { y: 5, z: -2 },
        { y: 10, z: -4 },
      ],
    },
  ];
  const site = {
    frontStart: { x: 10, y: 20 },
    grading: terrain.profile({ profiles }),
  };
  assert.equal(terrain.elevationAt(site, 5, 30), -1);
  assert.equal(terrain.elevationAt(site, 25, 30), -4);
  assert.equal(terrain.elevationAt(site, 15, 30), -2.5);
  assert.deepEqual(terrain.breaks(site, "x"), [10, 20]);
  assert.deepEqual(terrain.breaks(site, "y"), [20, 25, 30]);
  const mesh = terrain.surface(site, { x0: 10, x1: 20, y0: 20, y1: 30 });
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    const [x, y, z] = mesh.vertices.slice(i, i + 3);
    assert.equal(z, terrain.elevationAt(site, x, y));
  }
  for (const invalid of [
    [],
    [profiles[0]],
    [profiles[1], profiles[0]],
    [profiles[0], profiles[0]],
    [
      profiles[0],
      {
        x: 1,
        profile: [
          { x: 0, z: 0 },
          { x: 1, z: 1 },
        ],
      },
    ],
  ]) {
    assert.throws(() => terrain.profile({ profiles: invalid }));
  }
  assert.throws(() =>
    terrain.profile({ profiles, profile: profiles[0].profile }),
  );
});

test("grid expands trailing elevations and triangulates each cell consistently", () => {
  const input = {
    grid: {
      x: [0, 4, 10],
      rows: [
        { y: 0, z: [0] },
        { y: 10, z: [0, 4, 2] },
        { y: 20, z: [-1, -2] },
      ],
    },
  };
  const original = structuredClone(input);
  const grading = terrain.profile(input);
  assert.deepEqual(
    grading.grid.rows.map((row) => row.z),
    [
      [0, 0, 0],
      [0, 4, 2],
      [-1, -2, -2],
    ],
  );
  assert.deepEqual(input, original);
  const site = { frontStart: { x: 10, y: 20 }, grading };
  assert.equal(terrain.elevationAt(site, 12, 25), 0);
  assert.equal(terrain.elevationAt(site, 16, 30), 10 / 3);
  assert.deepEqual(terrain.sectionBreaks(site, "x", 25), [10, 12, 14, 17, 20]);
  const mesh = terrain.surface(site, { x0: 11, x1: 13, y0: 22, y1: 28 });
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const vertices = mesh.indices
      .slice(i, i + 3)
      .map((index) => mesh.vertices.slice(index * 3, index * 3 + 3));
    const center = vertices.reduce(
      (sum, vertex) => sum.map((value, k) => value + vertex[k] / 3),
      [0, 0, 0],
    );
    assert.ok(
      Math.abs(center[2] - terrain.elevationAt(site, center[0], center[1])) <
        1e-9,
    );
  }
  for (const grid of [
    { x: [0, 0], rows: input.grid.rows },
    {
      x: [0, 1],
      rows: [
        { y: 0, z: [] },
        { y: 1, z: [0] },
      ],
    },
    {
      x: [0, 1],
      rows: [
        { y: 0, z: [0, null] },
        { y: 1, z: [0] },
      ],
    },
    {
      x: [0, 1],
      rows: [
        { y: 0, z: [0, 1, 2] },
        { y: 1, z: [0] },
      ],
    },
    {
      x: [0, 1],
      rows: [
        { y: 0, z: [0] },
        { y: 0, z: [1] },
      ],
    },
  ])
    assert.throws(() => terrain.profile({ grid }), /terrain.grading.grid/);
});

test("building placement translates bounds and flat areas without changing axis direction", () => {
  const bounds = { x0: -8, x1: 2, y0: -3, y1: 5 };
  const translation = terrain.buildingTranslation(
    { x: 10, y: -4 },
    { x: -2, y: 6 },
    bounds,
  );
  assert.deepEqual(translation, { x: 16, y: 5 });
  const reference = FloorPlanGeometryBox.fromValues({
    x: -7,
    y: -2,
    z0: -1,
    w: 3,
    l: 4,
    h: 2,
  });
  assert.deepEqual(terrain.translatedFlatArea(reference, translation, 0.5, 1), {
    x0: 8.5,
    x1: 12.5,
    y0: 2.5,
    y1: 7.5,
    z: -1,
    transition: 1,
  });
  assert.deepEqual(bounds, { x0: -8, x1: 2, y0: -3, y1: 5 });
});

test("Cartesian minimum-edge placement preserves the reflected physical building position", () => {
  const oldBounds = { x0: 2, x1: 12, y0: 1, y1: 9 };
  const newBounds = { x0: -12, x1: -2, y0: 1, y1: 9 };
  const oldOffset = terrain.buildingTranslation(
    { x: 0, y: 0 },
    { x: 4, y: 3 },
    oldBounds,
  );
  const newOffset = terrain.buildingTranslation(
    { x: 0, y: 0 },
    { x: -14, y: 3 },
    newBounds,
  );
  assert.equal(newBounds.x0 + newOffset.x, -(oldBounds.x1 + oldOffset.x));
  assert.equal(newBounds.x1 + newOffset.x, -(oldBounds.x0 + oldOffset.x));
  assert.equal(newBounds.y0 + newOffset.y, oldBounds.y0 + oldOffset.y);
});

test("cadastral projection uses the front and points into an asymmetric lot", () => {
  const corners = [
    { easting: 100, northing: 200, z: 1 },
    { easting: 106, northing: 208, z: 2 },
    { easting: 98, northing: 214, z: 3 },
    { easting: 90, northing: 207.5, z: 4 },
  ];
  const original = structuredClone(corners);
  const frame = terrain.cadastralFrame(corners);
  const points = corners.map((point) => terrain.cadastralPoint(frame, point));
  assert.equal(frame.length, 10);
  assert.deepEqual([points[0].x, points[0].y], [0, 0]);
  assert.ok(Math.abs(points[1].x - 10) < 1e-9 && Math.abs(points[1].y) < 1e-9);
  assert.ok(points[2].y > 0 && points[3].y > 0);
  assert.deepEqual(
    points.map((point) => point.z),
    [1, 2, 3, 4],
  );
  assert.deepEqual(corners, original);
});

test("Cartesian cadastral frame keeps X right and Y into the lot for either boundary order", () => {
  for (const corners of [
    [
      { easting: 0, northing: 0 },
      { easting: 10, northing: 0 },
      { easting: 10, northing: -8 },
      { easting: 0, northing: -8 },
    ],
    [
      { easting: 10, northing: 0 },
      { easting: 0, northing: 0 },
      { easting: 0, northing: -8 },
      { easting: 10, northing: -8 },
    ],
  ]) {
    const frame = terrain.cadastralFrame(corners, { cartesian: true });
    const points = corners.map((point) => terrain.cadastralPoint(frame, point));
    assert.ok(frame.ux * frame.vy - frame.uy * frame.vx > 0);
    assert.deepEqual([points[0].x || 0, points[0].y || 0], [0, 0]);
    assert.ok(points[2].y > 0 && points[3].y > 0);
    assert.ok(Math.abs(points[1].x) === 10);
  }
});

test("archived site plans start at the Cartesian front-right cadastral corner", () => {
  const fs = require("node:fs");
  for (const file of [
    "plans/archive/cottage-ferraz-cesar-2-level-floors.json5",
    "test/fixtures/archive/cottage-ferraz-cesar-v1.0.json5",
    "plans/archive/cottage-ferraz-cesar-pisos-livres.json5",
    "test/fixtures/archive/cottage-left-living.json5",
    "plans/archive/kitnets-balneario-camboriu.json5",
  ]) {
    const source = FloorPlanParser.parse(fs.readFileSync(file, "utf8"));
    const corners = source.terrain.boundary_order.map(
      (id) => source.terrain.corners[id],
    );
    const frame = terrain.cadastralFrame(corners, { cartesian: true });
    const frontEnd = terrain.cadastralPoint(frame, corners[1]);
    assert.ok(
      frontEnd.x < 0,
      `${file}: o segundo vértice deve ficar à esquerda da origem`,
    );
    assert.ok(
      Math.abs(frontEnd.y) < 1e-7,
      `${file}: os dois primeiros vértices devem formar a frente`,
    );
  }
});

test("terrain rendering projects the cadastral front into the selected model frame", (t) => {
  const previous = globalThis.document;
  t.after(() => {
    globalThis.document = previous;
  });
  globalThis.document = {
    createElementNS: () => ({
      attrs: {},
      setAttribute(key, value) {
        this.attrs[key] = value;
      },
    }),
    querySelector: () => null,
  };
  const layer = () => ({
    children: [],
    replaceChildren() {
      this.children = [];
    },
    append(element) {
      this.children.push(element);
    },
    setAttribute() {},
  });
  const makePlan = (frame) => ({
    terrainLayer: layer(),
    guidesLayer: layer(),
    root: { style: { setProperty() {}, removeProperty() {} } },
    model: {
      coordinateFrame: frame,
      config: { coordinate_system: "cartesian" },
    },
    updateTerrainViewport() {},
  });
  const input = {
    boundary_order: ["a", "b", "c", "d"],
    corners: {
      a: { easting: 0, northing: 0 },
      b: { easting: 10, northing: 0 },
      c: { easting: 10, northing: -8 },
      d: { easting: 0, northing: -8 },
    },
  };
  const historical = makePlan("legacy"),
    cartesian = makePlan("cartesian");
  FloorPlanTerrain.render(historical, input);
  FloorPlanTerrain.render(cartesian, input);
  const points = (plan) =>
    plan.terrainLayer.children[0].attrs.points
      .split(" ")
      .map((pair) => pair.split(",").map(Number));
  assert.equal(points(historical)[0][0], 2);
  assert.equal(points(historical)[1][0], 12);
  assert.equal(points(cartesian)[0][0], 12);
  assert.equal(points(cartesian)[1][0], 2);
  assert.equal(cartesian.terrainReference.frontStart.x, 12);
  assert.equal(cartesian.terrainArea, historical.terrainArea);
  const labels = cartesian.terrainLayer.children.filter(
    (element) => element.attrs.class === "terrain-label",
  );
  assert.equal(labels[0].attrs["text-anchor"], "end");
  assert.equal(labels[0].attrs.x, 11.82);
  assert.equal(labels[1].attrs["text-anchor"], undefined);
  assert.equal(labels[1].attrs.x, 2.18);
  const compass = cartesian.terrainLayer.children.find(
    (element) => element.attrs.class === "terrain-compass-rose",
  );
  assert.equal(compass.attrs.width, 2);
  const historicalCompass = historical.terrainLayer.children.find(
    (element) => element.attrs.class === "terrain-compass-rose",
  );
  assert.equal(historicalCompass.attrs.width, 2);
});

test("terrain reference axis azimuths preserve a configured rotation", (t) => {
  const previous = globalThis.document;
  t.after(() => {
    globalThis.document = previous;
  });
  globalThis.document = {
    createElementNS: () => ({ setAttribute() {} }),
    querySelector: () => null,
  };
  const layer = () => ({
    children: [],
    replaceChildren() {
      this.children = [];
    },
    append(element) {
      this.children.push(element);
    },
    setAttribute() {},
  });
  const plan = {
    terrainLayer: layer(),
    guidesLayer: layer(),
    root: { style: { setProperty() {}, removeProperty() {} } },
    model: {
      coordinateFrame: "legacy",
      config: { coordinate_system: "cartesian" },
    },
    updateTerrainViewport() {},
  };
  FloorPlanTerrain.render(
    plan,
    {
      rotation: 30,
      azimuth_reference: "grid",
      utm_zone: 22,
      boundary_order: ["a", "b", "c", "d"],
      corners: {
        a: { easting: 0, northing: 0 },
        b: { easting: 10, northing: 0 },
        c: { easting: 10, northing: -8 },
        d: { easting: 0, northing: -8 },
      },
    },
  );

  assert.ok(Math.abs(plan.terrainReference.localXAxisAzimuth - 120) < 1e-9);
  assert.ok(Math.abs(plan.terrainReference.localYAxisAzimuth - 210) < 1e-9);
  assert.equal(plan.terrainReference.azimuthReference, "grid");
  assert.equal(plan.terrainReference.utmZone, 22);
});

test("compass position follows the active coordinate frame", () => {
  const site = { x0: 0, y0: 0, x1: 20, y1: 30 };
  const viewport = { origin: [2, 2], size: [16, 20] };
  const cartesianPoint = FloorPlanTerrain.compassPosition(
    site,
    viewport,
    "cartesian",
  );
  const legacyPoint = FloorPlanTerrain.compassPosition(
    site,
    viewport,
    "legacy",
  );
  assert.deepEqual(cartesianPoint, { x: 16.4, y: 3.6 });
  assert.deepEqual(legacyPoint, { x: 3.6, y: 20.4 });
  assert.deepEqual(
    FloorPlanTerrain.compassPosition(site, viewport),
    cartesianPoint,
  );
});

test("Cartesian grid displays its smallest X on the public left", () => {
  const grading = terrain.profile({
    grid: {
      x: [0, 4, 10],
      rows: [
        { y: 0, z: [1, 2, 4] },
        { y: 10, z: [1, 2, 4] },
      ],
    },
  });
  const oriented = terrain.orientGrid(grading, 12, true);
  assert.deepEqual(oriented.grid.x, [2, 8, 12]);
  assert.deepEqual(oriented.grid.rows[0].z, [4, 2, 1]);
  const site = { frontStart: { x: 5, y: 0 }, grading: oriented };
  assert.equal(terrain.elevationAt(site, 17, 5), 1);
  assert.equal(terrain.elevationAt(site, 7, 5), 4);
  assert.deepEqual(grading.grid.x, [0, 4, 10]);
  assert.equal(terrain.orientGrid(grading, 12, false), grading);
});
