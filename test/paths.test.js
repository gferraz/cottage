const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

const edges = {
  a: [
    [0, 0],
    [10, 0],
  ],
  b: [
    [0, 3],
    [5, 4],
    [10, 3],
  ],
};
function prepare(definition) {
  const plan = {
    errors: [],
    resolve: (value) => (value === "ground.z0" ? 0.15 : Number(value)),
  };
  const [path] = FloorPlanPaths.prepare(plan, [
    { id: "access", edges, ...definition },
  ]);
  return { path, errors: plan.errors };
}

test("unequal edges give a continuous flat surface and thickness below z0", () => {
  const { path, errors } = prepare({ z0: "ground.z0", thickness: 0.08 });
  assert.deepEqual(errors, []);
  assert.equal(
    path.triangles.reduce(
      (area, triangle) => area + FloorPlanGeometryOperations.area(triangle),
      0,
    ),
    35,
  );
  const solid = FloorPlanPaths.solid(path, path.triangles);
  assert.equal(solid.length, 2 * path.triangles.length + 5);
  assert.ok(Math.abs(Math.min(...solid.flat().map((p) => p[2])) - 0.07) < 1e-8);
});

test("a terrain-wall fence retains its edge, width and height as a terrain path", () => {
  const definition = {
    id: "lot-fence",
    type: "fence",
    edge: [[1, 2], [5, 7]],
    thickness: 0.08,
    height: 1.1,
  };
  const plan = { errors: [], resolve: Number };
  const [path] = FloorPlanPaths.prepare(plan, [definition]);

  assert.deepEqual(plan.errors, []);
  assert.deepEqual(path.centerline, definition.edge);
  assert.equal(path.thickness, 0.08);
  assert.equal(path.height, 1.1);
});

test("edge fences require a positive thickness", () => {
  for (const thickness of [undefined, 0]) {
    const definition = {
      id: "lot-fence",
      type: "fence",
      edge: [[1, 2], [5, 7]],
      ...(thickness === undefined ? {} : { thickness }),
    };
    const plan = { errors: [], resolve: Number };
    FloorPlanPaths.prepare(plan, [definition]);
    assert.match(plan.errors[0].message, /thickness maior que zero/);
  }
});

test("non-fence paths reject the fence-only edge field", () => {
  const plan = {
    errors: [],
    resolve: Number,
  };
  FloorPlanPaths.prepare(plan, [
    {
      id: "access",
      type: "sidewalk",
      edge: [[0, 0], [5, 0]],
      thickness: 0.1,
      edges,
    },
  ]);
  assert.match(plan.errors[0].message, /só pode ser usado por cercas/);
});

test("legacy paths reject edge when type is omitted", () => {
  const plan = { errors: [], resolve: Number };
  FloorPlanPaths.prepare(plan, [
    {
      id: "untyped-edge",
      edge: [[0, 0], [5, 0]],
      thickness: 0.1,
    },
  ]);
  assert.match(plan.errors[0].message, /só pode ser usado por cercas/);
});

test("rejects a crossed contour and ambiguous elevations", () => {
  assert.match(
    prepare({ edges: { ...edges, b: [...edges.b].reverse() } }).errors[0]
      .message,
    /cruzadas/,
  );
  assert.match(
    prepare({
      z0: 0,
      edges: {
        ...edges,
        a: [
          [0, 0, 0],
          [10, 0, 1],
        ],
      },
    }).errors[0].message,
    /use z0/,
  );
});

test("terrain triangles retain a ridge crossing the middle of the path", () => {
  const { path } = prepare({});
  const faces = FloorPlanPaths.terrainFaces(path, {
    vertices: [0, 0, 0, 5, 0, 1, 10, 0, 0, 0, 5, 0, 5, 5, 1, 10, 5, 0],
    indices: [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4],
  });
  assert.ok(
    Math.abs(
      faces.reduce(
        (area, face) => area + FloorPlanGeometryOperations.area(face),
        0,
      ) - 35,
    ) < 1e-8,
  );
  assert.ok(
    faces
      .flat()
      .every(([x, , z]) => Math.abs(z - (1 - Math.abs(x - 5) / 5)) < 1e-8),
  );
});

