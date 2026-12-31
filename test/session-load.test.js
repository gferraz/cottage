require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("a successful session load clears a previous recoverable notice", (t) => {
  const previousBootstrap = window.FloorPlanBootstrap;
  const previousDocument = globalThis.document;
  t.after(() => {
    window.FloorPlanBootstrap = previousBootstrap;
    globalThis.document = previousDocument;
  });

  let clearCalls = 0;
  window.FloorPlanBootstrap = {
    clear() {
      clearCalls += 1;
    },
  };
  globalThis.document = {
    querySelector(selector) {
      assert.equal(selector, "#project-source");
      return null;
    },
  };
  const config = { title: "Projeto válido" };
  const plan = {
    prepareProject(value) {
      this.currentConfig = value;
    },
    resetVisibility() {},
    configureViewport() {},
    model: { viewport: {} },
    renderView() {
      return this;
    },
  };

  const result = FloorPlanSession.load(plan, config);

  assert.equal(result, plan);
  assert.equal(plan.currentConfig, config);
  assert.equal(clearCalls, 1);
});

test("floor selection rerenders the main view without rerendering elevations", () => {
  const options = [];
  const plan = {
    currentConfig: { floors: [{ id: "ground" }, { id: "upper" }] },
    currentFloorId: "ground",
    selectedFloorIds: new Set(["ground"]),
    showAllFloors: false,
    renderView(value) {
      options.push(value);
      return this;
    },
  };

  FloorPlanSession.selectFloor(plan, "upper");
  FloorPlanSession.selectFloors(plan, ["ground", "upper"]);
  FloorPlanSession.setFloorSelection(plan, ["upper"]);

  assert.deepEqual(
    options.map(({ visibilityOnly }) => visibilityOnly),
    [true, true, true],
  );
});

test("visibility summary updates visible room area and errors only", (t) => {
  const originalDocument = globalThis.document;
  const originalProjectOverview = FloorPlanLists.updateProjectOverview;
  const originalTechnicalSections = FloorPlanLists.updateTechnicalSections;
  const errorSection = { hidden: false };
  const errorList = {
    textContent: "previous errors",
    replaceChildren() {},
  };
  globalThis.document = {
    querySelector(selector) {
      if (selector === "#plan-errors") return errorSection;
      if (selector === "#plan-error-list") return errorList;
      return null;
    },
  };
  FloorPlanLists.updateProjectOverview = () => {
    assert.fail("static project overview should be left intact");
  };
  FloorPlanLists.updateTechnicalSections = () => {
    assert.fail("static technical sections should be left intact");
  };
  t.after(() => {
    globalThis.document = originalDocument;
    FloorPlanLists.updateProjectOverview = originalProjectOverview;
    FloorPlanLists.updateTechnicalSections = originalTechnicalSections;
  });

  const plan = {
    roomElements: [
      { dataset: { id: "ground" }, netArea: 0 },
      { dataset: { id: "upper" }, netArea: 0 },
    ],
    calculateNetRoomArea(id) {
      return id === "ground" ? 12 : 8;
    },
    errors: [],
    currentConfig: {},
  };

  FloorPlanLists.updateVisibilitySummary(plan);

  assert.deepEqual(plan.roomElements.map((room) => room.netArea), [12, 8]);
  assert.equal(plan.roomArea, 20);
  assert.equal(errorSection.hidden, true);
  assert.equal(errorList.textContent, "Nenhum erro.");
});

