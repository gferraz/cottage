const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
require("./helpers/load-modules");

const source = () => ({
  floors: [
    {
      id: "ground",
      z0: 0,
      h: 3,
      rooms: [{ id: "room", pos: [0, 0], size: [4, 4], walls: [] }],
    },
    {
      id: "upper",
      z0: 3,
      h: 3,
      rooms: [{ id: "upstairs", pos: [0, 0], size: [4, 4], walls: [] }],
    },
  ],
  roofs: [
    {
      id: "roof",
      type: "gable",
      orientation: "longitudinal",
      base: "room",
      pitch: 45,
      z0: 6,
    },
  ],
});
const newPlan = () =>
  Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });

test("project preparation resolves model data and analyses without constructing a document or view", () => {
  const plan = newPlan();
  const config = source();
  const original = structuredClone(config);
  const prepared = plan.prepareProject(config);
  assert.equal(typeof document, "undefined");
  assert.equal(plan.preparedProject, prepared);
  assert.equal(prepared.model, plan.model);
  assert.deepEqual(prepared.errors, []);
  assert.equal(
    prepared.references.get("room"),
    plan.roomReferences.get("room"),
  );
  assert.deepEqual(
    [
      plan.roomReferences.get("room").id,
      plan.roomReferences.get("room").label,
      plan.roomReferences.get("room").floorId,
    ],
    ["room", "room", "ground"],
  );
  assert.equal(plan.roomReferences.get("room").dataset, undefined);
  assert.equal(plan.headroomResults.size, 0);
  assert.equal(plan.heightAnalysisReady, false);
  plan.ensureHeightAnalysis();
  assert.equal(plan.headroomResults.size, 2);
  assert.equal(plan.allSlabs.length, 2);
  assert.deepEqual(config, original);
});

test("injected Cartesian input reaches room and opening geometry without X reflection", () => {
  const plan = newPlan();
  const config = {
    floors: [
      {
        id: "ground",
        z0: -1,
        ceiling_height: 3,
        rooms: [
          {
            id: "room",
            rectangle: [-7, -3, 2, 4],
            walls: ["front", "rear", "left", "right"],
            doors: [
              { id: "front", wall: "front", dx: 1, w: 0.8 },
              { id: "left", wall: "left", dy: 2, w: 0.9 },
            ],
          },
        ],
      },
    ],
  };
  const adapter = FloorPlanCoordinateAdapters.cartesianDirect;
  const prepared = plan.prepareProject(config, { coordinateAdapter: adapter });
  assert.deepEqual(prepared.errors, []);
  assert.deepEqual([...prepared.floorErrors.values()].flat(), []);
  const room = plan.getRoomGeometry("room");
  assert.deepEqual(
    [room.x0(), room.x1(), room.y0(), room.y1(), room.z0()],
    [-7, 2, -3, 4, -1],
  );
  const openings = plan.allOpenings.map(({ id, wall, x, y }) => [
    id,
    wall,
    x,
    y,
  ]);
  assert.deepEqual(openings, [
    ["front", "front", -6, -3],
    ["left", "left", -7, -1],
  ]);
});

test("legacy input converts once to the same Cartesian room and openings", () => {
  const room = (doors) => ({
    id: "room",
    walls: ["front", "rear", "left", "right"],
    doors,
  });
  const legacy = {
    coordinate_system: "legacy",
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [
          {
            ...room([
              { id: "door", wall: "front", dx: 1, w: 1 },
              { id: "side", wall: "left", dy: 1, w: 0.8 },
            ]),
            rectangle: [2, 3, 8, 7],
          },
        ],
      },
    ],
  };
  const cartesian = {
    coordinate_system: "cartesian",
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [
          {
            ...room([
              { id: "door", wall: "front", dx: 4, w: 1, hinge: "end" },
              { id: "side", wall: "right", dy: 1, w: 0.8 },
            ]),
            rectangle: [-8, 3, -2, 7],
          },
        ],
      },
    ],
  };
  const a = newPlan(),
    b = newPlan();
  a.prepareProject(legacy, {
    coordinateAdapter: FloorPlanCoordinateAdapters.legacyToCartesian,
  });
  b.prepareProject(cartesian, {
    coordinateAdapter: FloorPlanCoordinateAdapters.cartesianDirect,
  });
  const geometry = (plan) => {
    const box = plan.getRoomGeometry("room");
    return [box.x0(), box.x1(), box.y0(), box.y1(), box.z0()];
  };
  const openings = (plan) =>
    plan.allOpenings.map(({ id, wall, x, y, w, hinge }) => [
      id,
      wall,
      x,
      y,
      w,
      hinge,
    ]);
  assert.deepEqual(geometry(a), geometry(b));
  assert.deepEqual(openings(a), openings(b));
  const reloaded = FloorPlanModel.fromConfig(
    a.currentConfig,
    FloorPlanCoordinateAdapters.legacyToCartesian,
  );
  assert.equal(reloaded.coordinateFrame, "cartesian");
  assert.deepEqual(
    reloaded.floors[0].rooms[0].rectangle,
    a.currentConfig.floors[0].rooms[0].rectangle,
  );
  assert.deepEqual(legacy.floors[0].rooms[0].rectangle, [2, 3, 8, 7]);
});