test("the cottage paths reach the garage and the porch stairs in the Cartesian project", () => {
  const fs = require("node:fs");

  window.FloorPlanWindowLibrary = FloorPlanParser.parse(
    fs.readFileSync("lib/windows.json5", "utf8"),
  );
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(
    FloorPlanParser.parse(
      fs.readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
    ),
  );
  const driveway = plan.allPaths.find((path) => path.id === "garage-driveway");
  assert.ok(driveway, JSON.stringify(plan.errors));
  const garage = plan.getRoomGeometry("garage");
  const arrival = driveway.points.filter((p) => p[1] === garage.y0());
  assert.equal(arrival.length, 2);
  assert.ok(arrival.every(([x]) => x > garage.x0() && x < garage.x1()));

  const sidewalk = plan.allPaths.find((path) => path.id === "porch-sidewalk");
  assert.ok(sidewalk, JSON.stringify(plan.errors));
  const stairs = plan.references.get("front-stairs");
  const atStairs = sidewalk.points.filter(([, y]) => y === stairs.y0());
  assert.equal(atStairs.length, 2);
  assert.ok(Math.abs(atStairs[0][0] + atStairs[1][0] - 2 * stairs.xc()) < 1e-8);
  const placement = plan.model.config.building.position;
  const bounds = plan.buildingReferenceBounds();
  const atStreet = sidewalk.points.filter(
    ([, y]) => y - bounds.y0 + placement.y === 0,
  );
  assert.equal(atStreet.length, 2);
  assert.ok(
    atStreet.every(([x]) => {
      const cartesian = plan.model.coordinateFrame === "cartesian";
      const localX = cartesian
        ? x - bounds.x0 + placement.x
        : bounds.x1 - x + placement.x;
      return cartesian
        ? localX >= -18.387 && localX <= 0
        : localX >= 0 && localX <= 18.387;
    }),
  );

  const connector = plan.allPaths.find(
    (path) => path.id === "front-connector-sidewalk",
  );
  assert.ok(connector, JSON.stringify(plan.errors));
  for (const path of [driveway, sidewalk]) {
    const touches = connector.points.filter((point) =>
      path.points.some((start, index) =>
        FloorPlanPaths.onSegment(
          start,
          path.points[(index + 1) % path.points.length],
          point,
        ),
      ),
    );
    assert.equal(touches.length, 2);
  }
});

test("terrain paths are included in the prepared project", () => {
  const fs = require("node:fs");
  window.FloorPlanWindowLibrary = FloorPlanParser.parse(
    fs.readFileSync("lib/windows.json5", "utf8"),
  );
  const config = FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
  );
  config.terrain.paths = config.paths;
  delete config.paths;
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(config);
  assert.ok(plan.allPaths.some((path) => path.id === "garage-driveway"));
  assert.ok(plan.allPaths.some((path) => path.id === "porch-sidewalk"));
});

test("terrain path visibility updates reuse pre-rendered polygons", () => {
  const originalCreate = FloorPlanSvg.create;
  const originalStyleRead = FloorPlanViewStyle.read;
  const created = [];
  const makeElement = (name) => {
    const classes = new Set();
    const element = {
      name,
      dataset: {},
      children: [],
      classList: {
        add(value) {
          classes.add(value);
        },
        toggle(value, force) {
          if (force) classes.add(value);
          else classes.delete(value);
        },
        contains(value) {
          return classes.has(value);
        },
      },
      setAttribute() {},
      append(child) {
        this.children.push(child);
      },
      replaceWith(replacement) {
        layer = replacement;
      },
    };
    created.push(element);
    return element;
  };
  let layer;
  const terrainLayer = {
    querySelector(selector) {
      return selector === ".terrain-paths" ? layer : null;
    },
    querySelectorAll(selector) {
      return selector === ".terrain-paths [data-path]"
        ? layer?.children.filter((element) => element.dataset.path !== undefined) ?? []
        : [];
    },
    append(element) {
      layer = element;
    },
  };
  FloorPlanSvg.create = makeElement;
  FloorPlanViewStyle.read = () => ({ number: () => 0 });
  try {
    const plan = {
      terrainLayer,
      allPaths: [
        { id: "walk", points: [[0, 0], [1, 0]], label: "Walk" },
        { id: "drive", points: [[0, 1], [1, 1]], label: "Drive" },
        {
          id: "fence",
          type: "fence",
          points: [[0, 2], [1, 2]],
          label: "Fence",
        },
      ],
      hiddenPaths: new Set(["walk"]),
      hiddenTerrainWallIds: new Set(),
      themeColor: (color) => color,
    };
    FloorPlanPathView.render(plan);
    const originalLayer = layer;
    const polygons = layer.children.filter((element) => element.dataset.path);
    assert.equal(polygons.length, 3);
    assert.equal(polygons[0].classList.contains("path-hidden"), true);
    assert.equal(polygons[1].classList.contains("path-hidden"), false);
    assert.equal(polygons[2].classList.contains("path-hidden"), false);

    plan.hiddenPaths = new Set(["drive"]);
    plan.hiddenTerrainWallIds = new Set(["fence"]);
    const createdBeforeUpdate = created.length;
    FloorPlanPathView.updateVisibility(plan);

    assert.equal(layer, originalLayer);
    assert.equal(created.length, createdBeforeUpdate);
    assert.equal(polygons[0].classList.contains("path-hidden"), false);
    assert.equal(polygons[1].classList.contains("path-hidden"), true);
    assert.equal(polygons[2].classList.contains("path-hidden"), true);

    plan.hiddenTerrainWallIds.clear();
    FloorPlanPathView.updateVisibility(plan);
    assert.equal(polygons[2].classList.contains("path-hidden"), false);
  } finally {
    FloorPlanSvg.create = originalCreate;
    FloorPlanViewStyle.read = originalStyleRead;
  }
});

test("root paths remain supported for compatibility", () => {
  const fs = require("node:fs");
  window.FloorPlanWindowLibrary = FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/lib/windows.json5", "utf8"),
  );
  const config = FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/archive/cottage-left-living.json5", "utf8"),
  );
  delete config.terrain.paths;
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(config);
  assert.ok(plan.allPaths.some((path) => path.id === "garage-driveway"));
});
