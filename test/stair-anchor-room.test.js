const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

// Bay roof heights now depend on the installed window models.
window.FloorPlanWindowLibrary = FloorPlanParser.parse(
  require("node:fs").readFileSync("lib/windows.json5", "utf8"),
);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const room = (id, x = 0, walls = []) => ({
  id,
  pos: [x, 0],
  size: [4, 4],
  walls,
});
const stair = (anchor) => ({
  id: "stairs",
  anchor,
  parts: [{ direction: "+y", to: "z0 + 1.02" }],
});
const prepare = (source, coordinateAdapter) => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(
    { z0: 0, ceiling_height: 3, ...source },
    { coordinateAdapter },
  );
  return plan;
};

test("unique anchor room supplies inside wall faces without reducing flight dimensions", () => {
  const plan = prepare({
    rooms: [room("hall", 0, ["left", "right", "front", "rear"])],
    stairs: [stair({ x0: 0, y0: 0, z0: 0 })],
  });
  assert.deepEqual(plan.errors, []);
  const part = plan.getRoomGeometry("stairs").normalizedParts[0];
  close(part.x, plan.model.coordinateFrame === "cartesian" ? 0.06 : -1.26);
  close(part.y, 0.06);
  close(part.w, 1.2);
  close(part.l, 1.4);
});

test("shared boundaries require room and use the selected side even for a neighbour-owned wall", () => {
  const rooms = [room("a", 0, ["right"]), room("b", 4)];
  const ambiguous = prepare({ rooms, stairs: [stair({ x0: 4, y0: 1 })] });
  assert.ok(
    ambiguous.errors.some(
      (e) => e.id === "stairs" && /ambígua.*a, b.*anchor.room/.test(e.message),
    ),
  );
  for (const [id, key, face] of [
    ["a", "x1", 3.94],
    ["b", "x0", 4.06],
  ]) {
    const plan = prepare({
      rooms,
      stairs: [stair({ room: id, [key]: 4, y0: 1 })],
    });
    assert.deepEqual(plan.errors, []);
    const part = plan.getRoomGeometry("stairs").normalizedParts[0];
    if (plan.model.coordinateFrame === "cartesian")
      close(part.x + (key === "x1" ? part.w : 0), face);
    else close(part.x + (key === "x0" ? part.w : 0), -face);
  }
});

test("overlapping rooms require selection, while different storey elevations disambiguate automatically", () => {
  const overlapping = prepare({
    rooms: [room("a"), room("b")],
    stairs: [stair({ x0: 1, y0: 1 })],
  });
  assert.ok(overlapping.errors.some((e) => /ambígua/.test(e.message)));
  const chosen = prepare({
    rooms: [room("a"), room("b")],
    stairs: [stair({ room: "b", x0: 1, y0: 1 })],
  });
  assert.deepEqual(chosen.errors, []);
  const plan = prepare({
    floors: [
      { id: "ground", z0: 0, ceiling_height: 3, rooms: [room("a")] },
      { id: "upper", z0: 3, ceiling_height: 3, rooms: [room("b")] },
    ],
    stairs: [
      {
        id: "stairs",
        anchor: { x0: 1, y0: 1, z1: 3 },
        parts: [{ direction: "+y", to: 1.98 }],
      },
    ],
  });
  assert.deepEqual(plan.errors, []);
  close(plan.getRoomGeometry("stairs").normalizedParts[0].z1, 3);
});

test("anchor room checks use actual compound parts and reject invalid or outside selections", () => {
  const compound = {
    id: "l-room",
    parts: [
      { pos: [0, 0], size: [4, 1] },
      { pos: [0, 1], size: [1, 3] },
    ],
    walls: [],
  };
  for (const anchor of [
    { x0: 2, y0: 2 },
    { room: "l-room", x0: 2, y0: 2 },
    { room: "missing", x0: 0.5, y0: 0.5 },
  ]) {
    const plan = prepare({ rooms: [compound], stairs: [stair(anchor)] });
    assert.ok(
      plan.errors.some(
        (e) =>
          e.id === "stairs" && /fora dos cômodos|não contém/.test(e.message),
      ),
    );
  }
});

test("outdoor rooms and interior absolute coordinates keep anchors unchanged", () => {
  const plan = prepare({
    rooms: [{ ...room("yard"), type: "outdoor" }],
    stairs: [stair({ x1: 2, y1: 2 })],
  });
  assert.deepEqual(plan.errors, []);
  const first = plan.getRoomGeometry("stairs").normalizedParts[0];
  close(
    plan.model.coordinateFrame === "cartesian" ? first.x + first.w : first.x,
    plan.model.coordinateFrame === "cartesian" ? 2 : -2,
  );
  close(first.y + first.l, 2);
});

test("only the anchor belongs to its room; later parts can cross into another room", () => {
  const plan = prepare({
    rooms: [room("a"), room("b", 4)],
    stairs: [
      {
        id: "stairs",
        anchor: { x0: 1, y0: 1 },
        parts: [{ direction: "+x", to: 1.02, run: 5 }],
      },
    ],
  });
  assert.deepEqual(plan.errors, []);
  const first = plan.getRoomGeometry("stairs").normalizedParts[0];
  close(first.x, plan.model.coordinateFrame === "cartesian" ? 1 : -6);
});