test("converted geometry-copy example matches its legacy source in the Cartesian model", () => {
  const read = (file) =>
    FloorPlanParser.parse(
      fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"),
    );
  const oldPlan = newPlan(),
    newPlanInstance = newPlan();
  const oldPrepared = oldPlan.prepareProject(
    read("test/fixtures/legacy/examples/copiar-geometria.json5"),
    { coordinateAdapter: FloorPlanCoordinateAdapters.legacyToCartesian },
  );
  const newPrepared = newPlanInstance.prepareProject(
    read("test/fixtures/examples/copiar-geometria.json5"),
    { coordinateAdapter: FloorPlanCoordinateAdapters.cartesianDirect },
  );
  assert.deepEqual(oldPrepared.errors, []);
  assert.deepEqual(newPrepared.errors, []);
  const box = (plan, id) => {
    const ref = plan.references.get(id);
    return [ref.x0(), ref.x1(), ref.y0(), ref.y1()];
  };
  for (const id of ["office", "office-footprint"])
    assert.deepEqual(box(newPlanInstance, id), box(oldPlan, id));
});

test("converted parameter example preserves room and opening geometry", () => {
  const read = (file) =>
    FloorPlanParser.parse(
      fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"),
    );
  for (const width of [4, 6]) {
    const legacy = read(
      "test/fixtures/legacy/examples/parametros-e-aberturas.json5",
    );
    const cartesian = read("test/fixtures/examples/parametros-e-aberturas.json5");
    legacy.parameters.room_width = cartesian.parameters.room_width = width;
    const a = newPlan(),
      b = newPlan();
    const first = a.prepareProject(legacy, {
      coordinateAdapter: FloorPlanCoordinateAdapters.legacyToCartesian,
    });
    const second = b.prepareProject(cartesian, {
      coordinateAdapter: FloorPlanCoordinateAdapters.cartesianDirect,
    });
    assert.deepEqual(first.errors, []);
    assert.deepEqual(second.errors, []);
    assert.deepEqual([...first.floorErrors.values()].flat(), []);
    assert.deepEqual([...second.floorErrors.values()].flat(), []);
    const geometry = (plan) => {
      const room = plan.getRoomGeometry("office");
      return [room.x0(), room.x1(), room.y0(), room.y1()];
    };
    const openings = (plan) =>
      plan.allOpenings.map(({ type, wall, x, y, w, h, hinge }) => [
        type,
        wall,
        x,
        y,
        w,
        h,
        hinge,
      ]);
    assert.deepEqual(geometry(a), geometry(b));
    assert.deepEqual(openings(a), openings(b));
  }
});

for (const [name, ids] of [
  ["itens-por-comodo", ["quarto", "sala"]],
  ["portas-janelas-vaos", ["sala", "quarto"]],
]) {
  test(`converted ${name} example preserves rooms, items and openings`, () => {
    const read = (file) =>
      FloorPlanParser.parse(
        fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"),
      );
    const a = newPlan(),
      b = newPlan();
    const first = a.prepareProject(
      read(`test/fixtures/legacy/examples/${name}.json5`),
      { coordinateAdapter: FloorPlanCoordinateAdapters.legacyToCartesian },
    );
    const second = b.prepareProject(
      read(`test/fixtures/examples/${name}.json5`),
      { coordinateAdapter: FloorPlanCoordinateAdapters.cartesianDirect },
    );
    assert.deepEqual(first.errors, []);
    assert.deepEqual(second.errors, []);
    const bounds = (plan) =>
      ids.map((id) => {
        const room = plan.getRoomGeometry(id);
        return [id, room.x0(), room.x1(), room.y0(), room.y1()];
      });
    assert.deepEqual(bounds(a), bounds(b));
    const rounded = (value) => Math.round(value * 1e8) / 1e8 || 0;
    const items = (plan) =>
      plan.allItems
        .filter((item) => ["cama-quarto", "mesa-sala"].includes(item.id))
        .map((item) => {
          const g = plan.normalizeGeometry(plan.resolveItemType(item));
          return [item.id, ...[g.x, g.y, g.w, g.l].map(rounded)];
        });
    assert.deepEqual(items(a), items(b));
    const openings = (plan) =>
      plan.allOpenings.map((o) => [
        o.id,
        o.wall,
        ...[o.x, o.y, o.w].map(rounded),
        o.hinge,
      ]);
    assert.deepEqual(openings(a), openings(b));
    const areas = (plan) =>
      plan.allSlabs.map((slab) => [
        slab.floorId,
        rounded(slab.parts.reduce((sum, part) => sum + part.w * part.l, 0)),
      ]);
    assert.deepEqual(areas(a), areas(b));
  });
}

