require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const elements = vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../src/views/3d/elements.js"), "utf8") +
    "\nFloorPlan3DElements;",
  { FloorPlanColors, FloorPlanVisibilityState },
);

const render = (items) => {
  const groups = [],
    errors = [];
  class Group {
    constructor() {
      this.scale = {
        set: (...values) => {
          this.scaling = values;
        },
      };
      this.children = [];
      this.userData = {};
      this.rotation = {};
      this.position = {
        set: (...values) => {
          this.center = values;
        },
      };
    }
    add(mesh) {
      this.children.push(mesh);
    }
  }
  class Mesh extends Group {
    constructor(geometry, material) {
      super();
      this.geometry = geometry;
      this.material = material;
    }
  }
  class BoxGeometry {
    constructor(...size) {
      this.size = size;
    }
  }
  class CylinderGeometry {
    constructor(...size) {
      this.size = size;
      this.type = "CylinderGeometry";
    }
  }
  const material = () => ({
    opacity: 1,
    color: {
      set(value) {
        this.value = value;
      },
    },
    clone: material,
  });
  elements.renderItems({
    plan: { allItems: items, theme: { colors: {} } },
    THREE: { Group, Mesh, BoxGeometry, CylinderGeometry },
    scene: { add: (group) => groups.push(group) },
    wallMaterial: material(),
    finite: (...values) => values.every(Number.isFinite),
    reportInvalid: (...args) => errors.push(args),
  });
  return { groups, errors };
};

test("beds use the correct floor elevation, center and rotation", () => {
  const { groups, errors } = render([
    {
      id: "bed",
      floorId: "attic",
      type: "twin-bed",
      x: 2,
      y: 4,
      w: 1,
      l: 2,
      z0: 3,
      h: 0.55,
      rotation: 90,
      color: "#aa8877",
    },
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(groups[0].center, [2.5, 5, 3]);
  assert.equal(groups[0].rotation.z, Math.PI / 2);
  assert.equal(groups[0].children.length, 4);
  assert.equal(groups[0].userData.domainId, "bed");
  assert.equal(groups[0].userData.itemVisibilityId, "item:bed");
  groups[0].children.forEach((mesh) => {
    assert.ok(mesh.castShadow && mesh.receiveShadow);
  });
});

test("cylindrical library items render inside their item group", () => {
  const { groups, errors } = render([
    {
      id: "tank",
      type: "water-tank-1000l",
      shape: "cylinder",
      x: 2,
      y: 4,
      w: 1.52,
      l: 1.52,
      z0: 3,
      h: 0.97,
    },
  ]);
  assert.deepEqual(errors, []);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].center, [2.76, 4.76, 3]);
  assert.equal(groups[0].children.length, 1);
  const [cylinder] = groups[0].children;
  assert.equal(cylinder.geometry.type, "CylinderGeometry");
  assert.deepEqual(cylinder.geometry.size, [0.76, 0.76, 0.97, 48]);
  assert.equal(cylinder.rotation.x, Math.PI / 2);
  assert.equal(cylinder.position.z, 0.485);
  assert.equal(cylinder.userData.domainId, "tank");
});

test("queen and twin headboards rise 1.30 meters from their floor independently of bed height", () => {
  for (const type of ["queen-bed", "twin-bed"]) {
    for (const h of [0.55, 0.7]) {
      const { groups, errors } = render([
        { type, x: 0, y: 0, w: 1.6, l: 2, z0: 3, h, rotation: 270 },
      ]);
      assert.deepEqual(errors, []);
      const headboard = groups[0].children[0];
      assert.equal(headboard.geometry.size[0], 1.6);
      assert.equal(headboard.geometry.size[1], 0.08);
      assert.ok(Math.abs(headboard.geometry.size[2] - 1.3) < 1e-9);
      assert.ok(Math.abs(headboard.center[2] - 0.65) < 1e-9);
      assert.equal(headboard.center[1], -0.96);
      assert.equal(groups[0].center[2], 3);
      assert.equal(groups[0].rotation.z, 1.5 * Math.PI);
    }
  }
});

test("2D car and table definitions receive useful 3D heights without duplicating railings", () => {
  const base = { x: 0, y: 0, w: 2, l: 4, z0: 0, h: 0 };
  const { groups } = render([
    { ...base, type: "car" },
    { ...base, type: "table" },
    { ...base, type: "railing", classes: "" },
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].children.length, 6);
  assert.equal(groups[1].children.length, 5);
  assert.ok(Math.abs(groups[1].children[0].geometry.size[2] - 0.075) < 1e-9);
});

test("posts render as a narrower stem over an integrated plinth", () => {
  const { groups, errors } = render([
    {
      id: "porch-post",
      type: "post",
      x: 1,
      y: 2,
      w: 0.15,
      l: 0.15,
      z0: 0.4,
      h: 2.7,
      plinth: { w: 0.22, l: 0.22, h: 0.12, color: "concrete" },
    },
  ]);
  assert.deepEqual(errors, []);
  assert.equal(groups[0].children.length, 2);
  const [stem, plinth] = groups[0].children;
  assert.deepEqual(stem.geometry.size, [0.15, 0.15, 2.58]);
  assert.ok(Math.abs(stem.position.z - 1.41) < 1e-9);
  assert.deepEqual(plinth.geometry.size, [0.22, 0.22, 0.12]);
  assert.ok(Math.abs(plinth.position.z - 0.06) < 1e-9);
  assert.equal(plinth.material.color.value, "concrete");
});

