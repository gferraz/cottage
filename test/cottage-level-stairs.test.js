const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
require("./helpers/load-modules");

const source = () =>
  FloorPlanParser.parse(
    fs.readFileSync("test/fixtures/cottage-left-living.json5", "utf8"),
  );
const prepare = (config) => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
  });
  plan.prepareProject(config);
  return plan;
};
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test("foyer and hallway connect through exactly two 17 cm risers without overlapping the main staircase", () => {
  const plan = prepare(source());
  const foyer = plan.getRoomGeometry("foyer");
  const hallway = plan.getRoomGeometry("hallway");
  const stair = plan.getRoomGeometry("foyer-dining-stairs").normalizedParts[0];
  const steps = FloorPlanGeometry.stairSteps(stair);
  close(foyer.z0(), 0.45);
  close(hallway.z0(), 0.11);
  close(foyer.z0() - hallway.z0(), 0.34);
  assert.equal(steps.risers, 2);
  assert.equal(steps.treads, 1);
  close(steps.rise, 0.17);
  close(steps.run, 0.28);
  const levels = [
    hallway.z0(),
    ...FloorPlanGeometry.stairBoxes(stair).map((step) => step.z1),
    foyer.z0(),
  ];
  assert.equal(levels.length, 3);
  close(levels[1], 0.28);
  levels.slice(1).forEach((height, index) => {
    close(height - levels[index], 0.17);
  });
  assert.ok(stair.x >= foyer.x0() - 1e-9);
  assert.ok(stair.x + stair.w <= foyer.x1() + 1e-9);
  const lowerFlight = plan
    .getRoomGeometry("main-stairs")
    .normalizedParts.find((part) => part.id === "lower-flight");
  close(
    stair.w,
    plan.model.coordinateFrame === "cartesian"
      ? lowerFlight.x - hallway.x0()
      : hallway.x1() - lowerFlight.x - lowerFlight.w,
  );
  assert.ok(stair.w > 1);
  close(stair.y, foyer.y1());
  close(stair.z0, hallway.z0());
  close(stair.z1, foyer.z0());
  for (const part of plan.getRoomGeometry("main-stairs").normalizedParts) {
    assert.equal(FloorPlanStairProjection.intersection(stair, part), null);
  }
  const floors = FloorPlanStairProjection.floorRegions(
    plan.allRooms
      .filter(
        (room) =>
          !plan.invalidRoomIds.has(room.id) &&
          plan.model.floors.some(
            (floor) => floor.id === room.floorId && floor.visible !== false,
          ),
      )
      .map((room) => ({
        id: room.id,
        floorId: room.floorId,
        parts: plan.getRoomGeometry(room.id).normalizedParts,
      })),
    plan.allSlabs,
  );
  const visible = FloorPlanStairProjection.visiblePolygons(
    stair,
    floors,
    plan.getRoomGeometry("main-stairs").normalizedParts,
  );
  assert.equal(visible.length, 0);
  const node = plan.stairConnectivity.nodes.find(
    (node) => node.ownerId === "foyer-dining-stairs",
  );
  assert.deepEqual(node.ends.find((end) => end.role === "lower").floorIds, [
    "ground-center",
  ]);
  assert.deepEqual(node.ends.find((end) => end.role === "upper").floorIds, [
    "ground-front",
  ]);
  const errors = [
    ...plan.errors,
    ...[...plan.preparedProject.floorErrors.values()].flat(),
  ];
  assert.ok(!errors.some((error) => error.id === "foyer-dining-stairs"));
});

test("the two-riser difference follows changes to the foyer elevation", () => {
  const config = source();
  config.floors.find((floor) => floor.id === "ground-front").z0 = 0.62;
  const plan = prepare(config);
  const stair = plan.getRoomGeometry("foyer-dining-stairs").normalizedParts[0];
  close(
    plan.getRoomGeometry("foyer").z0() - plan.getRoomGeometry("hallway").z0(),
    0.34,
  );
  close(FloorPlanGeometry.stairSteps(stair).rise, 0.17);
  assert.equal(FloorPlanGeometry.stairSteps(stair).risers, 2);
});

test("main stair first flight has 17 cm risers and 30 cm treads and moves its landing with it", () => {
  const plan = prepare(source());
  const stair = plan.getRoomGeometry("main-stairs");
  const lower = stair.normalizedParts.find(
    (part) => part.id === "lower-flight",
  );
  const landing = stair.normalizedParts.find(
    (part) => part.id === "first-landing",
  );
  const upper = stair.normalizedParts.find(
    (part) => part.id === "upper-flight",
  );
  const steps = FloorPlanGeometry.stairSteps(lower);
  assert.equal(steps.risers, 13);
  assert.equal(steps.treads, 12);
  close(steps.rise, 0.17);
  close(steps.run, 0.3);
  close(lower.l, 3.6);
  close(lower.z1, 2.66);
  close(landing.y, lower.y + lower.l);
  close(landing.z0, lower.z1);
  close(landing.z1, lower.z1);
  close(upper.z0, landing.z1);
  close(upper.z1, plan.model.floors.find((floor) => floor.id === "upper").z0);
  const upperSteps = FloorPlanGeometry.stairSteps(upper);
  assert.equal(upperSteps.risers, 5);
  assert.equal(upperSteps.treads, 4);
  close(upperSteps.rise, 0.17);
  close(upperSteps.run, 0.3);
  close(upper.w, 1.2);
  close(upper.z1, 3.51);
  close(upper.z1 - lower.z0, 18 * 0.17);
  if (plan.model.coordinateFrame === "cartesian")
    close(upper.x, landing.x + landing.w);
  else close(upper.x + upper.w, landing.x);
  assert.ok(
    !plan.warnings.some(
      (warning) =>
        warning.code === "stair-path-risers" && warning.path === "main-stairs",
    ),
  );
  close(steps.rise * 2 + steps.run, 0.64);
  const connectivity = plan.stairConnectivity;
  const nodes = connectivity.nodes.filter(
    (node) => node.ownerId === "main-stairs",
  );
  assert.equal(
    connectivity.edges.filter(
      (edge) =>
        nodes.some((node) => node.key === edge.a) &&
        nodes.some((node) => node.key === edge.b),
    ).length,
    2,
  );
});