test("visibility selections are saved and restored per project", (t) => {
  const originalLocation = window.location;
  const originalStorage = Object.getOwnPropertyDescriptor(
    window,
    "localStorage",
  );
  const values = new Map();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { pathname: "/floor-plan.html" },
  });
  window.localStorage = {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
  t.after(() => {
    if (originalLocation === undefined) delete window.location;
    else
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    if (!originalStorage) delete window.localStorage;
    else Object.defineProperty(window, "localStorage", originalStorage);
  });

  const plan = {
    currentConfig: {
      id: "cottage",
      floors: [{ id: "ground" }, { id: "upper" }],
    },
    allRoofs: [{ id: "main-roof" }],
    allStairs: [{ id: "stairs" }],
    allItems: [{ floorId: "ground" }, { floorId: "upper" }],
    allPaths: [{ id: "walk" }, { id: "fence" }],
    allSlabs: [{ key: "ground:slab" }, { key: "upper:slab" }],
    selectedFloorIds: new Set(["upper"]),
    hiddenRoofs: new Set(["main-roof"]),
    hiddenStairs: new Set(["stairs"]),
    hiddenItemFloorIds: new Set(["ground"]),
    hiddenPaths: new Set(["fence"]),
    hiddenSlabs: new Set(["ground:slab"]),
    visibilityTreeState: {
      "room:living": false,
      "item:ground:table": false,
    },
    visibilityTreeDisclosureState: {
      "items-root": true,
      "floor-group:upper": false,
    },
    collapsedVisibilityGroups: new Set(["items", "roofs"]),
    showRoofs: false,
  };
  FloorPlanSession.saveVisibility(plan);
  plan.selectedFloorIds = new Set(["ground"]);
  plan.hiddenRoofs.clear();
  plan.hiddenStairs.clear();
  plan.hiddenItemFloorIds.clear();
  plan.hiddenPaths.clear();
  plan.hiddenSlabs.clear();
  plan.collapsedVisibilityGroups.clear();
  plan.visibilityTreeState = undefined;
  plan.visibilityTreeDisclosureState = {};
  plan.showRoofs = true;

  assert.equal(FloorPlanSession.readVisibility(plan), true);
  assert.deepEqual([...plan.selectedFloorIds], ["upper"]);
  assert.deepEqual([...plan.hiddenRoofs], ["main-roof"]);
  assert.deepEqual([...plan.hiddenStairs], ["stairs"]);
  assert.deepEqual([...plan.hiddenItemFloorIds], ["ground"]);
  assert.deepEqual([...plan.hiddenPaths], ["fence"]);
  assert.deepEqual([...plan.hiddenSlabs], ["ground:slab"]);
  assert.deepEqual([...plan.collapsedVisibilityGroups], ["items", "roofs"]);
  assert.deepEqual(plan.visibilityTreeState, {
    "room:living": false,
    "item:ground:table": false,
  });
  assert.deepEqual(plan.visibilityTreeDisclosureState, {
    "items-root": true,
    "floor-group:upper": false,
  });
  assert.equal(plan.showRoofs, false);
});

test("projection panels keep their collapsed state after a reload", (t) => {
  const originalLocation = Object.getOwnPropertyDescriptor(window, "location");
  const originalStorage = Object.getOwnPropertyDescriptor(
    window,
    "localStorage",
  );
  const originalDocument = globalThis.document;
  const values = new Map();
  const panels = new Map(
    FloorPlanSession.projectionDetails.map((id) => [
      id,
      {
        open: true,
        dataset: {},
        addEventListener(_event, listener) {
          this.listener = listener;
        },
      },
    ]),
  );
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { pathname: "/floor-plan.html" },
  });
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem(key) {
        return values.get(key) ?? null;
      },
      setItem(key, value) {
        values.set(key, value);
      },
    },
  });
  globalThis.document = { getElementById: (id) => panels.get(id) };
  t.after(() => {
    if (originalLocation)
      Object.defineProperty(window, "location", originalLocation);
    else delete window.location;
    if (originalStorage)
      Object.defineProperty(window, "localStorage", originalStorage);
    else delete window.localStorage;
    globalThis.document = originalDocument;
  });

  const plan = {
    currentConfig: { id: "cottage" },
    collapsedProjectionDetails: new Set([
      "floor-plan-section",
      "facade-3d-section",
    ]),
  };
  FloorPlanSession.saveVisibility(plan);
  plan.collapsedProjectionDetails.clear();
  assert.equal(FloorPlanSession.readVisibility(plan), true);
  FloorPlanSession.restoreProjectionDetails(plan);

  assert.equal(panels.get("floor-plan-section").open, false);
  assert.equal(panels.get("secondary-facade-section").open, true);
  assert.equal(panels.get("facade-3d-section").open, false);
  assert.equal(panels.get("technical-section").open, true);

  panels.get("technical-section").open = false;
  panels.get("technical-section").listener();
  assert.deepEqual(
    JSON.parse(values.get("floor-plan-visibility-v1"))[
      "/floor-plan.html:cottage"
    ].collapsedProjectionDetails,
    ["floor-plan-section", "facade-3d-section", "technical-section"],
  );
});

