require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;
const geometry = FloorPlanGeometryOperations;
const area = (parts) => parts.reduce((sum, part) => sum + part.w * part.l, 0);
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

function referenceClipSolid(faces, plane) {
  const distance = (point) =>
    plane.slice(0, 3).reduce((sum, n, i) => sum + n * point[i], plane[3]);
  const distances = faces.flat().map(distance);
  if (distances.every((value) => value <= 1e-9)) return faces;
  if (distances.every((value) => value >= -1e-9)) return [];
  const cuts = [];
  const result = faces
    .map((face) => {
      const polygon = [];
      face.forEach((point, i) => {
        const next = face[(i + 1) % face.length];
        const a = distance(point);
        const b = distance(next);
        if (a <= 1e-9) polygon.push(point);
        if ((a < -1e-9 && b > 1e-9) || (a > 1e-9 && b < -1e-9)) {
          const cut = point.map(
            (value, axis) => value + ((next[axis] - value) * a) / (a - b),
          );
          polygon.push(cut);
          cuts.push(cut);
        } else if (Math.abs(a) <= 1e-9) cuts.push(point);
      });
      return polygon;
    })
    .filter((face) => face.length >= 3);
  const unique = cuts.filter(
    (point, i) =>
      cuts.findIndex((other) =>
        point.every((value, axis) => Math.abs(value - other[axis]) < 1e-8),
      ) === i,
  );
  if (unique.length >= 3) {
    const center = unique[0].map(
      (_, axis) =>
        unique.reduce((sum, point) => sum + point[axis], 0) / unique.length,
    );
    const normal = plane.slice(0, 3);
    const magnitude = Math.hypot(...normal);
    const n = normal.map((value) => value / magnitude);
    const seed = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const cross = (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const u = cross(n, seed);
    const v = cross(n, u);
    const angle = (point) => {
      const delta = point.map((value, axis) => value - center[axis]);
      return Math.atan2(
        delta.reduce((sum, value, axis) => sum + value * v[axis], 0),
        delta.reduce((sum, value, axis) => sum + value * u[axis], 0),
      );
    };
    unique.sort((a, b) => angle(a) - angle(b));
    result.push(unique);
  }
  const volume = result.reduce((sum, face) => {
    const a = face[0];
    for (let i = 1; i < face.length - 1; i += 1) {
      const b = face[i],
        c = face[i + 1];
      sum +=
        a[0] * (b[1] * c[2] - b[2] * c[1]) +
        a[1] * (b[2] * c[0] - b[0] * c[2]) +
        a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
    return sum;
  }, 0);
  return Math.abs(volume) > 1e-10 ? result : [];
}

function referenceClipPolygon(points, plane) {
  if (!points.length) return [];
  const distances = points.map((point) =>
    plane
      .slice(0, 3)
      .reduce((sum, value, i) => sum + value * point[i], plane[3]),
  );
  if (distances.every((value) => value <= 1e-8)) return points;
  if (distances.every((value) => value >= -1e-8)) return [];
  const result = [];
  points.forEach((point, i) => {
    const next = points[(i + 1) % points.length];
    const a = distances[i],
      b = distances[(i + 1) % points.length];
    if (a <= 1e-8) result.push(point);
    if ((a < -1e-8 && b > 1e-8) || (a > 1e-8 && b < -1e-8)) {
      result.push(
        point.map(
          (value, axis) => value + ((next[axis] - value) * a) / (a - b),
        ),
      );
    }
  });
  return result.length >= 3 ? result : [];
}

test("rectangle partition preserves a concave union without duplicate cells or input mutation", () => {
  const rectangles = [
    { x: -2, y: 0, w: 3, l: 1 },
    { x: 0, y: 0, w: 1, l: 3 },
    { x: -2, y: 0, w: 3, l: 1 },
  ];
  const original = structuredClone(rectangles);
  const parts = geometry.partitionRectangles(rectangles);
  close(area(parts), 5);
  for (let i = 0; i < parts.length; i += 1) {
    assert.ok(parts[i].w > 0 && parts[i].l > 0);
    for (const other of parts.slice(i + 1)) {
      assert.ok(
        Math.min(parts[i].x + parts[i].w, other.x + other.w) <=
          Math.max(parts[i].x, other.x) ||
          Math.min(parts[i].y + parts[i].l, other.y + other.l) <=
            Math.max(parts[i].y, other.y),
      );
    }
  }
  assert.deepEqual(rectangles, original);
  assert.deepEqual(
    geometry.partitionRectangles([...rectangles].reverse()),
    parts,
  );
  assert.deepEqual(geometry.partitionRectangles([]), []);
});

test("polygon clipping interpolates elevation and retains the selected half-plane", () => {
  const polygon = [
    [0, 0, 1],
    [4, 0, 3],
    [4, 2, 3],
    [0, 2, 1],
  ];
  const original = structuredClone(polygon);
  const clipped = geometry.clipPolygon(polygon, [1, 0, 0, -2]);
  close(geometry.area(clipped), 4);
  assert.ok(
    clipped.every(([x, , z]) => x <= 2 && Math.abs(z - (1 + x / 2)) < 1e-8),
  );
  assert.equal(clipped.filter(([x]) => x === 2).length, 2);
  assert.deepEqual(
    geometry.clipPolygon([[0, 0], [1, 0], [0, 1]], [1, 0, 0, 0]),
    referenceClipPolygon([[0, 0], [1, 0], [0, 1]], [1, 0, 0, 0]),
  );
  assert.deepEqual(geometry.clipPolygon(polygon, [-1, 0, 0, 5]), []);
  assert.deepEqual(polygon, original);
});

test("optimized polygon clipping matches the prior implementation on 2,000 cases", () => {
  let state = 0x9e3779b9;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  for (let index = 0; index < 2000; index += 1) {
    const count = 3 + Math.floor(random() * 8);
    const points = Array.from({ length: count }, (_, pointIndex) => {
      const angle = (pointIndex * Math.PI * 2) / count;
      return [
        Math.cos(angle) * (random() * 3 + 0.1),
        Math.sin(angle) * (random() * 3 + 0.1),
        random() * 6 - 3,
      ];
    });
    const normal = [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1];
    const plane = [...normal, random() * 6 - 3];
    assert.deepEqual(
      geometry.clipPolygon(points, plane),
      referenceClipPolygon(points, plane),
      `case ${index}`,
    );
    assert.deepEqual(
      geometry.clipPolygon(points, plane, true),
      referenceClipPolygon(
        points,
        plane.map((value) => -value),
      ),
      `flipped case ${index}`,
    );
  }
});

test("convex subtraction accepts either winding and union counts overlap once", () => {
  const outer = geometry.rectangle({ x: 0, y: 0, w: 4, l: 4 });
  const inner = geometry.rectangle({ x: 1, y: 1, w: 2, l: 2 });
  const sum = (polygons) =>
    polygons.reduce((total, polygon) => total + geometry.area(polygon), 0);
  close(sum(geometry.subtract(outer, inner)), 12);
  close(sum(geometry.subtract(outer, [...inner].reverse())), 12);
  close(sum(geometry.union([outer, inner, outer])), 16);
  assert.deepEqual(geometry.subtract(inner, outer), []);
});

test("solid clipping closes an oblique cut and preserves volume and outward winding", () => {
  const faces = geometry.boxFaces(0, 0, 0, 2, 2, 2);
  const original = structuredClone(faces);
  const clipped = geometry.clipSolid(faces, [1, 0, 1, -2]);
  const signedVolume =
    clipped.reduce((sum, face) => {
      const a = face[0];
      for (let i = 1; i < face.length - 1; i += 1) {
        const b = face[i],
          c = face[i + 1];
        sum +=
          a[0] * (b[1] * c[2] - b[2] * c[1]) +
          a[1] * (b[2] * c[0] - b[0] * c[2]) +
          a[2] * (b[0] * c[1] - b[1] * c[0]);
      }
      return sum;
    }, 0) / 6;
  close(signedVolume, 4);
  assert.ok(clipped.flat().every(([x, , z]) => x + z <= 2 + 1e-8));
  const edges = new Map();
  for (const face of clipped)
    face.forEach((point, i) => {
      const key = [point.join(","), face[(i + 1) % face.length].join(",")]
        .sort()
        .join("|");
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
  assert.ok([...edges.values()].every((count) => count === 2));
  assert.deepEqual(faces, original);
  assert.deepEqual(geometry.clipSolid(faces, [0, 0, 1, 1]), []);
});

test("optimized solid clipping matches the prior implementation on 2,000 box-plane cases", () => {
  let state = 0x6d2b79f5;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  for (let index = 0; index < 2000; index += 1) {
    const origin = [random() * 8 - 4, random() * 8 - 4, random() * 8 - 4];
    const size = [random() * 3 + 0.01, random() * 3 + 0.01, random() * 3 + 0.01];
    const faces = geometry.boxFaces(
      ...origin,
      origin[0] + size[0],
      origin[1] + size[1],
      origin[2] + size[2],
    );
    const normal = [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1];
    if (Math.hypot(...normal) < 1e-4) normal[0] = 1;
    const plane = [...normal, random() * 14 - 7];
    assert.deepEqual(
      geometry.clipSolid(faces, plane),
      referenceClipSolid(faces, plane),
      `case ${index}`,
    );
    assert.deepEqual(
      geometry.clipSolid(faces, plane, true),
      referenceClipSolid(
        faces,
        plane.map((value) => -value),
      ),
      `flipped case ${index}`,
    );
    const split = geometry.splitSolid(faces, plane);
    assert.deepEqual(split.inside, geometry.clipSolid(faces, plane), `split inside ${index}`);
    assert.deepEqual(split.outside, geometry.clipSolid(faces, plane, true), `split outside ${index}`);
  }
});

test("solid splitting preserves clipping results around tolerance boundaries", () => {
  const faces = geometry.boxFaces(0, 0, 0, 2, 2, 2);
  for (const offset of [-2e-9, -1e-9, -0.5e-9, 0, 0.5e-9, 1e-9, 2e-9]) {
    for (const plane of [
      [1, 0, 0, -1 + offset],
      [0, 1, 0, -2 + offset],
      [1, 1, 1, -3 + offset],
    ]) {
      const split = geometry.splitSolid(faces, plane);
      assert.deepEqual(split.inside, geometry.clipSolid(faces, plane));
      assert.deepEqual(split.outside, geometry.clipSolid(faces, plane, true));
    }
  }
});

test("solid splitting matches two clips on successively clipped convex solids", () => {
  let faces = geometry.boxFaces(0, 0, 0, 2, 2, 2);
  for (const plane of [
    [1, 1, 0, -2],
    [0, 1, 1, -2],
    [-1, 0, 1, -0.25],
  ]) {
    faces = geometry.clipSolid(faces, plane);
  }
  assert.ok(faces.some((face) => face.length > 4));

  let state = 0x9e3779b9;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const vertices = faces.flat();
  for (let index = 0; index < 400; index += 1) {
    const normal = [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1];
    if (Math.hypot(...normal) < 1e-4) normal[0] = 1;
    const projections = vertices.map((point) =>
      normal.reduce((sum, value, axis) => sum + value * point[axis], 0),
    );
    const min = Math.min(...projections);
    const max = Math.max(...projections);
    const plane = [
      ...normal,
      -(min + (max - min) * (0.2 + random() * 0.6)),
    ];
    const split = geometry.splitSolid(faces, plane);
    assert.deepEqual(split.inside, geometry.clipSolid(faces, plane), `inside ${index}`);
    assert.deepEqual(split.outside, geometry.clipSolid(faces, plane, true), `outside ${index}`);
  }
});

test("solid splitting preserves references and degenerate clipping behavior", () => {
  const faces = geometry.boxFaces(0, 0, 0, 2, 2, 2);
  const internal = geometry.splitSolid(faces, [0, 0, 1, -3]);
  assert.equal(internal.inside, faces);
  assert.deepEqual(internal.outside, []);
  const external = geometry.splitSolid(faces, [0, 0, 1, 1]);
  assert.deepEqual(external.inside, []);
  assert.equal(external.outside, faces);
  const onPlane = geometry.splitSolid(faces, [0, 0, 0, 0]);
  assert.equal(onPlane.inside, faces);
  assert.equal(onPlane.outside, faces);

  for (const degenerate of [
    geometry.boxFaces(0, 0, 0, 0, 2, 2),
    [],
  ]) {
    const split = geometry.splitSolid(degenerate, [1, 0, 0, -0.5]);
    assert.deepEqual(split.inside, geometry.clipSolid(degenerate, [1, 0, 0, -0.5]));
    assert.deepEqual(split.outside, geometry.clipSolid(degenerate, [1, 0, 0, -0.5], true));
  }
});
