const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

const flight = (extra = {}) => ({
  id: "flight",
  classes: "stair-flight",
  x: 0,
  y: 0,
  w: 1,
  l: 4,
  z0: 0,
  z1: 2,
  h: 2,
  risers: 4,
  stairAxis: "vertical",
  stairDirection: "forward",
  stairRise: "up",
  ...extra,
});
const area = (polygons) =>
  polygons.reduce(
    (sum, polygon) => sum + FloorPlanGeometryOperations.area(polygon),
    0,
  );
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test("stair treads draw over lower floors and disappear below higher floors without overlay declarations", () => {
  const part = flight();
  const floor = { x: 0, y: 0, w: 1, l: 4, z0: 0 };
  close(area(FloorPlanStairProjection.visiblePolygons(part, [floor])), 4);
  close(
    area(FloorPlanStairProjection.visiblePolygons(part, [{ ...floor, z0: 2 }])),
    0,
  );
  const crossing = FloorPlanStairProjection.visiblePolygons(part, [
    { ...floor, z0: 1.1 },
  ]);
  close(area(crossing), 4 / 3);
  assert.ok(crossing.flat().every((point) => point[1] >= 8 / 3 - 1e-8));
  const reverse = FloorPlanStairProjection.visiblePolygons(
    flight({ stairDirection: "reverse" }),
    [{ ...floor, z0: 1.1 }],
  );
  close(area(reverse), 4 / 3);
  assert.ok(reverse.flat().every((point) => point[1] <= 4 / 3 + 1e-8));
});

test("partial upper floors clip only their coverage and slab openings keep the stair visible", () => {
  const part = flight();
  const room = {
    id: "upper",
    floorId: "upper",
    parts: [{ x: 0, y: 0, w: 1, l: 4, z0: 2 }],
  };
  const slab = {
    floorId: "upper",
    parts: [
      { x: 0, y: 0, w: 1, l: 1 },
      { x: 0, y: 3, w: 1, l: 1 },
    ],
  };
  const original = structuredClone({ room, slab, part });
  const floors = FloorPlanStairProjection.floorRegions([room], [slab]);
  const visible = FloorPlanStairProjection.visiblePolygons(part, floors);
  close(area(visible), 2);
  assert.ok(
    visible
      .flat()
      .every((point) => point[1] >= 1 - 1e-8 && point[1] <= 3 + 1e-8),
  );
  close(
    area(
      FloorPlanStairProjection.visiblePolygons(part, [
        { x: 0, y: 0, w: 0.5, l: 4, z0: 2 },
      ]),
    ),
    2,
  );
  assert.deepEqual({ room, slab, part }, original);
});

test("a higher crossing landing covers only the lower flight beneath its footprint", () => {
  const part = flight({ ownerId: "lower" });
  const crossing = {
    id: "landing",
    ownerId: "upper",
    classes: "stair-landing",
    x: 0,
    y: 1,
    w: 1,
    l: 2,
    z0: 3,
    z1: 3,
    h: 0,
  };
  close(
    area(FloorPlanStairProjection.visiblePolygons(part, [], [part, crossing])),
    2,
  );
  close(
    area(
      FloorPlanStairProjection.visiblePolygons(crossing, [], [part, crossing]),
    ),
    2,
  );
});

test("landings use their physical elevation and inferred layers follow rooms beneath each part", () => {
  const landing = flight({ classes: "stair-landing", z0: 1, z1: 1, h: 0 });
  close(
    area(
      FloorPlanStairProjection.visiblePolygons(landing, [
        { ...landing, z0: 0 },
      ]),
    ),
    4,
  );
  close(
    area(
      FloorPlanStairProjection.visiblePolygons(landing, [
        { ...landing, z0: 2 },
      ]),
    ),
    0,
  );
  const rooms = [
    { id: "below", parts: [{ id: "part", x: 0, y: 0, w: 1, l: 4, z0: 0 }] },
    { id: "above", parts: [{ id: "part", x: 0, y: 0, w: 1, l: 4, z0: 3 }] },
  ];
  const layers = new Map([
    ["below.part", 2],
    ["above.part", 9],
  ]);
  assert.equal(FloorPlanStairProjection.layer(flight(), rooms, layers), 3);
  assert.equal(
    FloorPlanStairProjection.layer(flight({ x: 10 }), rooms, layers),
    1,
  );
});

