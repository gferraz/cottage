// Parametric bay rooms keep rectangular references and an exact convex footprint.
class FloorPlanBayWindowOpeningError extends Error {}

const legacyRoofElevationKey = Symbol("legacyBayRoofZ0FromWindows");

const FloorPlanBayWindow = {
  isBay(room) {
    return room?.type === "bay-window";
  },

  faceName(value) {
    return String(value ?? "")
      .split(".")
      .at(-1);
  },

  roofForRoom(plan, room) {
    const config = plan.currentConfig ?? {};
    const roofs = config.floors
      ? [
          ...(config.roofs ?? []),
          ...config.floors.flatMap((floor) => floor.roofs ?? []),
        ]
      : (config.roofs ?? []);
    return roofs.find(
      (roof) => roof.type === "bay-hipped" && roof.bayRoomId === room.id,
    );
  },

  normalizeRoofs(config) {
    const copyMetadata = (source, target) =>
      window.FloorPlanParser?.copyMetadata(source, target) ?? target;
    const floors = config.floors ?? [config];
    const allRooms = floors.flatMap((floor) => floor.rooms ?? []);
    const roomsById = new Map(allRooms.map((room) => [room.id, room]));
    const existingRoofs = [
      ...(config.roofs ?? []),
      ...floors.flatMap((floor) => floor.roofs ?? []),
    ];
    const baseRoomId = (roof) =>
      typeof roof.base === "string" ? roof.base : roof.base?.id;
    const uniqueRoofId = (preferred) => {
      let id = preferred;
      let suffix = 2;
      while (existingRoofs.some((roof) => roof.id === id)) {
        id = `${preferred}-${suffix}`;
        suffix += 1;
      }
      return id;
    };
    const migrateLegacyRoomRoofs = (owner) => {
      const migrated = [];
      const rooms = (owner.rooms ?? []).map((room) => {
        if (room.roof === undefined) return room;
        const { roof: legacyRoof, ...cleanRoom } = room;
        copyMetadata(room, cleanRoom);
        if (
          !this.isBay(room) ||
          legacyRoof === false ||
          existingRoofs.some(
            (roof) =>
              roof.type === "bay-hipped" && baseRoomId(roof) === room.id,
          )
        )
          return cleanRoom;
        const options =
          legacyRoof && typeof legacyRoof === "object" ? legacyRoof : {};
        const id = uniqueRoofId(`${room.id}-roof`);
        const roofOptions = Object.fromEntries(
          ["z0", "pitch", "eave", "thickness"]
            .filter((key) => Object.hasOwn(options, key))
            .map((key) => [key, options[key]]),
        );
        const migratedRoof = {
          id,
          type: "bay-hipped",
          base: room.id,
          ...roofOptions,
          ...(roofOptions.z0 === undefined
            ? { [legacyRoofElevationKey]: true }
            : {}),
        };
        existingRoofs.push(migratedRoof);
        migrated.push(migratedRoof);
        return cleanRoom;
      });
      const result = {
        ...owner,
        ...(owner.rooms ? { rooms } : {}),
        ...(migrated.length
          ? { roofs: [...(owner.roofs ?? []), ...migrated] }
          : {}),
      };
      return copyMetadata(owner, result);
    };
    const normalize = (sourceOwner) => {
      const owner = migrateLegacyRoomRoofs(sourceOwner);
      if (!Array.isArray(owner.roofs)) return owner;
      const roofs = owner.roofs.map((roof) => {
        if (roof.type !== "bay-hipped") return roof;
        const normalizedRoof = Object.hasOwn(roof, "clearance")
          ? Object.fromEntries(
              Object.entries(roof).filter(([key]) => key !== "clearance"),
            )
          : roof;
        const roomId = baseRoomId(roof);
        const room = roomsById.get(roomId);
        if (!this.isBay(room))
          return copyMetadata(roof, { ...normalizedRoof, bayRoomId: roomId });
        return copyMetadata(roof, {
          ...normalizedRoof,
          bayRoomId: room.id,
          pitch: roof.pitch ?? 30,
          eave: roof.eave ?? 0.15,
          thickness: roof.thickness ?? 0.12,
          orientation: ["left", "right"].includes(room.facing)
            ? "longitudinal"
            : "transverse",
          clip_intersections: roof.clip_intersections ?? false,
        });
      });
      return copyMetadata(owner, { ...owner, roofs });
    };
    if (!config.floors) return normalize(config);
    const result = {
      ...normalize(config),
      floors: config.floors.map(normalize),
    };
    return copyMetadata(config, result);
  },

  roofOptions(plan, roof) {
    const options = roof;
    const pitch = plan.resolve(options.pitch ?? 30);
    const eave = plan.resolve(options.eave ?? 0.15);
    const thickness = plan.resolve(options.thickness ?? 0.12);
    if (options.z0 !== undefined) plan.resolve(options.z0);
    if (!Number.isFinite(pitch) || pitch <= 0 || pitch >= 90)
      throw new Error(
        "A inclinação do telhado do bay window deve estar entre 0 e 90 graus.",
      );
    if (!Number.isFinite(eave) || eave < 0)
      throw new Error("O beiral do bay window precisa ser não negativo.");
    if (!Number.isFinite(thickness) || thickness < 0)
      throw new Error(
        "A espessura do telhado do bay window precisa ser não negativa.",
      );
    return { pitch, eave, thickness };
  },

  resolveLegacyRoofElevations(plan, config) {
    const floors = config.floors ?? [config];
    const definitions = [
      ...(config.floors ? (config.roofs ?? []) : []),
      ...floors.flatMap((floor) => floor.roofs ?? []),
    ];
    for (const roof of definitions) {
      if (roof[legacyRoofElevationKey] !== true) continue;
      const roomId = typeof roof.base === "string" ? roof.base : roof.base?.id;
      const room = plan.roomDefinitions.get(roomId);
      if (!this.isBay(room) || plan.invalidRoomIds.has(roomId)) {
        delete roof[legacyRoofElevationKey];
        continue;
      }
      // Floor feature preparation reports invalid windows through its usual
      // opening validation path, so this elevation pass consumes valid tops.
      const { values: windowTops } = this.windowTopElevations(plan, room);
      if (!windowTops.length || !windowTops.every(Number.isFinite)) {
        delete roof[legacyRoofElevationKey];
        continue;
      }
      const z0 = Math.max(...windowTops) + 0.2;
      roof.z0 = z0;
      delete roof[legacyRoofElevationKey];
    }
  },

  roofGeometry(plan, roof, includeEaves = true) {
    const roomId = typeof roof.base === "string" ? roof.base : roof.base?.id;
    const room = plan.roomDefinitions.get(roomId);
    if (!this.isBay(room))
      throw new Error(
        "O telhado bay-hipped precisa de um cômodo bay-window como base.",
      );
    const options = this.roofOptions(plan, roof);
    const base = plan.getRoomGeometry(room.id);
    const geometry = base.normalizedParts[0];
    const floor = plan.roomFloorConfigs.get(room.id);
    const z0 =
      roof.z0 !== undefined
        ? plan.resolve(roof.z0)
        : FloorPlanRoofGeometry.baseCeilingZ(plan, base, 0, floor);
    if (!Number.isFinite(z0))
      throw new Error(
        "z0 do telhado bay-hipped precisa ser uma cota numérica.",
      );
    const p = geometry.polygon;
    const signed = p.reduce((sum, point, i) => {
      const next = p[(i + 1) % p.length];
      return sum + point[0] * next[1] - next[0] * point[1];
    }, 0);
    const sign = signed > 0 ? 1 : -1;
    const nominalBounds = p.map((point, i) => {
      const next = p[(i + 1) % p.length];
      const length = Math.hypot(next[0] - point[0], next[1] - point[1]);
      const a = (sign * (next[1] - point[1])) / length,
        b = (sign * (point[0] - next[0])) / length;
      return [a, b, 0, -a * point[0] - b * point[1]];
    });
    const tangent = Math.tan((options.pitch * Math.PI) / 180);
    const slopes = nominalBounds
      .slice(0, 3)
      .map(([a, b, , d]) => [a * tangent, b * tangent, 1, d * tangent - z0]);
    const eave = includeEaves ? options.eave : 0;
    const bounds = nominalBounds.map(([a, b, c, d], i) => [
      a,
      b,
      c,
      d - (i < 3 ? eave : 0),
    ]);
    // Offset the three exterior edges; the fourth remains against the house.
    const pad = Math.max(geometry.w, geometry.l) + eave * 10 + 1;
    let footprint = FloorPlanGeometryOperations.rectangle({
      x: geometry.x - pad,
      y: geometry.y - pad,
      w: geometry.w + 2 * pad,
      l: geometry.l + 2 * pad,
    });
    for (const plane of bounds)
      footprint = FloorPlanGeometryOperations.clipPolygon(footprint, plane);
    const polygons = slopes
      .map((plane, i) => {
        let face = footprint;
        for (const [j, other] of slopes.entries()) {
          if (j === i) continue;
          // Keep the region where this plane is the lowest of the three.
          face = FloorPlanGeometryOperations.clipPolygon(face, [
            other[0] - plane[0],
            other[1] - plane[1],
            0,
            other[3] - plane[3],
          ]);
        }
        return face.map(([x, y]) => [
          x,
          y,
          -(plane[0] * x + plane[1] * y + plane[3]),
        ]);
      })
      .filter(
        (face) =>
          face.length >= 3 && FloorPlanGeometryOperations.area(face) > 1e-10,
      );
    const points = polygons.flat();
    const x0 = Math.min(...points.map((p) => p[0])),
      x1 = Math.max(...points.map((p) => p[0]));
    const y0 = Math.min(...points.map((p) => p[1])),
      y1 = Math.max(...points.map((p) => p[1]));
    const peakZ = Math.max(...points.map((p) => p[2])),
      minZ = Math.min(...points.map((p) => p[2]));
    const ridge = points.filter((p) => Math.abs(p[2] - peakZ) < 1e-8);
    const ridgeStart = ridge[0],
      ridgeEnd =
        ridge.find(
          (p) => Math.hypot(p[0] - ridgeStart[0], p[1] - ridgeStart[1]) > 1e-8,
        ) ?? ridgeStart;
    return {
      base,
      bayRoomId: room.id,
      ...options,
      polygons,
      bounds,
      nominalBounds,
      slopes,
      peakZ,
      minZ,
      z0,
      baseElevation: z0,
      baseX0: geometry.x,
      baseX1: geometry.x + geometry.w,
      baseY0: geometry.y,
      baseY1: geometry.y + geometry.l,
      rise: peakZ - z0,
      x0,
      x1,
      y0,
      y1,
      roofWidth: x1 - x0,
      roofLength: y1 - y0,
      longitudinal: roof.orientation === "longitudinal",
      eave: [options.eave, options.eave],
      eave0: options.eave,
      eave1: options.eave,
      rake: [0, 0],
      ridgeLength: Math.hypot(
        ridgeEnd[0] - ridgeStart[0],
        ridgeEnd[1] - ridgeStart[1],
      ),
      ridgeX0: ridgeStart[0],
      ridgeY0: ridgeStart[1],
      ridgeX1: ridgeEnd[0],
      ridgeY1: ridgeEnd[1],
      surfaceArea: polygons.reduce(
        (area, polygon) =>
          area +
          FloorPlanGeometryOperations.area(polygon) /
            Math.cos((options.pitch * Math.PI) / 180),
        0,
      ),
    };
  },

  geometry(plan, room, geometry) {
    const roof = this.roofForRoom(plan, room);
    if (roof) this.roofOptions(plan, roof);
    if (room.parts?.length || geometry.rotation)
      throw new Error("Bay window não aceita parts ou rotação; use facing.");
    const facing = room.facing ?? "front";
    if (!["front", "rear", "left", "right"].includes(facing))
      throw new Error("Orientação inválida de bay window.");
    const angle = plan.resolve(room.angle ?? 45);
    if (!Number.isFinite(angle) || angle <= 0 || angle >= 90)
      throw new Error("O ângulo do bay window deve estar entre 0 e 90 graus.");
    const vertical = facing === "front" || facing === "rear";
    const width = vertical ? geometry.w : geometry.l;
    const depth = vertical ? geometry.l : geometry.w;
    const inset = depth / Math.tan((angle * Math.PI) / 180);
    if (!(width > 0 && depth > 0 && width - 2 * inset > 1e-8))
      throw new Error(
        "Bay window precisa de frente com largura positiva; reduza a profundidade ou aumente a largura/ângulo.",
      );
    const local = [
      [0, 0],
      [inset, depth],
      [width - inset, depth],
      [width, 0],
    ];
    const transform = ([u, v]) => {
      const { x, y, w, l } = geometry;
      if (facing === "front") return [x + u, y + l - v, 0];
      if (facing === "rear") return [x + w - u, y + v, 0];
      if (facing === "left") return [x + w - v, y + l - u, 0];
      return [x + v, y + u, 0];
    };
    const polygon = local.map(transform);
    return { ...geometry, polygon, bayFacing: facing, bayAngle: angle };
  },

  faces(geometry) {
    const p = geometry.polygon;
    return ["bay-left", "bay-front", "bay-right", "bay-rear"].map((side, i) => {
      let from = p[i],
        to = p[(i + 1) % 4];
      const horizontal = Math.abs(to[1] - from[1]) < 1e-8;
      const vertical = Math.abs(to[0] - from[0]) < 1e-8;
      if ((horizontal && from[0] > to[0]) || (vertical && from[1] > to[1]))
        [from, to] = [to, from];
      return {
        side,
        from,
        to,
        horizontal,
        diagonal: !horizontal && !vertical,
        length: Math.hypot(to[0] - from[0], to[1] - from[1]),
      };
    });
  },

  walls(plan, room, geometry, height, thickness) {
    const roofDefinition = this.roofForRoom(plan, room);
    const roof = roofDefinition
      ? this.roofGeometry(plan, roofDefinition)
      : null;
    const cap = roof
      ? [
          {
            peakZ: roof.peakZ,
            bounds: roof.nominalBounds.map(([a, b, c, d]) => [
              a,
              b,
              c,
              d - thickness,
            ]),
            slopes: roof.slopes,
          },
        ]
      : [];
    if (roof) height = roof.peakZ - geometry.z0;
    return this.faces(geometry)
      .filter((face) => face.side !== "bay-rear")
      .map((face) => {
        const { from, to, horizontal, diagonal } = face;
        const x = Math.min(from[0], to[0]) - (horizontal ? 0 : thickness / 2);
        const y = Math.min(from[1], to[1]) - (horizontal ? thickness / 2 : 0);
        const w = Math.abs(to[0] - from[0]) || thickness;
        const l = Math.abs(to[1] - from[1]) || thickness;
        return {
          id: `${room.id}-${face.side.replace(/^bay-/, "")}`,
          type: "wall",
          state: "solid",
          sourceRoomIds: [room.id],
          sourceSides: [{ roomId: room.id, side: face.side }],
          axis: diagonal ? "path" : horizontal ? "x" : "y",
          from: [...from.slice(0, 2), geometry.z0],
          to: [...to.slice(0, 2), geometry.z0],
          pos: [x, y, geometry.z0],
          size: [w, l, height],
          x,
          y,
          w,
          l,
          z0: geometry.z0,
          z1: geometry.z0 + height,
          h: height,
          thickness,
          color: plan.currentConfig.config?.walls?.color,
          undersideLimits: cap,
          roofOnly: false,
          touchedRoomIds: [room.id],
          adjacentEnclosedRoomIds: [room.id],
          bayFace: face.side,
        };
      });
  },

  openings(_plan, room) {
    const defaults = ["bay-left", "bay-front", "bay-right"].map((side) => ({
      id: `${room.id}-window-${side.replace(/^bay-/, "")}`,
      from: side,
    }));
    const supplied = room.windows ?? [];
    if (!Array.isArray(supplied))
      throw new Error("windows precisa ser uma lista.");
    const faceName = (value) => this.faceName(value);
    for (const opening of supplied) {
      if (
        !defaults.some((entry) => entry.id === opening.id) &&
        !defaults.some(
          (entry) => faceName(opening.wall ?? opening.from) === entry.from,
        )
      ) {
        throw new Error(
          `Face inválida para janela de bay-window: ${opening.wall ?? opening.from}. Use bay-left, bay-front ou bay-right.`,
        );
      }
    }
    const windows = defaults.map((entry) => {
      const override = supplied.find(
        (window) =>
          faceName(window.wall ?? window.from) === entry.from ||
          window.id === entry.id,
      );
      return { ...entry, ...override, bayRoomId: room.id, baySide: entry.from };
    });
    const extra = supplied.filter(
      (window) =>
        !defaults.some(
          (entry) =>
            faceName(window.wall ?? window.from) === entry.from ||
            window.id === entry.id,
        ),
    );
    return [
      ...FloorPlanOpenings.collect(
        { windows: [...windows, ...extra] },
        { roomId: room.id },
      ),
      {
        id: `${room.id}-opening-rear`,
        type: "opening",
        from: `${room.id}.bay-rear`,
        bayRoomId: room.id,
        baySide: "bay-rear",
      },
      ...FloorPlanOpenings.collect(
        { doors: room.doors, openings: room.openings },
        { roomId: room.id },
      ),
    ];
  },

  windowVertical(plan, geometry, opening) {
    const defaults = FloorPlanOpeningDefinitions.windowDefaults(plan, opening);
    const z0 =
      opening.dz !== undefined
        ? geometry.z0 + plan.resolve(opening.dz)
        : opening.z0 !== undefined
          ? plan.resolve(opening.z0)
          : geometry.z0 + plan.resolve(defaults.z0 ?? 0.9);
    const h = plan.resolve(opening.h ?? defaults.h ?? 1.2);
    if (![z0, h].every(Number.isFinite) || h <= 0 || z0 < geometry.z0) {
      throw new FloorPlanBayWindowOpeningError(
        `Abertura ${opening.id}: altura e peitoril inválidos para o bay window.`,
      );
    }
    return { z0, h, z1: z0 + h };
  },

  windowTopElevations(plan, room) {
    const values = [];
    const errors = [];
    let geometry;
    let openings;
    try {
      geometry = plan.getRoomGeometry(room.id).normalizedParts[0];
      openings = this.openings(plan, room).filter(
        (opening) => opening.type === "window" && opening.baySide,
      );
    } catch (error) {
      return { values, errors: [{ opening: room, message: error.message }] };
    }
    for (const opening of openings) {
      try {
        values.push(this.windowVertical(plan, geometry, opening).z1);
      } catch (error) {
        errors.push({ opening, message: error.message });
      }
    }
    return { values, errors };
  },

  normalizeOpening(plan, opening) {
    const roomId = opening.bayRoomId;
    const room = plan.getRoomGeometry(roomId);
    const geometry = room.normalizedParts[0];
    const baySide = this.faceName(opening.baySide);
    const face = this.faces(geometry).find((face) => face.side === baySide);
    const floor = plan.roomFloorConfigs.get(roomId);
    const height = geometry.h > 0 ? geometry.h : Number(floor.h);
    const rear = face.side === "bay-rear";
    const defaults = FloorPlanOpeningDefinitions.windowDefaults(plan, opening);
    const margin = rear ? 0 : Math.min(0.12, face.length / 5);
    const w = rear
      ? face.length
      : plan.resolve(opening.w ?? face.length - 2 * margin);
    const position = rear
      ? 0
      : plan.resolve(opening.dx ?? (face.length - w) / 2);
    const vertical = rear ? null : this.windowVertical(plan, geometry, opening);
    const z0 = rear ? geometry.z0 : vertical.z0;
    const bayRoom = plan.roomDefinitions.get(roomId);
    const roofDefinition = this.roofForRoom(plan, bayRoom);
    const roof =
      rear && roofDefinition ? this.roofGeometry(plan, roofDefinition) : null;
    // A rectangular connecting opening must fit below the lowest roof edge.
    const h = rear
      ? Math.min(height, roof ? roof.z0 - geometry.z0 : height)
      : vertical.h;
    if (
      ![w, position, z0, h].every(Number.isFinite) ||
      w <= 0 ||
      position < 0 ||
      position + w > face.length + 1e-8 ||
      h <= 0 ||
      z0 < geometry.z0 ||
      z0 + h > geometry.z0 + height + 1e-8
    ) {
      throw new Error(
        `Abertura ${opening.id}: dimensões fora da face do bay window.`,
      );
    }
    const ux = (face.to[0] - face.from[0]) / face.length,
      uy = (face.to[1] - face.from[1]) / face.length;
    const x = face.from[0] + position * ux,
      y = face.from[1] + position * uy;
    const wall = face.diagonal
      ? face.side
      : face.horizontal
        ? Math.abs(y - geometry.y) < 1e-8
          ? "front"
          : "rear"
        : Math.abs(x - geometry.x) < 1e-8
          ? "left"
          : "right";
    const feature = {
      ...opening,
      ...(rear ? {} : FloorPlanOpeningDefinitions.windowAppearance(defaults)),
      roomId,
      from: `${roomId}.${face.side}`,
      to: "exterior",
      type: rear ? "opening" : "window",
      wall,
      wallId: `${roomId}-${face.side.replace(/^bay-/, "")}`,
      wallLength: face.length,
      position,
      x,
      y,
      w,
      z0,
      z1: z0 + h,
      h,
      horizontal: face.horizontal,
      ...(face.diagonal ? { diagonal: true, ux, uy } : {}),
    };
    if (rear) {
      const adjacent = [...plan.roomDefinitions.keys()].find((id) => {
        if (
          id === roomId ||
          plan.roomFloorConfigs.get(id) !== floor ||
          plan.invalidRoomIds.has(id)
        )
          return false;
        const other = plan.getRoomGeometry(id);
        return face.horizontal
          ? (Math.abs(y - other.y0()) < 1e-8 ||
              Math.abs(y - other.y1()) < 1e-8) &&
              x >= other.x0() - 1e-8 &&
              x + w <= other.x1() + 1e-8
          : (Math.abs(x - other.x0()) < 1e-8 ||
              Math.abs(x - other.x1()) < 1e-8) &&
              y >= other.y0() - 1e-8 &&
              y + w <= other.y1() + 1e-8;
      });
      if (adjacent) feature.to = adjacent;
    }
    feature.void = { ...feature };
    feature.element = rear ? null : { ...feature };
    if (!rear) {
      const appearance = FloorPlanOpeningDefinitions.windowAppearance(defaults);
      feature.sashes = FloorPlanOpeningDefinitions.windowSashes(
        defaults.sashes,
      );
      feature.arrangement = appearance.arrangement;
      feature.components = FloorPlanOpeningGeometry.windowComponents(feature, {
        sashes: feature.sashes,
        arrangement: feature.arrangement,
        framing: appearance.framing,
        direction: appearance.direction,
      });
    }
    return FloorPlanGeometryBox.attach(feature, { label: feature.id });
  },
};
window.FloorPlanBayWindow = FloorPlanBayWindow;