test("converted staircase example preserves all flight and landing geometry", () => {
  const read = (file) =>
    FloorPlanParser.parse(
      fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"),
    );
  const a = newPlan(),
    b = newPlan();
  const first = a.prepareProject(
    read("test/fixtures/legacy/escadas-percurso.json5"),
    { coordinateAdapter: FloorPlanCoordinateAdapters.legacyToCartesian },
  );
  const second = b.prepareProject(
    read("test/fixtures/examples/escadas-percurso.json5"),
    { coordinateAdapter: FloorPlanCoordinateAdapters.cartesianDirect },
  );
  assert.deepEqual(first.errors, []);
  assert.deepEqual(second.errors, []);
  const parts = (plan) =>
    ["stairs", "entry-stairs"].flatMap((id) =>
      plan
        .getRoomGeometry(id)
        .normalizedParts.map((part) => [
          part.id,
          ...[part.x, part.y, part.w, part.l, part.z0, part.z1].map(
            (value) => Math.round(value * 1e8) / 1e8 || 0,
          ),
        ]),
    );
  assert.deepEqual(parts(a), parts(b));
});

test("project preparation expands furniture without the view module", (t) => {
  const view = globalThis.FloorPlanElements;
  t.after(() => {
    globalThis.FloorPlanElements = view;
  });
  globalThis.FloorPlanElements = undefined;
  const config = source();
  config.floors[0].rooms[0].items = [
    { id: "bed", type: "queen-bed", pos: [0, 0], nightstand: { side: "both" } },
    { id: "table", type: "table", pos: [2, 2], chairs: ["front"] },
  ];
  const plan = newPlan();
  plan.prepareProject(config);
  const ids = plan.allItems.map((item) => item.id);
  assert.ok(ids.includes("bed-nightstand-left"));
  assert.ok(ids.includes("bed-nightstand-right"));
  assert.ok(ids.some((id) => id?.startsWith("table-chair-")));
  assert.deepEqual([...plan.preparedProject.floorErrors.values()].flat(), []);
});

test("project preparation resolves openings without the opening view module", (t) => {
  const view = globalThis.FloorPlanOpeningView;
  t.after(() => {
    globalThis.FloorPlanOpeningView = view;
  });
  globalThis.FloorPlanOpeningView = undefined;
  const config = source();
  config.floors[0].rooms[0].walls = ["front"];
  config.floors[0].rooms[0].doors = [
    { id: "entry", wall: "front", transom: true },
  ];
  const plan = newPlan();
  const prepared = plan.prepareProject(config);
  assert.deepEqual([...prepared.floorErrors.values()].flat(), []);
  assert.ok(plan.allOpenings.some((opening) => opening.id === "entry"));
  assert.ok(plan.allWindows.some((window) => window.parentDoorId === "entry"));
});

test("headroom preparation does not depend on its view module", (t) => {
  const view = globalThis.FloorPlanHeadroomView;
  t.after(() => {
    globalThis.FloorPlanHeadroomView = view;
  });
  globalThis.FloorPlanHeadroomView = undefined;
  const plan = newPlan();
  const prepared = plan.prepareProject(source());
  plan.ensureHeightAnalysis();
  assert.ok(prepared.analyses.headroom.has("room"));
  assert.ok(prepared.analyses.headroom.has("upstairs"));
});

test("switching floor requests only a view and preserves prepared data and analysis identity", () => {
  const plan = newPlan();
  const prepared = plan.prepareProject(source());
  const headroom = plan.headroomResults,
    communications = plan.communicationResults;
  const calls = [];
  plan.currentFloorId = "ground";
  plan.prepareProject = () =>
    assert.fail("view changes must not prepare the project again");
  plan.load = () => assert.fail("view changes must not reload the project");
  plan.renderView = (options) => {
    calls.push(options);
    plan.currentFloorId = plan.currentConfig.floors[options.activeFloor].id;
    return plan;
  };
  assert.equal(plan.selectFloor("upper"), plan);
  plan.selectFloor("__all_floors__");
  plan.selectFloor("missing");
  assert.deepEqual(calls, [
    { activeFloor: 1, showAllFloors: false, skipFacadeRender: true },
    { activeFloor: 1, showAllFloors: true, skipFacadeRender: true },
  ]);
  assert.equal(plan.preparedProject, prepared);
  assert.equal(plan.headroomResults, headroom);
  assert.equal(plan.communicationResults, communications);
});

test("restoring domain references discards transient replacements without rebuilding caches", () => {
  const plan = newPlan();
  const prepared = plan.prepareProject(source());
  const references = plan.references,
    rooms = plan.rooms,
    cache = plan.roomGeometryCache;
  const geometry = plan.getRoomGeometry("room");
  plan.references.set("room", { transient: true });
  plan.references.set("view-only", {});
  plan.rooms.set("room", { transient: true });
  FloorPlanProject.restoreReferences(plan);
  assert.equal(plan.references, references);
  assert.equal(plan.rooms, rooms);
  assert.equal(plan.roomGeometryCache, cache);
  assert.equal(plan.getRoomGeometry("room"), geometry);
  assert.equal(plan.references.get("room"), prepared.references.get("room"));
  assert.equal(plan.rooms.get("room"), prepared.rooms.get("room"));
  assert.equal(plan.references.has("view-only"), false);
});