test("a selected upper floor also hides clearance annotations from the floor beneath it", () => {
  const [result] = FloorPlanStairHeadroom.analyze(
    [flight()],
    [{ id: "ground", z0: 0 }],
  );
  const regions = FloorPlanStairHeadroom.presentationRegions(
    [result],
    [{ x: 0, y: 0, w: 1, l: 4, z0: 3 }],
  );
  assert.deepEqual(regions, []);
  const partial = FloorPlanStairHeadroom.presentationRegions(
    [result],
    [{ x: 0, y: 0, w: 0.5, l: 4, z0: 3 }],
  );
  close(partial[0].covered.area, result.covered.area / 2);
});

test("unchecking the attic room reveals a surface underneath its slab", () => {
  const floorId = "attic";
  const atticPart = { x: 0, y: 0, w: 1, l: 4, z0: 3 };
  const classes = new Set();
  const plan = {
    model: { floors: [{ id: floorId }] },
    allRooms: [{ id: "attic-room", floorId }],
    allSlabs: [{ key: "attic-slab", floorId, parts: [atticPart] }],
    roomElements: [{
      dataset: { id: "attic-room" },
      classList: {
        contains: (name) => classes.has(name),
        toggle(name, hidden) {
          if (hidden) classes.add(name);
          else classes.delete(name);
        },
      },
    }],
    visibleFloors: () => [{ id: floorId }],
    getRoomGeometry: () => ({ normalizedParts: [atticPart] }),
  };
  const itemClasses = new Set(["item-hidden"]);
  plan.itemElements = [{
    dataset: { sourceRoomId: "attic-room" },
    classList: {
      toggle(name, hidden) {
        if (hidden) itemClasses.add(name);
        else itemClasses.delete(name);
      },
    },
  }];
  const view = FloorPlanVisibilityControlsV2View;
  const tree = view.createTree(plan);
  const exposedArea = () => area(FloorPlanStairProjection.visiblePolygons(
    flight(),
    FloorPlanStairProjectionView.floors(plan),
  ));

  view.applyRoomVisibility(plan, tree);
  close(exposedArea(), 0);

  const unchecked = FloorPlanVisibilityControlsV2.setChecked(
    tree, "room:attic-room", false,
  );
  view.applyRoomVisibility(plan, unchecked);
  close(exposedArea(), 4);
  assert.ok(itemClasses.has("room-visibility-hidden"));

  view.applyRoomVisibility(plan, tree);
  close(exposedArea(), 0);
  assert.deepEqual([...itemClasses], ["item-hidden"]);
});

test("a water tank leaves the floor visible in the corners of its bounding box", () => {
  const box = { x: 0, y: 0, w: 2, l: 2 };
  const target = {
    dataset: {},
    classList: new Set(["water-tank"]),
  };
  target.classList.contains = (name) => target.classList.has(name);
  const polygon = FloorPlanStairProjectionView.footprint(target, box);
  const floor = {
    owner: "attic",
    plane: [0, 0, 0],
    polygon: FloorPlanGeometryOperations.rectangle(box),
  };
  const exposed = FloorPlanPlanCompositor.exposedSurfaces([floor], [{
    owner: "tank",
    plane: [0, 0, 1],
    polygon,
  }]);
  assert.ok(Math.abs(area(exposed) - (4 - Math.PI)) < 0.01);
});

test("translucent items stay out of the physical occluder scene", () => {
  const lowerItem = {
    owner: "lower-item",
    plane: [0, 0, 0.8],
    polygon: FloorPlanGeometryOperations.rectangle({
      x: 0,
      y: 0,
      w: 1,
      l: 1,
    }),
  };
  const upperItem = {
    owner: "upper-item",
    plane: [0, 0, 1.2],
    polygon: FloorPlanGeometryOperations.rectangle({
      x: 0,
      y: 0,
      w: 1,
      l: 1,
    }),
  };
  const scene = FloorPlanPlanCompositor.occludingSurfaces([
    { role: "item", occludes: false, footprints: [upperItem] },
    { role: "annotation", footprints: [upperItem] },
  ]);

  assert.deepEqual(scene, []);
  close(
    area(FloorPlanPlanCompositor.exposedSurfaces([lowerItem], scene)),
    1,
  );
});

