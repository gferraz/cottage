const FloorPlanTerrainGeometry = {
  // Cadastral coordinates enter through this frame before layout padding.
  cadastralFrame(corners, { cartesian = false, rotationDeg = 0 } = {}) {
    const first = corners[0],
      second = corners[1];
    const dx = second.easting - first.easting,
      dy = second.northing - first.northing;
    const length = Math.hypot(dx, dy);
    let ux = dx / length,
      uy = dy / length;
    let vx = -uy,
      vy = ux;
    const centroid = corners.reduce(
      (sum, point) => ({
        easting: sum.easting + point.easting,
        northing: sum.northing + point.northing,
      }),
      { easting: 0, northing: 0 },
    );
    centroid.easting /= corners.length;
    centroid.northing /= corners.length;
    if (
      (centroid.easting - first.easting) * vx +
        (centroid.northing - first.northing) * vy <
      0
    ) {
      vx *= -1;
      vy *= -1;
    }
    // Facing into the lot, right and rear must form a right-handed XY frame.
    // Keep the first cadastral point as origin, even if the front then has
    // negative X coordinates. The default retains historical behaviour.
    if (cartesian && ux * vy - uy * vx < 0) {
      ux *= -1;
      uy *= -1;
    }
    const rotation = (Number(rotationDeg) * Math.PI) / 180;
    if (!Number.isFinite(rotation)) throw new Error("Terrain projection rotation must be numeric");
    if (rotation) {
      const cos = Math.cos(rotation), sin = Math.sin(rotation);
      [ux, uy, vx, vy] = [
        ux * cos + vx * sin,
        uy * cos + vy * sin,
        -ux * sin + vx * cos,
        -uy * sin + vy * cos,
      ];
    }
    return { origin: first, length, ux, uy, vx, vy };
  },

  cadastralPoint(frame, point) {
    const dx = point.easting - frame.origin.easting,
      dy = point.northing - frame.origin.northing;
    return {
      ...point,
      x: dx * frame.ux + dy * frame.uy,
      y: dx * frame.vx + dy * frame.vy,
    };
  },

  buildingTranslation(anchor, position, bounds) {
    return {
      x: anchor.x + position.x - bounds.x0,
      y: anchor.y + position.y - bounds.y0,
    };
  },

  translatedFlatArea(reference, translation, margin, transition) {
    return {
      x0: reference.x0() + translation.x - margin,
      x1: reference.x1() + translation.x + margin,
      y0: reference.y0() + translation.y - margin,
      y1: reference.y1() + translation.y + margin,
      z: reference.z0(),
      transition,
    };
  },

  orientGrid(grading, frontLength, reflected) {
    if (!grading?.grid || !reflected) return grading;
    const { grid } = grading;
    return {
      ...grading,
      grid: {
        x: grid.x.map((x) => frontLength - x).reverse(),
        rows: grid.rows.map((row) => ({ ...row, z: [...row.z].reverse() })),
      },
    };
  },
  resolveGrid(plan, grading) {
    if (!grading?.grid) return grading;
    const grid = grading.grid;
    const placement = plan.model.config.building;
    let bounds;
    const sourceSystem = FloorPlanCoordinates.readState(
      plan.model.config,
    ).system;
    const frame = plan.model.coordinateFrame ?? "legacy";
    const system = FloorPlanCoordinates.axesDiffer(sourceSystem, frame)
      ? "cartesian"
      : "legacy";
    const position = placement?.position ?? { x: 0, y: 0 };
    const resolve = (value, axis) => {
      if (typeof value === "number") return value;
      if (typeof value !== "string" || !value.trim())
        throw new Error(`Valor inválido em terrain.grading.grid.${axis}`);
      return FloorPlanExpressions.evaluate(value, (token) => {
        const match = token.match(
          /^([\w-]+)\.(x|x0|x1|xc|y|y0|y1|yc|z0|z1|zc|w|l|h|t0|t1|tc)$/,
        );
        if (!match) throw new Error(`Referência inválida na malha: ${token}`);
        const [, id, field] = match;
        const ref = plan.references.get(id);
        if (!ref) throw new Error(`Referência desconhecida na malha: ${token}`);
        const method =
          { x: "x0", y: "y0", t0: "y0", t1: "y1", tc: "yc" }[field] ?? field;
        const floor = plan.model.floors.find(
          (candidate) => candidate.id === id,
        );
        const measure = (name) => {
          if (typeof ref[name] === "function") return ref[name]();
          if (!floor || !["x0", "x1", "xc", "y0", "y1", "yc"].includes(name))
            throw new Error(`Referência inválida na malha: ${token}`);
          const parts = (floor.rooms ?? [])
            .filter((room) => room.id && !plan.invalidRoomIds.has(room.id))
            .map((room) => plan.getRoomGeometry(room.id));
          if (!parts.length)
            throw new Error(`Pavimento sem geometria na malha: ${id}`);
          const axisName = name[0],
            low = Math.min(...parts.map((part) => part[`${axisName}0`]()));
          const high = Math.max(...parts.map((part) => part[`${axisName}1`]()));
          return name.endsWith("0")
            ? low
            : name.endsWith("1")
              ? high
              : (low + high) / 2;
        };
        if (["x0", "x1", "xc"].includes(method)) {
          bounds ??= plan.buildingReferenceBounds();
          return FloorPlanCoordinates.terrainX(
            {
              x0: () => measure("x0"),
              x1: () => measure("x1"),
              xc: () => measure("xc"),
            },
            bounds,
            position.x,
            system,
            method,
          );
        }
        if (["y0", "y1", "yc"].includes(method)) {
          bounds ??= plan.buildingReferenceBounds();
          return measure(method) - bounds.y0 + Number(position.y ?? 0);
        }
        return measure(method);
      });
    };
    const resolved = {
      ...grading,
      grid: {
        ...grid,
        x: grid.x.map((value) => resolve(value, "x")),
        rows: grid.rows.map((row) => ({
          ...row,
          y: resolve(row.y, "y"),
          z: row.z.map((value) => resolve(value, "z")),
        })),
      },
    };
    this.profile(resolved);
    return resolved;
  },
  // Coordinates are local to the cadastral front-start, before display padding.
  profile(grading) {
    if (grading === undefined) return null;
    if (grading?.grid !== undefined) {
      const fail = () => {
        throw new Error(
          "terrain.grading.grid exige x e rows crescentes e cotas numéricas para cada linha",
        );
      };
      const grid = grading.grid;
      if (
        Object.keys(grading).some((key) => key !== "grid") ||
        !grid ||
        Object.keys(grid).some((key) => !["x", "rows"].includes(key)) ||
        !Array.isArray(grid.x) ||
        grid.x.length < 2 ||
        !grid.x.every(
          (x, i) => Number.isFinite(x) && (!i || x > grid.x[i - 1]),
        ) ||
        !Array.isArray(grid.rows) ||
        grid.rows.length < 2
      )
        fail();
      const rows = grid.rows.map((row, i) => {
        if (
          !row ||
          Object.keys(row).some((key) => !["y", "z"].includes(key)) ||
          !Number.isFinite(row.y) ||
          (i && row.y <= grid.rows[i - 1].y) ||
          !Array.isArray(row.z) ||
          row.z.length < 1 ||
          row.z.length > grid.x.length ||
          !Array.from(row.z).every(Number.isFinite)
        )
          fail();
        const z = [...row.z];
        while (z.length < grid.x.length) z.push(z.at(-1));
        return { y: row.y, z };
      });
      return { axis: "y", grid: { x: [...grid.x], rows } };
    }
    if (grading?.profiles !== undefined) {
      if (
        grading.profile !== undefined ||
        Object.keys(grading).some(
          (key) => !["profiles", "flatAreas"].includes(key),
        ) ||
        !Array.isArray(grading.profiles) ||
        grading.profiles.length !== 2
      ) {
        throw new Error(
          "terrain.grading.profiles precisa de exatamente dois perfis, sem profile",
        );
      }
      const profiles = grading.profiles.map((entry) => {
        if (
          !entry ||
          Object.keys(entry).some((key) => !["x", "profile"].includes(key)) ||
          !Number.isFinite(entry.x)
        ) {
          throw new Error(
            "Cada perfil de terrain.grading.profiles precisa de x numérico e profile",
          );
        }
        const result = this.profile({ profile: entry.profile });
        if (result.axis !== "y")
          throw new Error(
            "Os perfis de terrain.grading.profiles precisam usar y",
          );
        return { x: entry.x, points: result.points };
      });
      if (profiles[0].x >= profiles[1].x)
        throw new Error(
          "Os valores x de terrain.grading.profiles precisam estar em ordem crescente",
        );
      return { axis: "y", profiles };
    }
    const points = grading?.profile;
    const fail = () => {
      throw new Error(
        "terrain.grading.profile precisa de ao menos dois pontos numéricos, todos com x ou todos com y, em ordem estritamente crescente, e z",
      );
    };
    if (
      !grading ||
      Object.keys(grading).some(
        (key) => !["profile", "flatAreas"].includes(key),
      ) ||
      !Array.isArray(points) ||
      points.length < 2
    )
      fail();
    const axis = Object.hasOwn(points[0] ?? {}, "x") ? "x" : "y";
    const ids = new Set();
    points.forEach((point, index) => {
      if (
        !point ||
        typeof point !== "object" ||
        Object.keys(point).some((key) => ![axis, "z", "id"].includes(key)) ||
        !Number.isFinite(point[axis]) ||
        !Number.isFinite(point.z) ||
        (index > 0 && point[axis] <= points[index - 1][axis])
      )
        fail();
      if (point.id !== undefined) {
        if (
          typeof point.id !== "string" ||
          !point.id.trim() ||
          ids.has(point.id)
        ) {
          throw new Error(
            "Os IDs de terrain.grading.profile precisam ser textos não vazios e únicos no perfil",
          );
        }
        ids.add(point.id);
      }
    });
    return { axis, points: points.map((point) => ({ ...point })) };
  },

  interpolate(points, axis, coordinate) {
    if (coordinate <= points[0][axis]) return points[0].z;
    for (let index = 1; index < points.length; index += 1) {
      const before = points[index - 1],
        after = points[index];
      if (coordinate <= after[axis]) {
        const progress =
          (coordinate - before[axis]) / (after[axis] - before[axis]);
        return before.z + progress * (after.z - before.z);
      }
    }
    return points.at(-1).z;
  },

  gridCell(grid, x, y) {
    const locate = (values, value) => {
      const clamped = Math.max(values[0], Math.min(values.at(-1), value));
      const index = Math.min(
        values.length - 2,
        Math.max(0, values.findIndex((v) => v >= clamped) - 1),
      );
      return [
        index,
        (clamped - values[index]) / (values[index + 1] - values[index]),
      ];
    };
    const [col, u] = locate(grid.x, x),
      [row, v] = locate(
        grid.rows.map((entry) => entry.y),
        y,
      );
    const a = grid.rows[row].z[col],
      b = grid.rows[row].z[col + 1];
    const c = grid.rows[row + 1].z[col],
      d = grid.rows[row + 1].z[col + 1];
    const diagonal = Math.abs(a - d) <= Math.abs(b - c) ? "ad" : "bc";
    return { row, col, u, v, a, b, c, d, diagonal };
  },

  elevationAt(reference, x, y) {
    const original = this.profileElevationAt(reference, x, y);
    if (original === null) return null;
    let elevation = original;
    for (const area of reference.flatAreas ?? []) {
      const distance = Math.max(
        area.x0 - x,
        x - area.x1,
        area.y0 - y,
        y - area.y1,
        0,
      );
      const weight =
        area.transition > 0
          ? Math.max(0, 1 - distance / area.transition)
          : distance === 0
            ? 1
            : 0;
      elevation += (area.z - elevation) * weight;
    }
    return elevation;
  },

  profileElevationAt(reference, x, y) {
    if (!reference) return null;
    if (reference.grading) {
      if (reference.grading.grid) {
        const { u, v, a, b, c, d, diagonal } = this.gridCell(
          reference.grading.grid,
          x - reference.frontStart.x,
          y - reference.frontStart.y,
        );
        if (diagonal === "ad")
          return v <= u
            ? a + u * (b - a) + v * (d - b)
            : a + v * (c - a) + u * (d - c);
        return u + v <= 1
          ? a + u * (b - a) + v * (c - a)
          : d + (1 - v) * (b - d) + (1 - u) * (c - d);
      }
      if (reference.grading.profiles) {
        const [left, right] = reference.grading.profiles;
        const localX = x - reference.frontStart.x;
        const localY = y - reference.frontStart.y;
        const weight = Math.max(
          0,
          Math.min(1, (localX - left.x) / (right.x - left.x)),
        );
        const breaks = [
          ...new Set([...left.points, ...right.points].map((point) => point.y)),
        ].sort((a, b) => a - b);
        const clampedY = Math.max(breaks[0], Math.min(breaks.at(-1), localY));
        const index = Math.min(
          breaks.length - 2,
          Math.max(0, breaks.findIndex((value) => value >= clampedY) - 1),
        );
        const y0 = breaks[index],
          y1 = breaks[index + 1];
        const t = (clampedY - y0) / (y1 - y0);
        const a = this.interpolate(left.points, "y", y0),
          b = this.interpolate(right.points, "y", y0);
        const c = this.interpolate(left.points, "y", y1),
          d = this.interpolate(right.points, "y", y1);
        return t <= weight
          ? a + weight * (b - a) + t * (d - b)
          : a + t * (c - a) + weight * (d - c);
      }
      const { axis, points } = reference.grading;
      const coordinate =
        axis === "x" ? x - reference.frontStart.x : y - reference.frontStart.y;
      return this.interpolate(points, axis, coordinate);
    }
    const { frontY, rearY, frontZ, rearZ } = reference;
    if (
      ![frontY, rearY, frontZ, rearZ].every(Number.isFinite) ||
      frontY === rearY
    )
      return null;
    const progress = Math.max(0, Math.min(1, (y - frontY) / (rearY - frontY)));
    return frontZ + progress * (rearZ - frontZ);
  },

  // Exact mesh/polyline breaks, including the clamped ends of the legacy ramp.
  breaks(reference, axis) {
    const levels = this.profileBreaks(reference, axis);
    for (const area of reference?.flatAreas ?? []) {
      const low = area[`${axis}0`],
        high = area[`${axis}1`];
      levels.push(low - area.transition, low, high, high + area.transition);
    }
    return [...new Set(levels)].sort((a, b) => a - b);
  },

  profileBreaks(reference, axis) {
    if (!reference) return [];
    if (reference.grading) {
      if (reference.grading.grid) {
        const values =
          axis === "x"
            ? reference.grading.grid.x
            : reference.grading.grid.rows.map((row) => row.y);
        return values.map((value) => value + reference.frontStart[axis]);
      }
      if (reference.grading.profiles) {
        const profiles = reference.grading.profiles;
        const values =
          axis === "x"
            ? profiles.map((profile) => profile.x)
            : profiles.flatMap((profile) =>
                profile.points.map((point) => point.y),
              );
        return [
          ...new Set(values.map((value) => value + reference.frontStart[axis])),
        ].sort((a, b) => a - b);
      }
      if (reference.grading.axis !== axis) return [];
      return reference.grading.points.map(
        (point) => point[axis] + reference.frontStart[axis],
      );
    }
    return axis === "y"
      ? [reference.frontY, reference.rearY].filter(Number.isFinite)
      : [];
  },

  sectionBreaks(reference, axis, fixed) {
    const breaks = this.breaks(reference, axis);
    const grid = reference?.grading?.grid;
    if (!grid) return breaks;
    const other = axis === "x" ? "y" : "x";
    const transverse = fixed - reference.frontStart[other];
    for (let row = 0; row < grid.rows.length - 1; row++)
      for (let col = 0; col < grid.x.length - 1; col++) {
        const x0 = grid.x[col],
          x1 = grid.x[col + 1],
          y0 = grid.rows[row].y,
          y1 = grid.rows[row + 1].y;
        const a = grid.rows[row].z[col],
          b = grid.rows[row].z[col + 1],
          c = grid.rows[row + 1].z[col],
          d = grid.rows[row + 1].z[col + 1];
        const low = axis === "x" ? y0 : x0,
          high = axis === "x" ? y1 : x1;
        if (transverse <= low || transverse >= high) continue;
        const t = (transverse - low) / (high - low);
        const position = Math.abs(a - d) <= Math.abs(b - c) ? t : 1 - t;
        const value =
          axis === "x" ? x0 + position * (x1 - x0) : y0 + position * (y1 - y0);
        breaks.push(value + reference.frontStart[axis]);
      }
    return [...new Set(breaks)].sort((a, b) => a - b);
  },

  surface(reference, bounds, offset = { x: 0, y: 0 }) {
    if (reference?.grading?.grid)
      return this.gridSurface(reference, bounds, offset);
    const coordinates = (axis, low, high) => [
      low,
      ...this.breaks(reference, axis)
        .map((value) => value - offset[axis])
        .filter((value) => value > low && value < high),
      high,
    ];
    const xs = coordinates("x", bounds.x0, bounds.x1);
    const ys = coordinates("y", bounds.y0, bounds.y1);
    const vertices = [],
      indices = [];
    ys.forEach((y) => {
      xs.forEach((x) => {
        vertices.push(
          x,
          y,
          this.elevationAt(reference, x + offset.x, y + offset.y) ?? 0,
        );
      });
    });
    for (let row = 0; row < ys.length - 1; row += 1) {
      for (let column = 0; column < xs.length - 1; column += 1) {
        const a = row * xs.length + column,
          b = a + 1,
          c = a + xs.length,
          d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
    return { vertices, indices };
  },

  gridSurface(reference, bounds, offset) {
    const grid = reference.grading.grid;
    const xs = [
      bounds.x0,
      ...grid.x
        .map((x) => x + reference.frontStart.x - offset.x)
        .filter((x) => x > bounds.x0 && x < bounds.x1),
      bounds.x1,
    ];
    const ys = [
      bounds.y0,
      ...grid.rows
        .map((row) => row.y + reference.frontStart.y - offset.y)
        .filter((y) => y > bounds.y0 && y < bounds.y1),
      bounds.y1,
    ];
    const vertices = [],
      indices = [];
    const emit = (polygon) => {
      if (polygon.length < 3) return;
      const first = vertices.length / 3;
      polygon.forEach((point) => {
        vertices.push(...point);
      });
      for (let i = 1; i < polygon.length - 1; i++)
        indices.push(first, first + i, first + i + 1);
    };
    // Include the original cell diagonal when a viewport cuts through a cell.
    for (let j = 0; j < ys.length - 1; j++)
      for (let i = 0; i < xs.length - 1; i++) {
        const x0 = xs[i],
          x1 = xs[i + 1],
          y0 = ys[j],
          y1 = ys[j + 1];
        const localX = (x) => x + offset.x - reference.frontStart.x;
        const localY = (y) => y + offset.y - reference.frontStart.y;
        const mid = this.gridCell(
          grid,
          localX((x0 + x1) / 2),
          localY((y0 + y1) / 2),
        );
        const at = (x, y) => [
          x,
          y,
          this.elevationAt(reference, x + offset.x, y + offset.y),
        ];
        const p = [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
        ];
        const sign = ([x, y]) => {
          const u = Math.max(
            0,
            Math.min(
              1,
              (localX(x) - grid.x[mid.col]) /
                (grid.x[mid.col + 1] - grid.x[mid.col]),
            ),
          );
          const v = Math.max(
            0,
            Math.min(
              1,
              (localY(y) - grid.rows[mid.row].y) /
                (grid.rows[mid.row + 1].y - grid.rows[mid.row].y),
            ),
          );
          return mid.diagonal === "ad" ? u - v : 1 - u - v;
        };
        for (const side of [1, -1]) {
          let polygon = p;
          polygon = polygon.flatMap((current, index) => {
            const next = polygon[(index + 1) % polygon.length],
              a = side * sign(current),
              b = side * sign(next);
            const result = a >= -1e-10 ? [current] : [];
            if ((a > 1e-10 && b < -1e-10) || (a < -1e-10 && b > 1e-10)) {
              const t = a / (a - b);
              result.push([
                current[0] + t * (next[0] - current[0]),
                current[1] + t * (next[1] - current[1]),
              ]);
            }
            return result;
          });
          emit(polygon.map(([x, y]) => at(x, y)));
        }
      }
    return { vertices, indices };
  },
};

window.FloorPlanTerrainGeometry = FloorPlanTerrainGeometry;