test("cached floor diagnostics are reused without duplicating active-render errors", () => {
  const plan = newPlan();
  const config = source();
  config.floors[1].items = [
    { id: "bad", pos: ["missing.x0", 0], size: [1, 1] },
  ];
  const prepared = plan.prepareProject(config);
  const [ground, upper] = plan.model.floors;
  assert.equal(prepared.floorErrors.get(upper).length, 1);
  assert.equal(
    FloorPlanProject.viewErrors(prepared, ground, false)[0].category,
    "item",
  );
  assert.deepEqual(FloorPlanProject.viewErrors(prepared, upper, false), []);
  assert.deepEqual(FloorPlanProject.viewErrors(prepared, upper, true), []);
  plan.errors.push({ category: "presentation", message: "transient" });
  assert.equal(FloorPlanProject.viewErrors(prepared, ground, false).length, 1);
});

test("floor features are prepared once and shared by diagnostics and global lists", (t) => {
  const config = source();
  config.floors[0].items = [
    { id: "valid", pos: [1, 1], size: [1, 1, 1] },
    { id: "invalid", pos: ["missing.x0", 0], size: [1, 1, 1] },
  ];
  config.floors[0].rooms[0].walls = ["front"];
  config.floors[0].rooms[0].doors = [
    { id: "entry", wall: "front", transom: true },
  ];
  const original = FloorPlanFloorFeatures.prepareFloorFeatures;
  const calls = [];
  t.mock.method(
    FloorPlanFloorFeatures,
    "prepareFloorFeatures",
    function (plan, floor) {
      calls.push(floor.id);
      return original.call(this, plan, floor);
    },
  );
  const plan = newPlan();
  const prepared = plan.prepareProject(config);
  assert.deepEqual(calls, ["ground", "upper"]);
  assert.deepEqual(
    plan.allItems.map((item) => item.id),
    ["valid"],
  );
  assert.equal(
    prepared.floorErrors
      .get(plan.model.floors[0])
      .filter((error) => error.category === "item").length,
    1,
  );
  assert.ok(plan.allOpenings.some((opening) => opening.id === "entry"));
  assert.ok(plan.allWindows.some((window) => window.parentDoorId === "entry"));
});

test("a new project revision invalidates prepared geometry and analyses explicitly", () => {
  const plan = newPlan();
  const first = plan.prepareProject(source());
  const headroom = plan.headroomResults;
  const changed = source();
  changed.floors[0].rooms[0].size[0] = 5;
  const second = plan.prepareProject(changed);
  assert.notEqual(second, first);
  assert.notEqual(plan.headroomResults, headroom);
  assert.equal(plan.getRoomGeometry("room").w(), 5);
});

test("both cottage studies prepare all domain data and floor validation without a view", () => {
  for (const file of [
    "test/fixtures/archive/cottage-ferraz-cesar.json5",
    "test/fixtures/archive/cottage-ferraz-cesar-garage-transverse.json5",
  ]) {
    const plan = newPlan();
    const prepared = plan.prepareProject(
      FloorPlanParser.parse(
        fs.readFileSync(path.join(__dirname, "..", file), "utf8"),
      ),
    );
    plan.ensureHeightAnalysis();
    assert.deepEqual(prepared.errors, [], file);
    assert.deepEqual([...prepared.floorErrors.values()].flat(), [], file);
    assert.equal(plan.headroomResults.size, plan.roomDefinitions.size);
    assert.equal(plan.allSlabs.length, 2);
    assert.equal(
      plan.stairConnectivity.nodes.filter((node) => node.ownerId === "stairs")
        .length,
      4,
    );
    assert.equal(plan.stairConnectivity.edges.length, 3);
    assert.equal(
      plan.stairConnectivity.nodes
        .filter((node) => node.ownerId === "stairs")
        .flatMap((node) => node.ends)
        .filter((end) => end.floorIds.length).length,
      2,
    );
    assert.equal(
      plan.derivedZones.filter((zone) => zone.ownerId === "stairs").length,
      2,
    );
    assert.ok(plan.derivedZones.every((zone) => zone.available === null));
    const underStairs = plan.stairHeadroomResults.filter(
      (result) => result.ownerId === "stairs",
    );
    assert.deepEqual(
      underStairs.map((result) => result.floorId),
      ["ground"],
    );
    assert.ok(underStairs[0].covered.area > 0);
    assert.deepEqual(
      underStairs[0].bands.map((band) => band.height),
      [0, 1.3, 1.8, 2.1, 2.3, 3.1, 4],
    );
  }
});

function capturePlan() {
  const calls = [];
  const plan = {
    currentConfig: { floors: [{ id: "ground" }, { id: "upper" }] },
    currentFloorId: "upper",
    showAllFloors: true,
    multiFloorMode: true,
    layerCutoff: "above-zero",
    load: () => assert.fail("export must reuse the prepared project"),
    renderView(options) {
      calls.push(options);
      this.currentFloorId = this.currentConfig.floors[options.activeFloor].id;
      this.showAllFloors = options.showAllFloors;
      this.layerCutoff = null;
    },
    updateLayerVisibility() {
      calls.push("layers");
    },
    renderMultiFloorUnderlay() {
      calls.push("underlay");
    },
  };
  return { plan, calls };
}