test("registered annotations cannot become physical occluders", () => {
  const element = { dataset: {} };
  FloorPlanStairProjectionView.register(element, { occludes: true });

  assert.equal(element.planProjection.role, "annotation");
  assert.equal(element.planProjection.occludes, false);
  assert.deepEqual(
    FloorPlanPlanCompositor.occludingSurfaces([
      { ...element.planProjection, footprints: [{ owner: "label" }] },
    ]),
    [],
  );
});

test("physical floor surfaces still occlude lower elements", () => {
  const lowerItem = {
    owner: "lower-item",
    plane: [0, 0, 0.8],
    polygon: FloorPlanGeometryOperations.rectangle({
      x: 0,
      y: 0,
      w: 1,
      l: 1,
    }),
  };
  const upperFloor = {
    owner: "upper-floor",
    plane: [0, 0, 3],
    polygon: FloorPlanGeometryOperations.rectangle({
      x: 0,
      y: 0,
      w: 1,
      l: 1,
    }),
  };
  const scene = FloorPlanPlanCompositor.occludingSurfaces([], [upperFloor]);

  close(
    area(FloorPlanPlanCompositor.exposedSurfaces([lowerItem], scene)),
    0,
  );
});

test("a vertical opening is clipped by the visible attic above its source floor", (t) => {
  const base = { x: 0, y: 0, w: 2, l: 2, z0: 2, z1: 2 };
  const upper = { ...base, w: 1, z0: 3, z1: 3, id: "attic" };
  const room = {
    dataset: { id: "attic" },
    classList: { contains: () => false },
    normalizedParts: [upper],
    geometryParts: [],
  };
  const opening = {
    dataset: {},
    planProjection: { roomFloor: true, occludes: false, floorOnly: true },
    projectionGeometry: base,
    classList: { contains: () => false },
  };
  const plan = {
    roomElements: [room],
    root: {
      querySelectorAll: (selector) => selector === "[data-plan-projection]" ? [opening] : [],
    },
  };
  const view = FloorPlanStairProjectionView;
  let openingArea;
  t.mock.method(view, "applyClip", (element, _part, polygons) => {
    if (element === opening) openingArea = area(polygons);
  });
  view.update(plan);
  close(openingArea, 2);
  room.classList.contains = (name) => name === "room-visibility-hidden";
  view.update(plan);
  close(openingArea, 4);
});

test("a lower door and its swing are clipped by the visible attic", (t) => {
  const base = { x: 0, y: 0, w: 2, l: 2, z0: 2, z1: 2 };
  const upper = { ...base, x: -5, y: -5, w: 6, l: 12, z0: 3, z1: 3, id: "attic" };
  const room = {
    dataset: { id: "attic" },
    classList: { contains: () => false },
    normalizedParts: [upper],
    geometryParts: [],
  };
  const opening = {
    dataset: {},
    planProjection: { roomFloor: true, occludes: false, floorOnly: true, margin: 2.05 },
    projectionGeometry: base,
    classList: { contains: () => false },
  };
  const plan = {
    roomElements: [room],
    root: {
      querySelectorAll: (selector) => selector === "[data-plan-projection]" ? [opening] : [],
    },
  };
  const view = FloorPlanStairProjectionView;
  let openingArea;
  t.mock.method(view, "applyClip", (element, _part, polygons) => {
    if (element === opening) openingArea = area(polygons);
  });
  view.update(plan);
  close(openingArea, 6.1 * 3.05);
  room.classList.contains = (name) => name === "room-visibility-hidden";
  view.update(plan);
  close(openingArea, 6.1 ** 2);
});

test("a lower window is clipped by the visible attic", (t) => {
  const base = { x: 0, y: 0, w: 2, l: 2, z0: 2, z1: 2 };
  const upper = { ...base, x: -5, y: -5, w: 6, l: 12, z0: 3, z1: 3, id: "attic" };
  const room = {
    dataset: { id: "attic" },
    classList: { contains: () => false },
    normalizedParts: [upper],
    geometryParts: [],
  };
  const opening = {
    dataset: {},
    planProjection: { roomFloor: true, occludes: false, floorOnly: true },
    projectionGeometry: base,
    classList: { contains: () => false },
  };
  const plan = {
    roomElements: [room],
    root: {
      querySelectorAll: (selector) => selector === "[data-plan-projection]" ? [opening] : [],
    },
  };
  const view = FloorPlanStairProjectionView;
  let openingArea;
  t.mock.method(view, "applyClip", (element, _part, polygons) => {
    if (element === opening) openingArea = area(polygons);
  });
  view.update(plan);
  close(openingArea, 2);
  room.classList.contains = (name) => name === "room-visibility-hidden";
  view.update(plan);
  close(openingArea, 4);
});

