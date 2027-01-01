require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;

test("3D slabs follow independent floor selections", () => {
  const groups = [];
  const THREE = {
    MeshLambertMaterial: class {
      constructor() {
        this.color = { set: (value) => (this.colorValue = value) };
      }
    },
    Group: class {
      constructor() {
        this.userData = {};
      }
    },
  };
  const plan = {
    selectedFloorIds: new Set(["front", "rear"]),
    hiddenSlabs: new Set(["rear"]),
    allSlabs: ["front", "rear", "upper"].map((floorId) => ({
      floorId,
      key: floorId,
      parts: [],
    })),
  };
  const colorTools = {
    createMaterial(_Material, color) {
      return { color };
    },
  };
  FloorPlanSlabs.render({
    plan,
    THREE,
    scene: { add: (group) => groups.push(group) },
    colorTools,
  });
  assert.deepEqual(
    groups.map((group) => group.userData.domainId),
    ["front", "rear"],
  );
  assert.deepEqual(
    groups.map((group) => [group.userData.slabKey, group.visible]),
    [["front", true], ["rear", false]],
  );
  groups.length = 0;
  plan.selectedFloorIds.clear();
  FloorPlanSlabs.render({
    plan,
    THREE,
    scene: { add: (group) => groups.push(group) },
  });
  assert.equal(groups.length, 0);
});

test("3D slab side_color applies to lateral faces while color stays on caps", () => {
  const meshes = [];
  const THREE = {
    MeshLambertMaterial: class {},
    Group: class {
      constructor() {
        this.userData = {};
        this.add = (mesh) => meshes.push(mesh);
      }
    },
    BoxGeometry: class {},
    Mesh: class {
      constructor(geometry, material) {
        this.geometry = geometry;
        this.material = material;
        this.position = { set() {} };
      }
    },
  };
  const plan = {
    allSlabs: [{
      key: "upper:slab",
      floorId: "upper",
      parts: [{ x: 0, y: 0, w: 4, l: 3 }],
      color: "#dddddd",
      side_color: "#887766",
    }],
  };
  const colorTools = {
    createMaterial(_Material, color) {
      return { color };
    },
  };
  FloorPlanSlabs.render({ plan, THREE, scene: { add() {} }, colorTools });
  assert.deepEqual(
    meshes[0].material.map((material) => material.color),
    ["#887766", "#887766", "#887766", "#887766", "#dddddd", "#dddddd"],
  );
});

test("slab appearance defaults apply globally and local colors override them", () => {
  const slabs = FloorPlanSlabGeometry.collect({
    currentConfig: {
      config: { slab: { side_color: "reboco-marfim", color: "#eeeeee" } },
      floors: [{
        id: "ground",
        z0: 0,
        rooms: [{ id: "room" }],
        slabs: [
          { id: "default" },
          { id: "custom", side_color: "#887766", color: "#dddddd" },
        ],
      }],
    },
    getRoomGeometry: () => ({ geometryParts: [{ x: 0, y: 0, w: 4, l: 3 }] }),
  });
  assert.equal(slabs[0].side_color, "reboco-marfim");
  assert.equal(slabs[0].color, "#eeeeee");
  assert.equal(slabs[1].side_color, "#887766");
  assert.equal(slabs[1].color, "#dddddd");
});

