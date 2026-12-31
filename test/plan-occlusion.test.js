require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("stair steps, closet hanger and attic wall occlude by local elevation", () => {
  const surface = (owner, x, y, w, l, z) => ({
    owner,
    plane: [0, 0, z],
    polygon: FloorPlanGeometryOperations.rectangle({ x, y, w, l }),
  });
  const stairs = [
    surface("stairs", 0, 0, 1, 1, 1),
    surface("stairs", 0, 1, 1, 1, 2),
  ];
  const hanger = surface("hanger", 0, 0, 1, 2, 1.5);
  const wall = surface("attic-wall", 0, 0, 0.2, 2, 4);
  const scene = [...stairs, hanger, wall];
  for (const order of [scene, [...scene].reverse()]) {
    for (const [pieces, expectedStart, expectedEnd, expectedArea] of [
      [stairs, 1, 2, 0.8],
      [[hanger], 0, 1, 0.8],
      [[wall], 0, 2, 0.4],
    ]) {
      const visible = FloorPlanPlanCompositor.exposedSurfaces(pieces, order);
      const ys = visible.flat().map(([, y]) => y);
      assert.equal(Math.min(...ys), expectedStart);
      assert.equal(Math.max(...ys), expectedEnd);
      const area = visible.reduce(
        (total, polygon) => total + FloorPlanGeometryOperations.area(polygon),
        0,
      );
      assert.ok(Math.abs(area - expectedArea) < 1e-8);
    }
  }
});

test("sloped roof polygons enter the shared physical occlusion scene", () => {
  const roof = { id: "porch-roof" };
  const roofSurface = FloorPlanPlanCompositor.surfaceFromVertices(
    [[0, 0, 2], [2, 0, 4], [2, 1, 4], [0, 1, 2]],
    roof,
  );
  assert.deepEqual(roofSurface.plane, [1, 0, 2]);
  const scene = FloorPlanPlanCompositor.occludingSurfaces(
    [],
    [],
    [roofSurface],
  );
  assert.equal(scene[0].owner, roof);
  const lowerElement = {
    owner: "lower-room",
    plane: [0, 0, 3],
    polygon: FloorPlanGeometryOperations.rectangle({ x: 0, y: 0, w: 2, l: 1 }),
  };
  const exposed = FloorPlanPlanCompositor.exposedSurfaces([lowerElement], scene);
  const exposedArea = exposed.reduce(
    (total, polygon) => total + FloorPlanGeometryOperations.area(polygon),
    0,
  );
  assert.ok(exposedArea > 0 && exposedArea < 2);
});

test("Cottage preserves the exposed hanger sections and the attic wall's left edge", () => {
  const fs = require("node:fs");
  const read = (path) => FloorPlanParser.parse(fs.readFileSync(path, "utf8"));
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
    itemTypes: read("lib/items.json"),
  });
  plan.prepareProject(read("test/fixtures/cottage-plan-occlusion.json5"));

  const derivedItems = plan.allItems.filter((item) => item.isSubordinateItem);
  assert.ok(derivedItems.length > 0);
  assert.ok(derivedItems.every((item) => item.sourceRoomId));
  assert.ok(derivedItems.every((item) => item.sourceFloorId));
  assert.ok(derivedItems.every((item) => item.visibilityParentId));
  assert.ok(derivedItems.every((item) => item.id !== item.visibilityParentId));
  assert.ok(derivedItems.every((item) =>
    FloorPlanVisibilityState.itemVisibilityId(item) ===
      `item:${item.visibilityParentId}`,
  ));

  const floor = plan.currentConfig.floors.find(({ id }) => id === "ground-center");
  const hangers = floor.items
    .filter(({ type }) => type === "closet-hangers")
    .map((item) => plan.normalizeGeometryAtFloor(plan.resolveItemType(item), floor));
  assert.equal(hangers.length, 3);
  const flight = plan.getRoomGeometry("main-stairs").normalizedParts[0];
  const steps = FloorPlanGeometry.stairBoxes(flight);
  const wall = plan.walls.get("attic-room-left");
  assert.ok(wall);
  const [x, y] = wall.pos;
  const [w, l] = wall.size;
  const wallBox = { x, y, w, l, z1: wall.z1 };
  assert.equal(steps.filter((step) => FloorPlanStairProjection.intersection(step, wallBox)).length, 17);

  const volumeOverlap = (first, second) =>
    Math.max(0, Math.min(first.x + first.w, second.x + second.w) - Math.max(first.x, second.x)) *
    Math.max(0, Math.min(first.y + first.l, second.y + second.l) - Math.max(first.y, second.y)) *
    Math.max(0, Math.min(first.z1, second.z1) - Math.max(first.z0, second.z0));
  const railings = plan.allItems.filter((item) => item.type === "stair-railing");
  assert.equal(railings.length, 3);
  for (const railing of railings) {
    for (const wall of plan.walls.values())
      assert.equal(volumeOverlap(railing, wall), 0, `${railing.id} intersects ${wall.id}`);
    for (const part of plan.getRoomGeometry("main-stairs").normalizedParts)
      assert.equal(volumeOverlap(railing, part), 0, `${railing.id} intersects ${part.id}`);
  }

  const surface = (box) => ({
    owner: box,
    plane: [0, 0, box.z1],
    polygon: FloorPlanGeometryOperations.rectangle(box),
  });
  const hangerSurfaces = hangers.map(surface);
  const wallSurface = surface(wallBox);
  const scene = [...steps.map(surface), ...hangerSurfaces, wallSurface];
  const exposed = (object) =>
    FloorPlanPlanCompositor.exposedSurfaces([object], scene);
  const area = (polygons) => polygons.reduce(
    (sum, polygon) => sum + FloorPlanGeometryOperations.area(polygon),
    0,
  );
  const close = (actual, expected) => assert.ok(
    Math.abs(actual - expected) < 1e-8,
    `Expected ${expected}, got ${actual}`,
  );

  for (const [index, expected] of [0.048, 0.768, 1.3055].entries()) {
    const visible = exposed(hangerSurfaces[index]);
    close(area(visible), expected);
    for (const step of steps.filter((step) => step.z1 > hangers[index].z1 + 1e-8)) {
      for (const polygon of visible) {
        const overlap = FloorPlanGeometryOperations.intersection(
          polygon,
          FloorPlanGeometryOperations.rectangle(step),
        );
        close(area([overlap]), 0);
      }
    }
  }

  const visibleWall = exposed(wallSurface);
  close(area(visibleWall), w * l);
  const leftEdge = visibleWall.flat().filter(([px]) => Math.abs(px - x) < 1e-8);
  close(Math.min(...leftEdge.map(([, py]) => py)), y);
  close(Math.max(...leftEdge.map(([, py]) => py)), y + l);
});
