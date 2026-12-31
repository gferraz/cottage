const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");
const flight = (extra = {}) => ({
  ownerId: "future-stair",
  id: "run",
  floorId: "ground",
  classes: "stair-flight",
  x: 0,
  y: 0,
  w: 4,
  l: 1,
  z0: 0,
  z1: 4,
  h: 4,
  stairAxis: "horizontal",
  stairRise: "up",
  stairDirection: "forward",
  ...extra,
});
const floors = [
  { id: "ground", z0: 0 },
  { id: "upper", z0: 4 },
];
const analyze = (parts, levels = floors, roofs) =>
  FloorPlanStairHeadroom.analyze(parts, levels, roofs);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("stair surface preparation shares geometry while retaining landing validation", () => {
  const flightSurface = FloorPlanGeometry.stairSurface(flight());
  assert.equal(flightSurface.flight, true);
  assert.equal(flightSurface.polygon.length, 4);
  const nonFlatLanding = {
    ...flight(),
    classes: "stair-landing",
    z1: 0.1,
  };
  assert.equal(
    FloorPlanGeometry.stairSurface(
      {
        ...nonFlatLanding,
      },
      { flatLanding: true, finitePlane: true },
    ),
    null,
  );
  assert.notEqual(FloorPlanGeometry.stairSurface(nonFlatLanding), null);
});

test("class matching recognizes complete tokens in strings and arrays", () => {
  assert.equal(
    FloorPlanGeometry.hasClass("room stair-flight", "stair-flight"),
    true,
  );
  assert.equal(
    FloorPlanGeometry.hasClass("stair-flight-like", "stair-flight"),
    false,
  );
  assert.equal(
    FloorPlanGeometry.hasClass(["stair-landing"], "stair-landing"),
    true,
  );
});

test("split-level clearance is clipped to real room floors and ignores empty levels and stair surfaces", () => {
  const regions = FloorPlanStairHeadroom.floorRegions([
    { floorId: "front", parts: [{ x: 0, y: 0, w: 2, l: 1, z0: 0 }] },
    { floorId: "center", parts: [{ x: 2, y: 0, w: 2, l: 1, z0: 0.5 }] },
    { floorId: "front", parts: [flight({ z0: 1, z1: 4, h: 3 })] },
  ]);
  const results = FloorPlanStairHeadroom.analyze(
    [flight()],
    [
      { id: "front", z0: 0 },
      { id: "center", z0: 0.5 },
      { id: "empty", z0: -1 },
    ],
    [],
    regions,
  );
  assert.deepEqual(
    results.map((result) => result.floorId),
    ["front", "center"],
  );
  results.forEach((result) => {
    close(result.covered.area, 2);
  });
  for (const result of results)
    for (const polygon of result.covered.polygons) {
      assert.ok(
        polygon.every((point) =>
          result.floorId === "front"
            ? point[0] <= 2 + 1e-8
            : point[0] >= 2 - 1e-8,
        ),
      );
    }
  assert.equal(results[1].floorZ, 0.5);
  assert.deepEqual(
    FloorPlanStairHeadroom.analyze([flight()], floors, [], []),
    [],
  );
});

test("painted stair zones are disjoint across owners and selected heights without mutating analyses", () => {
  const parts = [
    flight(),
    flight({ ownerId: "second", id: "other", x: 1, w: 2 }),
  ];
  const input = analyze(parts, [
    { id: "lower", z0: 0 },
    { id: "higher", z0: 1 },
  ]);
  const original = structuredClone(input);
  const regions = FloorPlanStairHeadroom.presentationRegions(input);
  assert.equal(regions[0].floorId, "higher");
  const polygons = regions.flatMap((result) => result.covered.polygons);
  const sum = polygons.reduce(
    (area, polygon) => area + FloorPlanHeadroomAnalysis.area(polygon),
    0,
  );
  const union = FloorPlanHeadroomAnalysis.union(polygons).reduce(
    (area, polygon) => area + FloorPlanHeadroomAnalysis.area(polygon),
    0,
  );
  close(sum, union);
  close(sum, 4);
  assert.deepEqual(input, original);
  const onlySecond = FloorPlanStairHeadroom.presentationRegions(
    input.filter(
      (result) => result.ownerId === "second" && result.floorId === "lower",
    ),
  );
  assert.equal(onlySecond.length, 1);
  close(onlySecond[0].covered.area, 2);
});