test("a higher floor covers the stair label and access marking until hidden", (t) => {
  const box = { id: "attic", x: 0, y: 0, w: 2, l: 2, z0: 3 };
  const room = {
    dataset: { id: "attic" },
    classList: { contains: () => false },
    normalizedParts: [box],
    geometryParts: [],
  };
  const access = {
    dataset: {},
    planProjection: { roomFloor: true, occludes: false, floorOnly: true, updateWhenHidden: true },
    projectionGeometry: { ...box, z0: 2 },
  };
  let labelHidden;
  const stair = {
    dataset: { roomId: "main-stair" },
    annotationGeometry: { ...box, z0: 2 },
    classList: { toggle: (_name, hidden) => { labelHidden = hidden; } },
  };
  const plan = {
    roomElements: [room],
    stairElements: [{
      dataset: { id: "main-stair", kind: "stair" },
      classList: { contains: () => false, toggle() {} },
      normalizedParts: [{ x: 0, y: 0, w: 2, l: 2, z0: 2, z1: 2 }],
      geometryParts: [],
    }],
    root: {
      querySelectorAll(selector) {
        if (selector === "[data-plan-projection]") return [access];
        return [];
      },
    },
    annotationLayer: { querySelectorAll: () => [stair] },
  };
  let accessArea;
  const view = FloorPlanStairProjectionView;
  t.mock.method(view, "applyClip", (element, _part, polygons) => {
    if (element === access) accessArea = area(polygons);
  });

  view.update(plan);
  close(accessArea, 0);
  assert.equal(labelHidden, true);

  room.classList.contains = (name) => name === "room-visibility-hidden";
  view.update(plan);
  close(accessArea, 4);
  assert.equal(labelHidden, false);
});

test("stair circulation hatching stays above a covering foyer floor", (t) => {
  const foyer = {
    dataset: { id: "foyer" },
    classList: { contains: () => false },
    normalizedParts: [{ x: 0, y: 0, w: 2, l: 2, z0: 3, z1: 3 }],
    geometryParts: [],
  };
  const access = {
    dataset: {},
    classList: { contains: () => false },
    style: { clipPath: "old-clip" },
    querySelector: () => null,
    planProjection: {
      role: "annotation",
      roomFloor: true,
      occludes: false,
      floorOnly: true,
      occlusionMode: "overlay",
    },
    projectionGeometry: { x: 0, y: 0, w: 2, l: 2, z0: 0, z1: 0 },
  };
  const plan = {
    roomElements: [foyer],
    stairElements: [],
    allRooms: [],
    allRoofs: [],
    visibleFloors: () => [],
    root: {
      querySelectorAll: (selector) =>
        selector === "[data-plan-projection]" ? [access] : [],
    },
  };
  let accessWasClipped = false;
  t.mock.method(FloorPlanStairProjectionView, "applyClip", (target) => {
    if (target === access) accessWasClipped = true;
  });

  FloorPlanStairProjectionView.update(plan);

  assert.equal(accessWasClipped, false);
  assert.equal(access.style.clipPath, "");
});

test("item-only projection updates clip items without recalculating door symbols", (t) => {
  const room = {
    dataset: { id: "attic" },
    classList: { contains: () => false },
    normalizedParts: [{ x: 0, y: 0, w: 2, l: 2, z0: 3, z1: 3 }],
    geometryParts: [],
  };
  const makeProjected = (kind) => ({
    dataset: { kind },
    classList: { contains: () => false, toggle() {} },
    planProjection: { role: kind, occludes: false },
    projectionGeometry: { x: 0, y: 0, w: 1, l: 1, z0: 0, z1: 0 },
  });
  const item = makeProjected("item");
  const door = makeProjected("opening");
  const plan = {
    roomElements: [room],
    stairElements: [],
    itemElements: [item],
    allRooms: [],
    allRoofs: [],
    visibleFloors: () => [],
    root: { querySelectorAll: () => [item, door] },
  };
  const clipped = [];
  t.mock.method(FloorPlanStairProjectionView, "applyClip", (target) => {
    clipped.push(target);
  });

  FloorPlanStairProjectionView.update(plan, {
    targetFilter: (target) => plan.itemElements.includes(target),
  });

  assert.deepEqual(clipped, [item]);
});