test("export captures individual floors and restores the original all-floors view and filters", () => {
  const { plan, calls } = capturePlan();
  const snapshots = FloorPlanHtmlExport.captureFloorViews(plan, (floor) => {
    assert.equal(plan.showAllFloors, false);
    assert.equal(plan.multiFloorMode, false);
    assert.equal(plan.layerCutoff, "above-zero");
    return floor.id;
  });
  assert.deepEqual(snapshots, ["ground", "upper"]);
  assert.equal(plan.currentFloorId, "upper");
  assert.equal(plan.showAllFloors, true);
  assert.equal(plan.multiFloorMode, true);
  assert.equal(plan.layerCutoff, "above-zero");
  assert.deepEqual(calls.slice(-3), [
    { activeFloor: 1, showAllFloors: true },
    "layers",
    "underlay",
  ]);
});

test("export restores view state even when snapshot capture fails", () => {
  const { plan } = capturePlan();
  assert.throws(
    () =>
      FloorPlanHtmlExport.captureFloorViews(plan, () => {
        throw new Error("snapshot failed");
      }),
    /snapshot failed/,
  );
  assert.equal(plan.currentFloorId, "upper");
  assert.equal(plan.showAllFloors, true);
  assert.equal(plan.multiFloorMode, true);
  assert.equal(plan.layerCutoff, "above-zero");
});

test("floor checkboxes preserve arbitrary selections and allow clearing all floors", () => {
  const plan = newPlan();
  plan.currentConfig = {
    floors: [{ id: "ground" }, { id: "upper" }, { id: "attic" }],
  };
  plan.showAllFloors = true;
  plan.renderView = (options) => {
    plan.selectedFloorIds = options.selectedFloorIds;
    plan.showAllFloors = options.showAllFloors;
    return plan;
  };
  plan.toggleFloor("upper", false);
  assert.deepEqual([...plan.selectedFloorIds], ["ground", "attic"]);
  assert.deepEqual(
    plan.visibleFloors().map((floor) => floor.id),
    ["ground", "attic"],
  );
  plan.toggleFloor("attic", false);
  plan.toggleFloor("ground", false);
  assert.deepEqual([...plan.selectedFloorIds], []);
  plan.toggleFloor("__all_floors__", true);
  assert.equal(plan.selectedFloorIds.size, 3);
  assert.equal(plan.showRoofs, true);
  plan.toggleFloor("__all_floors__", false);
  assert.equal(plan.selectedFloorIds.size, 0);
  assert.equal(plan.showRoofs, false);
});

test("export restores an independent floor selection", () => {
  const { plan, calls } = capturePlan();
  plan.selectedFloorIds = new Set(["ground"]);
  FloorPlanHtmlExport.captureFloorViews(plan, (floor) => floor.id);
  assert.deepEqual([...calls.at(-3).selectedFloorIds], ["ground"]);
});

test("slab-owned compound openings resolve expressions and remove overhead obstruction only in their union", () => {
  const config = source();
  config.floors[1].slabs = [
    {
      id: "upper-slab",
      openings: [
        {
          id: "well",
          parts: [
            {
              rectangle: [
                "upstairs.x0",
                "upstairs.y0",
                "upstairs.x0 + 1",
                "upstairs.y0 + 3",
              ],
            },
            {
              rectangle: [
                "upstairs.x0",
                "upstairs.y0 + 2",
                "upstairs.x0 + 3",
                "upstairs.y0 + 3",
              ],
            },
          ],
        },
      ],
    },
  ];
  config.floors[1].label = "Superior";
  const plan = newPlan();
  plan.prepareProject(config);
  assert.deepEqual(plan.errors, []);
  assert.ok(plan.warnings.every((warning) => warning.code === "floor-slabs"));
  const slab = plan.allSlabs.find((slab) => slab.floorId === "upper");
  assert.equal(slab.label, "Superior");
  assert.equal(
    slab.parts.reduce((sum, part) => sum + part.w * part.l, 0),
    11,
  );
  assert.equal(
    plan.allSlabs
      .find((slab) => slab.floorId === "ground")
      .parts.reduce((sum, part) => sum + part.w * part.l, 0),
    16,
  );
});

test("cartesian slab openings follow their referenced rooms through axis reflection", () => {
  const config = source();
  config.coordinate_system = "cartesian";
  config.floors[1].slabs = [
    {
      id: "upper-slab",
      openings: [
        {
          id: "well",
          parts: [
            {
              rectangle: [
                "upstairs.x0",
                "upstairs.y0",
                "upstairs.x0 + 1",
                "upstairs.y0 + 3",
              ],
            },
            {
              rectangle: [
                "upstairs.x0",
                "upstairs.y0 + 2",
                "upstairs.x0 + 3",
                "upstairs.y0 + 3",
              ],
            },
          ],
        },
      ],
    },
  ];
  const plan = newPlan();
  plan.prepareProject(config);
  assert.deepEqual(plan.errors, []);
  const slab = plan.allSlabs.find((slab) => slab.floorId === "upper");
  assert.equal(
    slab.parts.reduce((sum, part) => sum + part.w * part.l, 0),
    11,
  );
  assert.ok(
    slab.parts.every((part) =>
      plan.model.coordinateFrame === "cartesian"
        ? part.x >= 0 && part.x + part.w <= 4
        : part.x >= -4 && part.x + part.w <= 0,
    ),
  );
  // The same reflection must apply to a single rectangle without parts.
  config.floors[1].slabs[0].openings[0] = {
    rectangle: [
      "upstairs.x0",
      "upstairs.y0",
      "upstairs.x0 + 1",
      "upstairs.y0 + 3",
    ],
  };
  plan.prepareProject(config);
  assert.equal(
    plan.allSlabs
      .find((slab) => slab.floorId === "upper")
      .parts.reduce((sum, part) => sum + part.w * part.l, 0),
    13,
  );
});