test("room shading excludes active stair zones and restores its original bands outside layer zero", () => {
  const [result] = analyze([flight()]);
  const original = structuredClone(result);
  const plan = { activeStairHeadroomRegions: [result] };
  close(FloorPlanHeadroomView.presentationResult(plan, result).covered.area, 0);
  assert.deepEqual(result, original);
  plan.activeStairHeadroomRegions = [];
  assert.equal(FloorPlanHeadroomView.presentationResult(plan, result), result);
});

test("stair clearance reuses roof height thresholds and partitions the flight footprint", () => {
  const input = [flight()];
  const original = structuredClone(input);
  const [result] = analyze(input);
  assert.equal(analyze(input).length, 1);
  assert.equal(result.floorId, "ground");
  assert.equal(result.ownerId, "future-stair");
  assert.deepEqual(
    result.areas.map((area) => area.height),
    [1.3, 1.8, 2.1, 2.3, 3.1, 4],
  );
  result.bands.forEach((band, index) => {
    close(band.area, [1.3, 0.5, 0.3, 0.2, 0.8, 0.9, 0][index]);
  });
  close(
    result.bands.reduce((sum, band) => sum + band.area, 0),
    result.covered.area,
  );
  assert.deepEqual(input, original);
});
test("reversed and descending definitions move the low region without changing areas", () => {
  const forward = analyze([flight()])[0];
  const reverse = analyze([flight({ stairDirection: "reverse" })])[0];
  const descending = analyze([flight({ stairRise: "down" })])[0];
  close(forward.bands[0].area, reverse.bands[0].area);
  close(reverse.bands[0].area, descending.bands[0].area);
  assert.ok(forward.bands[0].labelPosition[0] < 2);
  assert.ok(reverse.bands[0].labelPosition[0] > 2);
  const vertical = analyze([flight({ stairAxis: "vertical", w: 1, l: 4 })])[0];
  close(vertical.bands[0].area, forward.bands[0].area);
  assert.ok(vertical.bands[0].labelPosition[1] < 2);
});
test("explicit risers follow the underside already used by wall clipping and 3D", () => {
  const part = flight({ risers: 8 });
  const [result] = analyze([part]);
  const plane = FloorPlanWalls.stairUndersidePlane(part);
  close(-plane[0] * 4 - plane[3], 3.5);
  close(result.areas[0].area, 4 - (1.3 * 4) / 3.5);
});
test("level landings, multiple owners and floors use absolute underside elevations", () => {
  const landing = { ...flight(), classes: "stair-landing", z0: 2, z1: 2, h: 0 };
  const results = analyze(
    [landing, flight({ ownerId: "second", x: 10 })],
    [
      { id: "lower", z0: -2 },
      { id: "ground", z0: 0 },
      { id: "upper", z0: 4 },
    ],
  );
  assert.equal(results.length, 4);
  const below = results.find(
    (r) => r.ownerId === "future-stair" && r.floorId === "ground",
  );
  close(below.bands[2].area, 4);
  const deep = results.find(
    (r) => r.ownerId === "future-stair" && r.floorId === "lower",
  );
  close(deep.bands[6].area, 4);
});
test("the lowest overlapping underside or roof limits headroom without double-counting", () => {
  const [result] = analyze([
    flight(),
    {
      ...flight(),
      id: "landing",
      classes: "stair-landing",
      z0: 2,
      z1: 2,
      h: 0,
    },
  ]);
  close(result.areas[0].area, 2.7);
  close(result.areas[1].area, 2.2);
  close(result.areas[2].area, 0);
  const roofs = [
    {
      polygons: [
        [
          [0, 0, 1],
          [4, 0, 1],
          [4, 1, 1],
          [0, 1, 1],
        ],
      ],
    },
  ];
  const [underRoof] = analyze([flight()], floors, roofs, []);
  close(underRoof.areas[0].area, 0);
  close(underRoof.bands[0].area, 4);
});
test("invalid flat flights and rotations are not rendered as invented clearance", () => {
  assert.deepEqual(
    analyze([
      flight({ h: 0, z1: 0 }),
      flight({ rotation: 90 }),
      flight({ risers: 1 }),
    ]),
    [],
  );
});
test("headroom visibility follows stair visibility; analysis identity is preserved", () => {
  for (const cutoff of [null, "above-zero", 1, 2])
    assert.equal(FloorPlanStairHeadroomView.isVisible(cutoff, [1, 2]), false);
  assert.equal(FloorPlanStairHeadroomView.isVisible(0, [1, 2]), true);
  assert.equal(FloorPlanStairHeadroomView.isVisible(0, [0, 1]), false);
  assert.equal(FloorPlanStairHeadroomView.isVisible(0, []), false);
  const results = analyze([flight()]);
  const hidden = [];
  const plan = {
    hiddenStairs: new Set(),
    stairHeadroomResults: results,
    stairConnectivity: FloorPlanStairConnectivity.analyze([flight()], floors),
    stairSourceLayers: new Map([["future-stair.run", 1]]),
    roomElements: [],
    stairElements: [],
    root: {
      querySelectorAll: () => [
        {
          dataset: { stairHeadroomOwner: "future-stair" },
          classList: { toggle: (_name, value) => hidden.push(value) },
        },
      ],
    },
  };
  FloorPlanStairHeadroomView.updateVisibility(plan);
  plan.hiddenStairs.add("future-stair");
  FloorPlanStairHeadroomView.updateVisibility(plan);
  assert.deepEqual(hidden, [false, true]);
  assert.equal(plan.stairHeadroomResults, results);
});
test("stair and roof presentation share interval labels, colors and collision suppression", () => {
  const previous = globalThis.document;
  const element = (tag) => ({
    tag,
    attributes: {},
    children: [],
    namespaceURI: "svg",
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    append(child) {
      this.children.push(child);
    },
  });
  globalThis.document = { createElementNS: (_namespace, tag) => element(tag) };
  try {
    const svg = element("svg");
    const splitHeight = FloorPlanHeadroomAnalysis.analyzeRoom(
      { z0: 0, parts: [{ x: 0, y: 0, w: 8, l: 1 }] },
      [
        {
          polygons: [
            [
              [0, 0, 1],
              [8, 0, 4],
              [8, 1, 4],
              [0, 1, 1],
            ],
          ],
        },
      ],
      [],
      [1.3, 1.8, 2.1, 2.3, 3.1],
    );
    FloorPlanHeadroomView.appendBands(
      { formatMeters: String },
      svg,
      splitHeight,
      {
        colors: ["low", "mid-low", "mid", "high", "blue"],
        label: "Sob a escada",
        allLabels: true,
      },
    );
    assert.deepEqual(
      svg.children
        .filter((child) => child.tag === "text")
        .map((child) => child.textContent),
      ["1–1,3 m", "1,3–1,8 m", "1,8–2,1 m", "2,3–3,1 m", "3,1–4 m"],
    );
    assert.deepEqual(
      svg.children
        .filter((child) => child.tag === "path")
        .map((child) => child.attributes.fill),
      ["rgba(210, 110, 25, 0.24)", "low", "mid-low", "mid", "high", "blue"],
    );
    const narrow = element("svg");
    const narrowResult = FloorPlanHeadroomAnalysis.analyzeRoom(
      { z0: 0, parts: [flight()] },
      [
        {
          polygons: [
            [
              [0, 0, 1],
              [4, 0, 4],
              [4, 1, 4],
              [0, 1, 1],
            ],
          ],
        },
      ],
      [],
    );
    FloorPlanHeadroomView.appendBands(
      { formatMeters: String },
      narrow,
      narrowResult,
      {
        colors: ["low", "mid-low", "mid", "high", "blue", "purple"],
        label: "Sob a escada",
        allLabels: true,
      },
    );
    assert.equal(
      narrow.children.filter((child) => child.tag === "path").length,
      7,
    );
    assert.ok(
      narrow.children.filter((child) => child.tag === "text").length < 7,
    );
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});
