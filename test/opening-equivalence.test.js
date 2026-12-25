require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
globalThis.window = globalThis;

function prepare(
  config,
  { assertLocation = true, includeFloorZ0 = false } = {},
) {
  const model = FloorPlanModel.fromConfig(config);
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    model,
    currentConfig: model.config,
    errors: [],
    invalidRoomIds: new Set(),
    partReferenceStack: [],
    currentFloorHeight: 0,
    catalog: FloorPlanCatalog,
    itemTypes: FloorPlanCatalog.items,
  });
  plan.prepareRoomReferences(model.config);
  const entries = [];
  for (const floor of model.floors) {
    plan.currentFloorHeight = Number(floor.z0 ?? 0);
    for (const entry of FloorPlanOpenings.forFloor(plan, floor)) {
      if (plan.isVerticalOpening(entry)) {
        const geometry = plan.normalizeGeometryAtFloor(entry, floor);
        entries.push({
          type: "vertical",
          from: entry.from,
          to: entry.to,
          x: geometry.x,
          y: geometry.y,
          w: geometry.w,
          l: geometry.l,
        });
      } else {
        const geometry = plan.normalizeOpening(entry);
        const normalized = Object.fromEntries(
          [
            "type",
            "id",
            "from",
            "to",
            "x",
            "y",
            "w",
            "h",
            "z0",
            "wallId",
            "position",
          ].map((key) => [key, geometry[key]]),
        );
        if (includeFloorZ0) normalized.floorZ0 = plan.currentFloorHeight;
        entries.push(normalized);
        if (assertLocation)
          assert.equal(FloorPlanParser.location(geometry)?.file, "plan.json5");
      }
    }
  }
  assert.deepEqual(plan.errors, []);
  return {
    plan,
    entries: entries.map((entry) => JSON.stringify(entry)).sort(),
  };
}

test("local window model without sash defaults falls back to a fixed sash", () => {
  const plan = {
    currentConfig: {
      models: { plain: { type: "window", w: 1.2 } },
    },
  };
  const defaults = FloorPlanOpeningDefinitions.windowDefaults(plan, {
    type: "window",
    model: "plain",
  });
  assert.deepEqual(defaults.sashes, ["fixed"]);
  assert.deepEqual(FloorPlanOpeningDefinitions.windowSashes(defaults.sashes), ["fixed"]);
});

test("window geometry uses z0 from the selected local or library model", () => {
  const libraryId = "test-raised-window";
  const previous = FloorPlanWindowLibrary[libraryId];
  FloorPlanWindowLibrary[libraryId] = {
    w: 1,
    h: 1.2,
    z0: 1.35,
    sashes: ["fixed"],
  };
  try {
    for (const [modelId, modelDefinition] of [
      ["local", { type: "window", w: 1, h: 1.2, z0: 1.25, sashes: ["fixed"] }],
      [libraryId, undefined],
    ]) {
      const config = FloorPlanParser.parse(
        fs.readFileSync(
          "test/fixtures/archive/cottage-left-living.json5",
          "utf8",
        ),
        { filename: "plan.json5" },
      );
      const room = config.floors
        .flatMap((floor) => floor.rooms ?? [])
        .find((entry) => entry.windows?.length);
      const opening = room.windows[0];
      opening.id = "test-window-z0";
      opening.model = modelId;
      for (const key of ["w", "h", "z0", "dz", "sashes"]) delete opening[key];
      if (modelDefinition)
        config.models = { ...config.models, [modelId]: modelDefinition };
      const result = prepare(config, {
        assertLocation: false,
        includeFloorZ0: true,
      });
      const geometry = result.entries
        .map(JSON.parse)
        .find((entry) => entry.id === "test-window-z0");
      assert.ok(geometry);
      assert.equal(
        geometry.z0,
        geometry.floorZ0 + (modelId === "local" ? 1.25 : 1.35),
      );
    }
  } finally {
    if (previous === undefined) delete FloorPlanWindowLibrary[libraryId];
    else FloorPlanWindowLibrary[libraryId] = previous;
  }
});