test("singular slab takes precedence over legacy arrays and keeps cartesian openings", () => {
  const config = source();
  config.coordinate_system = "cartesian";
  config.floors[0].slab = false;
  config.floors[0].slabs = [{}];
  config.floors[1].slabs = [{ thickness: 0.4 }];
  config.floors[1].slab = {
    thickness: 0.2,
    openings: [
      {
        rectangle: [
          "upstairs.x0",
          "upstairs.y0",
          "upstairs.x0 + 1",
          "upstairs.y0 + 3",
        ],
      },
    ],
  };
  const plan = newPlan();
  plan.prepareProject(config);
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.allSlabs.length, 1);
  assert.equal(plan.allSlabs[0].floorId, "upper");
  assert.equal(plan.allSlabs[0].thickness, 0.2);
  assert.equal(
    plan.allSlabs[0].parts.reduce((sum, part) => sum + part.w * part.l, 0),
    13,
  );
});

test("prepared project exposes domain analyses for consumers independently of the view", () => {
  const plan = newPlan();
  const prepared = plan.prepareProject(source());
  plan.ensureHeightAnalysis();
  assert.equal(prepared.analyses.slabs, plan.allSlabs);
  assert.equal(prepared.analyses.headroom, plan.headroomResults);
  assert.equal(prepared.analyses.communications, plan.communicationResults);
  assert.equal(prepared.analyses.stairConnectivity, plan.stairConnectivity);
});

test("terrain grid formulas resolve building references in terrain coordinates", () => {
  const config = source();
  config.parameters = { rise: 0.25 };
  config.building = { reference: "room", position: { x: 4, y: 3 } };
  config.terrain = {
    grading: {
      grid: {
        x: [0, "room.x0", "room.x1", "room.x1 + 2"],
        rows: [
          { y: 0, z: [0] },
          { y: "ground.t0 + 0.2", z: ["ground.z0 - params.rise"] },
          { y: "room.y1", z: ["upper.z0 - 4", "-2 * 2"] },
        ],
      },
    },
  };
  const original = structuredClone(config);
  const plan = newPlan();
  plan.prepareProject(config);
  const grid = plan.currentConfig.terrain.grading.grid;
  assert.deepEqual(grid.x, [0, 4, 8, 10]);
  assert.deepEqual(
    grid.rows.map((row) => row.y),
    [0, 3.2, 7],
  );
  assert.deepEqual(
    grid.rows.map((row) => row.z),
    [[0], [-0.25], [-1, -4]],
  );
  assert.deepEqual(config, original);
  assert.equal(
    FloorPlanTerrainGeometry.profile(plan.currentConfig.terrain.grading).grid
      .rows[1].z[3],
    -0.25,
  );
});

test("Cartesian terrain grid references use the building minimum X edge", () => {
  const config = source();
  config.building = { reference: "room", position: { x: -8, y: 3 } };
  config.terrain = {
    grading: {
      grid: {
        x: [-10, "room.x0", "room.x1", 0],
        rows: [
          { y: 0, z: [0] },
          { y: "room.y1", z: [-1, -4] },
        ],
      },
    },
  };
  const direct = newPlan();
  const adapter = {
    coordinateFrame: "cartesian",
    normalize: (input) => FloorPlanParser.cloneWithMetadata(input),
  };
  direct.prepareProject(config, { coordinateAdapter: adapter });
  assert.deepEqual(
    direct.currentConfig.terrain.grading.grid.x,
    [-10, -8, -4, 0],
  );
  assert.equal(direct.getRoomGeometry("room").x0(), 0);
  const reloaded = FloorPlanModel.fromConfig(direct.model.config);
  assert.equal(reloaded.coordinateFrame, "cartesian");
});

test("migrated site plans preserve the physical position of each building reference", () => {
  const convertedPlans = [
    "plans/archive/cottage-ferraz-cesar-2-level-floors.json5",
    "test/fixtures/archive/cottage-ferraz-cesar-v1.0.json5",
    "plans/archive/cottage-ferraz-cesar-pisos-livres.json5",
    "test/fixtures/archive/cottage-left-living.json5",
    "plans/archive/kitnets-balneario-camboriu.json5",
  ];
  const read = (name) => FloorPlanParser.parse(fs.readFileSync(name, "utf8"));
  for (const convertedPath of convertedPlans) {
    const file = path.basename(convertedPath);
    const original = read(`test/fixtures/legacy/site/${file}`);
    const converted = read(convertedPath);
    const a = newPlan(),
      b = newPlan();
    a.prepareProject(original);
    b.prepareProject(converted, {
      coordinateAdapter: FloorPlanCoordinateAdapters.cartesianDirect,
    });
    const before = a.buildingReferenceBounds(),
      after = b.buildingReferenceBounds();
    const oldPosition = original.building.position,
      newPosition = converted.building.position;
    const close = (left, right) =>
      assert.ok(Math.abs(left - right) < 1e-7, `${file}: ${left} != ${right}`);
    close(newPosition.x, -oldPosition.x - before.width);
    close(newPosition.x + after.width, -oldPosition.x);
    close(after.width, before.width);
    close(newPosition.y, oldPosition.y);
    close(after.height, before.height);
    assert.deepEqual(converted.terrain.corners, original.terrain.corners);
  }
});

