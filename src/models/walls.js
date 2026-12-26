const FloorPlanWalls = {
  itemRoomBounds(plan, roomId, { ignoreStairId } = {}) {
    const room = plan.getRoomGeometry(roomId);
    const floor = plan.roomFloorConfigs.get(roomId);
    const limits = {
      x0: room.x0(),
      x1: room.x1(),
      y0: room.y0(),
      y1: room.y1(),
    };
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
      if (
        Math.min(Math.max(from[along], to[along]), alongHigh) -
          Math.max(Math.min(from[along], to[along]), alongLow) <=
        epsilon
      )
        return;
      for (const key of [low, high]) {
        if (Math.abs(from[axis] - limits[key]) < epsilon)
          inset[key] = Math.max(inset[key], thickness / 2);
      }
    };
    // Include shared walls owned by neighbouring rooms, but never virtual walls.
    plan.roomDefinitions.forEach((definition, id) => {
      if (ignoreStairId && plan.stairDefinitions?.has(id)) return;
      if (
        ignoreStairId &&
        FloorPlanStairPath.dependsOnStair(plan, definition, ignoreStairId)
      )
        return;
      if (
        plan.roomFloorConfigs.get(id) !== floor ||
        plan.invalidRoomIds.has(id)
      )
        return;
      const geometry = plan.getRoomGeometry(id);
      const states = plan.normalizeWalls(definition.walls);
      const thickness = Number(plan.catalog.walls?.thickness ?? 0.12);
      const x0 = geometry.x0(),
        x1 = geometry.x1(),
        y0 = geometry.y0(),
        y1 = geometry.y1();
      const sides = {
        left: [
          [x0, y0],
          [x0, y1],
        ],
        right: [
          [x1, y0],
          [x1, y1],
        ],
        front: [
          [x0, y0],
          [x1, y0],
        ],
        rear: [
          [x0, y1],
          [x1, y1],
        ],
      };
      for (const [side, points] of Object.entries(sides))
        if (states[side] === "solid") addSegment(...points, thickness);
    });
    // Resolve independent footprints directly, so references work even before
    // walls are rendered or while a wall is using an item as its height limit.
    const config = plan.currentConfig;
    for (const source of [...(config.walls ?? []), ...(config.terrain?.walls ?? [])]) {
      const definition = { ...(config.config?.walls ?? {}), ...source };
      if (ignoreStairId) {
        const stair = plan.stairDefinitions?.get(ignoreStairId);
        const ownIds = new Set([
          ignoreStairId,
          ...(stair?.parts ?? []).map((part) => part.id),
        ]);
        const references =
          JSON.stringify(source).match(/[A-Za-z_][\w-]*(?=\.)/g) ?? [];
        if (references.some((id) => ownIds.has(id))) continue;
      }
      if (
        definition.scope &&
        definition.scope !== floor?.id &&
        plan.roomFloorConfigs.get(definition.scope) !== floor
      )
        continue;
      const wall = plan.independentWalls?.get(source.id);
      if (
        wall &&
        (wall.z1 <= Number(floor?.z0 ?? 0) + epsilon ||
          wall.z0 >= Number(floor?.z0 ?? 0) + Number(floor?.h ?? 3))
      )
        continue;
      if (!wall) {
        // During preparation, a wall's height can depend on this very item.
        // Only evaluate independent floor/numeric levels at this point.
        const floorLevel = (value) => {
          if (value === undefined) return null;
          const ids = String(value).match(/[A-Za-z_][\w-]*(?=\.)/g) ?? [];
          if (
            ids.some(
              (id) =>
                !(config.floors ?? [config]).some((entry) => entry.id === id),
            )
          )
            return null;
          return plan.resolve(value);
        };
        const top = floorLevel(this.topLevel(definition.top));
        const base = floorLevel(definition.base?.level);
        if (top !== null && top <= Number(floor?.z0 ?? 0) + epsilon) continue;
        if (
          base !== null &&
          base >= Number(floor?.z0 ?? 0) + Number(floor?.h ?? 3)
        )
          continue;
      }
      const points =
        definition.from !== undefined
          ? [definition.from, definition.to]
          : definition.path?.points;
      if (!points) continue;
      let origin = null;
      const resolved = points.map((point) => {
        const result = point.map((value) => plan.resolve(value, origin));
        origin = { x0: result[0], y0: result[1] };
        return result;
      });
      const thickness = Number(
        definition.thickness ?? plan.catalog.walls?.thickness ?? 0.12,
      );
      resolved.slice(0, -1).forEach((point, index) => {
        addSegment(point, resolved[index + 1], thickness);
      });
    }
    const x = limits.x0 + inset.x0,
      y = limits.y0 + inset.y0;
    const w = limits.x1 - inset.x1 - x,
      l = limits.y1 - inset.y1 - y;
    if (w <= 0 || l <= 0)
      throw new Error(
        `Espessura das paredes elimina a área interna de ${roomId}`,
      );
    const bounds = FloorPlanGeometryBox.fromValues({ x, y, w, l });
    bounds.area = () =>
      room.geometryParts.reduce(
        (total, part) =>
          total +
          Math.max(0, Math.min(x + w, part.x + part.w) - Math.max(x, part.x)) *
            Math.max(0, Math.min(y + l, part.y + part.l) - Math.max(y, part.y)),
        0,
      );
    return bounds;
  },
  stairUndersidePlane(stair, offset = 0) {
    if (stair.type === "solid-flared") return [0, 0, 1, -stair.z0 + offset];
    const alongX = stair.stairAxis === "horizontal";
    const increasing =
      (stair.stairDirection !== "reverse") === (stair.stairRise !== "down");
    // With explicit risers the last rise belongs to the destination floor.
    // The inclined reference runs below the nosings of the actual treads.
    const height =
      stair.risers === undefined
        ? stair.h
        : stair.h - FloorPlanGeometry.stairSteps(stair).rise;
    const slope =
      (height / (alongX ? stair.w : stair.l)) * (increasing ? 1 : -1);
    const ax = alongX ? slope : 0,
      ay = alongX ? 0 : slope;
    const intercept =
      stair.z0 +
      (increasing ? 0 : height) -
      ax * stair.x -
      ay * stair.y -
      offset;
    return [-ax, -ay, 1, -intercept];
  },

  // Rectangular footprints and planes describing the underside of overhead
  // objects. Stair direction is resolved before building its inclined plane.
  topLevel(top) {
    if (typeof top === "number") return top;
    if (typeof top === "string" && !/^[A-Za-z_][\w-]*$/.test(top.trim()))
      return top;
    return top && typeof top === "object" && !Array.isArray(top)
      ? top.level
      : undefined;
  },

  undersideLimits(plan, top, padding = 0) {
    // IDs are the public format. Keep the former object form readable for
    // previously saved plans; "roofs" selects all roofs; "roof" is its legacy alias.
    if (["roofs", "roof"].includes(top) || this.topLevel(top) !== undefined)
      return [];
    if (typeof top === "string" || Array.isArray(top)) top = { under: top };
    if (!top || top.under === undefined) return [];
    const ids = Array.isArray(top.under) ? top.under : [top.under];
    const offset = plan.resolve(top.offset ?? 0);
    if (
      !ids.length ||
      ids.some((id) => typeof id !== "string" || !id.trim()) ||
      !Number.isFinite(offset) ||
      offset < 0
    ) {
      throw new Error(
        "O limite inferior precisa de referências e offset não negativo",
      );
    }
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig ?? {}];
    const limits = ids.flatMap((id) => {
      const roof = [
        ...(plan.currentConfig?.roofs ?? []),
        ...floors.flatMap((floor) =>
          (floor.roofs ?? []).map((entry) => ({ ...entry, floorId: floor.id })),
        ),
      ].find((entry) => entry.id === id);
      if (roof) {
        const limits = this.roofLimits(plan, {
          ...plan.currentConfig,
          roofs: [roof],
          ...(plan.currentConfig?.floors
            ? { floors: floors.map((floor) => ({ ...floor, roofs: [] })) }
            : {}),
        });
        return limits.map((limit) => ({
          ...limit,
          id,
          peakZ: limit.peakZ - offset,
          bounds: limit.bounds.map(([a, b, c, d]) => [
            a,
            b,
            c,
            d - Math.hypot(a, b) * padding,
          ]),
          slopes: limit.slopes.map(([a, b, c, d]) => [a, b, c, d + c * offset]),
        }));
      }
      const owner = plan.partOwners?.get(id);
      const room = plan.roomDefinitions?.get(owner ?? id);
      if (room?.parts && !owner) {
        return this.undersideLimits(
          plan,
          { under: room.parts.map((part) => part.id), offset },
          padding,
        );
      }
      const definition = owner
        ? room.parts.find((part) => part.id === id)
        : room;
      const floor =
        plan.roomFloorConfigs?.get(owner ?? id) ??
        floors.find((entry) => (entry.rooms ?? []).includes(room)) ??
        floors[0];
      let geometry;
      if (definition) {
        geometry = plan.normalizeGeometryAtFloor(definition, floor);
      } else {
        const itemFloor = floors.find((entry) =>
          (entry.items ?? []).some((item) => item.id === id),
        );
        const item = itemFloor?.items.find((entry) => entry.id === id);
        if (item)
          geometry = plan.normalizeGeometryAtFloor(
            plan.resolveItemType(item),
            itemFloor,
          );
        else {
          const reference = plan.references?.get(id);
          if (!reference?.geometry)
            throw new Error(`Objeto superior desconhecido: ${id}`);
          const box = reference.geometry();
          geometry = {
            x: box.x0(),
            y: box.y0(),
            w: box.w(),
            l: box.l(),
            z0: box.z0(),
            h: box.h(),
          };
        }
      }
      const { x, y, w, l, z0 } = geometry;
      if (
        ![x, y, w, l, z0].every(Number.isFinite) ||
        w <= 0 ||
        l <= 0 ||
        Number(geometry.rotation ?? 0) % 360 !== 0
      ) {
        throw new Error(
          `Objeto superior precisa de geometria retangular sem rotação: ${id}`,
        );
      }
      const plane = FloorPlanGeometry.hasClass(geometry.classes, "stair-flight")
        ? this.stairUndersidePlane(geometry, offset)
        : [0, 0, 1, offset - z0];
      return [
        {
          id,
          stairFootprint:
            FloorPlanGeometry.hasClass(geometry.classes, "stair-flight") ||
            FloorPlanGeometry.hasClass(geometry.classes, "stair-landing")
              ? { x, y, w, l }
              : undefined,
          peakZ: Math.max(
            ...[
              [x, y],
              [x + w, y],
              [x, y + l],
              [x + w, y + l],
            ].map(
              ([px, py]) =>
                -(plane[0] * px + plane[1] * py + plane[3]) / plane[2],
            ),
          ),
          bounds: [
            [-1, 0, 0, x - padding],
            [1, 0, 0, -x - w - padding],
            [0, -1, 0, y - padding],
            [0, 1, 0, -y - l - padding],
          ],
          slopes: [plane],
        },
      ];
    });
    if (padding > 0) {
      const bounds = limits.map((limit) =>
        limit.bounds.map((plane) => [...plane]),
      );
      limits.forEach((limit, index) => {
        limit.bounds.forEach((plane, edge) => {
          const opposite = [1, 0, 3, 2][edge];
          const cross = edge < 2 ? 2 : 0;
          const shared = bounds.some(
            (other, j) =>
              j !== index &&
              Math.abs(
                bounds[index][edge][3] + other[opposite][3] + 2 * padding,
              ) < 1e-8 &&
              Math.min(-bounds[index][cross + 1][3], -other[cross + 1][3]) -
                Math.max(bounds[index][cross][3], other[cross][3]) >
                2 * padding + 1e-8,
          );
          // Extend only the outer perimeter across wall thickness. Extending
          // a slope through a shared landing edge creates a false dip.
          if (shared) plane[3] += padding;
        });
      });
    }
    return limits;
  },

  overlappingStairLimits(plan, roomId, definition, part, padding = 0) {
    const targets = new Set([roomId]);
    const floorZ = part?.z0 ?? plan.getRoomGeometry(roomId).z0();
    if (part?.id)
      targets.add(FloorPlanOverlapAnalysis.partKey(roomId, part.id));
    const lowerTargets = plan.normalizeOverlapTargets(definition.overlaps);
    const ids = [];
    plan.roomDefinitions.forEach((upper, ownerId) => {
      if (ownerId === roomId || plan.invalidRoomIds.has(ownerId)) return;
      const candidates = upper.parts?.length ? upper.parts : [upper];
      candidates.forEach((candidate) => {
        const key = FloorPlanOverlapAnalysis.partKey(ownerId, candidate.id);
        const overlays = plan.normalizeOverlapTargets(
          candidate.overlays ?? upper.overlays,
        );
        const independent = plan.stairDefinitions?.has(ownerId);
        if (
          !independent &&
          !overlays.some((target) => targets.has(target)) &&
          !lowerTargets.includes(ownerId) &&
          !lowerTargets.includes(key)
        )
          return;
        const geometry = plan
          .getRoomGeometry(ownerId)
          .normalizedParts.find((entry) => entry.id === candidate.id);
        if (
          !geometry ||
          geometry.z1 <= floorZ + 1e-8 ||
          !/\bstair-(flight|landing)\b/.test(geometry.classes ?? "")
        )
          return;
        if (independent) {
          const lower = part ?? plan.getRoomGeometry(roomId).nominalGeometry;
          if (
            !FloorPlanStairProjection.intersection(geometry, {
              x: lower.x - padding,
              y: lower.y - padding,
              w: lower.w + 2 * padding,
              l: lower.l + 2 * padding,
            })
          )
            return;
        }
        ids.push(upper.parts?.length ? candidate.id : ownerId);
      });
    });
    return ids.length
      ? this.undersideLimits(plan, ids, padding).map((limit) => ({
          ...limit,
          stairWallContact: true,
        }))
      : [];
  },

  roofLimits(plan, config = null, includeEaves = false) {
    const roofs = config
      ? [
          ...(config.roofs ?? []),
          ...(config.floors ?? []).flatMap((floor) =>
            (floor.roofs ?? []).map((roof) => ({ ...roof, floorId: floor.id })),
          ),
        ]
      : (plan.allRoofs ?? []);
    return roofs.flatMap((roof) => {
      if (roof.type === "bay-hipped") {
        try {
          const { peakZ, bounds, slopes } = FloorPlanBayWindow.roofGeometry(
            plan,
            roof,
            false,
          );
          return [{ peakZ, bounds, slopes, bayRoomId: roof.bayRoomId }];
        } catch {
          return [];
        }
      }
      if (roof.type === "shed") {
        try {
          const { peakZ, bounds, slopes } = FloorPlanRoofGeometry.shedGeometry(
            plan,
            roof,
            includeEaves,
          );
          return [{ peakZ, bounds, slopes }];
        } catch {
          return [];
        }
      }
      if (
        roof.type !== "gable" ||
        !["longitudinal", "transverse"].includes(roof.orientation)
      )
        return [];
      try {
        const { peakZ, bounds, slopes, x0, x1, y0, y1, pitchTangent, z0 } =
          FloorPlanRoofGeometry.gableGeometry(plan, roof, {
            includeEaves,
          });
        if (
          ![x0, x1, y0, y1, pitchTangent, z0].every(Number.isFinite) ||
          pitchTangent < 0
        )
          return [];
        return [{ peakZ, bounds, slopes, ...(includeEaves ? { z0 } : {}) }];
      } catch {
        return [];
      }
    });
  },

  insetStairWallPath(
    points,
    footprints,
    thickness,
    alignment = "inside",
    inset = 0,
  ) {
    const epsilon = 1e-7;
    const contains = (x, y) =>
      footprints.some(
        (box) =>
          x > box.x + epsilon &&
          x < box.x + box.w - epsilon &&
          y > box.y + epsilon &&
          y < box.y + box.l - epsilon,
      );
    const segments = points.slice(0, -1).map((from, index) => {
      const to = points[index + 1];
      const axis =
        Math.abs(from[0] - to[0]) < epsilon
          ? 0
          : Math.abs(from[1] - to[1]) < epsilon
            ? 1
            : -1;
      if (axis < 0) return null;
      const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      const positive = [...middle],
        negative = [...middle];
      positive[axis] += epsilon * 10;
      negative[axis] -= epsilon * 10;
      const plus = contains(...positive),
        minus = contains(...negative);
      const offset =
        { inside: thickness / 2, center: 0, outside: -thickness / 2 }[
          alignment
        ] + inset;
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
    const dx = to[0] - from[0],
      dy = to[1] - from[1];
    if (
      wall.stairFootprints?.length ||
      Math.hypot(dx, dy) <= 1e-9 ||
      (Math.abs(dx) > 1e-9 && Math.abs(dy) > 1e-9)
    )
      return [from, to];
    const offset = wall.thickness / 2;
    const sx = Math.sign(dx) * offset,
      sy = Math.sign(dy) * offset;
    return [
      [from[0] - sx, from[1] - sy],
      [to[0] + sx, to[1] + sy],
    ];
  },

  geometryParts(wall) {
    const epsilon = 1e-9;
    return wall.path.points.slice(0, -1).flatMap((point, index) => {
      const [from, to] = this.wallSegment(
        wall,
        point,
        wall.path.points[index + 1],
      );
      const horizontal = Math.abs(from[1] - to[1]) <= epsilon;
      const vertical = Math.abs(from[0] - to[0]) <= epsilon;
      if (!horizontal && !vertical) {
        return [
          {
            id: `${wall.id}-segment-${index + 1}`,
            sourceWallId: wall.id,
            base: wall.base,
            terrainOwned: wall.terrainOwned,
            pathSegment: index,
            axis: "path",
            from: [from[0], from[1], wall.baseZ],
            to: [to[0], to[1], wall.baseZ],
            thickness: wall.thickness,
            z0: wall.baseZ,
            z1: wall.topZ,
            h: wall.h,
          },
        ];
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
      return [
        {
          id: `${wall.id}-segment-${index + 1}`,
          sourceWallId: wall.id,
          base: wall.base,
          terrainOwned: wall.terrainOwned,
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
        },
      ];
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
        Math.abs(openingCoordinate - coordinate) <=
          Math.max(epsilon, wall.thickness / 2) &&
        openingStart >= Math.min(alongStart, alongEnd) - epsilon &&
        openingEnd <= Math.max(alongStart, alongEnd) + epsilon &&
        opening.z0 >= wall.z0 - epsilon &&
        opening.z0 + opening.h <= wall.z1 + epsilon
      );
    };

    const independentCandidates = [];
    const room = plan.rooms.get(roomId);
    const horizontalSide = side === "front" || side === "rear";
    const axis = horizontalSide ? "x" : "y";
    const sideCoordinate =
      side === "front"
        ? room?.y0()
        : side === "rear"
          ? room?.y1()
          : side === "left"
            ? room?.x0()
            : room?.x1();
    plan.independentWalls?.forEach((wall) => {
      const roomFloorId = plan.roomFloorConfigs?.get(roomId)?.id;
      if (wall.scopeFloorId && roomFloorId && wall.scopeFloorId !== roomFloorId)
        return;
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
          Math.abs(coordinate - sideCoordinate) >
            Math.max(epsilon, wall.thickness / 2) ||
          Math.min(Math.max(segmentStart, segmentEnd), sideEnd) -
            Math.max(Math.min(segmentStart, segmentEnd), sideStart) <=
            epsilon ||
          !coversOpening(wall, axis, from, to, coordinate)
        )
          continue;
        independentCandidates.push({
          ...wall,
          id: wall.id,
          sourceWallId: wall.id,
          pathSegment: index,
          axis,
          from:
            axis === "x"
              ? [Math.min(from[0], to[0]), coordinate, wall.z0]
              : [coordinate, Math.min(from[1], to[1]), wall.z0],
          to:
            axis === "x"
              ? [Math.max(from[0], to[0]), coordinate, wall.z0]
              : [coordinate, Math.max(from[1], to[1]), wall.z0],
          z1: wall.topZ,
        });
      }
    });

    if (independentCandidates.length === 1) return independentCandidates[0];
    if (independentCandidates.length > 1) {
      throw new Error(
        `A abertura ${opening.id} encontra mais de uma parede independente em ${roomId}.${side}: ${independentCandidates.map((wall) => `${wall.id} [${wall.z0}, ${wall.z1}]`).join(", ")}`,
      );
    }

    // A shared boundary may be declared only by the neighboring room.
    if (roomWalls.length === 0 && room) {
      const sharedWalls = [...plan.walls.values()].filter(
        (wall) =>
          wall.axis === axis &&
          Math.abs(
            (axis === "x" ? wall.from[1] : wall.from[0]) - sideCoordinate,
          ) <= epsilon &&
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
    if (
      !coversOpening(
        wall,
        wall.axis,
        wall.from,
        wall.to,
        wall.axis === "x" ? wall.from[1] : wall.from[0],
      )
    ) {
      throw new Error(
        `A abertura está fora dos limites geométricos da parede ${wall.id}`,
      );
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
      const start = [box.x, box.y],
        size = [box.w, box.l];
      if (
        part.pos[cross] >= start[cross] + size[cross] - 1e-9 ||
        part.pos[cross] + part.size[cross] <= start[cross] + 1e-9
      )
        continue;
      const cutStart = start[axis],
        cutEnd = cutStart + size[axis];
      intervals = intervals.flatMap(([a, b]) => {
        if (cutEnd <= a + 1e-9 || cutStart >= b - 1e-9) return [[a, b]];
        return [
          [a, Math.min(b, cutStart)],
          [Math.max(a, cutEnd), b],
        ].filter(([left, right]) => right - left > 1e-9);
      });
    }
    return intervals.map(([a, b]) => {
      const pos = [...part.pos],
        size = [...part.size];
      pos[axis] = a;
      size[axis] = b - a;
      return { ...part, pos, size };
    });
  },

  spanningPlanParts(wall, floorZ, roofs) {
    if (wall.z0 >= floorZ - 1e-9 || wall.z1 <= floorZ + 1e-9) return [];
    const [x, y] = wall.pos;
    const [w, l] = wall.size;
    const solids = FloorPlanWallGeometry.wallSolids(
      FloorPlanWallGeometry.boxFaces(x, y, floorZ, x + w, y + l, wall.z1),
      FloorPlanWallGeometry.roofLimitsForWall(roofs, wall),
      wall.roofOnly,
      wall.undersideLimits,
      wall.thickness,
      wall.basePlane,
    );
    const axis = wall.axis === "x" ? 0 : 1;
    const intervals = solids
      .filter((solid) => solid.flat().some((point) => point[2] > floorZ + 1e-9))
      .map((solid) => {
        const values = solid.flat().map((point) => point[axis]);
        return [Math.min(...values), Math.max(...values)];
      })
      .sort((a, b) => a[0] - b[0]);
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

  limitsAboveBase(limits, baseZ) {
    return limits
      .filter((limit) => limit.peakZ > baseZ + 1e-8)
      .map((limit) => ({
        ...limit,
        bounds: [
          ...limit.bounds,
          ...(limit.z0 >= baseZ - 1e-8 ? [] : limit.slopes).map(
            ([a, b, c, d]) => [a, b, 0, d + c * (baseZ + 1e-8)],
          ),
        ],
      }));
  },

  independentStairLimits(plan) {
    const ids = [];
    plan.roomDefinitions.forEach((definition, id) => {
      if (plan.invalidRoomIds.has(id)) return;
      const parts = FloorPlanStairPath.isPath(definition)
        ? plan.getRoomGeometry(id).normalizedParts
        : definition.parts?.length
          ? definition.parts
          : [definition];
      for (const part of parts) {
        if (/\bstair-(flight|landing)\b/.test(part.classes ?? ""))
          ids.push(part.id ?? id);
      }
    });
    return ids.length
      ? this.undersideLimits(plan, ids).map((limit) => ({
          ...limit,
          stairWallContact: true,
        }))
      : [];
  },

  overheadSlabLimits(plan, floors, floorZ) {
    return floors
      .filter((floor) => Number(floor.z0) > floorZ + 1e-8)
      .flatMap((floor) => {
        const slabs = FloorPlanOpenings.slabDefinitions(floor) ?? [
          { thickness: 0.15 },
        ];
        return slabs.flatMap((slab) => {
          const z = Number(floor.z0) - Number(slab.thickness ?? 0.15);
          if (z <= floorZ + 1e-8) return [];
          return (floor.rooms ?? []).flatMap((room) => {
            const isStair = (part) =>
              /\bstair-(flight|landing)\b/.test(part.classes ?? "");
            if (
              isStair(room) ||
              (room.parts?.length && room.parts.every(isStair))
            )
              return [];
            return (plan.getRoomGeometry(room.id)?.geometryParts ?? []).map(
              ({ x, y, w, l }) => ({
                peakZ: z,
                slabWallContact: true,
                // Keep room dividers exact along the wall. wallSolids extends
                // contact only across its thickness, never into an adjacent room.
                bounds: [
                  [-1, 0, 0, x],
                  [1, 0, 0, -x - w],
                  [0, -1, 0, y],
                  [0, 1, 0, -y - l],
                ],
                slopes: [[0, 0, 1, -z]],
              }),
            );
          });
        });
      });
  },

  normalizeRoomWallDefinitions(context) {
    const { plan, config, floors, roomFloors, thickness, roofLimits } = context;
    const roomVolumes = [];
    const signatures = new Map();
    const wallSources = [];
    plan.roomDefinitions.forEach((definition, roomId) => {
      wallSources.push({ definition, roomId });
      if (plan.invalidRoomIds.has(roomId) || !definition.parts?.length) return;
      const geometry = plan.getRoomGeometry(roomId);
      for (const part of geometry.normalizedParts) {
        if (part.walls === undefined) continue;
        wallSources.push({
          roomId,
          part,
          definition: {
            ...definition,
            ...part,
            walls: part.walls,
            top: part.top ?? definition.top,
          },
        });
      }
    });
    wallSources.forEach(({ definition, roomId, part }) => {
      if (plan.invalidRoomIds.has(roomId)) return;
      const floor =
        plan.roomFloorConfigs?.get(roomId) ??
        roomFloors.get(roomId) ??
        floors[0] ??
        {};
      try {
        const geometry = part
          ? FloorPlanGeometryBox.fromGeometry(part)
          : plan.getRoomGeometry(roomId);
        const floorZ0 = Number(part?.z0 ?? floor.z0 ?? 0);
        const configuredMaxHeight = Number(floor.h);
        const floorHeight = configuredMaxHeight;
        const explicitHeight = Number(geometry.h());
        let height = explicitHeight > 0 ? explicitHeight : floorHeight;
        const undersideLimits = this.undersideLimits(
          plan,
          definition.top,
          thickness / 2,
        );
        if (
          definition.top === undefined ||
          ["roofs", "roof"].includes(definition.top)
        )
          undersideLimits.push(
            ...this.overlappingStairLimits(
              plan,
              roomId,
              definition,
              part,
              thickness / 2,
            ),
          );
        if (definition.top !== undefined && undersideLimits.length)
          height = Math.max(
            height,
            ...undersideLimits.map((limit) => limit.peakZ - floorZ0),
          );
        if (definition.top === undefined && !(explicitHeight > 0))
          undersideLimits.push(
            ...this.overheadSlabLimits(plan, floors, floorZ0),
          );
        const roofOnly = ["roofs", "roof"].includes(definition.top);
        if (roofOnly) {
          if (!roofLimits.length)
            throw new Error(
              'A parede com top: "roofs" precisa de um telhado válido',
            );
          height = Math.max(...roofLimits.map((roof) => roof.peakZ)) - floorZ0;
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
          throw new Error(
            `Não foi possível determinar o volume vertical do cômodo ${roomId}`,
          );
        }
        if (!part)
          roomVolumes.push({
            id: roomId,
            outdoor: definition.type === "outdoor",
            x0: geometry.x0(),
            x1: geometry.x1(),
            y0: geometry.y0(),
            y1: geometry.y1(),
            z0: floorZ0,
            z1: floorZ0 + height,
          });

        if (window.FloorPlanBayWindow?.isBay(definition)) {
          FloorPlanBayWindow.walls(
            plan,
            definition,
            geometry.normalizedParts[0],
            height,
            thickness,
          ).forEach((wall) => {
            plan.walls.set(wall.id, wall);
          });
          return;
        }
        const wallStates = plan.normalizeWalls(definition.walls);
        ["front", "right", "rear", "left"].forEach((side) => {
          const state = wallStates[side];
          if (state !== "solid" && state !== "virtual") return;
          const alongX = side === "front" || side === "rear";
          const stairInset = /\bstair-(flight|landing)\b/.test(
            definition.classes ?? "",
          )
            ? thickness / 2
            : 0;
          const centerX = alongX
            ? null
            : side === "left"
              ? geometry.x0() + stairInset
              : geometry.x1() - stairInset;
          const centerY = alongX
            ? side === "front"
              ? geometry.y0() + stairInset
              : geometry.y1() - stairInset
            : null;
          const x = alongX ? geometry.x0() : centerX - thickness / 2;
          const y = alongX ? centerY - thickness / 2 : geometry.y0();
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
            FloorPlanGeometry.hasClass(definition.classes, "stair-flight")
              ? wallId
              : "",
          ]
            .map((value) =>
              typeof value === "number" ? value.toFixed(6) : value,
            )
            .join(":");
          const existing = signatures.get(signature);
          if (existing) {
            existing.undersideLimits.push(...undersideLimits);
            existing.automaticTop &&= definition.top === undefined;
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
            existing.sourceSides.push({
              roomId,
              side,
              ...(part ? { partId: part.id } : {}),
            });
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
            sourceSides: [
              { roomId, side, ...(part ? { partId: part.id } : {}) },
            ],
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
            basePlane: FloorPlanGeometry.hasClass(
              definition.classes,
              "stair-flight",
            )
              ? this.stairUndersidePlane(
                  part ?? plan.normalizeGeometryAtFloor(definition, floor),
                )
              : undefined,
            undersideLimits: [...undersideLimits],
            roofOnly,
            automaticTop: definition.top === undefined,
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
    return roomVolumes;
  },

  buildRoomWallSolids(context) {
    const { plan, roomVolumes, roofLimits, overheadRoofs } = context;
    const epsilon = 1e-9;
    plan.walls.forEach((wall) => {
      const [x0, y0, z0] = wall.pos;
      const [w, l, h] = wall.size;
      const x1 = x0 + w;
      const y1 = y0 + l;
      const z1 = z0 + h;
      if (wall.state === "solid") {
        const roofs = FloorPlanWallGeometry.roofLimitsForWall(roofLimits, wall);
        const automaticRoofs = wall.automaticTop
          ? this.limitsAboveBase(
              FloorPlanWallGeometry.roofLimitsForWall(overheadRoofs, wall),
              z0,
            )
          : [];
        const makeFaces = (top) => {
          if (wall.axis !== "path")
            return FloorPlanWallGeometry.boxFaces(x0, y0, z0, x1, y1, top);
          const dx = wall.to[0] - wall.from[0];
          const dy = wall.to[1] - wall.from[1];
          const length = Math.hypot(dx, dy);
          if (length <= epsilon) return [];
          const ux = dx / length;
          const uy = dy / length;
          return FloorPlanWallGeometry.boxFaces(
            0,
            -wall.thickness / 2,
            z0,
            length,
            wall.thickness / 2,
            top,
          ).map((face) =>
            face.map(([along, across, z]) => [
              wall.from[0] + ux * along - uy * across,
              wall.from[1] + uy * along + ux * across,
              z,
            ]),
          );
        };
        wall.solids = wall.automaticTop
          ? FloorPlanWallGeometry.automaticWallSolids(
              makeFaces,
              z1,
              wall.undersideLimits,
              wall.thickness,
              wall.basePlane,
              automaticRoofs,
            )
          : FloorPlanWallGeometry.wallSolids(
              makeFaces(z1),
              roofs,
              wall.roofOnly,
              wall.undersideLimits,
              wall.thickness,
              wall.basePlane,
            );
      }
      wall.touchedRoomIds = [];
      wall.adjacentEnclosedRoomIds = [];
      roomVolumes.forEach((room) => {
        const overlaps =
          Math.min(x1, room.x1) - Math.max(x0, room.x0) > epsilon &&
          Math.min(y1, room.y1) - Math.max(y0, room.y0) > epsilon &&
          Math.min(z1, room.z1) - Math.max(z0, room.z0) > epsilon;
        if (!overlaps) return;
        wall.touchedRoomIds.push(room.id);
        if (!room.outdoor) wall.adjacentEnclosedRoomIds.push(room.id);
      });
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
  },

  normalizeIndependentWalls(context) {
    const {
      plan,
      config,
      floors,
      roomFloors,
      roomVolumes,
      roofLimits,
      overheadRoofs,
    } = context;
    const groundLevel = Number(floors[0]?.z0 ?? 0);
    const terrainElevations = [
      ...Object.values(config.terrain?.corners ?? {}),
      ...(config.terrain?.grading?.profile ?? []),
      ...(config.terrain?.grading?.profiles ?? []).flatMap(
        (profile) => profile.profile ?? [],
      ),
      ...(config.terrain?.grading?.grid?.rows ?? []).flatMap((row) =>
        row.z.map((z) => ({ z })),
      ),
    ]
      .map((corner) => Number(corner.z))
      .filter(Number.isFinite);
    const terrainMinimumZ = Math.min(groundLevel, ...terrainElevations);
    let stairLimits = null;
    [
      ...(config.walls ?? []).map((definition) => ({
        definition,
        terrainOwned: false,
      })),
      ...(config.terrain?.walls ?? []).filter((definition) => definition.type !== "fence").map((definition) => ({
        definition,
        terrainOwned: true,
      })),
    ].forEach(({ definition: source, terrainOwned }) => {
      let definition = { ...source };
      try {
        const defaults = config.config?.walls ?? {};
        for (const key of ["base", "top", "thickness", "color"]) {
          if (definition[key] === undefined && defaults[key] !== undefined) {
            definition[key] = defaults[key];
          }
        }
        definition.terrainOwned =
          terrainOwned || (definition.base ?? "terrain") === "terrain";
        if (!definition.id)
          throw new Error("Parede independente precisa de id");
        if (FloorPlanValidation.isReservedId(definition.id)) {
          throw new Error(`ID reservado: ${definition.id}`);
        }
        if (
          plan.references.has(definition.id) &&
          plan.references.get(definition.id) !==
            plan.wallReferences?.get(definition.id)
        ) {
          throw new Error(`ID global duplicado: ${definition.id}`);
        }
        let scopeFields = {};
        if (definition.scope !== undefined) {
          if (
            typeof definition.scope !== "string" ||
            !definition.scope.trim()
          ) {
            throw new Error(
              "scope da parede precisa ser o ID de um piso ou cômodo",
            );
          }
          const scope = definition.scope.trim();
          const scopeFloor = floors.find((floor) => floor.id === scope);
          const roomFloor = roomFloors.get(scope);
          if (!scopeFloor && !roomFloor) {
            throw new Error(
              `Escopo inexistente: ${scope}. Informe o ID de um piso ou cômodo`,
            );
          }
          if (scopeFloor && roomFloor)
            throw new Error(
              `Escopo ambíguo: ${scope} identifica um piso e um cômodo`,
            );
          scopeFields = {
            scope,
            scopeType: scopeFloor ? "floor" : "room",
            scopeFloorId: (scopeFloor ?? roomFloor).id,
            ...(roomFloor ? { scopeRoomId: scope } : {}),
          };
        }
        const hasEndpoints =
          definition.from !== undefined || definition.to !== undefined;
        if (hasEndpoints && definition.path !== undefined) {
          throw new Error(
            "Use from/to ou path.points para definir a parede, sem combinar os dois formatos",
          );
        }
        const pointSource = hasEndpoints ? "from/to" : "path.points";
        const points = hasEndpoints
          ? [definition.from, definition.to]
          : definition.path?.points;
        if (!Array.isArray(points) || points.length < 2) {
          throw new Error(
            "Parede independente precisa de from/to ou path.points com ao menos dois pontos",
          );
        }
        let localOrigin = null;
        let resolvedPoints = points.map((point) => {
          if (!Array.isArray(point) || point.length !== 2) {
            throw new Error(`Cada ponto de ${pointSource} precisa ser [x, y]`);
          }
          const resolved = point.map((value) =>
            plan.resolve(value, localOrigin),
          );
          if (!resolved.every(Number.isFinite)) {
            throw new Error(
              `As coordenadas de ${pointSource} precisam ser numéricas`,
            );
          }
          localOrigin = { x0: resolved[0], y0: resolved[1] };
          return resolved;
        });
        const thickness = Number(
          definition.thickness ?? plan.catalog.walls?.thickness ?? 0.12,
        );
        const baseDefinition = definition.base ?? "terrain";
        const base = baseDefinition === "terrain" ? "terrain" : "level";
        const baseZ =
          base === "terrain"
            ? terrainMinimumZ
            : plan.resolve(
                typeof baseDefinition === "object"
                  ? baseDefinition?.level
                  : baseDefinition,
              );
        const roofOnly = ["roofs", "roof"].includes(definition.top);
        const undersideLimits = this.undersideLimits(
          plan,
          definition.top,
          thickness / 2,
        );
        const stairFootprints = undersideLimits
          .map((limit) => limit.stairFootprint)
          .filter(Boolean);
        const underStair =
          stairFootprints.length === undersideLimits.length &&
          stairFootprints.length > 0;
        const alignment =
          definition.alignment ?? (underStair ? "inside" : "center");
        const inset = plan.resolve(definition.inset ?? 0);
        if (!["inside", "center", "outside"].includes(alignment))
          throw new Error("alignment precisa ser inside, center ou outside");
        if (!Number.isFinite(inset) || inset < 0)
          throw new Error("inset precisa ser um número não negativo");
        if (!underStair && (alignment !== "center" || inset !== 0)) {
          throw new Error(
            "alignment interno/externo e inset exigem top referenciando apenas lances ou patamares de escada",
          );
        }
        if (underStair) {
          resolvedPoints = this.insetStairWallPath(
            resolvedPoints,
            stairFootprints,
            thickness,
            alignment,
            inset,
          );
        }
        if (roofOnly && !roofLimits.length) {
          throw new Error(
            'A parede com top: "roofs" precisa de um telhado válido acima da base',
          );
        }
        const automaticTop = definition.top === undefined;
        const defaultFloor =
          floors.find((floor) => floor.id === scopeFields.scopeFloorId) ??
          floors.find(
            (floor) => Math.abs(Number(floor.z0 ?? 0) - baseZ) < 1e-8,
          ) ??
          floors[0];
        const defaultTop =
          automaticTop && base === "level"
            ? baseZ + Number(defaultFloor.h ?? 0)
            : groundLevel;
        const topZ = roofOnly
          ? Math.max(...roofLimits.map((roof) => roof.peakZ))
          : plan.resolve(
              this.topLevel(definition.top) ??
                (undersideLimits.length
                  ? Math.max(
                      ...undersideLimits.map((limit) => limit.peakZ),
                      ...floors.map(
                        (floor) => Number(floor.z0 ?? 0) + Number(floor.h ?? 0),
                      ),
                    )
                  : defaultTop),
            );
        if (
          !Number.isFinite(thickness) ||
          thickness <= 0 ||
          !Number.isFinite(baseZ) ||
          !Number.isFinite(topZ)
        ) {
          throw new Error(
            "Parede precisa de thickness positiva e cota superior numérica",
          );
        }
        const x0 = Math.min(...resolvedPoints.map(([x]) => x)) - thickness / 2;
        const x1 = Math.max(...resolvedPoints.map(([x]) => x)) + thickness / 2;
        const y0 =
          Math.min(...resolvedPoints.map(([, y]) => y)) - thickness / 2;
        const y1 =
          Math.max(...resolvedPoints.map(([, y]) => y)) + thickness / 2;
        const wall = {
          ...definition,
          ...scopeFields,
          id: definition.id,
          type: "wall",
          path: { ...definition.path, points: resolvedPoints },
          base,
          baseZ,
          top: roofOnly
            ? "roof"
            : undersideLimits.length
              ? definition.top
              : { ...definition.top, level: topZ },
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
            .filter(
              (room) =>
                room.x0 < x1 &&
                room.x1 > x0 &&
                room.y0 < y1 &&
                room.y1 > y0 &&
                room.z0 <= topZ &&
                room.z1 >= baseZ,
            )
            .map((room) => room.id),
        };
        if (wall.base !== "terrain" && wall.base !== "level") {
          throw new Error(
            'A base da parede precisa ser "terrain" ou { level: "referência.z0" }',
          );
        }
        if (wall.h <= 0)
          throw new Error(
            "A cota superior da parede precisa ficar acima da base",
          );
        const automaticRoofs = automaticTop
          ? this.limitsAboveBase(
              FloorPlanWallGeometry.roofLimitsForWall(overheadRoofs, wall),
              baseZ,
            )
          : [];
        if (automaticTop && stairLimits === null)
          stairLimits = this.independentStairLimits(plan);
        const automaticLimits = automaticTop
          ? [
              ...this.limitsAboveBase(stairLimits, baseZ),
              ...this.overheadSlabLimits(plan, floors, baseZ),
            ]
          : [];
        wall.geometryParts = this.geometryParts(wall).map((part) => {
          const [x, y] = part.from;
          const dx = part.to[0] - x;
          const dy = part.to[1] - y;
          const length = Math.hypot(dx, dy);
          const ux = dx / length;
          const uy = dy / length;
          const makeFaces = (top) =>
            FloorPlanWallGeometry.boxFaces(
              0,
              -thickness / 2,
              part.z0,
              length,
              thickness / 2,
              top,
            ).map((face) =>
              face.map(([along, across, z]) => [
                x + ux * along - uy * across,
                y + uy * along + ux * across,
                z,
              ]),
            );
          const solids = automaticTop
            ? FloorPlanWallGeometry.automaticWallSolids(
                makeFaces,
                part.z1,
                automaticLimits,
                thickness,
                undefined,
                automaticRoofs,
              )
            : FloorPlanWallGeometry.wallSolids(
                makeFaces(part.z1),
                roofLimits,
                roofOnly,
                undersideLimits,
                thickness,
              );
          return { ...part, ...scopeFields, roofOnly, undersideLimits, solids };
        });
        if (roofOnly) {
          const covered = resolvedPoints.slice(0, -1).some(
            (from, i) =>
              FloorPlanWallGeometry.roofSection(
                [
                  [0, baseZ],
                  [1, baseZ],
                  [1, topZ],
                  [0, topZ],
                ],
                from,
                resolvedPoints[i + 1],
                roofLimits,
                true,
              ).length > 0,
          );
          if (!covered)
            throw new Error(
              'A parede com top: "roofs" não encontra nenhum telhado acima da base ao longo do seu caminho',
            );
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
  },

  normalizeRoomWalls(plan, config) {
    plan.walls = new Map();
    plan.independentWalls = new Map();
    const floors = config.floors ?? [config];
    const roomFloors = new Map();
    floors.forEach((floor) => {
      (floor.rooms ?? []).forEach((room) => {
        roomFloors.set(room.id, floor);
      });
    });
    const thickness = Number(plan.catalog.walls?.thickness ?? 0.12);
    if (!Number.isFinite(thickness) || thickness <= 0) {
      plan.errors.push({
        category: "wall",
        message: "A espessura padrão de parede precisa ser um número positivo",
      });
      return;
    }

    const context = {
      plan,
      config,
      floors,
      roomFloors,
      thickness,
      roofLimits: this.roofLimits(plan, config),
      overheadRoofs: this.roofLimits(plan, config, true),
    };
    context.roomVolumes = this.normalizeRoomWallDefinitions(context);
    this.buildRoomWallSolids(context);
    this.normalizeIndependentWalls(context);

    plan.wallRenderParts = [
      ...plan.walls.values(),
      ...[...plan.independentWalls.values()].flatMap(
        (wall) => wall.geometryParts,
      ),
    ];
  },
};

window.FloorPlanWalls = FloorPlanWalls;
