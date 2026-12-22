const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const generate = (parts, extra = {}) =>
  FloorPlanStairPath.generate(
    { resolve: Number, currentFloorHeight: 0 },
    {
      id: "stairs",
      pos: [4, 6, 0],
      parts,
      ...extra,
    },
  );
const flight = (direction = "+y", to = 1.02) => ({ direction, to });

test("four starting directions anchor the envelope and compute six risers and five treads", () => {
  for (const direction of ["+x", "-x", "+y", "-y"]) {
    const [part] = generate([flight(direction)]);
    assert.equal(part.risers, 6);
    close(part.h / part.risers, 0.17);
    const horizontal = direction.endsWith("x");
    close(horizontal ? part.w : part.l, 1.4);
    close(horizontal ? part.l : part.w, 1.2);
    close(part.x, 4);
    close(part.y, 6);
  }
});

test("stair directions retain their sign and ascending elevations", () => {
  for (const direction of ["+x", "-x", "+y", "-y"]) {
    const [part] = generate([flight(direction)]);
    assert.equal(
      part.stairAxis,
      direction.endsWith("x") ? "horizontal" : "vertical",
    );
    assert.equal(
      part.stairDirection,
      direction.startsWith("+") ? "forward" : "reverse",
    );
    assert.equal(part.stairRise, "up");
    assert.ok(part.z0 < part.z1);
  }
});

test("L curves connect at full width in every orientation", () => {
  for (const a of ["+x", "-x", "+y", "-y"])
    for (const b of ["+x", "-x", "+y", "-y"]) {
      if (a.endsWith(b.at(-1))) continue;
      const parts = generate([flight(a), {}, flight(b, 2.04)]);
      assert.equal(parts.length, 3);
      assert.equal(parts[1].kind, "landing");
    }
});

test("extended landing connects opposite flights in both transverse directions", () => {
  for (const a of ["+x", "-x", "+y", "-y"])
    for (const d of ["+x", "-x", "+y", "-y"]) {
      if (a.endsWith(d.at(-1))) continue;
      const b = (a[0] === "+" ? "-" : "+") + a.at(-1);
      const parts = generate([
        flight(a),
        { direction: d, run: 2.4 },
        flight(b, 2.04),
      ]);
      const first = parts[0],
        last = parts[2];
      close(
        Math.abs(a.endsWith("y") ? first.x - last.x : first.y - last.y),
        1.2,
      );
    }
});

test("three flights and two landings connect without overlaps", () => {
  const parts = generate([
    flight(),
    {},
    flight("+x", 2.04),
    { direction: "+y", run: 2.4 },
    flight("-x", 3.06),
  ]);
  assert.equal(parts.length, 5);
  close(parts.at(-1).z1, 3.06);
});

test("solid-flared preserves four blocks, actual widths and run", () => {
  const [part] = generate(
    [
      {
        ...flight("+y", 0.6),
        tread: 0.34,
        steps: { widths: [3, 2.6, 2.2, 1.8] },
      },
    ],
    { type: "solid-flared" },
  );
  close(part.w, 3);
  close(part.l, 1.36);
  assert.equal(FloorPlanGeometry.stairSteps(part).treads, 4);
  assert.equal(FloorPlanGeometry.stairBoxes(part).length, 4);
});

test("explicit count and run override targets", () => {
  const [part] = generate([{ ...flight(), risers: 5, run: 2 }]);
  assert.equal(part.risers, 5);
  close(FloorPlanGeometry.stairSteps(part).run, 0.5);
});

test("invalid paths report the part and reason", () => {
  for (const [parts, pattern] of [
    [[flight(), flight("+x", 2)], /patamar/],
    [[flight(), {}, flight("-y", 2)], /informe direction/],
    [
      [flight(), { direction: "+x", run: 0.5 }, flight("-y", 2)],
      /insuficiente para conectar/,
    ],
    [[flight(), { direction: "+y", run: 2.4 }, flight("-y", 2)], /interseção/],
    [[flight("bad")], /direction/],
    [[flight("+y", 0)], /diferente/],
    [[{ ...flight(), tread: -1 }], /tread/],
    [[{ ...flight(), risers: 1 }], /espelhos/],
  ])
    assert.throws(() => generate(parts), pattern);
});

const prepare = (stairs, config = {}) => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    config,
    floors: [
      { id: "ground", z0: 2, h: 3, stairs },
      { id: "upper", z0: 5.06, h: 3 },
    ],
  });
  return plan;
};