test("window settings follow internal, global, model and instance precedence", () => {
  const plan = {
    currentConfig: {
      config: {
        windows: {
          w: 1.1,
          h: 1.2,
          dz: 0.8,
          sashes: ["casement"],
          direction: "left",
          framing: { frame: 0.03 },
        },
      },
      models: {
        local: {
          type: "window",
          w: 1.8,
          h: 1.4,
          dz: 1.05,
          sashes: ["fixed", "sliding"],
          direction: "up",
          framing: { frame: 0.05 },
        },
      },
    },
  };
  const local = FloorPlanOpeningDefinitions.windowDefaults(plan, {
    type: "window",
    model: "local",
  });
  assert.deepEqual(
    [local.w, local.h, local.dz, local.sashes, local.direction, local.framing],
    [1.8, 1.4, 1.05, ["fixed", "sliding"], "up", { frame: 0.05 }],
  );
  const instance = FloorPlanOpeningDefinitions.windowDefaults(plan, {
    type: "window",
    model: "local",
    w: 2,
    sashes: ["sliding"],
  });
  assert.equal(instance.w, 2);
  assert.deepEqual(instance.sashes, ["sliding"]);
  const library = FloorPlanOpeningDefinitions.windowDefaults(plan, {
    type: "window",
    model: "cottage-sliding",
  });
  assert.equal(library.w, 0.9);
  assert.equal(library.h, 1.5);
  assert.deepEqual(library.sashes, ["sliding"]);
  assert.equal(library.direction, "right");
});

function legacy(value) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(legacy);
  const result = Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, legacy(child)]),
  );
  if (
    ["doors", "windows", "openings"].some((key) => Array.isArray(value[key]))
  ) {
    result.openings = FloorPlanOpenings.collect(value);
    delete result.doors;
    delete result.windows;
  }
  return FloorPlanParser.copyLocation(value, result);
}

test("migrated plans retain wall cuts and vertical geometry across every floor", () => {
  for (const file of [
    "test/fixtures/archive/cottage-ferraz-cesar.json5",
    "test/fixtures/examples/parametros-e-aberturas.json5",
    "test/fixtures/examples/portas-janelas-vaos.json5",
  ]) {
    const source = FloorPlanParser.parse(fs.readFileSync(file, "utf8"), {
      filename: "plan.json5",
    });
    const current = prepare(source);
    assert.deepEqual(current.entries, prepare(legacy(source)).entries, file);
    assert.ok(
      current.plan.model.warnings.some((w) => w.code === "opening-from"),
      file,
    );
  }
});

test("rendered features retain categories and markdown separates doors, windows and voids", () => {
  const features = ["door", "window", "opening"].map((type, index) => ({
    id: `${type}-id`,
    type,
    floorId: "ground",
    roomId: "room",
    to: "exterior",
    wall: "front",
    position: index,
    w: 1,
    z0: 0,
    h: 2,
  }));
  const plan = {
    allOpenings: [features[0], features[2]],
    allWindows: [features[1]],
    markdownText: String,
    formatMeters: String,
  };
  assert.deepEqual(FloorPlanOpenings.rendered(plan, { type: "door" }), [
    features[0],
  ]);
  assert.deepEqual(
    FloorPlanOpenings.rendered(plan, { floor: { id: "upper" } }),
    [],
  );
  const lines = [];
  FloorPlanTextExport.appendOpeningTables(
    plan,
    lines,
    FloorPlanOpenings.rendered(plan),
    "###",
  );
  const text = lines.join("\n");
  for (const label of ["Portas", "Janelas", "Vãos"])
    assert.ok(text.includes(`### ${label}`));
  assert.ok(text.indexOf("door-id") < text.indexOf("### Janelas"));
  assert.ok(text.indexOf("window-id") > text.indexOf("### Janelas"));
  assert.ok(text.indexOf("opening-id") > text.indexOf("### Vãos"));
});

