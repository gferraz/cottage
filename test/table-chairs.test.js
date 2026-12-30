require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;

function prepare(table, z0 = 0) {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    itemTypes: FloorPlanCatalog.items,
    currentFloorHeight: 0,
    references: new Map(),
    partReferenceStack: [],
  });
  const floor = { z0, items: [table] };
  const items = FloorPlanItems.items(plan, floor);
  const chairs = items.slice(1).map((item) => plan.resolveItemType(item));
  return { plan, floor, items, chairs };
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test("rectangular tables calculate chairs on all four sides with 5 cm clearance", () => {
  for (const [size, count] of [
    [[1.8, 0.9, 0.75], 8],
    [[2.7, 1.1], 10],
  ]) {
    const table = { id: "table", type: "table", pos: [0, 0], size };
    const { chairs } = prepare(table);
    assert.equal(chairs.length, count);
    const centers = chairs.map((chair) => [
      chair.pos[0] + 0.225,
      chair.pos[1] + 0.225,
    ]);
    const top = centers.filter(([, y]) => Math.abs(y + 0.275) < 1e-8);
    const bottom = centers.filter(
      ([, y]) => Math.abs(y - size[1] - 0.275) < 1e-8,
    );
    assert.equal(top.length, Math.floor((size[0] + 1e-9) / 0.6));
    assert.equal(bottom.length, top.length);
    assert.equal(centers.filter(([x]) => Math.abs(x + 0.275) < 1e-8).length, 1);
    assert.equal(
      centers.filter(([x]) => Math.abs(x - size[0] - 0.275) < 1e-8).length,
      1,
    );
    close(top.reduce((sum, [x]) => sum + x, 0) / top.length, size[0] / 2);
    chairs.forEach((chair, index) => {
      assert.equal(chair.id, `table-chair-${index + 1}`);
      assert.deepEqual(chair.size, [0.45, 0.45, 0.85]);
      assert.equal(chair.label, "Chair");
    });
  }
});

test("round and oval tables place inward-facing chairs around their perimeter", () => {
  for (const [w, l, expected] of [
    [1.2, 1.2, 6],
    [2, 1, 8],
  ]) {
    const { chairs } = prepare({
      type: "round-table",
      pos: [0, 0],
      size: [w, l, 0.75],
    });
    assert.equal(chairs.length, expected);
    for (const chair of chairs) {
      const angle = (chair.rotation * Math.PI) / 180;
      // The back is local +Y; the seat's front points inward.
      const nx = -Math.sin(angle),
        ny = Math.cos(angle);
      const edgeX = chair.pos[0] + 0.225 - nx * 0.275;
      const edgeY = chair.pos[1] + 0.225 - ny * 0.275;
      close(
        ((edgeX - w / 2) / (w / 2)) ** 2 + ((edgeY - l / 2) / (l / 2)) ** 2,
        1,
      );
    }
  }
});

test("chairs follow arbitrary table rotation and floor elevation without mutating input", () => {
  const base = { type: "table", pos: [2, 3] };
  const original = structuredClone(base);
  const zero = prepare(base).chairs;
  for (const rotation of [90, 180, 270, 37]) {
    const { chairs } = prepare({ ...base, rotation }, 3);
    const angle = (rotation * Math.PI) / 180;
    const cx =
      2 +
      (1.8 * Math.abs(Math.cos(angle)) + 0.9 * Math.abs(Math.sin(angle))) / 2;
    const cy =
      3 +
      (1.8 * Math.abs(Math.sin(angle)) + 0.9 * Math.abs(Math.cos(angle))) / 2;
    chairs.forEach((chair, index) => {
      const dx = zero[index].pos[0] + 0.225 - 2.9;
      const dy = zero[index].pos[1] + 0.225 - 3.45;
      close(
        chair.pos[0] + 0.225,
        cx + dx * Math.cos(angle) - dy * Math.sin(angle),
      );
      close(
        chair.pos[1] + 0.225,
        cy + dx * Math.sin(angle) + dy * Math.cos(angle),
      );
      assert.equal(chair.pos[2], 3);
      assert.equal(chair.rotation, (zero[index].rotation + rotation) % 360);
    });
  }
  assert.deepEqual(base, original);
});

