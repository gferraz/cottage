const legacyRoofElevationKey = Symbol("legacyBayRoofZ0FromWindows");

const FloorPlanBayRoof = {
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
    const pitch = FloorPlanRoofGeometry.pitchDegrees(options.pitch ?? 30);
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
};

window.FloorPlanBayRoof = FloorPlanBayRoof;
