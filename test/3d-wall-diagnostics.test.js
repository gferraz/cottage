require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("3D walls reuse rendered openings and report a failed wall while continuing", () => {
  let openingReads = 0;
  const reports = [],
    rendered = [];
  const walls = vm.runInNewContext(
    `${fs.readFileSync("src/views/3d/walls.js", "utf8")}\nFloorPlan3DWalls;`,
    {
      window: {},
      FloorPlanWalls: { roofLimits: () => [] },
      FloorPlanWallGeometry: { coincidentOpeningCuts: () => [] },
      FloorPlanOpenings: {
        rendered: () => {
          openingReads++;
          return [];
        },
      },
    },
  );
  walls.renderRoomWall = ({ wall }) => {
    if (wall.id === "bad") throw new Error("invalid wall");
    rendered.push(wall.id);
  };
  walls.render({
    plan: { wallRenderParts: [{ id: "bad" }, { id: "good" }] },
    openingsByWall: new Map(),
    wallMaterial: {},
    reportInvalid: (...args) => reports.push(args),
  });
  assert.equal(openingReads, 1);
  assert.deepEqual(rendered, ["good"]);
  assert.equal(reports[0][0], "parede");
  assert.equal(reports[0][1], "bad");
  assert.equal(reports[0][2].message, "invalid wall");
});