test("project resolves floor elevations, references, part walls and inherited defaults", () => {
  const plan = prepare(
    [
      {
        id: "stairs",
        pos: [4, 6],
        width: 1.4,
        tread: 0.3,
        parts: [
          { id: "one", direction: "-y", to: 3.02, walls: ["left"] },
          { id: "pad" },
          { id: "two", direction: "+x", to: "upper.z0" },
        ],
      },
    ],
    { stairs: { width: 1.2, tread: 0.28 } },
  );
  assert.deepEqual(plan.errors, []);
  const [one, pad, two] = plan.getRoomGeometry("stairs").normalizedParts;
  close(one.z0, 2);
  close(one.w, 1.4);
  close(one.l, 1.5);
  close(pad.z0, 3.02);
  close(two.z1, 5.06);
  close(plan.references.get("one").z1(), 3.02);
  assert.ok([...plan.walls.keys()].some((id) => id.startsWith("stairs.one-")));
  assert.equal(plan.derivedZones.length, 2);
});

test("multiple paths have distinct automatic IDs and local references resolve earlier parts", () => {
  const plan = prepare([
    {
      id: "a",
      pos: [0, 0],
      parts: [
        flight("+x", 3.02),
        {},
        { direction: "+y", to: "a-part-1.z1 + 1.02" },
      ],
    },
    {
      id: "b",
      pos: [10, 10],
      parts: [
        flight("-x", 3.02),
        {},
        { direction: "-y", to: "b.b-part-1.z1 + 1.02" },
      ],
    },
  ]);
  assert.deepEqual(plan.errors, []);
  close(plan.references.get("a-part-3").z1(), 4.04);
  close(plan.references.get("b-part-3").z1(), 4.04);
});

test("part settings override stair settings, stair settings override config, and unequal risers warn once", () => {
  const plan = prepare(
    [
      {
        id: "stairs",
        pos: [0, 0],
        width: 1.4,
        tread: 0.3,
        parts: [
          { id: "one", direction: "+x", to: 3.02, tread: 0.32 },
          {},
          { direction: "+y", to: 4.1, risers: 6 },
        ],
      },
    ],
    { stairs: { width: 1.2, tread: 0.28 } },
  );
  assert.deepEqual(plan.errors, []);
  close(plan.getRoomGeometry("stairs").normalizedParts[0].w, 1.6);
  const warnings = plan.warnings.filter(
    (warning) => warning.code === "stair-path-risers",
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /one: 17.00 cm/);
});

test("directly connected flights must share the full interface width", () => {
  assert.throws(
    () => generate([flight("+x"), { ...flight("+x", 2.04), width: 0.8 }]),
    /largura suficiente/,
  );
});

test("sample project prepares both types without errors or mutating the input", () => {
  const fs = require("node:fs");
  const input = FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/examples/escadas-percurso.json5", "utf8"),
  );
  const before = JSON.stringify(input);
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(input);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(
    plan.warnings.map((warning) => [warning.code, warning.path]),
    [["floor-stairs", "$.floors[0].stairs"]],
  );
  assert.equal(JSON.stringify(input), before);
  assert.equal(plan.getRoomGeometry("stairs").normalizedParts.length, 5);
});

test("Cartesian projects reflect the envelope origin and every horizontal direction", () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject({
    id: "ground",
    z0: 0,
    h: 3,
    coordinate_system: "cartesian",
    stairs: [
      {
        id: "stairs",
        pos: [4, 6, 0],
        parts: [
          { id: "one", direction: "+x", to: 1.02 },
          { direction: "+y", run: 2.4 },
          { id: "two", direction: "-x", to: 2.04 },
        ],
      },
    ],
  });
  assert.deepEqual(plan.errors, []);
  const [one, , two] = plan.getRoomGeometry("stairs").normalizedParts;
  const parts = plan.getRoomGeometry("stairs").normalizedParts;
  if (plan.model.coordinateFrame === "cartesian")
    close(Math.min(...parts.map((part) => part.x)), 4);
  else close(Math.max(...parts.map((part) => part.x + part.w)), -4);
  close(Math.min(...parts.map((part) => part.y)), 6);
  assert.equal(
    one.stairDirection,
    plan.model.coordinateFrame === "cartesian" ? "forward" : "reverse",
  );
  assert.equal(
    two.stairDirection,
    plan.model.coordinateFrame === "cartesian" ? "reverse" : "forward",
  );
});

test("U landing depth is independent of the full-width contacts on its cross face", () => {
  const parts = generate([
    { ...flight("-x", 1.5), width: 1.4, run: 2.5 },
    { direction: "-y", width: 1.2, run: 2.8 },
    { ...flight("+x", 3), width: 1.3, run: 2.5 },
  ]);
  close(parts[1].w, 1.2);
  close(parts[1].l, 2.8);
  close(parts[0].x, parts[2].x);
  close(parts[0].y - (parts[2].y + parts[2].l), 0.1);
});

