require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("building envelope includes all rooms, stairs, slabs and roof extents", () => {
  const originalRoofs = global.FloorPlanRoofGeometry;
  global.FloorPlanRoofGeometry = {
    gableGeometry: () => ({
      x0: -1,
      y0: -0.5,
      x1: 6,
      y1: 8,
      minZ: 2,
      peakZ: 7,
    }),
  };
  try {
    const parts = {
      room: [{ x: 0, y: 0, w: 4, l: 5, z0: 0, z1: 0 }],
      stair: [{ x: 5, y: 2, w: 2, l: 2, z0: -1, z1: 1 }],
    };
    const plan = {
      model: { floors: [{ id: "ground", z0: 0, ceiling_height: 3 }] },
      allRooms: [{ id: "room", floorId: "ground" }],
      allStairs: [{ id: "stair", floorId: "ground" }],
      stairDefinitions: new Map([["stair", {}]]),
      allSlabs: [
        { z0: 0, thickness: 0.2, parts: [{ x: 0, y: 0, w: 4, l: 5 }] },
      ],
      allRoofs: [{ type: "gable" }],
      getRoomGeometry: (id) => ({ normalizedParts: parts[id] }),
    };
    const envelope = FloorPlanMetrics.buildingEnvelope(plan);
    assert.deepEqual(
      [envelope.width, envelope.length, envelope.height],
      [8, 8.5, 7],
    );
    assert.equal(envelope.z0, 0);
  } finally {
    global.FloorPlanRoofGeometry = originalRoofs;
  }
});