test("solar light visibility is restored from the current session", (t) => {
  const originalLocation = Object.getOwnPropertyDescriptor(window, "location");
  const originalStorage = Object.getOwnPropertyDescriptor(
    window,
    "sessionStorage",
  );
  const values = new Map();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { pathname: "/floor-plan.html" },
  });
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    value: {
      getItem(key) {
        return values.get(key) ?? null;
      },
      setItem(key, value) {
        values.set(key, value);
      },
    },
  });
  t.after(() => {
    if (originalLocation)
      Object.defineProperty(window, "location", originalLocation);
    else delete window.location;
    if (originalStorage)
      Object.defineProperty(window, "sessionStorage", originalStorage);
    else delete window.sessionStorage;
  });

  const plan = {
    currentConfig: { id: "cottage" },
    facade3dCamera: { azimuthStep: 4, elevation: 45, zoom: 1.25 },
    solarSeason: "summer-solstice",
    solarTime: "12:30",
    sunlightEnabled: false,
  };
  FloorPlanSession.save3dPresentation(plan);
  plan.sunlightEnabled = true;
  assert.equal(FloorPlanSession.read3dPresentation(plan), true);
  assert.equal(plan.sunlightEnabled, false);
  assert.deepEqual(
    JSON.parse(values.get("floor-plan-3d-presentation-v1"))[
      "/floor-plan.html:cottage"
    ].sunlightEnabled,
    false,
  );
});

test("initializing a project without saved visibility clears collapsed state", (t) => {
  const originalLocation = Object.getOwnPropertyDescriptor(window, "location");
  const originalStorage = Object.getOwnPropertyDescriptor(
    window,
    "localStorage",
  );
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { pathname: "/floor-plan.html" },
  });
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: { getItem: () => null },
  });
  t.after(() => {
    if (originalLocation)
      Object.defineProperty(window, "location", originalLocation);
    else delete window.location;
    if (originalStorage)
      Object.defineProperty(window, "localStorage", originalStorage);
    else delete window.localStorage;
  });

  const plan = {
    currentConfig: { floors: [{ id: "ground" }] },
    allRoofs: [],
    allStairs: [],
    allPaths: [],
    allSlabs: [],
    collapsedVisibilityGroups: new Set(["roofs"]),
    collapsedProjectionDetails: new Set(["technical-section"]),
    visibilityTreeDisclosureState: { "items-root": true },
  };
  plan.resetVisibility = () =>
    FloorPlanVisibilityControls.resetVisibility(plan);

  FloorPlanSession.initializeVisibility(plan);

  assert.deepEqual([...plan.collapsedVisibilityGroups], []);
  assert.deepEqual([...plan.collapsedProjectionDetails], []);
  assert.deepEqual(plan.visibilityTreeDisclosureState, {});
});

test("legacy visibility state keeps configured defaults for missing fields", (t) => {
  const originalLocation = Object.getOwnPropertyDescriptor(window, "location");
  const originalStorage = Object.getOwnPropertyDescriptor(
    window,
    "localStorage",
  );
  const values = new Map();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { pathname: "/floor-plan.html" },
  });
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem(key) {
        return values.get(key) ?? null;
      },
      setItem(key, value) {
        values.set(key, value);
      },
    },
  });
  t.after(() => {
    if (originalLocation)
      Object.defineProperty(window, "location", originalLocation);
    else delete window.location;
    if (originalStorage)
      Object.defineProperty(window, "localStorage", originalStorage);
    else delete window.localStorage;
  });

  const plan = {
    currentConfig: { id: "cottage", floors: [{ id: "ground" }] },
    allRoofs: [{ id: "roof-a" }, { id: "roof-b" }],
    allStairs: [{ id: "stair-a" }],
    allItems: [{ floorId: "ground" }],
    allPaths: [{ id: "left-lot-fence" }, { id: "walk" }],
    hiddenRoofs: new Set(["roof-a"]),
    hiddenStairs: new Set(["stair-a"]),
    hiddenItemFloorIds: new Set(["ground"]),
    hiddenPaths: new Set(["left-lot-fence"]),
    showRoofs: true,
  };
  values.set(
    "floor-plan-visibility-v1",
    JSON.stringify({
      "/floor-plan.html:cottage": { floors: ["ground"] },
    }),
  );

  assert.equal(FloorPlanSession.readVisibility(plan), true);
  assert.deepEqual([...plan.hiddenRoofs], ["roof-a"]);
  assert.deepEqual([...plan.hiddenStairs], ["stair-a"]);
  assert.deepEqual([...plan.hiddenItemFloorIds], ["ground"]);
  assert.deepEqual([...plan.hiddenPaths], ["left-lot-fence"]);
  assert.equal(plan.showRoofs, true);
});

