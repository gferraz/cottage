const FloorPlanTerrainGeometry = {
  // Coordinates are local to the cadastral front-start, before display padding.
  profile(grading) {
    if (grading === undefined) return null;
    if (grading?.profiles !== undefined) {
      if (grading.profile !== undefined || Object.keys(grading).some(key => !["profiles", "flatAreas"].includes(key)) ||
          !Array.isArray(grading.profiles) || grading.profiles.length !== 2) {
        throw new Error("terrain.grading.profiles precisa de exatamente dois perfis, sem profile");
      }
      const profiles = grading.profiles.map(entry => {
        if (!entry || Object.keys(entry).some(key => !["x", "profile"].includes(key)) || !Number.isFinite(entry.x)) {
          throw new Error("Cada perfil de terrain.grading.profiles precisa de x numérico e profile");
        }
        const result = this.profile({ profile: entry.profile });
        if (result.axis !== "y") throw new Error("Os perfis de terrain.grading.profiles precisam usar y");
        return { x: entry.x, points: result.points };
      });
      if (profiles[0].x >= profiles[1].x) throw new Error("Os valores x de terrain.grading.profiles precisam estar em ordem crescente");
      return { axis: "y", profiles };
    }
    const points = grading?.profile;
    const fail = () => { throw new Error("terrain.grading.profile precisa de ao menos dois pontos numéricos, todos com x ou todos com y, em ordem estritamente crescente, e z"); };
    if (!grading || Object.keys(grading).some((key) => !["profile", "flatAreas"].includes(key)) ||
      !Array.isArray(points) || points.length < 2) fail();
    const axis = Object.hasOwn(points[0] ?? {}, "x") ? "x" : "y";
    const ids = new Set();
    points.forEach((point, index) => {
      if (!point || typeof point !== "object" ||
        Object.keys(point).some((key) => ![axis, "z", "id"].includes(key)) ||
        !Number.isFinite(point[axis]) || !Number.isFinite(point.z) ||
        (index > 0 && point[axis] <= points[index - 1][axis])) fail();
      if (point.id !== undefined) {
        if (typeof point.id !== "string" || !point.id.trim() || ids.has(point.id)) {
          throw new Error("Os IDs de terrain.grading.profile precisam ser textos não vazios e únicos no perfil");
        }
        ids.add(point.id);
      }
    });
    return { axis, points: points.map((point) => ({ ...point })) };
  },

  interpolate(points, axis, coordinate) {
    if (coordinate <= points[0][axis]) return points[0].z;
    for (let index = 1; index < points.length; index += 1) {
      const before = points[index - 1], after = points[index];
      if (coordinate <= after[axis]) {
        const progress = (coordinate - before[axis]) / (after[axis] - before[axis]);
        return before.z + progress * (after.z - before.z);
      }
    }
    return points.at(-1).z;
  },

  elevationAt(reference, x, y) {
    const original = this.profileElevationAt(reference, x, y);
    if (original === null) return null;
    let elevation = original;
    for (const area of reference.flatAreas ?? []) {
      const distance = Math.max(area.x0 - x, x - area.x1, area.y0 - y, y - area.y1, 0);
      const weight = area.transition > 0 ? Math.max(0, 1 - distance / area.transition) : (distance === 0 ? 1 : 0);
      elevation += (area.z - elevation) * weight;
    }
    return elevation;
  },

  profileElevationAt(reference, x, y) {
    if (!reference) return null;
    if (reference.grading) {
      if (reference.grading.profiles) {
        const [left, right] = reference.grading.profiles;
        const localX = x - reference.frontStart.x;
        const localY = y - reference.frontStart.y;
        const weight = Math.max(0, Math.min(1, (localX - left.x) / (right.x - left.x)));
        const breaks = [...new Set([...left.points, ...right.points].map(point => point.y))].sort((a, b) => a - b);
        const clampedY = Math.max(breaks[0], Math.min(breaks.at(-1), localY));
        const index = Math.min(breaks.length - 2, Math.max(0, breaks.findIndex(value => value >= clampedY) - 1));
        const y0 = breaks[index], y1 = breaks[index + 1];
        const t = (clampedY - y0) / (y1 - y0);
        const a = this.interpolate(left.points, "y", y0), b = this.interpolate(right.points, "y", y0);
        const c = this.interpolate(left.points, "y", y1), d = this.interpolate(right.points, "y", y1);
        return t <= weight ? a + weight * (b - a) + t * (d - b)
          : a + t * (c - a) + weight * (d - c);
      }
      const { axis, points } = reference.grading;
      const coordinate = axis === "x" ? x - reference.frontStart.x : y - reference.frontStart.y;
      return this.interpolate(points, axis, coordinate);
    }
    const { frontY, rearY, frontZ, rearZ } = reference;
    if (![frontY, rearY, frontZ, rearZ].every(Number.isFinite) || frontY === rearY) return null;
    const progress = Math.max(0, Math.min(1, (y - frontY) / (rearY - frontY)));
    return frontZ + progress * (rearZ - frontZ);
  },

  // Exact mesh/polyline breaks, including the clamped ends of the legacy ramp.
  breaks(reference, axis) {
    const levels = this.profileBreaks(reference, axis);
    for (const area of reference?.flatAreas ?? []) {
      const low = area[`${axis}0`], high = area[`${axis}1`];
      levels.push(low - area.transition, low, high, high + area.transition);
    }
    return [...new Set(levels)].sort((a, b) => a - b);
  },

  profileBreaks(reference, axis) {
    if (!reference) return [];
    if (reference.grading) {
      if (reference.grading.profiles) {
        const profiles = reference.grading.profiles;
        const values = axis === "x" ? profiles.map(profile => profile.x)
          : profiles.flatMap(profile => profile.points.map(point => point.y));
        return [...new Set(values.map(value => value + reference.frontStart[axis]))].sort((a, b) => a - b);
      }
      if (reference.grading.axis !== axis) return [];
      return reference.grading.points.map((point) => point[axis] + reference.frontStart[axis]);
    }
    return axis === "y" ? [reference.frontY, reference.rearY].filter(Number.isFinite) : [];
  },

  surface(reference, bounds, offset = { x: 0, y: 0 }) {
    const coordinates = (axis, low, high) => [low,
      ...this.breaks(reference, axis).map((value) => value - offset[axis])
        .filter((value) => value > low && value < high), high];
    const xs = coordinates("x", bounds.x0, bounds.x1);
    const ys = coordinates("y", bounds.y0, bounds.y1);
    const vertices = [], indices = [];
    ys.forEach((y) => xs.forEach((x) => {
      vertices.push(x, y, this.elevationAt(reference, x + offset.x, y + offset.y) ?? 0);
    }));
    for (let row = 0; row < ys.length - 1; row += 1) {
      for (let column = 0; column < xs.length - 1; column += 1) {
        const a = row * xs.length + column, b = a + 1, c = a + xs.length, d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
    return { vertices, indices };
  },

};

window.FloorPlanTerrainGeometry = FloorPlanTerrainGeometry;
