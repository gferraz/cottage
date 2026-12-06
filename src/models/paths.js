const FloorPlanPaths = {
  epsilon: 1e-8,

  turn(a, b, c) {
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  },

  onSegment(a, b, p) {
    const e = this.epsilon;
    return Math.abs(this.turn(a, b, p)) <= e && [0, 1].every(axis =>
      p[axis] >= Math.min(a[axis], b[axis]) - e && p[axis] <= Math.max(a[axis], b[axis]) + e);
  },

  triangulate(points) {
    const e = this.epsilon;
    const edges = points.map((p, i) => [p, points[(i + 1) % points.length]]);
    edges.forEach(([a, b], i) => {
      const previous = edges[(i + edges.length - 1) % edges.length][0];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= e ||
          this.onSegment(a, b, previous) || this.onSegment(previous, a, b)) {
        throw new Error("contorno com vértices repetidos ou arestas sobrepostas");
      }
      for (let j = i + 2; j < edges.length; j++) {
        if (!i && j === edges.length - 1) continue;
        const [c, d] = edges[j];
        if (this.onSegment(a, b, c) || this.onSegment(a, b, d) ||
            this.onSegment(c, d, a) || this.onSegment(c, d, b) ||
            (this.turn(a, b, c) * this.turn(a, b, d) < 0 &&
             this.turn(c, d, a) * this.turn(c, d, b) < 0)) {
          throw new Error("contorno com bordas cruzadas");
        }
      }
    });
    const area = edges.reduce((sum, [a, b]) => sum + this.turn(points[0], a, b), 0);
    if (Math.abs(area) <= e) throw new Error("contorno sem área");
    if (area < 0) points.reverse();
    const remaining = [...points], triangles = [];
    while (remaining.length > 3) {
      const index = remaining.findIndex((b, i) => {
        const a = remaining[(i + remaining.length - 1) % remaining.length];
        const c = remaining[(i + 1) % remaining.length];
        return this.turn(a, b, c) > e && !remaining.some(p => p !== a && p !== b && p !== c &&
          this.turn(a, b, p) >= -e && this.turn(b, c, p) >= -e && this.turn(c, a, p) >= -e);
      });
      if (index < 0) throw new Error("não foi possível triangular o contorno");
      triangles.push([remaining[(index + remaining.length - 1) % remaining.length],
        remaining[index], remaining[(index + 1) % remaining.length]]);
      remaining.splice(index, 1);
    }
    triangles.push(remaining);
    return triangles;
  },

  prepare(plan, paths = []) {
    if (!Array.isArray(paths)) {
      plan.errors.push({ category: "presentation", message: "paths deve ser uma lista de caminhos" });
      return [];
    }
    const ids = new Set();
    return paths.flatMap((path, index) => {
      try {
        if (typeof path.id !== "string" || !path.id.trim() || ids.has(path.id)) {
          throw new Error("informe um ID único para o caminho");
        }
        ids.add(path.id);
        const { a, b } = path.edges ?? {};
        if (![a, b].every(edge => Array.isArray(edge) && edge.length >= 2)) {
          throw new Error("edges.a e edges.b precisam de pelo menos dois pontos cada");
        }
        const input = [...a, ...[...b].reverse()];
        if (!input.every(p => Array.isArray(p) && [2, 3].includes(p.length))) {
          throw new Error("use pontos [x, y] ou [x, y, z]");
        }
        const hasZ = input.some(p => p.length === 3);
        if (hasZ && (path.z0 !== undefined || input.some(p => p.length !== 3))) {
          throw new Error("use z0 ou informe Z em todos os pontos");
        }
        const resolve = value => {
          if (typeof value !== "number" && typeof value !== "string") throw new Error("medida inválida");
          const resolved = plan.resolve(value);
          if (!Number.isFinite(resolved)) throw new Error("medida inválida");
          return resolved;
        };
        const followsTerrain = !hasZ && path.z0 === undefined;
        const z0 = path.z0 === undefined ? 0 : resolve(path.z0);
        const thickness = resolve(path.thickness ?? 0);
        if (thickness < 0) throw new Error("thickness deve ser maior ou igual a zero");
        const points = input.map(p => [resolve(p[0]), resolve(p[1]), hasZ ? resolve(p[2]) : z0]);
        const triangles = this.triangulate(points);
        return [{ ...path, points, triangles, thickness, followsTerrain }];
      } catch (error) {
        plan.errors.push({ category: "presentation", message: `Caminho ${path?.id ?? index + 1}: ${error.message}` });
        return [];
      }
    });
  },

  terrainFaces(path, surface) {
    if (!path.followsTerrain) return path.triangles;
    const { vertices, indices } = surface;
    const faces = [];
    for (let i = 0; i < indices.length; i += 3) {
      const cell = indices.slice(i, i + 3).map(index => vertices.slice(index * 3, index * 3 + 3));
      for (const triangle of path.triangles) {
        const face = triangle.reduce((polygon, a, index) => {
          const b = triangle[(index + 1) % 3];
          const nx = b[1] - a[1], ny = a[0] - b[0];
          return FloorPlanGeometryOperations.clipPolygon(polygon, [nx, ny, 0, -nx * a[0] - ny * a[1]]);
        }, cell);
        if (face.length >= 3 && face.some((p, j) => this.turn(face[0], p, face[(j + 1) % face.length]) > this.epsilon)) {
          faces.push(face);
        }
      }
    }
    return faces;
  },

  solid(path, faces) {
    if (!path.thickness) return faces;
    const boundary = path.points.map((a, i) => [a, path.points[(i + 1) % path.points.length]]);
    return faces.flatMap(face => {
      const below = face.map(([x, y, z]) => [x, y, z - path.thickness]);
      const sides = face.flatMap((a, i) => {
        const j = (i + 1) % face.length;
        const b = face[j];
        return boundary.some(([c, d]) => this.onSegment(c, d, a) && this.onSegment(c, d, b))
          ? [[b, a, below[i], below[j]]] : [];
      });
      return [face, [...below].reverse(), ...sides];
    });
  },
};

window.FloorPlanPaths = FloorPlanPaths;