test("opening errors display front and rear without changing internal references", () => {
  const error = {
    category: "window",
    message: "Opening position is outside wall bedroom.front",
    opening: { from: "bedroom.front", wall: "rear", dx: 4 },
  };
  const display = FloorPlanOpenings.errorForDisplay(error);
  assert.equal(
    display.message,
    "Opening position is outside wall bedroom.front",
  );
  assert.deepEqual(display.opening, {
    from: "bedroom.front",
    wall: "rear",
    dx: 4,
  });
  assert.equal(error.opening.from, "bedroom.front");
  assert.equal(
    FloorPlanOpenings.errorForDisplay({
      category: "room",
      message: "x",
      opening: error.opening,
    }).opening.from,
    "bedroom.front",
  );
});

test("opening geometry resolves a door without the rendering module", (t) => {
  const previous = globalThis.FloorPlanOpenings;
  t.after(() => {
    globalThis.FloorPlanOpenings = previous;
  });
  globalThis.FloorPlanOpenings = undefined;
  t.mock.method(FloorPlanWalls, "resolveRoomSide", () => ({ id: "room-top" }));
  const room = FloorPlanGeometryBox.fromValues({ x: 0, y: 0, w: 4, l: 3 });
  const plan = {
    rooms: new Map([["room", room]]),
    currentConfig: {},
    currentFloorHeight: 0,
    catalog: {},
    resolve: (value) => value,
    wallSegment: (reference, side) =>
      FloorPlanOpeningGeometry.wallSegment(reference, side),
  };
  const result = FloorPlanOpeningGeometry.normalizeOpening(plan, {
    type: "door",
    from: "room.front",
  });
  assert.equal(result.from, "room.front");
  assert.equal(result.w, 0.8);
  assert.equal(result.wallId, "room-top");
  assert.equal(result.components.length, 4);
});

test("qualified compound targets use the selected part and keep the owning room as destination", (t) => {
  t.mock.method(FloorPlanWalls, "resolveRoomSide", () => ({ id: "wall" }));
  const config = FloorPlanParser.parse(
    JSON.stringify({
      z0: 0,
      ceiling_height: 3,
      rooms: [
        {
          id: "bedroom",
          rectangle: [0, 0, 4, 2],
          doors: [{ wall: "rear", to: "hall.part-1" }],
        },
        {
          id: "hall",
          parts: [
            { rectangle: [2, 2, 3, 4] },
            { id: "wing", rectangle: [0, 4, 3, 5] },
          ],
        },
      ],
    }),
    { filename: "plan.json5" },
  );
  const { plan } = prepare(config);
  const door = plan.normalizeOpening({
    from: "bedroom.rear",
    to: "hall.part-1",
    type: "door",
  });
  assert.equal(door.to, "hall");
  assert.equal(door.targetPart, "hall.part-1");
  assert.ok(
    Math.abs(
      door.x - (plan.model.coordinateFrame === "cartesian" ? 2.1 : -2.9),
    ) < 1e-9,
  );
  assert.throws(
    () =>
      plan.normalizeOpening({
        from: "bedroom.rear",
        to: "hall.missing",
        type: "door",
      }),
    /Unknown opening target part/,
  );
  assert.throws(
    () =>
      plan.normalizeOpening({
        from: "bedroom.rear",
        to: "hall.part-1",
        type: "door",
        dx: 0,
      }),
    /not connected/,
  );
  assert.throws(
    () =>
      plan.normalizeOpening({
        from: "bedroom.rear",
        to: "hall.wing",
        type: "door",
      }),
    /not connected/,
  );
});