test("higher physical walls clip detached room annotations", (t) => {
  const annotation = {
    dataset: { roomId: "lower-room" },
    annotationGeometry: { x: 0, y: 0, w: 2, l: 2, z0: 0 },
    offsetWidth: 100,
    offsetHeight: 20,
    classList: { toggle(_name, hidden) { this.hidden = hidden; } },
  };
  const wall = {
    dataset: {},
    classList: { contains: () => false },
    planProjection: { role: "wall", occludes: true },
    projectionGeometry: { x: 0.5, y: 0.9, w: 1, l: 0.2, z0: 3, z1: 3 },
  };
  const plan = {
    viewportScale: 100,
    roomElements: [],
    stairElements: [],
    visibleFloors: () => [],
    allRooms: [],
    allRoofs: [],
    annotationLayer: { querySelectorAll: () => [annotation] },
    root: {
      querySelectorAll: (selector) =>
        selector === "[data-plan-projection]" ? [wall] : [],
    },
  };
  let clippedLabelArea;
  t.mock.method(FloorPlanStairProjectionView, "applyClip", (target, _part, polygons) => {
    if (target === annotation) clippedLabelArea = area(polygons);
  });

  FloorPlanStairProjectionView.update(plan);

  close(clippedLabelArea, 0);
  assert.equal(annotation.classList.hidden, true);
});

test("a compound stair label is not clipped by its own raised treads", (t) => {
  const stairPart = flight({ id: "main-stair.flight", w: 2, l: 2, risers: 2 });
  const stairPartElement = {
    dataset: {},
    classList: { contains: () => false },
    style: {},
  };
  const stair = {
    dataset: { id: "main-stair", kind: "stair" },
    classList: { contains: () => false, toggle() {} },
    normalizedParts: [stairPart],
    geometryParts: [{ id: stairPart.id, element: stairPartElement }],
  };
  const annotation = {
    dataset: { roomId: "main-stair" },
    annotationGeometry: { x: 0, y: 0, w: 2, l: 2, z0: 0 },
    offsetWidth: 100,
    offsetHeight: 20,
    classList: { toggle(_name, hidden) { this.hidden = hidden; } },
  };
  const plan = {
    viewportScale: 100,
    stairElements: [stair],
    roomElements: [],
    allRoofs: [],
    visibleFloors: () => [],
    annotationLayer: { querySelectorAll: () => [annotation] },
    root: { querySelectorAll: () => [] },
  };
  let labelArea;
  t.mock.method(FloorPlanStairProjectionView, "applyClip", (target, _part, polygons) => {
    if (target === annotation) labelArea = area(polygons);
  });

  FloorPlanStairProjectionView.update(plan);

  close(labelArea, 0.2);
  assert.equal(annotation.classList.hidden, false);
});

test("a lower passage is clipped by the visible attic", (t) => {
  const base = { x: 0, y: 0, w: 2, l: 2, z0: 2, z1: 2 };
  const upper = { ...base, x: -5, y: -5, w: 6, l: 12, z0: 3, z1: 3, id: "attic" };
  const room = {
    dataset: { id: "attic" },
    classList: { contains: () => false },
    normalizedParts: [upper],
    geometryParts: [],
  };
  const opening = {
    dataset: {},
    projectionGeometry: base,
    classList: { contains: () => false },
  };
  const plan = {
    roomElements: [room],
    root: {
      querySelectorAll: (selector) => selector === "[data-plan-projection]" ? [opening] : [],
    },
  };
  FloorPlanOpeningView.renderWallFeature({
    add: () => opening,
    rooms: new Map(),
    currentFloorHeight: base.z0,
  }, { type: "opening", roomId: "lower", x: 0, y: 0, w: base.w, horizontal: true },
  "plan-opening");
  assert.equal(opening.dataset.planProjection, "");
  const view = FloorPlanStairProjectionView;
  let openingArea;
  t.mock.method(view, "applyClip", (element, _part, polygons) => {
    if (element === opening) openingArea = area(polygons);
  });
  view.update(plan);
  close(openingArea, 2);
  room.classList.contains = (name) => name === "room-visibility-hidden";
  view.update(plan);
  close(openingArea, 4);
});