test("elevation slab fill uses side_color", () => {
  const previousDocument = globalThis.document;
  const faces = [];
  globalThis.document = {
    createElementNS() {
      return {
        style: {},
        dataset: {},
        classList: { add() {} },
        setAttribute() {},
        append() {},
      };
    },
  };
  try {
    const facadeFaces = [];
    FloorPlanFacadeElevation.renderSlabs({
      plan: {
        allSlabs: [{
          key: "ground:slab",
          label: "Laje",
          parts: [{ x: 0, y: 0, w: 4, l: 3 }],
          z: 0,
          thickness: 0.15,
          side_color: "reboco-marfim",
        }],
        themeFillColor: (color) => (color === "reboco-marfim" ? "#e8dfd1" : color),
        formatMeters: () => "0,15",
      },
      svgNamespace: "svg",
      side: false,
      facadeEdge: "min",
      min: 0,
      padding: 0,
      scale: 10,
      floorHeight: 3,
      addFace(_depth, elements) {
        faces.push(...elements);
        facadeFaces.push({});
      },
      facadeFaces,
    });
    assert.ok(faces.length > 0);
    assert.ok(faces.every((face) => face.style.fill === "#e8dfd1"));
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("slabs preserve concave footprints, union overlaps and exclude stairs at each floor elevation", () => {
  const geometries = {
    a: [{ x: 0, y: 0, w: 4, l: 2 }],
    b: [{ x: 0, y: 1, w: 2, l: 3 }],
  };
  const floors = [
    {
      id: "ground",
      z0: 0,
      rooms: [
        { id: "a" },
        { id: "b" },
        { id: "stairs", classes: "stair-flight" },
      ],
    },
    {
      id: "upper",
      z0: 3,
      rooms: [{ id: "a" }],
      slabs: [{ id: "upper-slab", thickness: 0.2 }],
    },
  ];
  const slabs = FloorPlanSlabGeometry.collect({
    currentConfig: { floors },
    getRoomGeometry: (id) => ({ geometryParts: geometries[id] }),
  });
  assert.equal(slabs.length, 2);
  assert.equal(
    slabs[0].parts.reduce((sum, p) => sum + p.w * p.l, 0),
    12,
  );
  assert.equal(slabs[1].z, 3);
  assert.equal(slabs[1].thickness, 0.2);
  assert.ok(!slabs[0].parts.some((p) => p.x >= 2 && p.y >= 2));
});

test("slab openings preserve L-shaped parts and only cut their owning slab", () => {
  const floor = {
    id: "upper",
    label: "Dormitórios",
    z0: 3,
    rooms: [{ id: "room" }],
    slabs: [
      {
        id: "cut",
        openings: [
          {
            id: "well",
            parts: [{ rectangle: [0, 0, 1, 3] }, { rectangle: [0, 2, 3, 3] }],
          },
        ],
      },
      { id: "intact", label: "Outra laje" },
    ],
  };
  const plan = {
    currentConfig: { floors: [floor] },
    getRoomGeometry: () => ({ geometryParts: [{ x: 0, y: 0, w: 4, l: 4 }] }),
    normalizeGeometryAtFloor: ({ rectangle: [x, y, x1, y1] }) => ({
      x,
      y,
      w: x1 - x,
      l: y1 - y,
    }),
  };
  const slabs = FloorPlanSlabGeometry.collect(plan);
  const area = (slab) =>
    slab.parts.reduce((sum, part) => sum + part.w * part.l, 0);
  assert.equal(area(slabs[0]), 11);
  assert.equal(area(slabs[1]), 16);
  assert.equal(slabs[0].label, "Dormitórios");
  assert.equal(slabs[1].label, "Outra laje");
  assert.ok(
    slabs[0].parts.some(
      (p) => p.x <= 2 && p.x + p.w >= 2 && p.y <= 1 && p.y + p.l >= 1,
    ),
  );
  const entries = FloorPlanOpenings.verticalForFloor(plan, floor);
  assert.equal(entries.length, 2);
  assert.ok(
    entries.every((entry) => FloorPlanOpenings.isVerticalOpening(plan, entry)),
  );
});

test("copied slab openings use their source footprint while floor IDs select the cut", () => {
  const floors = [
    { id: "ground", z0: 0, rooms: [{ id: "room" }] },
    {
      id: "upper",
      z0: 3,
      rooms: [{ id: "room" }],
      slabs: [{
        id: "upper-slab",
        openings: [{ id: "laundry-chute-opening", copy: "laundry-chute" }],
      }],
    },
  ];
  const references = new Map([[
    "laundry-chute",
    FloorPlanGeometryBox.fromValues({ x: 1, y: 1, w: 0.35, l: 0.35, z0: 1.4, h: 2.9 }),
  ]]);
  const plan = {
    currentConfig: { floors },
    references,
    partReferenceStack: [],
    currentFloorHeight: 0,
    resolve: FloorPlanGeometry.resolve,
    resolveExpression: FloorPlanGeometry.resolveExpression,
    normalizeGeometryAtFloor(definition, floor) {
      const scoped = FloorPlanGeometry.inContext(this, {
        floorZ: Number(floor?.z0 ?? 0),
        floorX: 0,
        floorY: 0,
        floorId: floor?.id ?? null,
      });
      return FloorPlanGeometryDomain.normalizeGeometry(scoped, definition);
    },
    add: (definition) => {
      plan.createdClasses = definition.classes;
      return { dataset: {} };
    },
    root: { querySelectorAll: () => [] },
    currentFloorId: "upper",
    showAllFloors: true,
    getRoomGeometry: () => ({ geometryParts: [{ x: 0, y: 0, w: 4, l: 4 }] }),
  };
  const slabs = FloorPlanSlabGeometry.collect(plan);
  const area = slabs[1].parts.reduce((sum, part) => sum + part.w * part.l, 0);
  assert.ok(area < 16);
  assert.ok(area > 15.8);
  const vertical = FloorPlanOpenings.verticalForFloor(plan, floors[1])[0];
  const visualDefinition = (({ from: _from, to: _to, ...definition }) => definition)(vertical);
  assert.deepEqual(
    [plan.normalizeGeometryAtFloor(visualDefinition, floors[1]).x,
      plan.normalizeGeometryAtFloor(visualDefinition, floors[1]).y],
    [1, 1],
  );
  const passage = FloorPlanOpeningView.addVerticalOpening(plan, vertical, floors[1]);
  assert.deepEqual([passage.x, passage.y, passage.w, passage.l], [1, 1, 0.35, 0.35]);
  assert.match(plan.createdClasses, /\bplan-opening\b/);
  assert.match(plan.createdClasses, /\bfloor-opening\b/);
});

test("explicit slab openings resolve without conflicting with floor IDs", () => {
  const floors = [
    { id: "ground", z0: 0, rooms: [{ id: "room" }] },
    {
      id: "upper",
      z0: 3,
      rooms: [{ id: "room" }],
      slabs: [{
        id: "upper-slab",
        openings: [{ id: "well", x0: 1, y0: 1, x1: 2, y1: 2 }],
      }],
    },
  ];
  const plan = {
    currentConfig: { floors },
    references: new Map(),
    partReferenceStack: [],
    currentFloorHeight: 0,
    resolve: FloorPlanGeometry.resolve,
    resolveExpression: FloorPlanGeometry.resolveExpression,
    normalizeGeometryAtFloor(definition, floor) {
      const scoped = FloorPlanGeometry.inContext(this, {
        floorZ: Number(floor?.z0 ?? 0),
        floorX: 0,
        floorY: 0,
        floorId: floor?.id ?? null,
      });
      return FloorPlanGeometryDomain.normalizeGeometry(scoped, definition);
    },
    add: () => ({ dataset: {} }),
    root: { querySelectorAll: () => [] },
    showAllFloors: true,
    getRoomGeometry: () => ({ geometryParts: [{ x: 0, y: 0, w: 4, l: 4 }] }),
  };
  const slabs = FloorPlanSlabGeometry.collect(plan);
  const area = slabs[1].parts.reduce((sum, part) => sum + part.w * part.l, 0);
  assert.equal(area, 15);
  const vertical = FloorPlanOpenings.verticalForFloor(plan, floors[1])[0];
  const geometry = FloorPlanOpeningView.addVerticalOpening(plan, vertical, floors[1]);
  assert.deepEqual([geometry.x, geometry.y, geometry.w, geometry.l], [1, 1, 1, 1]);
});

test("implicit slabs use the floor label and unlabeled slab keys stay distinct", () => {
  const floor = { id: "ground", label: "Térreo", z0: 0, rooms: [] };
  const plan = { currentConfig: { floors: [floor] } };
  assert.equal(FloorPlanSlabGeometry.collect(plan)[0].label, "Térreo");
  floor.slabs = [{}, {}];
  const slabs = FloorPlanSlabGeometry.collect(plan);
  assert.notEqual(slabs[0].key, slabs[1].key);
});

test("stair projection accumulates slab opening parts instead of keeping only the last rectangle", () => {
  const element = { style: {} };
  const geometry = { x: 0, y: 0, w: 4, l: 4 };
  const clip = (values) =>
    FloorPlanOpeningView.clipProjection({}, element, geometry, {
      slabOpening: true,
      ...values,
    });
  clip({ x: 0, y: 0, w: 1, l: 3 });
  clip({ x: 0, y: 2, w: 3, l: 1 });
  assert.match(element.style.clipPath, /^polygon\(evenodd,/);
  assert.equal(element.slabOpeningClips.length, 2);
  const path = element.style.clipPath;
  clip({ x: 10, y: 10, w: 1, l: 1 });
  assert.equal(element.style.clipPath, path);
});