test("doors infer one uniquely adjacent enclosed room and leave ambiguous destinations exterior", () => {
  const createPlan = (config) => {
    const model = FloorPlanModel.fromConfig(config);
    const plan = Object.assign(Object.create(FloorPlan.prototype), {
      model,
      currentConfig: model.config,
      errors: [],
      invalidRoomIds: new Set(),
      partReferenceStack: [],
      currentFloorHeight: 0,
      catalog: FloorPlanCatalog,
      itemTypes: FloorPlanCatalog.items,
    });
    plan.prepareRoomReferences(model.config);
    return plan;
  };
  const plan = createPlan({
    coordinate_system: "cartesian",
    floors: [{
      id: "ground", z0: 0, h: 3,
      rooms: [
        { id: "source", pos: [0, 0], size: [4, 3], walls: "solid" },
        { id: "target", pos: [0, 3], size: [4, 3], walls: "solid" },
      ],
    }],
  });
  assert.equal(plan.normalizeOpening({ from: "source.rear", type: "door" }).to, "target");

  const ambiguous = createPlan({
    coordinate_system: "cartesian",
    floors: [{
      id: "ground", z0: 0, h: 3,
      rooms: [
        { id: "source", pos: [0, 0], size: [4, 3], walls: "solid" },
        { id: "target-a", pos: [0, 3], size: [4, 3], walls: "solid" },
        { id: "target-b", pos: [0, 3], size: [4, 3], walls: "solid" },
      ],
    }],
  });
  assert.equal(ambiguous.normalizeOpening({ from: "source.rear", type: "door" }).to, "exterior");
});

test("door target inference ignores outdoor rooms and respects explicit targets", () => {
  const model = FloorPlanModel.fromConfig({
    coordinate_system: "cartesian",
    floors: [{
      id: "ground", z0: 0, h: 3,
      rooms: [
        { id: "source", pos: [0, 0], size: [4, 3], walls: "solid" },
        { id: "yard", type: "outdoor", pos: [0, 3], size: [4, 3], walls: "solid" },
      ],
    }],
  });
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    model,
    currentConfig: model.config,
    errors: [],
    invalidRoomIds: new Set(),
    partReferenceStack: [],
    currentFloorHeight: 0,
    catalog: FloorPlanCatalog,
    itemTypes: FloorPlanCatalog.items,
  });
  plan.prepareRoomReferences(model.config);
  assert.equal(plan.normalizeOpening({ from: "source.rear", type: "door" }).to, "exterior");
  assert.equal(plan.normalizeOpening({ from: "source.rear", type: "door", to: "yard" }).to, "yard");
});

test("independent windows preserve identity and geometry when moved out of rooms", (t) => {
  t.mock.method(FloorPlanWalls, "resolveRoomSide", () => ({
    id: "parede-sala",
  }));
  const room = {
    id: "sala",
    pos: [0, 0],
    size: [6, 4],
    walls: ["front", "right", "rear", "left"],
  };
  const window = { id: "janela-sala", from: "sala.front", w: 1.5, dx: 2 };
  const source = (value) =>
    FloorPlanParser.parse(
      JSON.stringify({ z0: 0, ceiling_height: 3, ...value }),
      { filename: "plan.json5" },
    );
  const independent = prepare(source({ rooms: [room], windows: [window] }));
  const local = prepare(
    source({ rooms: [{ ...room, windows: [{ ...window, from: "front" }] }] }),
  );
  assert.deepEqual(independent.entries, local.entries);
  const normalized = independent.plan.normalizeOpening({
    ...window,
    type: "window",
  });
  assert.equal(normalized.id, "janela-sala");
  assert.equal(normalized.element.type, "window");
  const composite = independent.plan.normalizeOpening({
    ...window,
    type: "window",
    w: 2,
    sashes: ["fixed", "sliding", "sliding", "fixed"],
  });
  assert.equal(
    composite.components.filter((component) => component.kind === "glass")
      .length,
    4,
  );
  assert.ok(
    composite.components
      .filter((component) => component.kind === "glass")
      .every((sash) => Math.abs(sash.w - 0.5) < 1e-9),
  );
  assert.deepEqual(
    composite.components
      .filter((component) => component.kind === "glass")
      .map((sash) => sash.sashType),
    ["fixed", "sliding", "sliding", "fixed"],
  );
  assert.deepEqual(
    composite.components
      .filter((component) => component.kind === "glass")
      .map((sash) => sash.direction),
    [undefined, "left", "right", undefined],
  );
  independent.plan.currentFloorHeight = 3;
  const relative = independent.plan.normalizeOpening({
    ...window,
    type: "window",
    dx: "sala.w / 2 - 1",
    dz: "0.5 + 0.4",
    z0: 9,
  });
  assert.deepEqual(
    [relative.x, relative.y, relative.z0, relative.position],
    [
      independent.plan.model.coordinateFrame === "cartesian" ? 2 : -4,
      0,
      3.9,
      2,
    ],
  );
  assert.throws(
    () => independent.plan.normalizeOpening({
      ...window,
      from: "sala.left",
      type: "window",
      dx: 1,
      dy: 0,
    }),
    /Use apenas um campo de posição/,
  );
  const vertical = independent.plan.normalizeOpening({
    ...window,
    from: "sala.left",
    type: "window",
    dx: 1,
    dz: 0,
  });
  assert.deepEqual(
    [vertical.x, vertical.y, vertical.z0],
    [independent.plan.model.coordinateFrame === "cartesian" ? 0 : -6, 1, 3],
  );
  assert.throws(
    () =>
      independent.plan.normalizeOpening({ ...window, type: "window", dx: 6 }),
    /outside wall/,
  );
  assert.throws(
    () =>
      independent.plan.normalizeOpening({ ...window, type: "window", dz: NaN }),
    /z0 must be finite/,
  );

  assert.equal(
    independent.plan.normalizeOpening({ from: "sala.front", type: "window" })
      .id,
    "sala-exterior-0",
  );
});

