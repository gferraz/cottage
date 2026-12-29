const FloorPlanWallGeometry = {
  coincidentOpeningCuts(wall, openings) {
    const epsilon = 1e-8;
    const horizontal = Math.abs(wall.to[1] - wall.from[1]) < epsilon;
    const vertical = Math.abs(wall.to[0] - wall.from[0]) < epsilon;
    if (!horizontal && !vertical) return [];
    const axis = horizontal ? 0 : 1;
    const start = Math.min(wall.from[axis], wall.to[axis]);
    const end = Math.max(wall.from[axis], wall.to[axis]);
    const sourceId = wall.sourceWallId || wall.id;
    return openings.flatMap((opening) => {
      if (opening.wallId === sourceId) return [];
      const part = opening.void || opening;
      if (part.diagonal || part.horizontal !== horizontal) return [];
      if (
        Math.abs((horizontal ? part.y : part.x) - wall.from[1 - axis]) > epsilon
      )
        return [];
      const from = Math.max(start, horizontal ? part.x : part.y);
      const to = Math.min(end, (horizontal ? part.x : part.y) + part.w);
      const z0 = Math.max(wall.z0, part.z0);
      const z1 = Math.min(wall.z1, part.z1 ?? part.z0 + part.h);
      if (to - from <= epsilon || z1 - z0 <= epsilon) return [];
      // Borrow only the void; the door/window panel is drawn by its owner.
      return [
        {
          ...opening,
          element: null,
          void: {
            ...part,
            x: horizontal ? from : part.x,
            y: horizontal ? part.y : from,
            w: to - from,
            z0,
            z1,
            h: z1 - z0,
          },
        },
      ];
    });
  },

  wallSolids(
    faces,
    roofs,
    roofOnly = false,
    undersideLimits = [],
    thickness = 0,
    basePlane,
  ) {
    // Roof footprints meet room wall axes. Include the outer half of the
    // wall without moving the roof slopes or changing the visible roof.
    const limits =
      roofOnly && thickness > 0
        ? roofs.map((roof) => ({
            ...roof,
            bounds: roof.bounds.map(([a, b, c, d]) => [
              a,
              b,
              c,
              d - (Math.hypot(a, b) * thickness) / 2,
            ]),
          }))
        : roofs;
    let solids = this.roofSolids(faces, limits, roofOnly);
    // Apply each object separately: the nearest underside wins in overlaps,
    // while wall portions outside its footprint keep their original height.
    undersideLimits.forEach((limit) => {
      const contact = this.wallContactLimit(limit, faces, thickness);
      solids = solids.flatMap((solid) => this.roofSolids(solid, [contact]));
    });
    if (basePlane)
      solids = solids
        .map((solid) =>
          this.clipSolid(solid, basePlane, true),
        )
        .filter((solid) => solid.length);
    return solids;
  },

  wallContactLimit(limit, faces, thickness) {
    let contact = limit;
    if ((limit.stairWallContact || limit.slabWallContact) && thickness > 0) {
      const vertices = faces.flat();
      const ranges = [0, 1].map((axis) => [
        Math.min(...vertices.map((point) => point[axis])),
        Math.max(...vertices.map((point) => point[axis])),
      ]);
      contact = {
        ...limit,
        bounds: limit.bounds.map((plane) => {
          const [a, b, c, d] = plane;
          const axis = a !== 0 && b === 0 ? 0 : b !== 0 && a === 0 ? 1 : -1;
          if (axis < 0 || c !== 0) return plane;
          const [low, high] = ranges[axis];
          if (high - low > thickness + 1e-8) return plane;
          const normal = axis === 0 ? a : b;
          const edge = -d / normal;
          // An overhead surface touching the side caps the whole thickness.
          // Keep the footprint unchanged along the length of the wall.
          if (edge <= low + 1e-8 || edge >= high - 1e-8) return plane;
          return [a, b, c, -normal * (normal > 0 ? high : low)];
        }),
      };
    }
    return contact;
  },

  slabPlanes(slab, part, padding = 0) {
    const { x, y, w, l } = part;
    return [
      [-1, 0, 0, x - padding],
      [1, 0, 0, -x - w - padding],
      [0, -1, 0, y - padding],
      [0, 1, 0, -y - l - padding],
      [0, 0, -1, slab.z - slab.thickness],
      [0, 0, 1, -slab.z],
    ];
  },

  subtractSlabs(solids, slabs = [], padding = 0) {
    let remaining = solids;
    for (const slab of slabs) {
      for (const part of slab.parts) {
        const planes = this.slabPlanes(slab, part, padding);
        remaining = remaining.flatMap((solid) => {
          // Avoid partitioning walls that merely touch a slab face.
          const insideParts = [solid];
          for (const plane of planes) {
            const inside = this.clipSolid(
              insideParts[insideParts.length - 1],
              plane,
            );
            if (!inside.length) return [solid];
            insideParts.push(inside);
          }
          const outside = [];
          for (let index = 0; index < planes.length; index += 1) {
            const inside = insideParts[index];
            const remainder = this.clipSolid(
              inside,
              planes[index],
              true,
            );
            if (remainder.length) outside.push(remainder);
          }
          return outside;
        });
      }
    }
    return remaining;
  },

  slabWallJunction(solids, slabs = [], thickness = 0) {
    const padding = thickness / 2;
    const extensions = [];
    // Slab footprints follow room axes. Complete their bearing through the
    // outer half of the wall, including walls that continue to a roof.
    for (const slab of slabs) {
      const candidates = [];
      const previous = [];
      for (const part of slab.parts) {
        const pieces = solids
          .map((solid) =>
            this.slabPlanes(slab, part, padding).reduce(
              (inside, plane) => this.clipSolid(inside, plane),
              solid,
            ),
          )
          .filter((inside) => inside.length);
        candidates.push(
          ...this.subtractSlabs(
            pieces,
            [{ ...slab, parts: previous }],
            padding,
          ),
        );
        previous.push(part);
      }
      const extra = this.subtractSlabs(candidates, slabs);
      if (extra.length) extensions.push({ slab, solids: extra });
    }
    return { walls: this.subtractSlabs(solids, slabs, padding), extensions };
  },

  terrainSolids(faces, reference, offset = { x: 0, y: 0 }) {
    if (!reference) return [faces];
    if (reference.grading?.profiles || reference.grading?.grid) {
      const points = faces.flat();
      const bounds = {
        x0: Math.min(...points.map((p) => p[0])),
        x1: Math.max(...points.map((p) => p[0])),
        y0: Math.min(...points.map((p) => p[1])),
        y1: Math.max(...points.map((p) => p[1])),
      };
      const mesh = FloorPlanTerrainGeometry.surface(reference, bounds, offset);
      const vertex = (index) => mesh.vertices.slice(index * 3, index * 3 + 3);
      const solids = [];
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const [a, b, c] = mesh.indices.slice(i, i + 3).map(vertex);
        const determinant =
          (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (Math.abs(determinant) < 1e-12) continue;
        const gx =
          ((b[2] - a[2]) * (c[1] - a[1]) - (c[2] - a[2]) * (b[1] - a[1])) /
          determinant;
        const gy =
          ((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) /
          determinant;
        const planes = [[gx, gy, -1, a[2] - gx * a[0] - gy * a[1]]];
        for (const [p, q] of [
          [a, b],
          [b, c],
          [c, a],
        ]) {
          const dx = q[0] - p[0],
            dy = q[1] - p[1];
          planes.push([dy, -dx, 0, dx * p[1] - dy * p[0]]);
        }
        const part = planes.reduce(
          (solid, plane) => (solid.length ? this.clipSolid(solid, plane) : []),
          faces,
        );
        if (part.length) solids.push(part);
      }
      return solids;
    }
    const axis = reference.grading?.axis ?? "y";
    const index = axis === "x" ? 0 : 1;
    const coordinates = faces.flat().map((point) => point[index]);
    const low = Math.min(...coordinates),
      high = Math.max(...coordinates);
    const breaks = [
      low,
      ...FloorPlanTerrainGeometry.breaks(reference, axis)
        .map((value) => value - offset[axis])
        .filter((value) => value > low && value < high),
      high,
    ];
    const elevation = (coordinate) =>
      FloorPlanTerrainGeometry.elevationAt(
        reference,
        offset.x + (axis === "x" ? coordinate : 0),
        offset.y + (axis === "y" ? coordinate : 0),
      );
    return breaks.slice(0, -1).flatMap((start, i) => {
      const end = breaks[i + 1];
      if (end - start <= 1e-9) return [];
      const z0 = elevation(start),
        z1 = elevation(end);
      if (z0 === null || z1 === null) return [faces];
      const gradient = (z1 - z0) / (end - start);
      const before = [0, 0, 0, start],
        after = [0, 0, 0, -end];
      before[index] = -1;
      after[index] = 1;
      const ground = [0, 0, -1, z0 - gradient * start];
      ground[index] = gradient;
      let part = faces;
      for (const plane of [before, after, ground]) {
        part = this.clipSolid(part, plane);
        if (!part.length) return [];
      }
      return [part];
    });
  },

  clipSolid(faces, plane, flip = false) {
    return FloorPlanGeometryOperations.clipSolid(faces, plane, flip);
  },

  roofParts(part, roofs, clip, roofOnly, splitSolid = null) {
    const split = (piece, planes) => {
      let inside = piece;
      const outside = [];
      for (const plane of planes) {
        let next;
        let remainder;
        if (splitSolid) {
          const split = splitSolid(inside, plane);
          next = split.inside;
          remainder = split.outside;
        } else {
          next = clip(inside, plane);
          if (!next.length) remainder = inside;
          else if (next === inside) remainder = [];
          else remainder = clip(inside, plane, true);
        }
        if (!next.length) {
          if (remainder.length) outside.push(remainder);
          inside = [];
          break;
        }
        if (next === inside && remainder === inside) continue;
        if (remainder.length) outside.push(remainder);
        inside = next;
      }
      return { inside, outside };
    };
    const result = [];
    const previous = [];
    let uncovered = [part];
    roofs.forEach((roof) => {
      const planes = [...roof.bounds, ...roof.slopes];
      const candidate = split(part, planes).inside;
      // Union the volumes below each roof. Subtract earlier volumes to avoid
      // duplicate faces and count overlapping coverage only once.
      let additions = candidate.length ? [candidate] : [];
      previous.forEach((earlier) => {
        additions = additions.flatMap((piece) => split(piece, earlier).outside);
      });
      result.push(...additions);
      previous.push(planes);
      uncovered = uncovered.flatMap(
        (piece) => split(piece, roof.bounds).outside,
      );
    });
    return roofOnly ? result : [...result, ...uncovered];
  },

  automaticWallSolids(
    makeFaces,
    nominalTop,
    limits,
    thickness,
    basePlane,
    roofs = [],
  ) {
    const nominal = makeFaces(nominalTop);
    const vertices = nominal.flat();
    const overlapsWall = (limit) =>
      limit.bounds.every(([a, b, c, d]) =>
        vertices.some(([x, y, z]) => a * x + b * y + c * z + d <= 1e-8),
      );
    const overheadLimits = limits
      .map((limit) => this.wallContactLimit(limit, nominal, thickness))
      .filter(overlapsWall);
    const overheadRoofs = roofs.filter(overlapsWall);
    const candidates = [...overheadLimits, ...overheadRoofs];
    if (!candidates.length)
      return this.wallSolids(nominal, [], false, [], thickness, basePlane);

    const top = Math.max(nominalTop, ...candidates.map((limit) => limit.peakZ));
    const covered = this.roofSolids(makeFaces(top), candidates, true);
    const uncovered = this.roofSolids(
      nominal,
      candidates.map((limit) => ({
        bounds: limit.bounds,
        slopes: [[0, 0, 1, Number.MAX_SAFE_INTEGER]],
      })),
    );
    // Intersect with the union below the roofs before applying separate solids.
    return [...covered, ...uncovered].flatMap((solid) =>
      this.wallSolids(
        solid,
        overheadRoofs,
        false,
        overheadLimits,
        thickness,
        basePlane,
      ),
    );
  },

  roofSolids(faces, roofs, roofOnly = false) {
    return this.roofParts(
      faces,
      roofs,
      (part, plane, flip) => this.clipSolid(part, plane, flip),
      roofOnly,
      (part, plane) => FloorPlanGeometryOperations.splitSolid(part, plane),
    );
  },

  boxFaces(x0, y0, z0, x1, y1, z1) {
    return FloorPlanGeometryOperations.boxFaces(x0, y0, z0, x1, y1, z1);
  },

  segmentKey(start, end, epsilon) {
    return [start, end]
      .map((point) =>
        point.map((value) => Math.round(value / epsilon)).join(","),
      )
      .sort()
      .join(":");
  },

  outlineSegments(solids) {
    const epsilon = 1e-7;
    const offset = 1e-5;
    const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
    const subtract = (a, b) => a.map((value, i) => value - b[i]);
    const add = (a, b, factor) => a.map((value, i) => value + b[i] * factor);
    const normalize = (vector) => {
      const length = Math.hypot(...vector);
      return length > epsilon ? vector.map((value) => value / length) : null;
    };
    const parts = solids.map((faces) =>
      faces.flatMap((face) => {
        const a = subtract(face[1], face[0]);
        let normal;
        for (let i = 2; i < face.length && !normal; i += 1) {
          const b = subtract(face[i], face[0]);
          normal = normalize([
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
          ]);
        }
        if (!normal) return [];
        const center = face[0].map(
          (_, axis) =>
            face.reduce((sum, point) => sum + point[axis], 0) / face.length,
        );
        return [{ face, normal, center, distance: -dot(normal, face[0]) }];
      }),
    );
    const faces = parts.flat();
    const contains = (part, point) =>
      part.every(
        ({ normal, distance }) => dot(normal, point) + distance <= epsilon,
      );
    const inUnion = (point) => parts.some((part) => contains(part, point));
    const result = [];
    const seen = new Set();
    faces.forEach(({ face }) => {
      face.forEach((from, index) => {
        const to = face[(index + 1) % face.length];
        const delta = subtract(to, from);
        const direction = normalize(delta);
        if (!direction) return;
        const cuts = [0, 1];
        faces.forEach(({ normal, distance }) => {
          const denominator = dot(normal, delta);
          if (Math.abs(denominator) <= epsilon) return;
          const t = -(dot(normal, from) + distance) / denominator;
          if (t > epsilon && t < 1 - epsilon) cuts.push(t);
        });
        cuts.sort((a, b) => a - b);
        for (let i = 0; i < cuts.length - 1; i += 1) {
          if (cuts[i + 1] - cuts[i] <= epsilon) continue;
          const start = add(from, delta, cuts[i]);
          const end = add(from, delta, cuts[i + 1]);
          const key = this.segmentKey(start, end, epsilon);
          if (seen.has(key)) continue;
          seen.add(key);
          const midpoint = add(from, delta, (cuts[i] + cuts[i + 1]) / 2);
          const normals = [];
          parts.forEach((part) => {
            part.forEach(({ normal, distance, center }) => {
              if (Math.abs(dot(normal, midpoint) + distance) > epsilon) return;
              const towardCenter = subtract(center, midpoint);
              const tangent = normalize(
                add(towardCenter, direction, -dot(towardCenter, direction)),
              );
              const sample = tangent
                ? add(midpoint, tangent, offset)
                : midpoint;
              // Probe just inside the face, so concave corners remain visible too.
              if (
                !contains(part, add(sample, normal, -offset)) ||
                inUnion(add(sample, normal, offset))
              )
                return;
              if (!normals.some((other) => dot(other, normal) > 0.999))
                normals.push(normal);
            });
          });
          if (
            normals.some((normal, j) =>
              normals
                .slice(j + 1)
                .some((other) => Math.abs(dot(normal, other)) < 0.999),
            )
          ) {
            result.push(start, end);
          }
        }
      });
    });
    return result;
  },

  elevationOutline(polygons) {
    const epsilon = 1e-7;
    const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
    const subtract = (a, b) => a.map((value, i) => value - b[i]);
    const at = (a, delta, t) => a.map((value, i) => value + delta[i] * t);
    const edges = polygons.flatMap((polygon) =>
      polygon.map((a, i) => [a, polygon[(i + 1) % polygon.length]]),
    );
    const contains = ([x, y]) =>
      polygons.some((polygon) => {
        let inside = false;
        polygon.forEach(([ax, ay], i) => {
          const [bx, by] = polygon[(i + 1) % polygon.length];
          if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
            inside = !inside;
        });
        return inside;
      });
    const seen = new Set();
    const result = [];
    edges.forEach(([a, b]) => {
      const delta = subtract(b, a);
      const length = Math.hypot(...delta);
      if (length < epsilon) return;
      const cuts = [0, 1];
      edges.forEach(([c, d]) => {
        const other = subtract(d, c);
        const denominator = cross(delta, other);
        const offset = subtract(c, a);
        if (Math.abs(denominator) > epsilon) {
          const t = cross(offset, other) / denominator;
          const u = cross(offset, delta) / denominator;
          if (
            t > epsilon &&
            t < 1 - epsilon &&
            u >= -epsilon &&
            u <= 1 + epsilon
          )
            cuts.push(t);
        } else if (Math.abs(cross(offset, delta)) < epsilon) {
          [c, d].forEach((point) => {
            const t =
              subtract(point, a).reduce(
                (sum, value, i) => sum + value * delta[i],
                0,
              ) /
              (length * length);
            if (t > epsilon && t < 1 - epsilon) cuts.push(t);
          });
        }
      });
      cuts.sort((x, y) => x - y);
      for (let i = 0; i < cuts.length - 1; i += 1) {
        if ((cuts[i + 1] - cuts[i]) * length < epsilon) continue;
        const midpoint = at(a, delta, (cuts[i] + cuts[i + 1]) / 2);
        const normal = [
          (-delta[1] / length) * 1e-6,
          (delta[0] / length) * 1e-6,
        ];
        if (
          contains(at(midpoint, normal, 1)) ===
          contains(at(midpoint, normal, -1))
        )
          continue;
        const start = at(a, delta, cuts[i]),
          end = at(a, delta, cuts[i + 1]);
        const key = this.segmentKey(start, end, epsilon);
        if (!seen.has(key)) {
          seen.add(key);
          result.push(start, end);
        }
      }
    });
    return result;
  },

  wallElevation(
    {
      from,
      to,
      thickness,
      baseStart,
      baseEnd,
      top,
      roofOnly,
      undersideLimits,
      basePlane,
      terrainReference,
      terrainOffset,
      sourceRoomIds,
      solids: preparedSolids,
    },
    roofs,
    side,
  ) {
    const dx = to[0] - from[0],
      dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);
    if (length <= 1e-9) return [];
    const ux = dx / length,
      uy = dy / length;
    const faces = this.boxFaces(
      0,
      -thickness / 2,
      baseStart,
      length,
      thickness / 2,
      top,
    ).map((face) =>
      face.map(([x, y, z]) => [
        from[0] + ux * x - uy * y,
        from[1] + uy * x + ux * y,
        z === baseStart && x === length ? baseEnd : z,
      ]),
    );
    const solids =
      preparedSolids ??
      this.wallSolids(
        faces,
        this.roofLimitsForWall(roofs, { sourceRoomIds }),
        roofOnly,
        undersideLimits,
        thickness,
        basePlane,
      );
    return this.projectWallSolids(
      solids,
      side,
      terrainReference,
      terrainOffset,
    );
  },

  projectWallSolids(solids, side, terrainReference, terrainOffset) {
    const visibleSolids = terrainReference
      ? solids.flatMap((solid) =>
          this.terrainSolids(solid, terrainReference, terrainOffset),
        )
      : solids;
    return visibleSolids.flatMap((solid) => {
      // A clipped piece is convex, so its orthographic silhouette is the hull
      // of its projected vertices, including both faces across the thickness.
      const points = solid
        .flat()
        .map(([x, y, z]) =>
          [side ? y : x, z].map((value) => Math.round(value * 1e8) / 1e8),
        )
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        .filter(
          (point, i, all) =>
            !i ||
            point.some(
              (value, axis) => Math.abs(value - all[i - 1][axis]) > 1e-9,
            ),
        );
      const cross = (a, b, c) =>
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const half = (vertices) => {
        const hull = [];
        vertices.forEach((point) => {
          while (
            hull.length > 1 &&
            cross(hull[hull.length - 2], hull[hull.length - 1], point) <= 1e-9
          )
            hull.pop();
          hull.push(point);
        });
        return hull.slice(0, -1);
      };
      const hull = [...half(points), ...half([...points].reverse())];
      return hull.length >= 3 ? [hull] : [];
    });
  },

  roofSection(polygon, from, to, roofs, roofOnly = false) {
    const clip = (points, plane, flip = false) => {
      const direction = flip ? -1 : 1;
      const distance = ([t, z]) =>
        direction *
        (plane[0] * (from[0] + (to[0] - from[0]) * t) +
          plane[1] * (from[1] + (to[1] - from[1]) * t) +
          plane[2] * z +
          plane[3]);
      if (!points.length) return [];
      const distances = points.map(distance);
      if (distances.every((value) => value <= 1e-9)) return points;
      if (distances.every((value) => value >= -1e-9)) return [];
      const result = [];
      points.forEach((point, i) => {
        const next = points[(i + 1) % points.length];
        const a = distances[i],
          b = distances[(i + 1) % points.length];
        if (a <= 1e-9) result.push(point);
        if ((a < -1e-9 && b > 1e-9) || (a > 1e-9 && b < -1e-9)) {
          result.push(
            point.map(
              (value, axis) => value + ((next[axis] - value) * a) / (a - b),
            ),
          );
        }
      });
      return result.length >= 3 ? result : [];
    };
    return this.roofParts(polygon, roofs, clip, roofOnly);
  },

  roofLimitsForWall(roofs, wall) {
    // An attached bay roof caps its own walls, not the taller house facade.
    return roofs.filter(
      (roof) => !roof.bayRoomId || wall.sourceRoomIds?.includes(roof.bayRoomId),
    );
  },
};

window.FloorPlanWallGeometry = FloorPlanWallGeometry;
