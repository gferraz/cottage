const FloorPlanWalls = {
  coincidentOpeningCuts(wall, openings) {
    const epsilon = 1e-8;
    const horizontal = Math.abs(wall.to[1] - wall.from[1]) < epsilon;
    const vertical = Math.abs(wall.to[0] - wall.from[0]) < epsilon;
    if (!horizontal && !vertical) return [];
    const axis = horizontal ? 0 : 1;
    const start = Math.min(wall.from[axis], wall.to[axis]);
    const end = Math.max(wall.from[axis], wall.to[axis]);
    const sourceId = wall.sourceWallId || wall.id;
    return openings.flatMap(opening => {
      if (opening.wallId === sourceId) return [];
      const part = opening.void || opening;
      if (part.diagonal || part.horizontal !== horizontal) return [];
      if (Math.abs((horizontal ? part.y : part.x) - wall.from[1 - axis]) > epsilon) return [];
      const from = Math.max(start, horizontal ? part.x : part.y);
      const to = Math.min(end, (horizontal ? part.x : part.y) + part.w);
      const z0 = Math.max(wall.z0, part.z0);
      const z1 = Math.min(wall.z1, part.z1 ?? part.z0 + part.h);
      if (to - from <= epsilon || z1 - z0 <= epsilon) return [];
      // Borrow only the void; the door/window panel is drawn by its owner.
      return [{ ...opening, element: null, void: { ...part,
        x: horizontal ? from : part.x, y: horizontal ? part.y : from,
        w: to - from, z0, z1, h: z1 - z0 } }];
    });
  },

  itemRoomBounds(plan, roomId, { ignoreStairId } = {}) {
    const room = plan.getRoomGeometry(roomId);
    const floor = plan.roomFloorConfigs.get(roomId);
    const limits = { x0: room.x0(), x1: room.x1(), y0: room.y0(), y1: room.y1() };
    const inset = { x0: 0, x1: 0, y0: 0, y1: 0 };
    const epsilon = 1e-8;
    const addSegment = (from, to, thickness) => {
      const vertical = Math.abs(from[0] - to[0]) < epsilon;
      const horizontal = Math.abs(from[1] - to[1]) < epsilon;
      if (!vertical && !horizontal) return;
      const axis = vertical ? 0 : 1;
      const along = 1 - axis;
      const low = axis === 0 ? "x0" : "y0";
      const high = axis === 0 ? "x1" : "y1";
      const alongLow = along === 0 ? limits.x0 : limits.y0;
      const alongHigh = along === 0 ? limits.x1 : limits.y1;
      if (Math.min(Math.max(from[along], to[along]), alongHigh) -
          Math.max(Math.min(from[along], to[along]), alongLow) <= epsilon) return;
      for (const key of [low, high]) {
        if (Math.abs(from[axis] - limits[key]) < epsilon)
          inset[key] = Math.max(inset[key], thickness / 2);
      }
    };
    // Include shared walls owned by neighbouring rooms, but never virtual walls.
    plan.roomDefinitions.forEach((definition, id) => {
      if (ignoreStairId && plan.stairDefinitions?.has(id)) return;
      if (ignoreStairId && FloorPlanStairPath.dependsOnStair(plan, definition, ignoreStairId)) return;
      if (plan.roomFloorConfigs.get(id) !== floor || plan.invalidRoomIds.has(id)) return;
      const geometry = plan.getRoomGeometry(id);
      const states = plan.normalizeWalls(definition.walls);
      const thickness = Number(plan.catalog.walls?.thickness ?? 0.12);
      const x0 = geometry.x0(), x1 = geometry.x1(), y0 = geometry.y0(), y1 = geometry.y1();
      const sides = {
        left: [[x0, y0], [x0, y1]], right: [[x1, y0], [x1, y1]],
        top: [[x0, y0], [x1, y0]], bottom: [[x0, y1], [x1, y1]],
      };
      for (const [side, points] of Object.entries(sides))
        if (states[side] === "solid") addSegment(...points, thickness);
    });
    // Resolve independent footprints directly, so references work even before
    // walls are rendered or while a wall is using an item as its height limit.
    const config = plan.currentConfig;
    for (const source of config.walls ?? []) {
      const definition = { ...(config.config?.walls ?? {}), ...source };
      if (ignoreStairId) {
        const stair = plan.stairDefinitions?.get(ignoreStairId);
        const ownIds = new Set([ignoreStairId, ...(stair?.parts ?? []).map(part => part.id)]);
        const references = JSON.stringify(source).match(/[A-Za-z_][\w-]*(?=\.)/g) ?? [];
        if (references.some(id => ownIds.has(id))) continue;
      }
      if (definition.scope && definition.scope !== floor?.id &&
          plan.roomFloorConfigs.get(definition.scope) !== floor) continue;
      const wall = plan.independentWalls?.get(source.id);
      if (wall && (wall.z1 <= Number(floor?.z0 ?? 0) + epsilon ||
          wall.z0 >= Number(floor?.z0 ?? 0) + Number(floor?.ceiling_height ?? 3))) continue;
      if (!wall) {
        // During preparation, a wall's height can depend on this very item.
        // Only evaluate independent floor/numeric levels at this point.
        const floorLevel = (value) => {
          if (value === undefined) return null;
          const ids = String(value).match(/[A-Za-z_][\w-]*(?=\.)/g) ?? [];
          if (ids.some((id) => !(config.floors ?? [config]).some((entry) => entry.id === id))) return null;
          return plan.resolve(value);
        };
        const top = floorLevel(this.topLevel(definition.top));
        const base = floorLevel(definition.base?.level);
        if (top !== null && top <= Number(floor?.z0 ?? 0) + epsilon) continue;
        if (base !== null && base >= Number(floor?.z0 ?? 0) + Number(floor?.ceiling_height ?? 3)) continue;
      }
      const points = definition.from !== undefined ? [definition.from, definition.to] : definition.path?.points;
      if (!points) continue;
      let origin = null;
      const resolved = points.map((point) => {
        const result = point.map((value) => plan.resolve(value, origin));
        origin = { x0: result[0], y0: result[1] };
        return result;
      });
      const thickness = Number(definition.thickness ?? plan.catalog.walls?.thickness ?? 0.12);
      resolved.slice(0, -1).forEach((point, index) => addSegment(point, resolved[index + 1], thickness));
    }
    const x = limits.x0 + inset.x0, y = limits.y0 + inset.y0;
    const w = limits.x1 - inset.x1 - x, l = limits.y1 - inset.y1 - y;
    if (w <= 0 || l <= 0) throw new Error(`Espessura das paredes elimina a área interna de ${roomId}`);
    const bounds = FloorPlanGeometryBox.fromValues({ x, y, w, l });
    bounds.area = () => room.geometryParts.reduce((total, part) => total +
      Math.max(0, Math.min(x + w, part.x + part.w) - Math.max(x, part.x)) *
      Math.max(0, Math.min(y + l, part.y + part.l) - Math.max(y, part.y)), 0);
    return bounds;
  },
  stairUndersidePlane(stair, offset = 0) {
    if (stair.type === "solid-flared") return [0, 0, 1, -stair.z0 + offset];
    const alongX = stair.stairAxis === "horizontal";
    const increasing = (stair.stairDirection !== "reverse") === (stair.stairRise !== "down");
    // With explicit risers the last rise belongs to the destination floor.
    // The inclined reference runs below the nosings of the actual treads.
    const height = stair.risers === undefined ? stair.h
      : stair.h - FloorPlanGeometry.stairSteps(stair).rise;
    const slope = height / (alongX ? stair.w : stair.l) * (increasing ? 1 : -1);
    const ax = alongX ? slope : 0, ay = alongX ? 0 : slope;
    const intercept = stair.z0 + (increasing ? 0 : height) - ax * stair.x - ay * stair.y - offset;
    return [-ax, -ay, 1, -intercept];
  },

  // Rectangular footprints and planes describing the underside of overhead
  // objects. Stair direction is resolved before building its inclined plane.
  topLevel(top) {
    if (typeof top === "number") return top;
    if (typeof top === "string" && !/^[A-Za-z_][\w-]*$/.test(top.trim())) return top;
    return top && typeof top === "object" && !Array.isArray(top) ? top.level : undefined;
  },

  undersideLimits(plan, top, padding = 0) {
    // IDs are the public format. Keep the former object form readable for
    // previously saved plans; "roofs" selects all roofs; "roof" is its legacy alias.
    if (["roofs", "roof"].includes(top) || this.topLevel(top) !== undefined) return [];
    if (typeof top === "string" || Array.isArray(top)) top = { under: top };
    if (!top || top.under === undefined) return [];
    const ids = Array.isArray(top.under) ? top.under : [top.under];
    const offset = plan.resolve(top.offset ?? 0);
    if (!ids.length || ids.some((id) => typeof id !== "string" || !id.trim()) ||
      !Number.isFinite(offset) || offset < 0) {
      throw new Error("O limite inferior precisa de referências e offset não negativo");
    }
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig ?? {}];
    const limits = ids.flatMap((id) => {
      const roof = [...(plan.currentConfig?.roofs ?? []), ...floors.flatMap((floor) =>
        (floor.roofs ?? []).map((entry) => ({ ...entry, floorId: floor.id })))].find((entry) => entry.id === id);
      if (roof) {
        const limits = this.roofLimits(plan, { ...plan.currentConfig, roofs: [roof],
          ...(plan.currentConfig?.floors ? { floors: floors.map((floor) => ({ ...floor, roofs: [] })) } : {}),
        });
        return limits.map((limit) => ({ ...limit, id, peakZ: limit.peakZ - offset,
          bounds: limit.bounds.map(([a, b, c, d]) => [a, b, c, d - Math.hypot(a, b) * padding]),
          slopes: limit.slopes.map(([a, b, c, d]) => [a, b, c, d + c * offset]) }));
      }
      const owner = plan.partOwners?.get(id);
      const room = plan.roomDefinitions?.get(owner ?? id);
      if (room?.parts && !owner) {
        return this.undersideLimits(plan, { under: room.parts.map((part) => part.id), offset }, padding);
      }
      const definition = owner ? room.parts.find((part) => part.id === id) : room;
      const floor = plan.roomFloorConfigs?.get(owner ?? id) ?? floors.find((entry) => (entry.rooms ?? []).includes(room)) ?? floors[0];
      let geometry;
      if (definition) {
        geometry = plan.normalizeGeometryAtFloor(definition, floor);
      } else {
        const itemFloor = floors.find((entry) => (entry.items ?? []).some((item) => item.id === id));
        const item = itemFloor?.items.find((entry) => entry.id === id);
        if (item) geometry = plan.normalizeGeometryAtFloor(plan.resolveItemType(item), itemFloor);
        else {
          const reference = plan.references?.get(id);
          if (!reference?.geometry) throw new Error(`Objeto superior desconhecido: ${id}`);
          const box = reference.geometry();
          geometry = { x: box.x0(), y: box.y0(), w: box.w(), l: box.l(), z0: box.z0(), h: box.h() };
        }
      }
      const { x, y, w, l, z0 } = geometry;
      if (![x, y, w, l, z0].every(Number.isFinite) || w <= 0 || l <= 0 ||
        Number(geometry.rotation ?? 0) % 360 !== 0) {
        throw new Error(`Objeto superior precisa de geometria retangular sem rotação: ${id}`);
      }
      const plane = String(geometry.classes ?? "").split(/\s+/).includes("stair-flight")
        ? this.stairUndersidePlane(geometry, offset)
        : [0, 0, 1, offset - z0];
      return [{
        id,
        stairFootprint: /\bstair-(flight|landing)\b/.test(geometry.classes ?? "") ? { x, y, w, l } : undefined,
        peakZ: Math.max(...[[x, y], [x + w, y], [x, y + l], [x + w, y + l]]
          .map(([px, py]) => -(plane[0] * px + plane[1] * py + plane[3]) / plane[2])),
        bounds: [[-1, 0, 0, x - padding], [1, 0, 0, -x - w - padding],
          [0, -1, 0, y - padding], [0, 1, 0, -y - l - padding]],
        slopes: [plane],
      }];
    });
    if (padding > 0) {
      const bounds = limits.map((limit) => limit.bounds.map((plane) => [...plane]));
      limits.forEach((limit, index) => {
        limit.bounds.forEach((plane, edge) => {
          const opposite = [1, 0, 3, 2][edge];
          const cross = edge < 2 ? 2 : 0;
          const shared = bounds.some((other, j) => j !== index &&
            Math.abs(bounds[index][edge][3] + other[opposite][3] + 2 * padding) < 1e-8 &&
            Math.min(-bounds[index][cross + 1][3], -other[cross + 1][3]) -
              Math.max(bounds[index][cross][3], other[cross][3]) > 2 * padding + 1e-8);
          // Extend only the outer perimeter across wall thickness. Extending
          // a slope through a shared landing edge creates a false dip.
          if (shared) plane[3] += padding;
        });
      });
    }
    return limits;
  },

  wallSolids(faces, roofs, roofOnly = false, undersideLimits = [], thickness = 0, basePlane) {
    // Roof footprints meet room wall axes. Include the outer half of the
    // wall without moving the roof slopes or changing the visible roof.
    const limits = roofOnly && thickness > 0 ? roofs.map((roof) => ({
      ...roof,
      bounds: roof.bounds.map(([a, b, c, d]) =>
        [a, b, c, d - Math.hypot(a, b) * thickness / 2]),
    })) : roofs;
    let solids = this.roofSolids(faces, limits, roofOnly);
    // Apply each object separately: the nearest underside wins in overlaps,
    // while wall portions outside its footprint keep their original height.
    undersideLimits.forEach((limit) => {
      let contact = limit;
      if ((limit.stairWallContact || limit.slabWallContact) && thickness > 0) {
        const vertices = faces.flat();
        const ranges = [0, 1].map(axis => [
          Math.min(...vertices.map(point => point[axis])),
          Math.max(...vertices.map(point => point[axis])),
        ]);
        contact = { ...limit, bounds: limit.bounds.map(plane => {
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
        }) };
      }
      solids = solids.flatMap((solid) => this.roofSolids(solid, [contact]));
    });
    if (basePlane) solids = solids.map((solid) => this.clipSolid(solid, basePlane.map(value => -value))).filter(solid => solid.length);
    return solids;
  },

  slabPlanes(slab, part, padding = 0) {
    const { x, y, w, l } = part;
    return [
      [-1, 0, 0, x - padding], [1, 0, 0, -x - w - padding],
      [0, -1, 0, y - padding], [0, 1, 0, -y - l - padding],
      [0, 0, -1, slab.z - slab.thickness], [0, 0, 1, -slab.z],
    ];
  },

  subtractSlabs(solids, slabs = [], padding = 0) {
    let remaining = solids;
    for (const slab of slabs) {
      for (const part of slab.parts) {
        const planes = this.slabPlanes(slab, part, padding);
        remaining = remaining.flatMap((solid) => {
          // Avoid partitioning walls that merely touch a slab face.
          if (!planes.reduce((inside, plane) => this.clipSolid(inside, plane), solid).length) return [solid];
          let inside = solid;
          const outside = [];
          for (const plane of planes) {
            const next = this.clipSolid(inside, plane);
            const remainder = this.clipSolid(inside, plane.map((value) => -value));
            if (remainder.length) outside.push(remainder);
            inside = next;
            if (!inside.length) break;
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
        const pieces = solids.map((solid) => this.slabPlanes(slab, part, padding)
          .reduce((inside, plane) => this.clipSolid(inside, plane), solid)).filter((inside) => inside.length);
        candidates.push(...this.subtractSlabs(pieces, [{ ...slab, parts: previous }], padding));
        previous.push(part);
      }
      const extra = this.subtractSlabs(candidates, slabs);
      if (extra.length) extensions.push({ slab, solids: extra });
    }
    return { walls: this.subtractSlabs(solids, slabs, padding), extensions };
  },

  overlappingStairLimits(plan, roomId, definition, part, padding = 0) {
    const targets = new Set([roomId]);
    const floorZ = part?.z0 ?? plan.getRoomGeometry(roomId).z0();
    if (part?.id) targets.add(FloorPlanOverlapAnalysis.partKey(roomId, part.id));
    const lowerTargets = plan.normalizeOverlapTargets(definition.overlaps);
    const ids = [];
    plan.roomDefinitions.forEach((upper, ownerId) => {
      if (ownerId === roomId || plan.invalidRoomIds.has(ownerId)) return;
      const candidates = upper.parts?.length ? upper.parts : [upper];
      candidates.forEach((candidate) => {
        const key = FloorPlanOverlapAnalysis.partKey(ownerId, candidate.id);
        const overlays = plan.normalizeOverlapTargets(candidate.overlays ?? upper.overlays);
        const independent = plan.stairDefinitions?.has(ownerId);
        if (!independent && !overlays.some((target) => targets.has(target))
          && !lowerTargets.includes(ownerId) && !lowerTargets.includes(key)) return;
        const geometry = plan.getRoomGeometry(ownerId).normalizedParts
          .find((entry) => entry.id === candidate.id);
        if (!geometry || geometry.z1 <= floorZ + 1e-8
          || !/\bstair-(flight|landing)\b/.test(geometry.classes ?? "")) return;
        if (independent) {
          const lower = part ?? plan.getRoomGeometry(roomId).nominalGeometry;
          if (!FloorPlanStairProjection.intersection(geometry, {
            x: lower.x - padding, y: lower.y - padding,
            w: lower.w + 2 * padding, l: lower.l + 2 * padding,
          })) return;
        }
        ids.push(upper.parts?.length ? candidate.id : ownerId);
      });
    });
    return ids.length ? this.undersideLimits(plan, ids, padding)
      .map(limit => ({ ...limit, stairWallContact: true })) : [];
  },

  // Trim the lower surface in strips at every terrain-profile break.
  terrainSolids(faces, reference, offset = { x: 0, y: 0 }) {
    if (!reference) return [faces];
    const axis = reference.grading?.axis ?? "y";
    const index = axis === "x" ? 0 : 1;
    const coordinates = faces.flat().map((point) => point[index]);
    const low = Math.min(...coordinates), high = Math.max(...coordinates);
    const breaks = [low, ...FloorPlanTerrainGeometry.breaks(reference, axis)
      .map((value) => value - offset[axis]).filter((value) => value > low && value < high), high];
    const elevation = (coordinate) => FloorPlanTerrainGeometry.elevationAt(reference,
      offset.x + (axis === "x" ? coordinate : 0),
      offset.y + (axis === "y" ? coordinate : 0));
    return breaks.slice(0, -1).flatMap((start, i) => {
      const end = breaks[i + 1];
      if (end - start <= 1e-9) return [];
      const z0 = elevation(start), z1 = elevation(end);
      if (z0 === null || z1 === null) return [faces];
      const gradient = (z1 - z0) / (end - start);
      const before = [0, 0, 0, start], after = [0, 0, 0, -end];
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

  // Clip a convex solid, closing the cut with a face ordered around its normal.
  clipSolid(faces, plane) {
    return FloorPlanGeometryOperations.clipSolid(faces, plane);
  },

  segmentKey(start, end, epsilon) {
    return [start, end].map((point) => point.map((value) => Math.round(value / epsilon)).join(",")).sort().join(":");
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
    const parts = solids.map((faces) => faces.flatMap((face) => {
      const a = subtract(face[1], face[0]);
      let normal;
      for (let i = 2; i < face.length && !normal; i += 1) {
        const b = subtract(face[i], face[0]);
        normal = normalize([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);
      }
      if (!normal) return [];
      const center = face[0].map((_, axis) => face.reduce((sum, point) => sum + point[axis], 0) / face.length);
      return [{ face, normal, center, distance: -dot(normal, face[0]) }];
    }));
    const faces = parts.flat();
    const contains = (part, point) => part.every(({ normal, distance }) => dot(normal, point) + distance <= epsilon);
    const inUnion = (point) => parts.some((part) => contains(part, point));
    const result = [];
    const seen = new Set();
    faces.forEach(({ face }) => face.forEach((from, index) => {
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
        parts.forEach((part) => part.forEach(({ normal, distance, center }) => {
          if (Math.abs(dot(normal, midpoint) + distance) > epsilon) return;
          const towardCenter = subtract(center, midpoint);
          const tangent = normalize(add(towardCenter, direction, -dot(towardCenter, direction)));
          const sample = tangent ? add(midpoint, tangent, offset) : midpoint;
          // Probe just inside the face, so concave corners remain visible too.
          if (!contains(part, add(sample, normal, -offset)) || inUnion(add(sample, normal, offset))) return;
          if (!normals.some((other) => dot(other, normal) > 0.999)) normals.push(normal);
        }));
        if (normals.some((normal, j) => normals.slice(j + 1).some((other) => Math.abs(dot(normal, other)) < 0.999))) {
          result.push(start, end);
        }
      }
    }));
    return result;
  },

  roofParts(part, roofs, clip, roofOnly) {
    const split = (piece, planes) => {
      let inside = piece;
      const outside = [];
      for (const plane of planes) {
        const next = clip(inside, plane);
        const remainder = clip(inside, plane.map((value) => -value));
        if (remainder.length && !(next === inside && remainder === inside)) outside.push(remainder);
        inside = next;
        if (!inside.length) break;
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
      uncovered = uncovered.flatMap((piece) => split(piece, roof.bounds).outside);
    });
    return roofOnly ? result : [...result, ...uncovered];
  },

  roofSolids(faces, roofs, roofOnly = false) {
    return this.roofParts(faces, roofs, (part, plane) => this.clipSolid(part, plane), roofOnly);
  },

  elevationOutline(polygons) {
    const epsilon = 1e-7;
    const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
    const subtract = (a, b) => a.map((value, i) => value - b[i]);
    const at = (a, delta, t) => a.map((value, i) => value + delta[i] * t);
    const edges = polygons.flatMap((polygon) => polygon.map((a, i) => [a, polygon[(i + 1) % polygon.length]]));
    const contains = ([x, y]) => polygons.some((polygon) => {
      let inside = false;
      polygon.forEach(([ax, ay], i) => {
        const [bx, by] = polygon[(i + 1) % polygon.length];
        if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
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
          if (t > epsilon && t < 1 - epsilon && u >= -epsilon && u <= 1 + epsilon) cuts.push(t);
        } else if (Math.abs(cross(offset, delta)) < epsilon) {
          [c, d].forEach((point) => {
            const t = subtract(point, a).reduce((sum, value, i) => sum + value * delta[i], 0) / (length * length);
            if (t > epsilon && t < 1 - epsilon) cuts.push(t);
          });
        }
      });
      cuts.sort((x, y) => x - y);
      for (let i = 0; i < cuts.length - 1; i += 1) {
        if ((cuts[i + 1] - cuts[i]) * length < epsilon) continue;
        const midpoint = at(a, delta, (cuts[i] + cuts[i + 1]) / 2);
        const normal = [-delta[1] / length * 1e-6, delta[0] / length * 1e-6];
        if (contains(at(midpoint, normal, 1)) === contains(at(midpoint, normal, -1))) continue;
        const start = at(a, delta, cuts[i]), end = at(a, delta, cuts[i + 1]);
        const key = this.segmentKey(start, end, epsilon);
        if (!seen.has(key)) { seen.add(key); result.push(start, end); }
      }
    });
    return result;
  },

  wallElevation({ from, to, thickness, baseStart, baseEnd, top, roofOnly, undersideLimits, basePlane, terrainReference, terrainOffset, sourceRoomIds }, roofs, side) {
    const dx = to[0] - from[0], dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);
    if (length <= 1e-9) return [];
    const ux = dx / length, uy = dy / length;
    const faces = this.boxFaces(0, -thickness / 2, baseStart, length, thickness / 2, top)
      .map((face) => face.map(([x, y, z]) => [
        from[0] + ux * x - uy * y,
        from[1] + uy * x + ux * y,
        z === baseStart && x === length ? baseEnd : z,
      ]));
    const solids = this.wallSolids(faces, this.roofLimitsForWall(roofs, { sourceRoomIds }), roofOnly, undersideLimits, thickness, basePlane);
    const visibleSolids = terrainReference ? solids.flatMap((solid) =>
      this.terrainSolids(solid, terrainReference, terrainOffset)) : solids;
    return visibleSolids.flatMap((solid) => {
      // A clipped piece is convex, so its orthographic silhouette is the hull
      // of its projected vertices, including both faces across the thickness.
      const points = solid.flat().map(([x, y, z]) => [side ? y : x, z]
        .map((value) => Math.round(value * 1e8) / 1e8))
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        .filter((point, i, all) => !i || point.some((value, axis) => Math.abs(value - all[i - 1][axis]) > 1e-9));
      const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const half = (vertices) => {
        const hull = [];
        vertices.forEach((point) => {
          while (hull.length > 1 && cross(hull[hull.length - 2], hull[hull.length - 1], point) <= 1e-9) hull.pop();
          hull.push(point);
        });
        return hull.slice(0, -1);
      };
      const hull = [...half(points), ...half([...points].reverse())];
      return hull.length >= 3 ? [hull] : [];
    });
  },

  roofSection(polygon, from, to, roofs, roofOnly = false) {
    const clip = (points, plane) => {
      const distance = ([t, z]) => plane[0] * (from[0] + (to[0] - from[0]) * t) +
        plane[1] * (from[1] + (to[1] - from[1]) * t) + plane[2] * z + plane[3];
      if (!points.length) return [];
      const distances = points.map(distance);
      if (distances.every((value) => value <= 1e-9)) return points;
      if (distances.every((value) => value >= -1e-9)) return [];
      const result = [];
      points.forEach((point, i) => {
        const next = points[(i + 1) % points.length];
        const a = distances[i], b = distances[(i + 1) % points.length];
        if (a <= 1e-9) result.push(point);
        if ((a < -1e-9 && b > 1e-9) || (a > 1e-9 && b < -1e-9)) {
          result.push(point.map((value, axis) => value + (next[axis] - value) * a / (a - b)));
        }
      });
      return result.length >= 3 ? result : [];
    };
    return this.roofParts(polygon, roofs, clip, roofOnly);
  },

  roofLimitsForWall(roofs, wall) {
    // An attached bay roof caps its own walls, not the taller house facade.
    return roofs.filter(roof => !roof.bayRoomId || wall.sourceRoomIds?.includes(roof.bayRoomId));
  },

  roofLimits(plan, config = null) {
    const roofs = config
      ? [...(config.roofs ?? []), ...(config.floors ?? []).flatMap((floor) =>
          (floor.roofs ?? []).map((roof) => ({ ...roof, floorId: floor.id }))) ]
      : plan.allRoofs ?? [];
    return roofs.flatMap((roof) => {
      if (roof.type === "bay-hip") {
        try {
          const { peakZ, bounds, slopes } = FloorPlanBayWindow.roofGeometry(plan, roof, false);
          return [{ peakZ, bounds, slopes, bayRoomId: roof.bayRoomId }];
        } catch { return []; }
      }
      if (roof.type === "shed") {
        try {
          const { peakZ, bounds, slopes } = FloorPlanRoofGeometry.shedGeometry(plan, roof, false);
          return [{ peakZ, bounds, slopes }];
        } catch { return []; }
      }
      if (roof.type !== "gable" || !["longitudinal", "transverse"].includes(roof.orientation)) return [];
      try {
        const { peakZ, bounds, slopes, x0, x1, y0, y1, pitchTangent, z0 } =
          FloorPlanRoofGeometry.gableGeometry(plan, roof, { includeEaves: false });
        if (![x0, x1, y0, y1, pitchTangent, z0].every(Number.isFinite) || pitchTangent < 0) return [];
        return [{ peakZ, bounds, slopes }];
      } catch {
        return [];
      }
    });
  },

  boxFaces(x0, y0, z0, x1, y1, z1) {
    return FloorPlanGeometryOperations.boxFaces(x0, y0, z0, x1, y1, z1);
  },

  insetStairWallPath(points, footprints, thickness, alignment = "inside", inset = 0) {
    const epsilon = 1e-7;
    const contains = (x, y) => footprints.some(box =>
      x > box.x + epsilon && x < box.x + box.w - epsilon &&
      y > box.y + epsilon && y < box.y + box.l - epsilon);
    const segments = points.slice(0, -1).map((from, index) => {
      const to = points[index + 1];
      const axis = Math.abs(from[0] - to[0]) < epsilon ? 0
        : Math.abs(from[1] - to[1]) < epsilon ? 1 : -1;
      if (axis < 0) return null;
      const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      const positive = [...middle], negative = [...middle];
      positive[axis] += epsilon * 10;
      negative[axis] -= epsilon * 10;
      const plus = contains(...positive), minus = contains(...negative);
      const offset = { inside: thickness / 2, center: 0, outside: -thickness / 2 }[alignment] + inset;
      const shift = plus === minus ? 0 : (plus ? 1 : -1) * offset;
      return { axis, coordinate: from[axis] + shift };
    });
    // Offset adjoining segments together so their corner stays closed.
    return points.map((point, index) => {
      const result = [...point];
      for (const segment of [segments[index - 1], segments[index]]) {
        if (segment) result[segment.axis] = segment.coordinate;
      }
      return result;
    });
  },

  wallSegment(wall, from, to) {
    const dx = to[0] - from[0], dy = to[1] - from[1];
    if (wall.stairFootprints?.length || Math.hypot(dx, dy) <= 1e-9 ||
        (Math.abs(dx) > 1e-9 && Math.abs(dy) > 1e-9)) return [from, to];
    const offset = wall.thickness / 2;
    const sx = Math.sign(dx) * offset, sy = Math.sign(dy) * offset;
    return [[from[0] - sx, from[1] - sy], [to[0] + sx, to[1] + sy]];
  },

  geometryParts(wall) {
    const epsilon = 1e-9;
    return wall.path.points.slice(0, -1).flatMap((point, index) => {
      const [from, to] = this.wallSegment(wall, point, wall.path.points[index + 1]);
      const horizontal = Math.abs(from[1] - to[1]) <= epsilon;
      const vertical = Math.abs(from[0] - to[0]) <= epsilon;
      if (!horizontal && !vertical) {
        return [{
          id: `${wall.id}-segment-${index + 1}`,
          sourceWallId: wall.id,
          base: wall.base,
          pathSegment: index,
          axis: "path",
          from: [from[0], from[1], wall.baseZ],
          to: [to[0], to[1], wall.baseZ],
          thickness: wall.thickness,
          z0: wall.baseZ,
          z1: wall.topZ,
          h: wall.h,
        }];
      }

      const axis = horizontal ? "x" : "y";
      const start = horizontal
        ? Math.min(from[0], to[0])
        : Math.min(from[1], to[1]);
      const end = horizontal
        ? Math.max(from[0], to[0])
        : Math.max(from[1], to[1]);
      const length = end - start;
      if (length <= epsilon) return [];
      const x = horizontal ? start : from[0] - wall.thickness / 2;
      const y = horizontal ? from[1] - wall.thickness / 2 : start;
      const width = horizontal ? length : wall.thickness;
      const depth = horizontal ? wall.thickness : length;
      const center = horizontal ? from[1] : from[0];
      return [{
        id: `${wall.id}-segment-${index + 1}`,
        sourceWallId: wall.id,
        base: wall.base,
        pathSegment: index,
        axis,
        from: horizontal
          ? [start, center, wall.baseZ]
          : [center, start, wall.baseZ],
        to: horizontal
          ? [end, center, wall.baseZ]
          : [center, end, wall.baseZ],
        pos: [x, y, wall.baseZ],
        size: [width, depth, wall.h],
        thickness: wall.thickness,
        z0: wall.baseZ,
        z1: wall.topZ,
        h: wall.h,
        color: wall.color,
      }];
    });
  },

  resolveRoomSide(plan, roomId, side, opening) {
    const roomWalls = [...plan.walls.values()].filter((wall) =>
      wall.sourceSides.some(
        (source) => source.roomId === roomId && source.side === side,
      ),
    );
    const epsilon = 1e-7;
    const coversOpening = (wall, axis, from, to, coordinate) => {
      const alongStart = axis === "x" ? from[0] : from[1];
      const alongEnd = axis === "x" ? to[0] : to[1];
      const openingStart = axis === "x" ? opening.x : opening.y;
      const openingEnd = openingStart + opening.w;
      const openingCoordinate = axis === "x" ? opening.y : opening.x;
      return (
        Math.abs(openingCoordinate - coordinate) <= Math.max(epsilon, wall.thickness / 2) &&
        openingStart >= Math.min(alongStart, alongEnd) - epsilon &&
        openingEnd <= Math.max(alongStart, alongEnd) + epsilon &&
        opening.z0 >= wall.z0 - epsilon &&
        opening.z0 + opening.h <= wall.z1 + epsilon
      );
    };

    const independentCandidates = [];
    const room = plan.rooms.get(roomId);
    const horizontalSide = side === "top" || side === "bottom";
    const axis = horizontalSide ? "x" : "y";
    const sideCoordinate = side === "top" ? room?.y0() : side === "bottom" ? room?.y1() : side === "left" ? room?.x0() : room?.x1();
    plan.independentWalls?.forEach((wall) => {
      const roomFloorId = plan.roomFloorConfigs?.get(roomId)?.id;
      if (wall.scopeFloorId && roomFloorId && wall.scopeFloorId !== roomFloorId) return;
      const points = wall.path?.points ?? [];
      for (let index = 0; index < points.length - 1; index += 1) {
        const from = points[index];
        const to = points[index + 1];
        const horizontal = Math.abs(to[1] - from[1]) <= epsilon;
        const vertical = Math.abs(to[0] - from[0]) <= epsilon;
        if (!horizontal && !vertical) continue;
        const segmentAxis = horizontal ? "x" : "y";
        if (segmentAxis !== axis) continue;
        const coordinate = axis === "x" ? from[1] : from[0];
        const sideStart = axis === "x" ? room?.x0() : room?.y0();
        const sideEnd = axis === "x" ? room?.x1() : room?.y1();
        const segmentStart = axis === "x" ? from[0] : from[1];
        const segmentEnd = axis === "x" ? to[0] : to[1];
        if (
          Math.abs(coordinate - sideCoordinate) > Math.max(epsilon, wall.thickness / 2) ||
          Math.min(Math.max(segmentStart, segmentEnd), sideEnd) -
            Math.max(Math.min(segmentStart, segmentEnd), sideStart) <= epsilon ||
          !coversOpening(wall, axis, from, to, coordinate)
        ) continue;
        independentCandidates.push({
          ...wall,
          id: wall.id,
          sourceWallId: wall.id,
          pathSegment: index,
          axis,
          from: axis === "x"
            ? [Math.min(from[0], to[0]), coordinate, wall.z0]
            : [coordinate, Math.min(from[1], to[1]), wall.z0],
          to: axis === "x"
            ? [Math.max(from[0], to[0]), coordinate, wall.z0]
            : [coordinate, Math.max(from[1], to[1]), wall.z0],
          z1: wall.topZ,
        });
      }
    });

    if (independentCandidates.length === 1) return independentCandidates[0];
    if (independentCandidates.length > 1) {
      throw new Error(`A abertura ${opening.id} encontra mais de uma parede independente em ${roomId}.${side}`);
    }

    // A shared boundary may be declared only by the neighboring room.
    if (roomWalls.length === 0 && room) {
      const sharedWalls = [...plan.walls.values()].filter((wall) =>
        wall.axis === axis &&
        Math.abs((axis === "x" ? wall.from[1] : wall.from[0]) - sideCoordinate) <= epsilon &&
        coversOpening(wall, axis, wall.from, wall.to, sideCoordinate),
      );
      if (sharedWalls.length === 1) return sharedWalls[0];
      if (sharedWalls.length > 1) {
        throw new Error(`Mais de uma parede corresponde a ${roomId}.${side}`);
      }
    }

    if (roomWalls.length !== 1) {
      throw new Error(
        roomWalls.length === 0
          ? `Nenhuma parede corresponde a ${roomId}.${side}`
          : `Mais de uma parede corresponde a ${roomId}.${side}`,
      );
    }
    const [wall] = roomWalls;
    if (!coversOpening(wall, wall.axis, wall.from, wall.to, wall.axis === "x" ? wall.from[1] : wall.from[0])) {
      throw new Error(`A abertura está fora dos limites geométricos da parede ${wall.id}`);
    }
    return wall;
  },

  planPartsOutsideStairs(part, wall, visibleStairPartIds) {
    const axis = wall.axis === "x" ? 0 : 1;
    const cross = 1 - axis;
    let intervals = [[part.pos[axis], part.pos[axis] + part.size[axis]]];
    for (const limit of wall.undersideLimits ?? []) {
      const box = limit.stairFootprint;
      if (!box || !visibleStairPartIds.has(limit.id)) continue;
      const start = [box.x, box.y], size = [box.w, box.l];
      if (part.pos[cross] >= start[cross] + size[cross] - 1e-9 ||
          part.pos[cross] + part.size[cross] <= start[cross] + 1e-9) continue;
      const cutStart = start[axis], cutEnd = cutStart + size[axis];
      intervals = intervals.flatMap(([a, b]) => {
        if (cutEnd <= a + 1e-9 || cutStart >= b - 1e-9) return [[a, b]];
        return [[a, Math.min(b, cutStart)], [Math.max(a, cutEnd), b]]
          .filter(([left, right]) => right - left > 1e-9);
      });
    }
    return intervals.map(([a, b]) => {
      const pos = [...part.pos], size = [...part.size];
      pos[axis] = a;
      size[axis] = b - a;
      return { ...part, pos, size };
    });
  },

  spanningPlanParts(wall, floorZ, roofs) {
    if (wall.z0 >= floorZ - 1e-9 || wall.z1 <= floorZ + 1e-9) return [];
    const [x, y] = wall.pos;
    const [w, l] = wall.size;
    const solids = this.wallSolids(
      this.boxFaces(x, y, floorZ, x + w, y + l, wall.z1),
      this.roofLimitsForWall(roofs, wall), wall.roofOnly, wall.undersideLimits, wall.thickness, wall.basePlane,
    );
    const axis = wall.axis === "x" ? 0 : 1;
    const intervals = solids.filter((solid) => solid.flat().some((point) => point[2] > floorZ + 1e-9))
      .map((solid) => {
        const values = solid.flat().map((point) => point[axis]);
        return [Math.min(...values), Math.max(...values)];
      }).sort((a, b) => a[0] - b[0]);
    const merged = [];
    intervals.forEach(([start, end]) => {
      const last = merged.at(-1);
      if (last && start <= last[1] + 1e-9) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    });
    return merged.map(([start, end]) => {
      const pos = [x, y, floorZ];
      const size = [w, l, wall.z1 - floorZ];
      pos[axis] = start;
      size[axis] = end - start;
      return { pos, size };
    });
  },

  renderIndependentWalls(plan) {
    plan.wallElements = [];
    if (plan.selectedFloorIds?.size === 0) return;
    plan.independentWalls.forEach((wall) => {
      if (wall.scopeFloorId && (plan.selectedFloorIds ? !plan.selectedFloorIds.has(String(wall.scopeFloorId))
        : !plan.showAllFloors && wall.scopeFloorId !== plan.currentFloorId)) return;
      const floors = plan.currentConfig?.floors ?? (plan.currentConfig ? [plan.currentConfig] : []);
      const visibleFloors = floors.filter((floor) => wall.scopeFloorId
        ? floor.id === wall.scopeFloorId
        : plan.selectedFloorIds ? plan.selectedFloorIds.has(String(floor.id))
          : plan.showAllFloors || floor.id === plan.currentFloorId);
      // Walls ending at the floor (such as the terrain plinth) are below
      // the plan cut and must not paint over the walls above that floor.
      if (visibleFloors.length && visibleFloors.every((floor) =>
        wall.z1 <= plan.resolve(floor.z0 ?? 0) + 1e-9)) return;
      const points = wall.path.points;
      points.slice(0, -1).forEach((point, index) => {
        const [[x0, y0], [x1, y1]] = this.wallSegment(wall, point, points[index + 1]);
        const length = Math.hypot(x1 - x0, y1 - y0);
        if (length <= 1e-9) return;
        const element = plan.add({
          id: `${wall.id}-segment-${index + 1}`,
          title: `Muro: ${wall.id}`,
          label: "",
          color: wall.color,
          pos: [
            (x0 + x1) / 2 - length / 2,
            (y0 + y1) / 2 - wall.thickness / 2,
            wall.z0,
          ],
          size: [length, wall.thickness, wall.h],
          classes: `plan-wall independent-wall${wall.stairFootprints?.length ? " wall-under-stair" : ""}`,
          showLabel: false,
        });
        element.style.transform = `rotate(${Math.atan2(y1 - y0, x1 - x0)}rad)`;
        element.style.transformOrigin = "center";
        element.dataset.wallId = wall.id;
        plan.wallElements.push(element);
      });
    });
  },

  overheadSlabLimits(plan, floors, floorZ) {
    return floors.filter(floor => Number(floor.z0) > floorZ + 1e-8).flatMap(floor => {
      const slabs = FloorPlanOpenings.slabDefinitions(floor) ?? [{ thickness: 0.15 }];
      return slabs.flatMap(slab => {
        const z = Number(floor.z0) - Number(slab.thickness ?? 0.15);
        if (z <= floorZ + 1e-8) return [];
        return (floor.rooms ?? []).flatMap(room => {
          const isStair = part => /\bstair-(flight|landing)\b/.test(part.classes ?? "");
          if (isStair(room) || (room.parts?.length && room.parts.every(isStair))) return [];
          return (plan.getRoomGeometry(room.id)?.geometryParts ?? []).map(({ x, y, w, l }) => ({
            peakZ: z,
            slabWallContact: true,
            // Keep room dividers exact along the wall. wallSolids extends
            // contact only across its thickness, never into an adjacent room.
            bounds: [[-1, 0, 0, x], [1, 0, 0, -x - w],
              [0, -1, 0, y], [0, 1, 0, -y - l]],
            slopes: [[0, 0, 1, -z]],
          }));
        });
      });
    });
  },

  normalizeRoomWalls(plan, config) {
    plan.walls = new Map();
    plan.independentWalls = new Map();
    const floors = config.floors ?? [config];
    const roomFloors = new Map();
    floors.forEach((floor) => {
      (floor.rooms ?? []).forEach((room) => roomFloors.set(room.id, floor));
    });
    const thickness = Number(plan.catalog.walls?.thickness ?? 0.12);
    if (!Number.isFinite(thickness) || thickness <= 0) {
      plan.errors.push({
        category: "wall",
        message: "A espessura padrão de parede precisa ser um número positivo",
      });
      return;
    }

    const roomVolumes = [];
    const signatures = new Map();
    const wallSources = [];
    plan.roomDefinitions.forEach((definition, roomId) => {
      wallSources.push({ definition, roomId });
      if (plan.invalidRoomIds.has(roomId) || !definition.parts?.length) return;
      const geometry = plan.getRoomGeometry(roomId);
      for (const part of geometry.normalizedParts) {
        if (part.walls === undefined) continue;
        wallSources.push({ roomId, part, definition: { ...definition, ...part,
          walls: part.walls, top: part.top ?? definition.top } });
      }
    });
    wallSources.forEach(({ definition, roomId, part }) => {
      if (plan.invalidRoomIds.has(roomId)) return;
      const floor = plan.roomFloorConfigs?.get(roomId) ?? roomFloors.get(roomId) ?? floors[0] ?? {};
      try {
        const geometry = part ? FloorPlanGeometryBox.fromGeometry(part) : plan.getRoomGeometry(roomId);
        const floorZ0 = Number(part?.z0 ?? floor.z0 ?? 0);
        const configuredMaxHeight = Number(floor.ceiling_height ?? floor.wall_max_height);
        const floorHeight = configuredMaxHeight;
        const explicitHeight = Number(geometry.h());
        let height = explicitHeight > 0 ? explicitHeight : floorHeight;
        const undersideLimits = this.undersideLimits(plan, definition.top, thickness / 2);
        if (definition.top === undefined || ["roofs", "roof"].includes(definition.top))
          undersideLimits.push(...this.overlappingStairLimits(plan, roomId, definition, part, thickness / 2));
        if (undersideLimits.length) height = Math.max(height, ...undersideLimits.map((limit) => limit.peakZ - floorZ0));
        if (definition.top === undefined && !(explicitHeight > 0))
          undersideLimits.push(...this.overheadSlabLimits(plan, floors, floorZ0));
        const roofOnly = ["roofs", "roof"].includes(definition.top);
        if (roofOnly) {
          const limits = this.roofLimits(plan, config);
          if (!limits.length) throw new Error('A parede com top: "roofs" precisa de um telhado válido');
          height = Math.max(...limits.map((roof) => roof.peakZ)) - floorZ0;
        } else if (this.topLevel(definition.top) !== undefined) {
          height = plan.resolve(this.topLevel(definition.top)) - floorZ0;
        }
        const roomBounds = [
          geometry.x0(),
          geometry.x1(),
          geometry.y0(),
          geometry.y1(),
          floorZ0,
          height,
        ];
        if (
          !roomBounds.every(Number.isFinite) ||
          geometry.x1() <= geometry.x0() ||
          geometry.y1() <= geometry.y0() ||
          height <= 0
        ) {
          throw new Error(`Não foi possível determinar o volume vertical do cômodo ${roomId}`);
        }
        if (!part) roomVolumes.push({
          id: roomId,
          outdoor: definition.classes?.split(/\s+/).includes("outdoor"),
          x0: geometry.x0(),
          x1: geometry.x1(),
          y0: geometry.y0(),
          y1: geometry.y1(),
          z0: floorZ0,
          z1: floorZ0 + height,
        });

        if (window.FloorPlanBayWindow?.isBay(definition)) {
          FloorPlanBayWindow.walls(plan, definition, geometry.normalizedParts[0], height, thickness)
            .forEach(wall => plan.walls.set(wall.id, wall));
          return;
        }
        const wallStates = plan.normalizeWalls(definition.walls);
        ["top", "right", "bottom", "left"].forEach((side) => {
          const state = wallStates[side];
          if (state !== "solid" && state !== "virtual") return;
          const alongX = side === "top" || side === "bottom";
          const stairInset = /\bstair-(flight|landing)\b/.test(definition.classes ?? "") ? thickness / 2 : 0;
          const centerX = alongX
            ? null
            : side === "left" ? geometry.x0() + stairInset : geometry.x1() - stairInset;
          const centerY = alongX
            ? side === "top" ? geometry.y0() + stairInset : geometry.y1() - stairInset
            : null;
          const x = alongX
            ? geometry.x0()
            : centerX - thickness / 2;
          const y = alongX
            ? centerY - thickness / 2
            : geometry.y0();
          const w = alongX ? geometry.x1() - geometry.x0() : thickness;
          const l = alongX ? thickness : geometry.y1() - geometry.y0();
          const from = alongX
            ? [geometry.x0(), centerY, floorZ0]
            : [centerX, geometry.y0(), floorZ0];
          const to = alongX
            ? [geometry.x1(), centerY, floorZ0]
            : [centerX, geometry.y1(), floorZ0];
          const wallId = `${part ? `${roomId}.${part.id}` : roomId}-${side}`;
          const signature = [
            alongX ? "x" : "y",
            x,
            y,
            w,
            l,
            floorZ0,
            height,
            thickness,
            /\bstair-flight\b/.test(definition.classes ?? "") ? wallId : "",
          ]
            .map((value) => typeof value === "number" ? value.toFixed(6) : value)
            .join(":");
          const existing = signatures.get(signature);
          if (existing) {
            existing.undersideLimits.push(...undersideLimits);
            if (existing.state !== state) {
              plan.errors.push({
                category: "wall",
                id: wallId,
                opening: definition,
                message: `Definições de parede coincidentes têm estados diferentes: ${existing.id} e ${wallId}`,
              });
            }
            if (!existing.sourceRoomIds.includes(roomId))
              existing.sourceRoomIds.push(roomId);
            existing.sourceSides.push({ roomId, side, ...(part ? { partId: part.id } : {}) });
            return;
          }
          if (plan.references.has(wallId)) {
            plan.errors.push({
              category: "wall",
              id: wallId,
              opening: definition,
              message: `ID global duplicado para parede derivada: ${wallId}`,
            });
            return;
          }
          const wall = {
            id: wallId,
            type: "wall",
            color: config.config?.walls?.color,
            sourceRoomIds: [roomId],
            sourceSides: [{ roomId, side, ...(part ? { partId: part.id } : {}) }],
            state,
            axis: alongX ? "x" : "y",
            from,
            to,
            pos: [x, y, floorZ0],
            size: [w, l, height],
            x,
            y,
            w,
            l,
            z0: floorZ0,
            z1: floorZ0 + height,
            h: height,
            thickness,
            basePlane: /\bstair-flight\b/.test(definition.classes ?? "")
              ? this.stairUndersidePlane(part ?? plan.normalizeGeometryAtFloor(definition, floor)) : undefined,
            undersideLimits: [...undersideLimits],
            roofOnly,
            touchedRoomIds: [],
            signature,
          };
          signatures.set(signature, wall);
          plan.walls.set(wallId, wall);
        });
      } catch (error) {
        plan.errors.push({
          category: "wall",
          id: roomId,
          opening: definition,
          message: error.message,
        });
      }
    });

    const epsilon = 1e-9;
    plan.walls.forEach((wall) => {
      const [x0, y0, z0] = wall.pos;
      const [w, l, h] = wall.size;
      const x1 = x0 + w;
      const y1 = y0 + l;
      const z1 = z0 + h;
      wall.touchedRoomIds = roomVolumes
        .filter((room) =>
          Math.min(x1, room.x1) - Math.max(x0, room.x0) > epsilon &&
          Math.min(y1, room.y1) - Math.max(y0, room.y0) > epsilon &&
          Math.min(z1, room.z1) - Math.max(z0, room.z0) > epsilon,
        )
        .map((room) => room.id);
      wall.adjacentEnclosedRoomIds = roomVolumes
        .filter((room) =>
          !room.outdoor &&
          Math.min(x1, room.x1) - Math.max(x0, room.x0) > epsilon &&
          Math.min(y1, room.y1) - Math.max(y0, room.y0) > epsilon &&
          Math.min(z1, room.z1) - Math.max(z0, room.z0) > epsilon,
        )
        .map((room) => room.id);
      if (!wall.touchedRoomIds.length) {
        plan.errors.push({
          category: "wall",
          id: wall.id,
          message: "A parede derivada não toca nenhum volume de cômodo",
        });
      }
      FloorPlanGeometryBox.attach(wall, { label: wall.id });
      plan.references.set(wall.id, wall);
    });

    const groundLevel = Number(floors[0]?.z0 ?? 0);
    const terrainElevations = [...Object.values(config.terrain?.corners ?? {}), ...(config.terrain?.grading?.profile ?? [])]
      .map((corner) => Number(corner.z))
      .filter(Number.isFinite);
    const terrainMinimumZ = Math.min(groundLevel, ...terrainElevations);
    const roofLimits = this.roofLimits(plan, config);
    (config.walls ?? []).forEach((definition) => {
      try {
        const defaults = config.config?.walls ?? {};
        definition = { ...definition };
        for (const key of ["base", "top", "thickness", "color"]) {
          if (definition[key] === undefined && defaults[key] !== undefined) {
            definition[key] = defaults[key];
          }
        }
        if (!definition.id) throw new Error("Parede independente precisa de id");
        if (FloorPlanValidation.isReservedId(definition.id)) {
          throw new Error(`ID reservado: ${definition.id}`);
        }
        if (plan.references.has(definition.id) &&
          plan.references.get(definition.id) !== plan.wallReferences?.get(definition.id)) {
          throw new Error(`ID global duplicado: ${definition.id}`);
        }
        let scopeFields = {};
        if (definition.scope !== undefined) {
          if (typeof definition.scope !== "string" || !definition.scope.trim()) {
            throw new Error("scope da parede precisa ser o ID de um piso ou cômodo");
          }
          const scope = definition.scope.trim();
          const scopeFloor = floors.find((floor) => floor.id === scope);
          const roomFloor = roomFloors.get(scope);
          if (!scopeFloor && !roomFloor) {
            throw new Error(`Escopo inexistente: ${scope}. Informe o ID de um piso ou cômodo`);
          }
          if (scopeFloor && roomFloor) throw new Error(`Escopo ambíguo: ${scope} identifica um piso e um cômodo`);
          scopeFields = {
            scope,
            scopeType: scopeFloor ? "floor" : "room",
            scopeFloorId: (scopeFloor ?? roomFloor).id,
            ...(roomFloor ? { scopeRoomId: scope } : {}),
          };
        }
        const hasEndpoints = definition.from !== undefined || definition.to !== undefined;
        if (hasEndpoints && definition.path !== undefined) {
          throw new Error("Use from/to ou path.points para definir a parede, sem combinar os dois formatos");
        }
        const pointSource = hasEndpoints ? "from/to" : "path.points";
        const points = hasEndpoints ? [definition.from, definition.to] : definition.path?.points;
        if (!Array.isArray(points) || points.length < 2) {
          throw new Error("Parede independente precisa de from/to ou path.points com ao menos dois pontos");
        }
        let localOrigin = null;
        let resolvedPoints = points.map((point) => {
          if (!Array.isArray(point) || point.length !== 2) {
            throw new Error(`Cada ponto de ${pointSource} precisa ser [x, y]`);
          }
          const resolved = point.map((value) => plan.resolve(value, localOrigin));
          if (!resolved.every(Number.isFinite)) {
            throw new Error(`As coordenadas de ${pointSource} precisam ser numéricas`);
          }
          localOrigin = { x0: resolved[0], y0: resolved[1] };
          return resolved;
        });
        const thickness = Number(
          definition.thickness ?? plan.catalog.walls?.thickness ?? 0.12,
        );
        const baseDefinition = definition.base ?? "terrain";
        const base = baseDefinition === "terrain" ? "terrain" : "level";
        const baseZ = base === "terrain"
          ? terrainMinimumZ
          : plan.resolve(typeof baseDefinition === "object" ? baseDefinition?.level : baseDefinition);
        const roofOnly = ["roofs", "roof"].includes(definition.top);
        const undersideLimits = this.undersideLimits(plan, definition.top, thickness / 2);
        const stairFootprints = undersideLimits.map(limit => limit.stairFootprint).filter(Boolean);
        const underStair = stairFootprints.length === undersideLimits.length && stairFootprints.length > 0;
        const alignment = definition.alignment ?? (underStair ? "inside" : "center");
        const inset = plan.resolve(definition.inset ?? 0);
        if (!["inside", "center", "outside"].includes(alignment)) throw new Error("alignment precisa ser inside, center ou outside");
        if (!Number.isFinite(inset) || inset < 0) throw new Error("inset precisa ser um número não negativo");
        if (!underStair && (alignment !== "center" || inset !== 0)) {
          throw new Error("alignment interno/externo e inset exigem top referenciando apenas lances ou patamares de escada");
        }
        if (underStair) {
          resolvedPoints = this.insetStairWallPath(resolvedPoints, stairFootprints, thickness, alignment, inset);
        }
        if (roofOnly && !roofLimits.length) {
          throw new Error('A parede com top: "roofs" precisa de um telhado válido acima da base');
        }
        const topZ = roofOnly
          ? Math.max(...roofLimits.map((roof) => roof.peakZ))
          : plan.resolve(this.topLevel(definition.top) ?? (undersideLimits.length ? Math.max(...undersideLimits.map((limit) => limit.peakZ), ...floors.map((floor) =>
            Number(floor.z0 ?? 0) + Number(floor.ceiling_height ?? floor.wall_max_height ?? 0))) : groundLevel));
        if (
          !Number.isFinite(thickness) || thickness <= 0 ||
          !Number.isFinite(baseZ) || !Number.isFinite(topZ)
        ) {
          throw new Error("Parede precisa de thickness positiva e cota superior numérica");
        }
        const x0 = Math.min(...resolvedPoints.map(([x]) => x)) - thickness / 2;
        const x1 = Math.max(...resolvedPoints.map(([x]) => x)) + thickness / 2;
        const y0 = Math.min(...resolvedPoints.map(([, y]) => y)) - thickness / 2;
        const y1 = Math.max(...resolvedPoints.map(([, y]) => y)) + thickness / 2;
        const wall = {
          ...definition,
          ...scopeFields,
          id: definition.id,
          type: "wall",
          path: { ...definition.path, points: resolvedPoints },
          base,
          baseZ,
          top: roofOnly ? "roof" : undersideLimits.length ? definition.top : { ...definition.top, level: topZ },
          undersideLimits,
          stairFootprints: underStair ? stairFootprints : [],
          alignment,
          inset,
          topZ,
          thickness,
          x: x0,
          y: y0,
          w: x1 - x0,
          l: y1 - y0,
          x0,
          x1,
          y0,
          y1,
          // This is the lower bound of the compound wall volume. For a
          // terrain-based wall it encloses the varying base elevations.
          z0: baseZ,
          z1: topZ,
          h: topZ - baseZ,
          touchedRoomIds: roomVolumes
            .filter((room) =>
              room.x0 < x1 && room.x1 > x0 &&
              room.y0 < y1 && room.y1 > y0 &&
              room.z0 <= topZ && room.z1 >= baseZ,
            )
            .map((room) => room.id),
        };
        if (wall.base !== "terrain" && wall.base !== "level") {
          throw new Error('A base da parede precisa ser "terrain" ou { level: "referência.z0" }');
        }
        if (wall.h <= 0) throw new Error("A cota superior da parede precisa ficar acima da base");
        wall.geometryParts = this.geometryParts(wall).map((part) => ({ ...part, ...scopeFields, roofOnly, undersideLimits }));
        if (roofOnly) {
          const covered = resolvedPoints.slice(0, -1).some((from, i) =>
            this.roofSection([[0, baseZ], [1, baseZ], [1, topZ], [0, topZ]],
              from, resolvedPoints[i + 1], roofLimits, true).length > 0);
          if (!covered) throw new Error('A parede com top: "roofs" não encontra nenhum telhado acima da base ao longo do seu caminho');
        }
        FloorPlanGeometryBox.attach(wall, { compound: true, label: wall.id });
        plan.independentWalls.set(wall.id, wall);
        plan.references.set(wall.id, plan.wallReferences?.get(wall.id) ?? wall);
      } catch (error) {
        plan.errors.push({
          category: "wall",
          id: definition.id,
          opening: definition,
          message: error.message,
        });
      }
    });

    plan.wallRenderParts = [
      ...plan.walls.values(),
      ...[...plan.independentWalls.values()].flatMap((wall) => wall.geometryParts),
    ];

  },
};

window.FloorPlanWalls = FloorPlanWalls;