test("window sill and casing add their respective facade components", (t) => {
  t.mock.method(FloorPlanWalls, "resolveRoomSide", () => ({ id: "wall" }));
  const config = FloorPlanParser.parse(
    JSON.stringify({
      z0: 0,
      ceiling_height: 3,
      rooms: [
        {
          id: "room",
          rectangle: [0, 0, 4, 3],
          windows: [
            {
              id: "window",
              wall: "front",
              w: 1.2,
              h: 1,
              dz: 1,
              sashes: ["fixed", "sliding"],
              framing: { sill: 0.08, casing: 0.06 },
            },
          ],
        },
      ],
    }),
    { filename: "plan.json5" },
  );
  const plan = prepare(config).plan;
  const window = plan.normalizeOpening({
    id: "window",
    type: "window",
    from: "room.front",
    w: 1.2,
    h: 1,
    dz: 1,
    sashes: ["fixed", "sliding"],
    framing: { sill: 0.08, casing: 0.06 },
  });
  assert.equal(
    window.components.filter((part) => part.kind === "glass").length,
    2,
  );
  const sill = window.components.find((part) => part.kind === "sill");
  assert.equal(sill.h, 0.08);
  assert.equal(sill.z1, window.z0);
  assert.ok(Math.abs(sill.w - 1.32) < 1e-9);
  assert.equal(sill.projection, 0.05);
  assert.equal(
    window.components.filter((part) => part.kind === "casing").length,
    3,
  );
  assert.ok(
    window.components
      .filter((part) => part.kind === "casing" && part.w === 0.06)
      .every((part) => part.z0 === window.z0),
  );
  assert.ok(
    window.components
      .filter((part) => part.kind === "casing")
      .every((part) => part.z1 >= window.z1),
  );
});

test("windows receive a default projecting sill that can be disabled", (t) => {
  t.mock.method(FloorPlanWalls, "resolveRoomSide", () => ({ id: "wall" }));
  const { plan } = prepare(
    FloorPlanParser.parse(
      JSON.stringify({
        z0: 0,
        ceiling_height: 3,
        rooms: [{ id: "room", rectangle: [0, 0, 4, 3] }],
      }),
      { filename: "plan.json5" },
    ),
  );
  const definition = { id: "window", type: "window", from: "room.front" };
  const standard = plan.normalizeOpening(definition);
  const sill = standard.components.find((part) => part.kind === "sill");
  assert.equal(sill.h, 0.06);
  assert.equal(sill.projection, 0.05);
  const withoutSill = plan.normalizeOpening({
    ...definition,
    framing: { sill: 0 },
  });
  assert.equal(
    withoutSill.components.some((part) => part.kind === "sill"),
    false,
  );
});