test("chairs: 0 disables automatic chairs; unsupported settings are rejected", () => {
  assert.equal(
    prepare({ type: "table", pos: [0, 0], chairs: 0 }).chairs.length,
    0,
  );
  const { plan } = prepare({ type: "table", pos: [0, 0] });
  for (const chairs of [false, true, -1, 4, "0", null]) {
    assert.throws(
      () => plan.resolveItemType({ type: "table", chairs }),
      /Chairs/,
    );
  }
});

test("static references and global lists include chairs even when the table references a later item", () => {
  const table = { id: "table", type: "table", pos: ["anchor.x1", 0] };
  const { plan } = prepare({ type: "table", pos: [0, 0] });
  const floor = {
    id: "upper",
    z0: 3,
    items: [table, { id: "anchor", pos: [0, 0], size: [1, 1] }],
  };
  FloorPlanReferenceGeometry.registerStaticItemReferences(plan, {
    floors: [floor],
  });
  assert.ok(plan.references.has("table-chair-8"));
  close(plan.references.get("table-chair-1").z0(), 3);
  Object.assign(plan, {
    roomDefinitions: new Map(),
    roomReferences: new Map(),
  });
  FloorPlanFloorFeatures.prepareGlobalLists(plan, { floors: [floor] });
  assert.equal(
    plan.allItems.filter((item) => item.classes?.includes("chair")).length,
    8,
  );
  assert.equal(
    plan.allItems
      .filter((item) => item.classes?.includes("chair"))
      .every((item) => item.isSubordinateItem === true),
    true,
  );
  assert.equal(
    plan.allItems.find((item) => item.id === "table").isSubordinateItem,
    undefined,
  );
});

test("pos anchors the rotated table footprint, including oblique and reflected coordinates", () => {
  for (const rotation of [0, 90, 180, 270, 37, -15]) {
    const table = {
      type: "table",
      pos: [0.3, 0.3],
      size: [2.7, 1.1],
      rotation,
    };
    for (const reflected of [false, true]) {
      const definition = reflected
        ? FloorPlanModel.fromConfig({
            coordinate_system: "cartesian",
            parameters: { angle: rotation },
            floors: [{ items: [{ ...table, rotation: "params.angle" }] }],
          }).floors[0].items[0]
        : table;
      const { plan } = prepare(definition);
      const g = plan.normalizeGeometry(plan.resolveItemType(definition));
      const a = (g.rotation * Math.PI) / 180;
      const points = [-1, 1].flatMap((x) =>
        [-1, 1].map((y) => [
          g.x +
            g.w / 2 +
            ((x * g.w) / 2) * Math.cos(a) -
            ((y * g.l) / 2) * Math.sin(a),
          g.y +
            g.l / 2 +
            ((x * g.w) / 2) * Math.sin(a) +
            ((y * g.l) / 2) * Math.cos(a),
        ]),
      );
      close(Math.min(...points.map((p) => p[1])), 0.3);
      if (
        reflected &&
        FloorPlanCoordinateAdapters.cartesian.coordinateFrame !== "cartesian"
      )
        close(Math.max(...points.map((p) => p[0])), -0.3);
      else close(Math.min(...points.map((p) => p[0])), 0.3);
    }
  }
});

test("visual table class alone does not generate chairs", () => {
  assert.equal(
    prepare({ classes: "furniture table", pos: [0, 0], size: [1.5, 0.6, 0.4] })
      .chairs.length,
    0,
  );
});

test("selected sides follow the plan after rotation", () => {
  for (const rotation of [0, 90, 180, 270]) {
    const all = prepare({ type: "table", pos: [0, 0], rotation }).chairs;
    const selected = prepare({
      type: "table",
      pos: [0, 0],
      rotation,
      chairs: ["front"],
    }).chairs;
    assert.ok(selected.length > 0);
    assert.ok(selected.every((chair) => Math.abs(chair.rotation - 180) < 1e-8));
    assert.ok(selected.length < all.length);
  }
  assert.equal(
    prepare({ type: "table", pos: [0, 0], chairs: [] }).chairs.length,
    0,
  );
  const { plan } = prepare({ type: "table", pos: [0, 0] });
  assert.throws(
    () => plan.resolveItemType({ type: "round-table", chairs: [] }),
    /Chairs/,
  );
  assert.throws(
    () => plan.resolveItemType({ type: "table", chairs: ["reaar"] }),
    /Chairs/,
  );
});