test("z0 resolves the current elevation through successive flights and flat landings", () => {
  const plan = prepare([
    {
      id: "stairs",
      pos: [4, 6, "z0 + 0.3"],
      parts: [
        { id: "one", direction: "+x", to: "z0+1.02" },
        { id: "pad", run: "(z0 - 2.12) * 2" },
        { id: "two", direction: "+y", to: "z0 + 1.02 " },
        { id: "pad-two" },
        { id: "three", direction: "-x", to: "(z0 + 0.51)" },
      ],
    },
  ]);
  assert.deepEqual(plan.errors, []);
  const [one, pad, two, padTwo, three] =
    plan.getRoomGeometry("stairs").normalizedParts;
  close(one.z0, 2.3);
  close(one.z1, 3.32);
  close(pad.z0, 3.32);
  close(pad.z1, 3.32);
  close(pad.w, 2.4);
  close(two.z0, 3.32);
  close(two.z1, 4.34);
  close(padTwo.z0, 4.34);
  close(three.z0, 4.34);
  close(three.z1, 4.85);
});

test("current z0 is scoped to each stair and does not replace absolute references or floor defaults", () => {
  const plan = prepare([
    { id: "a", pos: [0, 0], parts: [{ direction: "+x", to: "z0 + 1.02" }] },
    {
      id: "b",
      pos: [10, 10, 0],
      parts: [
        { direction: "-x", to: "z0 + 1.02" },
        {},
        { direction: "-y", to: "upper.z0" },
      ],
    },
  ]);
  assert.deepEqual(plan.errors, []);
  close(plan.references.get("a").z1(), 3.02);
  close(plan.references.get("b-part-1").z0(), 0);
  close(plan.references.get("b-part-1").z1(), 1.02);
  close(plan.references.get("b").z1(), 5.06);
  assert.equal(plan.currentFloorHeight, 0);
});

test("relative targets allow a descending final flight", () => {
  const plan = prepare([
    {
      id: "stairs",
      pos: [0, 0, 0.3],
      parts: [
        { direction: "+x", to: "z0 + 1.5" },
        {},
        { direction: "+y", to: "z0 + 2.7" },
        {},
        { id: "last", direction: "-x", to: 3.3 },
      ],
    },
  ]);
  assert.deepEqual(plan.errors, []);
  assert.equal(
    plan.getRoomGeometry("stairs").normalizedParts.at(-1).stairRise,
    "down",
  );
});

test("multi-flight envelopes use pos even when the path extends behind its entry", () => {
  for (const direction of ["+x", "-x", "+y", "-y"]) {
    const side = direction.endsWith("x") ? "+y" : "+x";
    const opposite = (direction[0] === "+" ? "-" : "+") + direction[1];
    const parts = generate([
      flight(direction),
      { direction: side, run: 2.4 },
      flight(opposite, 3.06),
    ]);
    close(Math.min(...parts.map((part) => part.x)), 4);
    close(Math.min(...parts.map((part) => part.y)), 6);
  }
});

test("anchor selects all eight corners of the first flight for ascending and descending paths", () => {
  for (const xKey of ["x0", "x1"])
    for (const yKey of ["y0", "y1"])
      for (const zKey of ["z0", "z1"]) {
        for (const direction of ["+x", "-x", "+y", "-y"]) {
          const descending = zKey === "z1";
          const sign = descending ? -1 : 1;
          const anchor = {
            [xKey]: 4,
            [yKey]: 6,
            [zKey]: descending ? 3.06 : 0,
          };
          const startZ = anchor[zKey];
          const parts = generate(
            [
              flight(direction, startZ + sign * 1.02),
              {},
              flight(
                direction.endsWith("x") ? "+y" : "+x",
                startZ + sign * 2.04,
              ),
            ],
            { pos: undefined, anchor },
          );
          const first = parts[0];
          close(first.x + (xKey === "x1" ? first.w : 0), 4);
          close(first.y + (yKey === "y1" ? first.l : 0), 6);
          close(first[zKey], startZ);
          assert.equal(first.stairRise, descending ? "down" : "up");
          close(first.h / first.risers, 0.17);
          close(parts[1].z0, startZ + sign * 1.02);
          assert.deepEqual(
            FloorPlanStairConnectivity.analyze(
              parts.map((p) => ({ ...p, ownerId: "stairs" })),
              [],
            ).diagnostics,
            [],
          );
        }
      }
});