test("the cottage stair clears the office wall and does not cap a lateral wall", () => {
  const source = FloorPlanParser.parse(
    require("node:fs").readFileSync(
      "test/fixtures/cottage-left-living.json5",
      "utf8",
    ),
  );
  const before = JSON.stringify(source);
  const plan = prepare(source);
  assert.ok(
    !plan.errors.some((e) => e.category === "stair" || e.category === "wall"),
  );
  const first = plan.getRoomGeometry("main-stairs").normalizedParts[0];
  const cartesian = plan.model.coordinateFrame === "cartesian";
  const office = plan.walls.get(cartesian ? "office-left" : "office-right");
  close(
    cartesian ? first.x + first.w : first.x,
    cartesian ? office.x : office.x + office.w,
  );
  close(first.w, 1.2);
  assert.equal(
    office.undersideLimits.filter((limit) => limit.stairWallContact).length,
    0,
  );
  assert.equal(JSON.stringify(source), before);
});

test("an ambiguous cottage anchor reports diagnostics even when slab openings reference its parts", () => {
  const source = FloorPlanParser.parse(
    require("node:fs").readFileSync(
      "test/fixtures/cottage-left-living.json5",
      "utf8",
    ),
  );
  delete source.stairs.find((s) => s.id === "main-stairs").anchor.room;
  const plan = prepare(source);
  assert.ok(
    plan.errors.some(
      (e) =>
        e.id === "main-stairs" &&
        /(?:ambígua|depende).*anchor.room/.test(e.message),
    ),
  );
  assert.ok(
    plan.errors.some(
      (e) => e.category === "opening" && /objeto inválido/.test(e.message),
    ),
  );
});

test("explicit anchor room does not evaluate rooms derived from this stair or its parts", () => {
  for (const target of ["stairs", "run"]) {
    const source = {
      rooms: [
        room("hall"),
        {
          id: "vestibule",
          from: [0, `${target}.y1`],
          to: [4, 8],
          walls: ["left", "rear"],
        },
        { id: "dependent", from: [0, "vestibule.y1"], to: [4, 10], walls: [] },
      ],
      stairs: [
        {
          id: "stairs",
          anchor: { room: "hall", x0: 0, y0: 0 },
          parts: [{ id: "run", direction: "+y", to: 1.02 }],
        },
      ],
    };
    const before = JSON.stringify(source);
    const plan = prepare(source);
    assert.deepEqual(plan.errors, []);
    close(
      plan.getRoomGeometry("vestibule").y0(),
      plan.getRoomGeometry("stairs").y1(),
    );
    close(
      plan.getRoomGeometry("stairs").x0(),
      plan.model.coordinateFrame === "cartesian" ? 0 : -1.2,
    );
    assert.equal(JSON.stringify(source), before);
    delete source.stairs[0].anchor.room;
    const unresolved = prepare(source);
    assert.ok(
      unresolved.errors.some(
        (e) => e.id === "stairs" && /Informe anchor.room/.test(e.message),
      ),
    );
  }
});

const historicalAdapter = {
  normalize: (config) => FloorPlanLegacyCoordinateReflection.reflectX(config),
};

test("Cartesian stairs preserve physical wall clearances and direction across the model switch", () => {
  const cases = [
    {
      rooms: [room("hall", 0, ["left", "right", "front", "rear"])],
      stairs: [stair({ x0: 0, y0: 0, z0: 0 })],
    },
    {
      rooms: [room("a", 0, ["right"]), room("b", 4)],
      stairs: [stair({ room: "b", x0: 4, y0: 1 })],
    },
    {
      rooms: [room("a"), room("b", 4)],
      stairs: [
        {
          id: "stairs",
          anchor: { x0: 1, y0: 1 },
          parts: [{ direction: "+x", to: 1.02, run: 5 }],
        },
      ],
    },
  ];
  for (const config of cases) {
    const old = prepare(config, historicalAdapter),
      direct = prepare(config, FloorPlanCoordinateAdapters.cartesianDirect);
    assert.deepEqual(old.errors, []);
    assert.deepEqual(direct.errors, []);
    const first = old.getRoomGeometry("stairs").normalizedParts[0];
    const second = direct.getRoomGeometry("stairs").normalizedParts[0];
    close(-first.x - first.w, second.x);
    for (const key of ["y", "w", "l", "z0", "z1"])
      close(first[key], second[key]);
  }
});

test("Cartesian cottage stairs preserve their separation from the office wall", () => {
  const legacy = FloorPlanParser.parse(
    require("node:fs").readFileSync(
      "test/fixtures/legacy/site/cottage-left-living.json5",
      "utf8",
    ),
  );
  const migrated = FloorPlanParser.parse(
    require("node:fs").readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
  );
  const old = prepare(legacy, historicalAdapter),
    direct = prepare(migrated, FloorPlanCoordinateAdapters.cartesianDirect);
  assert.ok(
    !old.errors.some((error) =>
      /Modelo de janela desconhecido: cottage-casement/.test(error.message),
    ),
  );
  assert.ok(
    !direct.errors.some((e) => e.category === "stair" || e.category === "wall"),
  );
  const first = old.getRoomGeometry("main-stairs").normalizedParts[0];
  const second = direct.getRoomGeometry("main-stairs").normalizedParts[0];
  close(-first.x - first.w, second.x);
  for (const key of ["y", "w", "l", "z0", "z1"]) close(first[key], second[key]);
  // Historical X reflection reverses the internal side name for the same wall.
  const oldWall = old.walls.get("office-right"),
    newWall = direct.walls.get("office-left");
  close(-oldWall.x - oldWall.w, newWall.x);
  assert.equal(
    oldWall.undersideLimits.filter((limit) => limit.stairWallContact).length,
    newWall.undersideLimits.filter((limit) => limit.stairWallContact).length,
  );
});