test("transom true derives a fixed window from the resolved door on every floor", () => {
  const { plan } = prepare(
    FloorPlanParser.parse(
      JSON.stringify({
        floors: [
          {
            id: "ground",
            z0: 0,
            ceiling_height: 3,
            rooms: [
              {
                id: "room",
                pos: [0, 0],
                size: [4, 4],
                walls: "solid",
                doors: [
                  {
                    id: "entry",
                    wall: "front",
                    w: 0.8,
                    h: 2.1,
                    dx: 0.3,
                    transom: true,
                  },
                  { id: "plain", wall: "left", transom: false },
                ],
              },
            ],
          },
          {
            id: "upper",
            z0: 3,
            ceiling_height: 3,
            rooms: [
              {
                id: "bedroom",
                pos: [0, 0],
                size: [4, 4],
                walls: "solid",
                doors: [
                  {
                    id: "upper-entry",
                    wall: "right",
                    w: 1.2,
                    h: 2,
                    transom: true,
                  },
                ],
              },
            ],
          },
        ],
      }),
      { filename: "plan.json5" },
    ),
  );
  FloorPlanFloorFeatures.prepareGlobalLists(plan, plan.currentConfig);
  for (const id of ["entry", "upper-entry"]) {
    const door = plan.allOpenings.find((d) => d.id === id);
    const transom = plan.allWindows.find((w) => w.parentDoorId === id);
    assert.ok(transom);
    assert.ok(Math.abs(door.void.w - door.w - 0.08) < 1e-9);
    assert.ok(Math.abs(door.void.h - door.h - 0.04) < 1e-9);
    const axis = door.horizontal ? "x" : "y";
    assert.ok(Math.abs(door[axis] - door.void[axis] - 0.04) < 1e-9);
    assert.equal(door.components.length, 4);
    for (const key of ["x", "y", "w", "wallId", "floorId", "position"])
      assert.equal(transom[key], door[key]);
    assert.equal(transom.z0, door.void.z1);
    assert.equal(transom.h, door.w / 2);
    assert.equal(transom.windowType, "fixed");
    assert.equal(transom.void.w, door.void.w);
    assert.equal(
      transom.components.filter((p) => p.kind === "frame").length,
      4,
    );
    const panes = transom.components.filter((p) => p.kind === "glass");
    assert.equal(panes.length, 2);
    assert.equal(panes[0].w, panes[1].w);
    assert.equal(panes[0].h, door.w / 2);
    assert.ok(
      Math.abs(
        panes[1][axis] - panes[0][axis] - panes[0].w - transom.framing.mullion,
      ) < 1e-9,
    );
    assert.equal(transom.components[0].x, door.components[0].x);
    assert.equal(transom.components[0].y, door.components[0].y);
    assert.deepEqual(transom.glazing, { columns: 2, rows: 1 });
    assert.equal(door.h, id === "entry" ? 2.1 : 2);
  }
  assert.equal(plan.allWindows.length, 2);
  assert.throws(
    () =>
      plan.normalizeOpening({ type: "door", from: "room.front", transom: {} }),
    /transom/,
  );
});

test("door frame expands the wall cut while preserving the sash dimensions", () => {
  const door = {
    type: "door",
    horizontal: true,
    x: 1,
    y: 2,
    w: 0.8,
    h: 2.1,
    z0: 0,
    z1: 2.1,
    element: { type: "door", x: 1, y: 2 },
  };
  const parts = FloorPlanOpeningDefinitions.doorComponents(door);
  assert.equal(parts.length, 4);
  assert.equal(parts[0].x, 0.96);
  assert.equal(parts[1].x, 1.8);
  assert.equal(parts[2].z0, 2.1);
  assert.equal(parts[3].w, 0.8);
  assert.equal(parts[3].h, 2.1);
});