test("anchor validation rejects ambiguous axes, conflicting syntax and the wrong vertical endpoint", () => {
  for (const anchor of [
    { x0: 1 },
    { x0: 1, x1: 2, y0: 1 },
    { x0: 1, y0: 1, y1: 2 },
    { x0: 1, y0: 1, z0: 0, z1: 2 },
    { x0: 1, y0: 1, extra: 2 },
    null,
  ]) {
    assert.throws(
      () => generate([flight()], { pos: undefined, anchor }),
      /anchor exige/,
    );
  }
  assert.throws(
    () => generate([flight()], { anchor: { x0: 1, y0: 1 } }),
    /não combine/,
  );
  assert.throws(
    () =>
      generate([flight("+y", 0)], {
        pos: undefined,
        anchor: { x0: 1, y0: 1, z0: 2 },
      }),
    /ancora a base/,
  );
  assert.throws(
    () =>
      generate([flight()], { pos: undefined, anchor: { x0: 1, y0: 1, z1: 0 } }),
    /ancora o topo/,
  );
});

test("Cartesian anchor expressions and descending references preserve the source and reload correctly", () => {
  for (const xKey of ["x0", "x1"]) {
    const source = {
      coordinate_system: "cartesian",
      parameters: { x: 4 },
      z0: 3.06,
      h: 3,
      rooms: [{ id: "hall", pos: [0, 0], size: [12, 12], walls: [] }],
      stairs: [
        {
          id: "stairs",
          anchor: { [xKey]: "params.x", y1: 6, z1: "z0" },
          parts: [
            { id: "first", direction: "+x", to: "z0 - 1.02" },
            {},
            { id: "last", direction: "-y", to: "z0 - 1.02" },
          ],
        },
      ],
    };
    const before = JSON.stringify(source);
    const plan = Object.assign(Object.create(FloorPlan.prototype), {
      catalog: FloorPlanCatalog,
    });
    plan.prepareProject(source);
    assert.deepEqual(plan.errors, []);
    assert.deepEqual(plan.warnings, []);
    const first = plan.getRoomGeometry("stairs").normalizedParts[0];
    if (plan.model.coordinateFrame === "cartesian")
      close(first.x + (xKey === "x1" ? first.w : 0), 4);
    else close(first.x + (xKey === "x0" ? first.w : 0), -4);
    close(first.y + first.l, 6);
    close(first.z1, 3.06);
    close(plan.references.get("last").z0(), 1.02);
    assert.equal(JSON.stringify(source), before);
    const config = plan.model.config;
    plan.prepareProject(config);
    assert.deepEqual(plan.errors, []);
    close(plan.getRoomGeometry("stairs").normalizedParts[0].x, first.x);
  }
});

test("legacy path pos warns at its original location and preserves reloads", () => {
  const source = FloorPlanParser.parse(
    `{stairs:[{id:'stairs',pos:[0,0,0],parts:[{direction:'+y',to:1.02}]}]}`,
    { filename: "stairs.json5" },
  );
  const model = FloorPlanModel.fromConfig(source);
  const warnings = model.warnings.filter((w) => w.code === "stair-path-pos");
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].path, "$.stairs[0].pos");
  assert.ok(warnings[0].location);
  assert.deepEqual(
    FloorPlanModel.fromConfig(model.config).warnings,
    model.warnings,
  );
});

test("reversing traversal preserves physical treads and the wall underside", () => {
  const [up] = generate([flight("+y", 1.02)], {
    pos: undefined,
    anchor: { x0: 4, y0: 6, z0: 0 },
  });
  const [down] = generate([flight("-y", 0)], {
    pos: undefined,
    anchor: { x0: 4, y0: 6, z1: 1.02 },
  });
  assert.deepEqual(
    FloorPlanGeometry.stairBoxes(down),
    FloorPlanGeometry.stairBoxes(up),
  );
  assert.deepEqual(
    FloorPlanWalls.stairUndersidePlane(down),
    FloorPlanWalls.stairUndersidePlane(up),
  );
  for (const direction of ["+x", "-x", "+y", "-y"]) {
    const cross = direction.endsWith("x") ? "+y" : "+x";
    const reverse = (direction[0] === "+" ? "-" : "+") + direction[1];
    const parts = generate(
      [
        flight(direction, 2.04),
        { direction: cross, run: 2.4 },
        flight(reverse, 1.02),
      ],
      { pos: undefined, anchor: { x0: 4, y0: 6, z1: 3.06 } },
    );
    close(parts[1].z0, 2.04);
    assert.equal(parts[2].stairRise, "down");
  }
});
