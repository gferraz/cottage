const FloorPlanRoomGeometry = {
  createRoomReference(plan, id) {
    const floor = plan.roomFloorConfigs?.get(id);
    const reference = {
      id,
      label: plan.roomDefinitions.get(id)?.label || id,
      floorId: floor?.id ?? null,
      floorLabel: floor?.label ?? null,
      x0: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).x0(),
      x1: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).x1(),
      xc: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).xc(),
      y0: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).y0(),
      y1: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).y1(),
      yc: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).yc(),
      z0: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).z0(),
      z1: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).z1(),
      zc: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).zc(),
      h: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).h(),
      w: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).w(),
      l: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).l(),
      area: () => FloorPlanRoomGeometry.getRoomGeometry(plan, id).area(),
      wallState: (side) =>
        FloorPlanRoomGeometry.getRoomGeometry(plan, id).wallState(side),
      hasWall: (side) =>
        FloorPlanRoomGeometry.getRoomGeometry(plan, id).hasWall(side),
      get normalizedParts() {
        return FloorPlanRoomGeometry.getRoomGeometry(plan, id).normalizedParts;
      },
      get nominalGeometry() {
        return FloorPlanRoomGeometry.getRoomGeometry(plan, id).nominalGeometry;
      },
      get geometryParts() {
        return FloorPlanRoomGeometry.getRoomGeometry(plan, id).geometryParts;
      },
      get partReferences() {
        return FloorPlanRoomGeometry.getRoomGeometry(plan, id).partReferences;
      },
    };
    FloorPlanGeometryBox.attach(reference, {
      compound: Boolean(plan.roomDefinitions.get(id)?.parts?.length),
      label: id,
    });
    return reference;
  },

  normalizeParts(plan, parts) {
    const owner = parts[0]?.id && plan.partOwners?.get(parts[0].id);
    const parent = owner && plan.roomDefinitions?.get(owner);
    if (parent && FloorPlanStairPath.isPath(parent))
      return FloorPlanRoomGeometry.getRoomGeometry(plan, owner).normalizedParts;
    const localReferences = new Map();
    const scoped = FloorPlanGeometry.inContext(plan, {
      partScopes: [
        ...FloorPlanGeometry.context(plan).partScopes,
        localReferences,
      ],
    });
    const geometries = new Map();
    const pending = new Set();
    const geometryAt = (index) => {
      if (geometries.has(index)) return geometries.get(index);
      const part = parts[index];
      if (pending.has(index))
        throw new Error(
          `Referência circular entre partes: ${part.id || index + 1}`,
        );
      pending.add(index);
      try {
        const geometry = {
          ...scoped.normalizeGeometry(part),
          id: part.id || `part-${index + 1}`,
        };
        geometries.set(index, geometry);
        return geometry;
      } finally {
        pending.delete(index);
      }
    };
    parts.forEach((part, index) => {
      const id = part.id || `part-${index + 1}`;
      const reference = FloorPlanGeometryBox.fromGeometry(
        () => geometryAt(index),
        { label: id },
      );
      localReferences.set(id, reference);
    });
    return parts.map((_, index) => geometryAt(index));
  },

  getRoomGeometry(plan, id) {
    if (id === undefined || id === null || String(id).trim() === "") {
      const knownIds = [...(plan.roomDefinitions?.keys() ?? [])].join(", ");
      const caller = new Error().stack?.split("\n").slice(2, 5).join(" <- ");
      throw new Error(
        `Missing room reference ID while resolving geometry. Known room IDs: ${knownIds || "none"}. Call chain: ${caller || "unavailable"}`,
      );
    }
    if (plan.roomGeometryCache?.has(id)) return plan.roomGeometryCache.get(id);
    if (!plan.roomDefinitions?.has(id))
      throw new Error(`Unknown room reference: ${id}`);
    if (plan.roomGeometryStack?.has(id))
      throw new Error(`Circular room reference: ${id}`);

    plan.roomGeometryStack.add(id);
    try {
      const room = plan.roomDefinitions.get(id);
      const owningFloor = plan.roomFloorConfigs?.get(id);
      const scoped = FloorPlanGeometry.inContext(plan, {
        ...(owningFloor
          ? {
              floorZ: Number(owningFloor.z0 ?? 0),
              floorX: plan.resolve(owningFloor.x0 ?? 0),
              floorY: plan.resolve(owningFloor.y0 ?? 0),
              floorId: owningFloor.id ?? null,
            }
          : {}),
        itemReferences: false,
      });
      const { normalizedParts, nominalGeometry } =
        FloorPlanGeometryDomain.normalizeRoomGeometry(scoped, room);
      if (plan.stairDefinitions?.has(id)) {
        for (const part of normalizedParts) {
          if (FloorPlanGeometry.hasClass(part.classes, "stair-flight")) {
            if (!(part.h > 0))
              throw new Error("Lance de escada precisa ter altura positiva");
            FloorPlanGeometry.stairSteps(part);
          } else if (
            FloorPlanGeometry.hasClass(part.classes, "stair-landing") &&
            part.h !== 0
          ) {
            throw new Error("Patamar de escada precisa ter altura zero");
          }
        }
      }
      const compound = Boolean(room.parts?.length);
      const walls = plan.normalizeWalls(room.walls);
      const reference = FloorPlanGeometryBox.fromGeometry(nominalGeometry, {
        compound,
        label: id,
      });
      Object.assign(reference, {
        nominalGeometry,
        normalizedParts,
        // Compatibility projection: analyses still expect axis-aligned XY parts.
        geometryParts: normalizedParts.map(({ x, y, w, l, polygon }) => ({
          x,
          y,
          w,
          l,
          ...(polygon ? { polygon } : {}),
        })),
        area: () =>
          normalizedParts.reduce(
            (total, part) =>
              total +
              (part.polygon
                ? FloorPlanGeometryOperations.area(part.polygon)
                : part.w * part.l),
            0,
          ),
        wallState: (side) => walls[side],
        hasWall: (side) => walls[side] === "solid",
        partReferences: new Map(
          compound
            ? normalizedParts.map((part) => [
                part.id,
                FloorPlanGeometryBox.fromGeometry(part, { label: part.id }),
              ])
            : [],
        ),
      });
      plan.roomGeometryCache.set(id, reference);
      return reference;
    } finally {
      plan.roomGeometryStack.delete(id);
    }
  },
};

window.FloorPlanRoomGeometry = FloorPlanRoomGeometry;
