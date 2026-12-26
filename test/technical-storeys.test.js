const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

test("technical storeys combine split levels, room counts and their complete envelope without changing floors", () => {
  const a = { id: "a" },
    b = { id: "b" },
    c = { id: "c" };
  const floors = [
    { id: "upper", storey: "upper", z0: 3.51, rooms: [c] },
    { id: "center", storey: "ground", z0: 0.11, rooms: [b] },
    { id: "front", storey: "ground", label: "Térreo frontal", z0: 0.45, rooms: [a] },
    { id: "rear", storey: "ground", z0: -0.34, rooms: [] },
  ];
  const original = structuredClone(floors);
  const reference = (y, l) => ({
    x0: () => 0,
    x1: () => 4,
    y0: () => y,
    y1: () => y + l,
    geometryParts: [{ x: 0, y, w: 4, l }],
  });
  const plan = {
    model: { floors },
    roomReferences: new Map([
      ["a", reference(0, 3)],
      ["b", reference(3, 3)],
      ["c", reference(0, 6)],
    ]),
  };
  const groups = FloorPlanModel.presentationStoreys(plan);
  assert.deepEqual(
    groups.map((group) => group.label),
    ["Térreo frontal", "upper"],
  );
  assert.deepEqual(groups[0].floorIds, ["front", "center", "rear"]);
  assert.deepEqual(groups[0].rooms, [a, b]);
  assert.deepEqual(
    groups[0].floors.map((floor) => floor.z0),
    [0.45, 0.11, -0.34],
  );
  const rows = FloorPlanModel.floorRows(
    groups,
    new Map([
      ["a", a],
      ["b", b],
      ["c", c],
    ]),
    plan.roomReferences,
  );
  assert.deepEqual(
    rows.map((row) => [row.count, row.width, row.height, row.area]),
    [
      [2, 4, 6, 24],
      [1, 4, 6, 24],
    ],
  );
  const entries = ["front", "center", "rear", "upper"].map((floorId) => ({
    floorId,
  }));
  assert.deepEqual(
    entries.filter((entry) => FloorPlanLists.matchesFloor(entry, groups[0])),
    entries.slice(0, 3),
  );
  assert.deepEqual(
    entries.filter((entry) => FloorPlanLists.matchesFloor(entry, groups[1])),
    entries.slice(3),
  );
  assert.deepEqual(floors, original);
});

test("ungrouped floors remain separate and single-floor plans keep unqualified entries", () => {
  const floors = [
    { id: "a", label: "Anexo", z0: 0 },
    { id: "b", label: "Garagem", z0: 0 },
  ];
  const groups = FloorPlanModel.presentationStoreys({
    currentConfig: { floors },
  });
  assert.deepEqual(
    groups.map((group) => group.label),
    ["Anexo", "Garagem"],
  );
  assert.equal(FloorPlanLists.matchesFloor({ floorId: "b" }, groups[0]), false);
  assert.equal(
    FloorPlanLists.matchesFloor({ floorId: "a" }, { id: "a" }),
    true,
  );
  const [single] = FloorPlanModel.presentationStoreys({
    currentConfig: { z0: 0 },
  });
  assert.equal(FloorPlanLists.matchesFloor({}, single), true);
  assert.equal(FloorPlanLists.matchesFloor({}, null), true);
});

test("storey fallback keeps the authored value when label and id are absent", () => {
  const groups = FloorPlanModel.presentationStoreys({
    model: { floors: [{ storey: "upper", rooms: [] }] },
    roomReferences: new Map(),
  });
  assert.equal(groups[0].label, "upper");
});