test("loading reapplies saved visibility after the renderer resets defaults", (t) => {
  const originalLocation = Object.getOwnPropertyDescriptor(window, "location");
  const originalStorage = Object.getOwnPropertyDescriptor(
    window,
    "localStorage",
  );
  const originalDocument = globalThis.document;
  const values = new Map();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { pathname: "/floor-plan.html" },
  });
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem(key) {
        return values.get(key) ?? null;
      },
      setItem(key, value) {
        values.set(key, value);
      },
    },
  });
  globalThis.document = { querySelector: () => null };
  t.after(() => {
    if (originalLocation)
      Object.defineProperty(window, "location", originalLocation);
    else delete window.location;
    if (originalStorage)
      Object.defineProperty(window, "localStorage", originalStorage);
    else delete window.localStorage;
    globalThis.document = originalDocument;
  });

  const config = {
    id: "cottage",
    floors: [{ id: "ground" }, { id: "upper" }],
  };
  const plan = {
    currentConfig: config,
    selectedFloorIds: new Set(["upper"]),
    showAllFloors: false,
    hiddenRoofs: new Set(["roof"]),
    hiddenStairs: new Set(["stairs"]),
    hiddenItemFloorIds: new Set(["ground"]),
    hiddenPaths: new Set(["fence"]),
    showRoofs: false,
    allRoofs: [{ id: "roof" }],
    allStairs: [{ id: "stairs" }],
    allItems: [{ floorId: "ground" }, { floorId: "upper" }],
    allPaths: [{ id: "walk" }, { id: "fence" }],
    prepareProject(value) {
      this.currentConfig = value;
    },
    resetVisibility() {
      this.selectedFloorIds = new Set(["ground", "upper"]);
      this.hiddenRoofs.clear();
      this.hiddenStairs.clear();
      this.hiddenItemFloorIds.clear();
      this.hiddenPaths.clear();
      this.showRoofs = true;
    },
    configureViewport() {},
    model: { viewport: {} },
    renderView({ preservePresentation }) {
      if (!preservePresentation) FloorPlanSession.initializeVisibility(this);
      return this;
    },
  };
  FloorPlanSession.saveVisibility(plan);

  FloorPlanSession.load(plan, config);

  assert.deepEqual([...plan.selectedFloorIds], ["upper"]);
  assert.deepEqual([...plan.hiddenRoofs], ["roof"]);
  assert.deepEqual([...plan.hiddenStairs], ["stairs"]);
  assert.deepEqual([...plan.hiddenItemFloorIds], ["ground"]);
  assert.deepEqual([...plan.hiddenPaths], ["fence"]);
  assert.equal(plan.showRoofs, false);
});

test("session measurements preserve return values and record thrown callbacks", (t) => {
  const originalPerformance = globalThis.performance;
  const measured = [];
  globalThis.performance = {
    now: (() => {
      let time = 0;
      return () => ++time;
    })(),
    measure(name, options) {
      measured.push({ name, options });
    },
  };
  t.after(() => {
    globalThis.performance = originalPerformance;
  });
  FloorPlanSession.measurements = [];

  const value = FloorPlanSession.measure("test value", () => 42);
  assert.equal(value, 42);
  assert.equal(FloorPlanSession.measurements.at(-1).name, "test value");
  assert.equal(measured.at(-1).name, "floor-plan:test value");

  assert.throws(
    () =>
      FloorPlanSession.measure("test failure", () => {
        throw new Error("expected failure");
      }),
    /expected failure/,
  );
  assert.equal(FloorPlanSession.measurements.at(-1).name, "test failure");
  assert.equal(measured.length, 2);
});