test("migrated terrain grid preserves elevations at the same physical points", () => {
  const read = (name) => FloorPlanParser.parse(fs.readFileSync(name, "utf8"));
  const source = read("test/fixtures/legacy/site/cottage-left-living.json5"),
    migrated = read("test/fixtures/archive/cottage-left-living.json5");
  const a = newPlan(),
    b = newPlan();
  a.prepareProject(source);
  b.prepareProject(migrated, {
    coordinateAdapter: FloorPlanCoordinateAdapters.cartesianDirect,
  });
  const corners = source.terrain.boundary_order.map(
    (id) => source.terrain.corners[id],
  );
  const frontLength = FloorPlanTerrainGeometry.cadastralFrame(corners).length;
  const old = {
    frontStart: { x: 0, y: 0 },
    grading: FloorPlanTerrainGeometry.orientGrid(
      FloorPlanTerrainGeometry.profile(a.currentConfig.terrain.grading),
      frontLength,
      true,
    ),
  };
  const current = {
    frontStart: { x: 0, y: 0 },
    grading: FloorPlanTerrainGeometry.profile(b.currentConfig.terrain.grading),
  };
  for (const x of [-18, -12, -4, 0])
    for (const y of [0, 6, 10, 23.8, 44]) {
      const first = FloorPlanTerrainGeometry.elevationAt(old, -x, y);
      const second = FloorPlanTerrainGeometry.elevationAt(current, x, y);
      assert.ok(
        Math.abs(first - second) < 1e-7,
        `${x}, ${y}: ${first} != ${second}`,
      );
    }
});

test("archived site plans prepare in Cartesian coordinates without changing their placement", () => {
  for (const file of [
    "plans/archive/cottage-ferraz-cesar-2-level-floors.json5",
    "test/fixtures/archive/cottage-ferraz-cesar-v1.0.json5",
    "plans/archive/cottage-ferraz-cesar-pisos-livres.json5",
    "test/fixtures/archive/cottage-left-living.json5",
    "plans/archive/kitnets-balneario-camboriu.json5",
  ]) {
    const source = FloorPlanParser.parse(fs.readFileSync(file, "utf8"));
    const expected = structuredClone(source.building.position);
    const plan = newPlan();
    plan.prepareProject(source);
    assert.equal(plan.model.coordinateFrame, "cartesian", file);
    assert.deepEqual(plan.currentConfig.building.position, expected, file);
    assert.deepEqual(source.building.position, expected, file);
    assert.equal(Object.hasOwn(source, "site_coordinate_system"), false, file);
    if (source.terrain.grading?.grid) {
      source.terrain.grading.grid.x.forEach((x, i) => {
        assert.ok(
          Math.abs(x - plan.currentConfig.terrain.grading.grid.x[i]) < 1e-7,
          file,
        );
      });
    }
  }
});

test("the model records the coordinate frame of the selected default adapter", () => {
  const previous = FloorPlanCoordinateAdapters.cartesian;
  try {
    FloorPlanCoordinateAdapters.cartesian =
      FloorPlanCoordinateAdapters.cartesianDirect;
    const plan = newPlan();
    const prepared = plan.prepareProject({
      floors: [
        {
          id: "ground",
          z0: 0,
          ceiling_height: 3,
          rooms: [{ id: "room", rectangle: [-7, -3, 2, 4], walls: [] }],
        },
      ],
    });
    assert.equal(prepared.model.coordinateFrame, "cartesian");
    const room = plan.getRoomGeometry("room");
    assert.deepEqual(
      [room.x0(), room.x1(), room.y0(), room.y1()],
      [-7, 2, -3, 4],
    );
    assert.equal(
      FloorPlanModel.fromConfig(prepared.model.config).coordinateFrame,
      "cartesian",
    );
  } finally {
    FloorPlanCoordinateAdapters.cartesian = previous;
  }
});

test("the default model uses the Cartesian frame without reflecting input geometry", () => {
  const plan = newPlan();
  plan.prepareProject({
    floors: [
      {
        id: "ground",
        z0: 0,
        ceiling_height: 3,
        rooms: [{ id: "room", rectangle: [-7, -3, 2, 4], walls: [] }],
      },
    ],
  });
  assert.equal(plan.model.coordinateFrame, "cartesian");
  const room = plan.getRoomGeometry("room");
  assert.deepEqual(
    [room.x0(), room.x1(), room.y0(), room.y1()],
    [-7, 2, -3, 4],
  );
});

