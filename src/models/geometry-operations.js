// DOM-free operations on convex polygons, convex solids and axis-aligned rectangles.
// Preserve operation-specific tolerances; area and volume thresholds differ.
const FloorPlanGeometryOperations = {
  clipPolygon(points, plane, flip = false) {
    if (!points.length) return [];
    const direction = flip ? -1 : 1;
    const p0 = direction * plane[0],
      p1 = direction * plane[1],
      p2 = direction * plane[2],
      p3 = direction * plane[3];
    let allInside = true;
    let allOutside = true;
    for (const point of points) {
      const value = ((p3 + p0 * point[0]) + p1 * point[1]) + p2 * point[2];
      if (!(value <= 1e-8)) allInside = false;
      if (!(value >= -1e-8)) allOutside = false;
      if (!allInside && !allOutside) break;
    }
    if (allInside) return points;
    if (allOutside) return [];
    const distances = new Array(points.length);
    for (let i = 0; i < points.length; i += 1) {
      const point = points[i];
      distances[i] = ((p3 + p0 * point[0]) + p1 * point[1]) + p2 * point[2];
    }
    const result = [];
    for (let i = 0; i < points.length; i += 1) {
      const point = points[i];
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
    }
    return result.length >= 3 ? result : [];
  },

  clipSolid(faces, plane, flip = false) {
    const direction = flip ? -1 : 1;
    const p0 = direction * plane[0],
      p1 = direction * plane[1],
      p2 = direction * plane[2],
      p3 = direction * plane[3];
    const axis =
      p0 !== 0 && p1 === 0 && p2 === 0
        ? 0
        : p1 !== 0 && p0 === 0 && p2 === 0
          ? 1
          : p2 !== 0 && p0 === 0 && p1 === 0
            ? 2
            : -1;
    const axisCoefficient = axis === 0 ? p0 : axis === 1 ? p1 : p2;
    let allInside = true;
    let allOutside = true;
    for (const face of faces) {
      for (const point of face) {
        const value =
          axis >= 0
            ? p3 + axisCoefficient * point[axis]
            : ((p3 + p0 * point[0]) + p1 * point[1]) + p2 * point[2];
        if (!(value <= 1e-9)) allInside = false;
        if (!(value >= -1e-9)) allOutside = false;
        if (!allInside && !allOutside) break;
      }
      if (!allInside && !allOutside) break;
    }
    if (allInside) return faces;
    if (allOutside) return [];
    const cuts = [];
    const result = [];
    for (const face of faces) {
      const distances = new Array(face.length);
      for (let i = 0; i < face.length; i += 1) {
        const point = face[i];
        distances[i] =
          axis >= 0
            ? p3 + axisCoefficient * point[axis]
            : ((p3 + p0 * point[0]) + p1 * point[1]) + p2 * point[2];
      }
      const polygon = [];
      for (let i = 0; i < face.length; i += 1) {
        const point = face[i];
        const next = face[(i + 1) % face.length];
        const a = distances[i];
        const b = distances[(i + 1) % face.length];
        if (a <= 1e-9) polygon.push(point);
        if ((a < -1e-9 && b > 1e-9) || (a > 1e-9 && b < -1e-9)) {
          const cut = point.map(
            (value, axis) => value + ((next[axis] - value) * a) / (a - b),
          );
          polygon.push(cut);
          cuts.push(cut);
        } else if (Math.abs(a) <= 1e-9) cuts.push(point);
      }
      if (polygon.length >= 3) result.push(polygon);
    }
    const unique = [];
    for (const point of cuts) {
      let found = false;
      for (const other of unique) {
        if (
          Math.abs(point[0] - other[0]) < 1e-8 &&
          Math.abs(point[1] - other[1]) < 1e-8 &&
          Math.abs(point[2] - other[2]) < 1e-8
        ) {
          found = true;
          break;
        }
      }
      if (!found) unique.push(point);
    }
    if (unique.length >= 3) {
      const center = unique[0].map(
        (_, axis) =>
          unique.reduce((sum, point) => sum + point[axis], 0) / unique.length,
      );
      const normal = [p0, p1, p2];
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
      const ordered = unique.map((point) => ({ point, angle: angle(point) }));
      ordered.sort((a, b) => a.angle - b.angle);
      result.push(ordered.map(({ point }) => point));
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
  },

  splitSolid(faces, plane) {
    const [p0, p1, p2, p3] = plane;
    const axis =
      p0 !== 0 && p1 === 0 && p2 === 0
        ? 0
        : p1 !== 0 && p0 === 0 && p2 === 0
          ? 1
          : p2 !== 0 && p0 === 0 && p1 === 0
            ? 2
            : -1;
    const axisCoefficient = axis === 0 ? p0 : axis === 1 ? p1 : p2;
    const distance = (point) =>
      axis >= 0
        ? p3 + axisCoefficient * point[axis]
        : ((p3 + p0 * point[0]) + p1 * point[1]) + p2 * point[2];
    let allInside = true;
    let allOutside = true;
    for (const face of faces) {
      for (const point of face) {
        const value = distance(point);
        if (!(value <= 1e-9)) allInside = false;
        if (!(value >= -1e-9)) allOutside = false;
        if (!allInside && !allOutside) break;
      }
      if (!allInside && !allOutside) break;
    }
    if (allInside && allOutside) return { inside: faces, outside: faces };
    if (allInside) return { inside: faces, outside: [] };
    if (allOutside) return { inside: [], outside: faces };

    const cuts = [];
    const insideFaces = [];
    const outsideFaces = [];
    for (let faceIndex = 0; faceIndex < faces.length; faceIndex += 1) {
      const face = faces[faceIndex];
      const faceDistances = face.map(distance);
      const insidePolygon = [];
      const outsidePolygon = [];
      for (let i = 0; i < face.length; i += 1) {
        const point = face[i];
        const next = face[(i + 1) % face.length];
        const a = faceDistances[i];
        const b = faceDistances[(i + 1) % face.length];
        if (a <= 1e-9) insidePolygon.push(point);
        if (a >= -1e-9) outsidePolygon.push(point);
        if ((a < -1e-9 && b > 1e-9) || (a > 1e-9 && b < -1e-9)) {
          const cut = point.map(
            (value, coordinate) =>
              value + ((next[coordinate] - value) * a) / (a - b),
          );
          insidePolygon.push(cut);
          outsidePolygon.push(cut);
          cuts.push(cut);
        } else if (Math.abs(a) <= 1e-9) {
          cuts.push(point);
        }
      }
      if (insidePolygon.length >= 3) insideFaces.push(insidePolygon);
      if (outsidePolygon.length >= 3) outsideFaces.push(outsidePolygon);
    }

    const appendCap = (result, cuts, direction) => {
      const unique = [];
      for (const point of cuts) {
        let found = false;
        for (const other of unique) {
          if (
            Math.abs(point[0] - other[0]) < 1e-8 &&
            Math.abs(point[1] - other[1]) < 1e-8 &&
            Math.abs(point[2] - other[2]) < 1e-8
          ) {
            found = true;
            break;
          }
        }
        if (!found) unique.push(point);
      }
      if (unique.length < 3) return;
      const center = unique[0].map(
        (_, coordinate) =>
          unique.reduce((sum, point) => sum + point[coordinate], 0) /
          unique.length,
      );
      const normal = [p0 * direction, p1 * direction, p2 * direction];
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
        const delta = point.map((value, coordinate) => value - center[coordinate]);
        return Math.atan2(
          delta.reduce((sum, value, coordinate) => sum + value * v[coordinate], 0),
          delta.reduce((sum, value, coordinate) => sum + value * u[coordinate], 0),
        );
      };
      const ordered = unique.map((point) => ({ point, angle: angle(point) }));
      ordered.sort((a, b) => a.angle - b.angle);
      result.push(ordered.map(({ point }) => point));
    };
    appendCap(insideFaces, cuts, 1);
    appendCap(outsideFaces, cuts, -1);

    const hasVolume = (result) => {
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
    };
    return {
      inside: hasVolume(insideFaces),
      outside: hasVolume(outsideFaces),
    };
  },

  boxFaces(x0, y0, z0, x1, y1, z1) {
    const a = [x0, y0, z0],
      b = [x1, y0, z0],
      c = [x1, y1, z0],
      d = [x0, y1, z0];
    const e = [x0, y0, z1],
      f = [x1, y0, z1],
      g = [x1, y1, z1],
      h = [x0, y1, z1];
    return [
      [a, d, c, b],
      [e, f, g, h],
      [a, b, f, e],
      [b, c, g, f],
      [c, d, h, g],
      [d, a, e, h],
    ];
  },

  area(polygon) {
    return (
      Math.abs(
        polygon.reduce((sum, [x, y], i) => {
          const next = polygon[(i + 1) % polygon.length];
          return sum + x * next[1] - next[0] * y;
        }, 0),
      ) / 2
    );
  },

  footprint(part) {
    return part.polygon ?? this.rectangle(part);
  },

  unionPolygons(parts) {
    return this.union(
      parts.map((part) => this.footprint(part)),
      { filterDegenerate: false },
    );
  },

  intersection(first, second) {
    const pieces = [this.footprint(first)];
    const cutter = this.footprint(second);
    // Clip to each edge of a convex cutter.
    const signed = cutter.reduce((sum, p, i) => {
      const q = cutter[(i + 1) % cutter.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0);
    let polygon = pieces[0];
    for (let i = 0; i < cutter.length && polygon.length; i++) {
      const p = cutter[i],
        q = cutter[(i + 1) % cutter.length],
        sign = signed > 0 ? 1 : -1;
      const a = sign * (q[1] - p[1]),
        b = sign * (p[0] - q[0]);
      polygon = this.clipPolygon(polygon, [a, b, 0, -a * p[0] - b * p[1]]);
    }
    return polygon;
  },

  rectangle({ x, y, w, l }) {
    return [
      [x, y, 0],
      [x + w, y, 0],
      [x + w, y + l, 0],
      [x, y + l, 0],
    ];
  },

  subtract(polygon, cutter) {
    if (!cutter.length || this.area(cutter) < 1e-10) return [polygon];
    const signed = cutter.reduce((sum, p, i) => {
      const q = cutter[(i + 1) % cutter.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0);
    let inside = polygon;
    const outside = [];
    for (let i = 0; i < cutter.length && inside.length; i += 1) {
      const p = cutter[i],
        q = cutter[(i + 1) % cutter.length];
      const sign = signed > 0 ? 1 : -1;
      const a = sign * (q[1] - p[1]),
        b = sign * (p[0] - q[0]);
      const plane = [a, b, 0, -a * p[0] - b * p[1]];
      const next = this.clipPolygon(inside, plane);
      const remainder = this.clipPolygon(
        inside,
        plane,
        true,
      );
      if (
        remainder.length &&
        this.area(remainder) > 1e-10 &&
        remainder !== next
      )
        outside.push(remainder);
      inside = next;
    }
    return outside;
  },

  union(polygons, { filterDegenerate = true } = {}) {
    const result = [];
    for (const polygon of polygons) {
      let pieces = [polygon];
      for (const previous of result)
        pieces = pieces.flatMap((piece) => this.subtract(piece, previous));
      result.push(
        ...(filterDegenerate
          ? pieces.filter((piece) => this.area(piece) > 1e-10)
          : pieces),
      );
    }
    return result;
  },

  partitionRectangles(rectangles) {
    const xs = [...new Set(rectangles.flatMap(({ x, w }) => [x, x + w]))].sort(
      (a, b) => a - b,
    );
    const ys = [...new Set(rectangles.flatMap(({ y, l }) => [y, y + l]))].sort(
      (a, b) => a - b,
    );
    const parts = [];
    for (let x = 0; x < xs.length - 1; x += 1) {
      for (let y = 0; y < ys.length - 1; y += 1) {
        if (
          rectangles.some(
            (r) =>
              r.x <= xs[x] &&
              r.x + r.w >= xs[x + 1] &&
              r.y <= ys[y] &&
              r.y + r.l >= ys[y + 1],
          )
        ) {
          parts.push({
            x: xs[x],
            y: ys[y],
            w: xs[x + 1] - xs[x],
            l: ys[y + 1] - ys[y],
          });
        }
      }
    }
    return parts;
  },
};

window.FloorPlanGeometryOperations = FloorPlanGeometryOperations;