test("stair refresh rebuilds floor-dependent views and keeps site diagnostics", () => {
  const ground = { id: "ground" };
  const config = { floors: [ground] };
  const siteError = { category: "roof", message: "Cobertura inválida" };
  const oldError = { category: "overlap", message: "Diagnóstico anterior" };
  const old3DError = { category: "presentation", source: "facade-3d" };
  const floorError = { category: "wall", message: "Parede inválida" };
  const calls = [];
  const plan = {
    currentConfig: config,
    currentFloorId: ground.id,
    preparedProject: { references: new Map(), rooms: new Map() },
    references: new Map([["old", {}]]),
    rooms: new Map(),
    errors: [siteError, oldError, old3DError],
    floorPresentationErrors: new Set([oldError]),
    renderVisibilityOptions: () => calls.push("controls"),
    clearFloorView: () => calls.push("clear"),
    renderPlanFloors(currentConfig, floor) {
      assert.equal(currentConfig, config);
      assert.equal(floor, ground);
      assert.equal(this.references.size, 0);
      this.errors.push(floorError);
      calls.push("plan");
    },
    updateLayerVisibility: () => calls.push("layers"),
    renderMultiFloorUnderlay: () => calls.push("underlay"),
    renderFacades: () => calls.push("elevations"),
    updateRoofVisibility: () => calls.push("roof controls"),
    updateVisibilitySummary: () => calls.push("visibility summary"),
    observeFacade3D: () => calls.push("perspective"),
    updateSummary: () => calls.push("summary"),
  };

  assert.equal(FloorPlanSession.renderStairVisibility(plan), plan);
  assert.deepEqual(calls, [
    "controls", "clear", "plan", "layers", "underlay",
    "roof controls", "perspective", "visibility summary",
  ]);
  assert.deepEqual(plan.errors, [siteError, floorError]);
  assert.deepEqual([...plan.floorPresentationErrors], [floorError]);
});

test("incremental stair visibility reads affected walls from the prepared Map", () => {
  const ground = { id: "ground", z0: 0 };
  const upper = { id: "upper", z0: 3 };
  const changed = { id: "flight", floorId: "upper" };
  const classes = new Set();
  const calls = [];
  const plan = {
    currentConfig: { floors: [ground, upper] },
    currentFloorId: "ground",
    currentFloorHeight: 0,
    currentFloorX: 0,
    currentFloorY: 0,
    selectedFloorIds: new Set(["ground"]),
    showAllFloors: false,
    hiddenStairs: new Set(["flight"]),
    allStairs: [changed],
    stairElements: [
      {
        dataset: { id: "flight", kind: "stair" },
        classList: {
          toggle(name, enabled) {
            if (enabled) classes.add(name);
            else classes.delete(name);
          },
        },
      },
    ],
    walls: new Map([
      ["wall-flight", {
        id: "wall-flight",
        sourceRoomIds: ["hall", "flight"],
        undersideLimits: [],
      }],
    ]),
    errors: [],
    getRoomGeometry: () => ({ normalizedParts: [{ id: "flight-part" }] }),
    root: {
      querySelectorAll: () => [],
    },
    resolve: (value) => value,
    renderWallsForFloor(floor, options) {
      calls.push(["walls", floor.id, options.stairsOnly, options.wallIds.has("wall-flight")]);
    },
    updateOverlaps: () => calls.push(["overlaps"]),
    updateLayerVisibility: () => calls.push(["layers"]),
    renderVisibilityOptions: () => calls.push(["controls"]),
    updateRoofVisibility: () => calls.push(["roofs"]),
    observeFacade3D: () => calls.push(["3d"]),
    updateVisibilitySummary: () => calls.push(["summary"]),
    clearFloorView: () => calls.push(["clear"]),
  };

  assert.equal(FloorPlanSession.renderStairVisibility(plan, ["flight"]), plan);
  assert.ok(classes.has("plan-hidden"));
  assert.deepEqual(calls, [
    ["walls", "ground", false, true],
    ["walls", "upper", true, true],
    ["overlaps"],
    ["layers"],
    ["controls"],
    ["roofs"],
    ["3d"],
    ["summary"],
  ]);
  assert.ok(!calls.some(([name]) => name === "clear"));
});

test("session measurements stay within their rolling history limit", (t) => {
  const originalInfo = console.info;
  console.info = () => {};
  t.after(() => {
    console.info = originalInfo;
  });
  FloorPlanSession.measurements = [];
  for (let index = 0; index < 105; index += 1)
    FloorPlanSession.record(`measurement ${index}`, index);
  assert.equal(FloorPlanSession.measurements.length, 100);
  assert.equal(FloorPlanSession.measurements[0].name, "measurement 5");
  assert.equal(FloorPlanSession.measurements.at(-1).duration, 104);
});

test("latest performance measurements use the last sample for each section", (t) => {
  const previous = FloorPlanSession.measurements;
  t.after(() => {
    FloorPlanSession.measurements = previous;
  });
  FloorPlanSession.measurements = [];
  FloorPlanSession.record("alternância de caminhos", 12);
  FloorPlanSession.record("perspectiva 3D", 30);
  FloorPlanSession.record("alternância de caminhos", 2);
  assert.deepEqual(FloorPlanPerformance.latest(), [
    { section: "alternância de caminhos", milliseconds: 2 },
    { section: "perspectiva 3D", milliseconds: 30 },
  ]);
});