test("legacy terrain placement is converted once while preserving the source", () => {
  const input = FloorPlanParser.parse(
    fs.readFileSync(
      "plans/archive/cottage-ferraz-cesar-front-gables.json5",
      "utf8",
    ),
  );
  const before = structuredClone(input.building.position);
  const plan = newPlan();
  plan.prepareProject(input);
  const width = plan.buildingReferenceBounds().width;
  assert.equal(plan.model.coordinateFrame, "cartesian");
  assert.ok(
    Math.abs(plan.currentConfig.building.position.x + before.x + width) < 1e-7,
  );
  assert.equal(plan.currentConfig.building.position.y, before.y);
  assert.deepEqual(input.building.position, before);
  const position = structuredClone(plan.currentConfig.building.position);
  const reload = newPlan();
  reload.prepareProject(plan.currentConfig);
  assert.deepEqual(reload.currentConfig.building.position, position);
});

test("the cottage right knee wall is capped in the prepared model", () => {
  const plan = newPlan();
  plan.prepareProject(
    FloorPlanParser.parse(
      fs.readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
    ),
  );
  const roomId = plan.roomDefinitions.has("knee-front-right2")
    ? "knee-front-right2"
    : "knee-front-right";
  const wall = plan.walls.get(`${roomId}-right`);
  assert.ok(wall.solids.length > 0);
  const roof = plan.allRoofs.find(({ id }) => id === "transversal-roof");
  const roofBase = plan.resolve(roof.z0);
  const vertices = wall.solids.flat(2);
  assert.ok(wall.z1 > roofBase);
  assert.ok(vertices.every(([, , z]) => z <= roofBase + 1e-8));
});

test("the Mirante rear wall rises to the main gable above its nominal top", () => {
  const plan = newPlan();
  plan.prepareProject(
    FloorPlanParser.parse(
      fs.readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
    ),
  );
  const wall = plan.walls.get("lookout-nook-rear");
  const roof = plan.allRoofs.find(({ id }) => id === "main-roof");
  const { peakZ } = FloorPlanRoofGeometry.gableGeometry(plan, roof);
  const vertices = wall.solids.flat(2);
  assert.ok(peakZ > wall.z1);
  assert.ok(Math.abs(Math.max(...vertices.map(([, , z]) => z)) - peakZ) < 1e-8);
  const roofLimits = FloorPlanWalls.roofLimits(plan, null, true);
  assert.ok(
    vertices.every(([x, y, z]) =>
      roofLimits.some(({ bounds, slopes }) =>
        [...bounds, ...slopes].every(
          ([a, b, c, d]) => a * x + b * y + c * z + d <= 1e-8,
        ),
      ),
    ),
  );
});

test("the kitchen rear wall stays below the service roof across its thickness", () => {
  const plan = newPlan();
  plan.prepareProject(
    FloorPlanParser.parse(
      fs.readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
    ),
  );
  const roof = plan.allRoofs.find(({ id }) => id === "service-roof");
  const { slopes } = FloorPlanRoofGeometry.shedGeometry(plan, roof);
  const wall = plan.walls.get("kitchen-rear");
  assert.ok(wall.solids.length);
  assert.ok(
    wall.solids
      .flat(2)
      .every(([x, y, z]) =>
        slopes.every(([a, b, c, d]) => a * x + b * y + c * z + d <= 1e-8),
      ),
  );
});

test("the west room and north bathroom reach the transverse roof at the right edge", () => {
  const plan = newPlan();
  plan.prepareProject(
    FloorPlanParser.parse(
      fs.readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
    ),
  );
  const roof = plan.allRoofs.find(({ id }) => id === "transversal-roof");
  const { slopes } = FloorPlanRoofGeometry.gableGeometry(plan, roof);
  for (const id of ["west-room-right", "north-bathroom-right"]) {
    const wall = plan.walls.get(id);
    const vertices = wall.solids.flat(2);
    assert.ok(
      vertices.some(
        ([x, y, z]) =>
          Math.abs(x - wall.from[0] - wall.thickness / 2) < 1e-8 &&
          z > wall.z0 + 1 &&
          Math.abs(
            z -
              Math.min(
                ...slopes.map(([a, b, c, d]) => -(a * x + b * y + d) / c),
              ),
          ) < 1e-8,
      ),
      id,
    );
  }
});

test("the lower bedroom wall does not fill either upper gable window", () => {
  const plan = newPlan();
  plan.prepareProject(
    FloorPlanParser.parse(
      fs.readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
    ),
  );
  const lowerWall = plan.walls.get("master-bedroom-right");
  const windowWallIds = ["west-room-right", "north-bathroom-right"];
  const windows = plan.allWindows.filter(({ wallId }) =>
    windowWallIds.includes(wallId),
  );
  assert.equal(windows.length, 2);
  for (const { void: opening } of windows) {
    const planes = [
      [0, -1, 0, opening.y],
      [0, 1, 0, -opening.y - opening.w],
      [0, 0, -1, opening.z0],
      [0, 0, 1, -opening.z1],
    ];
    assert.ok(
      lowerWall.solids.every(
        (solid) =>
          planes.reduce(
            (piece, plane) => FloorPlanWallGeometry.clipSolid(piece, plane),
            solid,
          ).length === 0,
      ),
    );
  }
});