test("rugs without an explicit height stay one centimeter above their floor", () => {
  for (const definition of [{ type: "rug" }]) {
    for (const height of [0, 0.02]) {
      const { groups, errors } = render([
        { ...definition, x: 1, y: 2, w: 3, l: 2, z0: 3, h: height },
      ]);
      assert.deepEqual(errors, []);
      assert.deepEqual(groups[0].center, [2.5, 3, 3]);
      const mesh = groups[0].children[0];
      assert.deepEqual(mesh.geometry.size, [3, 2, height || 0.01]);
      assert.equal(mesh.center[2], (height || 0.01) / 2);
    }
  }
});

test("unknown items use a generic volume and invalid dimensions are reported", () => {
  const base = { x: 0, y: 0, w: 1, l: 1, z0: 0, h: 0.8 };
  const invalid = { ...base, id: "bad", floorId: "ground", w: -1 };
  const { groups, errors } = render([
    { ...base, id: "cabinet" },
    invalid,
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].children.length, 1);
  assert.deepEqual(errors, [["item", "bad", invalid]]);
});

test("round tables keep a circular top in 3D for type definitions", () => {
  for (const definition of [{ type: "round-table" }]) {
    const { groups, errors } = render([
      {
        ...definition,
        id: "round",
        x: 2,
        y: 3,
        w: 1.2,
        l: 1.2,
        z0: 3,
        h: 0.75,
      },
    ]);
    assert.deepEqual(errors, []);
    assert.deepEqual(groups[0].center, [2.6, 3.6, 3]);
    const top = groups[0].children[0];
    assert.equal(top.geometry.type, "CylinderGeometry");
    assert.equal(top.geometry.size[3], 48);
    assert.equal(top.rotation.x, Math.PI / 2);
    assert.deepEqual(top.scaling, [1.2, 1, 1.2]);
    assert.ok(Math.abs(top.center[2] - 0.7125) < 1e-9);
    assert.equal(groups[0].children.length, 5);
  }
});

test("bed classes alone do not select bed geometry", () => {
  const { groups } = render([
    { classes: "queen-bed", x: 0, y: 0, w: 1, l: 2, h: 0.55 },
  ]);
  assert.equal(groups[0].children.length, 1);
});

test("visual classes do not select item geometry", () => {
  for (const name of [
    "rug",
    "car",
    "table",
    "chair",
    "washing-machine",
    "three-seat-sofa",
    "armchair",
    "fireplace",
  ]) {
    const { groups } = render([
      { classes: name, x: 0, y: 0, w: 1, l: 2, h: 0.8 },
    ]);
    assert.equal(groups[0].children.length, 1, name);
  }
});

test("bathroom types render distinct fixtures with configured rotation and elevation", () => {
  for (const [type, count] of [
    ["toilet", 3],
    ["vanity", 4],
    ["shower", 4],
  ]) {
    const { groups, errors } = render([
      { type, x: 2, y: 3, w: 0.8, l: 0.9, z0: 3, h: 2, rotation: 90 },
    ]);
    assert.deepEqual(errors, []);
    assert.equal(groups[0].children.length, count);
    assert.deepEqual(groups[0].center, [2.4, 3.45, 3]);
    assert.equal(groups[0].rotation.z, Math.PI / 2);
  }
});

test("range renders the configured number of burners", () => {
  for (const burners of [4, 6]) {
    const { groups } = render([
      {
        type: "range",
        burners,
        classes: "",
        x: 0,
        y: 0,
        w: 0.65,
        l: 0.78,
        z0: 0,
        h: 0.97,
      },
    ]);
    assert.equal(
      groups[0].children.filter(
        (mesh) => mesh.geometry.type === "CylinderGeometry",
      ).length,
      burners,
    );
  }
});

test("sink and fridge keep their 3D details without visual classes", () => {
  for (const [type, count] of [
    ["sink", 3],
    ["fridge", 5],
  ]) {
    const { groups, errors } = render([
      { type, x: 0, y: 0, w: 0.95, l: 0.75, h: 1.8 },
    ]);
    assert.deepEqual(errors, []);
    assert.equal(groups[0].children.length, count);
  }
});

test("fridge has a deep body and two shallow doors visible from above within its envelope", () => {
  const w = 0.95,
    l = 0.75,
    h = 1.8;
  const { groups } = render([
    { type: "fridge", x: 2, y: 3, z0: 1, w, l, h, rotation: 90 },
  ]);
  const [body, left, right] = groups[0].children;
  assert.equal(body.geometry.size[1], l * 0.82);
  assert.equal(left.geometry.size[1], l * 0.17);
  assert.deepEqual(left.geometry.size, right.geometry.size);
  assert.ok(
    left.center[0] + left.geometry.size[0] / 2 <
      right.center[0] - right.geometry.size[0] / 2,
  );
  assert.ok(
    body.center[1] + body.geometry.size[1] / 2 <
      left.center[1] - left.geometry.size[1] / 2,
  );
  for (const mesh of groups[0].children) {
    for (const [axis, extent] of [
      [0, w],
      [1, l],
    ]) {
      assert.ok(
        Math.abs(mesh.center[axis]) + mesh.geometry.size[axis] / 2 <=
          extent / 2 + 1e-9,
      );
    }
  }
  assert.equal(groups[0].rotation.z, Math.PI / 2);
});
