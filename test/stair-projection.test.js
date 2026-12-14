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