test("a middle-floor wall is covered by the attic and covers the lower floor", (t) => {
  const box = { id: "part", x: 0, y: 0, w: 2, l: 2 };
  const room = (id, z0, w) => ({
    dataset: { id },
    normalizedParts: [{ ...box, z0, w }],
    geometryParts: [],
    classList: { contains: () => false },
  });
  const ground = room("ground", 0, 2);
  const attic = room("attic", 6, 1);
  const wall = {
    dataset: {},
    projectionGeometry: { ...box, z0: 3, z1: 8, topPlane: [0, 0, 8] },
    planProjection: {
      role: "wall",
      occludes: true,
      roomFloor: true,
      elevation: 3,
    },
    classList: { contains: () => false },
  };
  const plan = {
    roomElements: [ground, attic],
    root: {
      querySelectorAll: (selector) => selector === "[data-plan-projection]" ? [wall] : [],
    },
  };
  const areas = new Map();
  const view = FloorPlanStairProjectionView;
  t.mock.method(view, "applyClip", (element, _part, polygons) => {
    areas.set(element, area(polygons));
  });
  view.update(plan);
  close(areas.get(attic), 2);
  close(areas.get(wall), 2);
  close(areas.get(ground), 0);
});

test("visible roofs do not erase room floors, stairs, items or room annotations", (t) => {
  const room = {
    dataset: { id: "upper-room" },
    normalizedParts: [{ x: 0, y: 0, w: 2, l: 2, z0: 0, z1: 3 }],
    geometryParts: [],
    classList: { contains: () => false },
  };
  const item = {
    dataset: {},
    planProjection: { role: "item", occludes: true },
    projectionGeometry: { x: 0, y: 0, w: 1, l: 1, z0: 0, z1: 1 },
    classList: { contains: () => false },
  };
  const stair = {
    dataset: { id: "stair", kind: "stair" },
    normalizedParts: [{ x: 0, y: 0, w: 1, l: 2, z0: 0, z1: 3 }],
    geometryParts: [],
    classList: { contains: () => false, toggle() {} },
  };
  const annotation = {
    dataset: { roomId: "upper-room" },
    annotationGeometry: { x: 0, y: 0, w: 2, l: 2, z0: 0 },
    classList: { toggle() {} },
  };
  const roof = { id: "transverse-roof" };
  const plan = {
    roomElements: [room],
    stairElements: [stair],
    allRooms: [],
    allSlabs: [],
    allRoofs: [roof],
    hiddenRoofs: new Set(),
    currentConfig: {},
    visibleFloors: () => [],
    annotationLayer: {
      querySelectorAll: () => [annotation],
    },
    root: {
      querySelectorAll: (selector) =>
        selector === "[data-plan-projection]"
          ? [item]
          : selector === ".room-annotation[data-room-id]"
            ? [annotation]
            : [],
    },
  };
  const roofCountsByOwner = new Map();
  t.mock.method(FloorPlanRoofGeometry, "intersectingSurfaces", () => [
    { roof, polygons: [[[0, 0, 2], [2, 0, 2], [2, 2, 2], [0, 2, 2]]] },
  ]);
  t.mock.method(FloorPlanPlanCompositor, "surfaceFromVertices", () => ({ roof }));
  t.mock.method(
    FloorPlanPlanCompositor,
    "occludingSurfaces",
    (_entries, _floors, roofs) => ({ roofCount: roofs.length }),
  );
  t.mock.method(FloorPlanPlanCompositor, "exposedSurfaces", (surfaces, scene) => {
    const owner = surfaces[0]?.owner;
    const counts = roofCountsByOwner.get(owner) ?? [];
    counts.push(scene.roofCount);
    roofCountsByOwner.set(owner, counts);
    return surfaces.map(({ polygon }) => polygon);
  });
  t.mock.method(FloorPlanStairProjectionView, "applyClip", () => {});

  FloorPlanStairProjectionView.update(plan);

  assert.deepEqual(roofCountsByOwner.get(room), [0, 0]);
  assert.deepEqual(roofCountsByOwner.get(stair), [0]);
  assert.deepEqual(roofCountsByOwner.get(item), [0]);
});
