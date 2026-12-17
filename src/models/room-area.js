// Declarative XY deductions, independent of element visibility and rendering.
const FloorPlanRoomArea = {
  normalizeTargets(plan, value) {
    return plan.normalizeOverlapTargets(value);
  },

  prepareRoomParts(plan, id, definition, { overlays = false } = {}) {
    return plan.getRoomGeometry(id).normalizedParts.map((part) => ({
      ...part,
      overlapTargets: this.normalizeTargets(
        plan,
        part.overlaps ?? definition.overlaps,
      ),
      ...(overlays
        ? {
            overlayTargets: this.normalizeTargets(
              plan,
              part.overlays ?? definition.overlays,
            ),
          }
        : {}),
    }));
  },

  prepareOverlapItems(
    plan,
    {
      items = plan.allItems ?? [],
      geometry = true,
      floor = false,
      id = false,
      overlapTargets = true,
      overlayTargets = false,
    } = {},
  ) {
    return items.map((item) => ({
      ...(id ? { id: item.id } : {}),
      ...(geometry ? { x: item.x, y: item.y, w: item.w, l: item.l } : {}),
      ...(floor ? { floorId: item.floorId } : {}),
      ...(overlapTargets
        ? { overlapTargets: this.normalizeTargets(plan, item.overlaps) }
        : {}),
      ...(overlayTargets
        ? { overlayTargets: this.normalizeTargets(plan, item.overlays) }
        : {}),
    }));
  },

  prepareNetAreas(plan) {
    const rooms = [...plan.roomDefinitions.entries()]
      .filter(
        ([id]) =>
          !plan.invalidRoomIds?.has(id) && !plan.stairDefinitions?.has(id),
      )
      .map(([id, definition]) => ({
        id,
        unused: definition.unused === true,
        overlapTargets: this.normalizeTargets(plan, definition.overlaps),
        parts: this.prepareRoomParts(plan, id, definition),
      }));
    const items = this.prepareOverlapItems(plan);
    plan.netRoomAreas = new Map(
      rooms.map((room) => [
        room.id,
        FloorPlanRoomArea.netArea(
          room,
          FloorPlanRoomArea.deductionsFor(room, rooms, items),
        ),
      ]),
    );
    return plan.netRoomAreas;
  },
  deductionsFor(room, rooms, items, { sameFloor = false } = {}) {
    const targets = new Set([room.id]);
    room.parts.forEach((part) => {
      if (part.id) targets.add(`${room.id}.${part.id}`);
    });
    const eligible = (other) =>
      !other.independentStair && (!sameFloor || other.floorId === room.floorId);
    const matches = (values) => (values ?? []).some((id) => targets.has(id));
    return [
      ...rooms
        .filter((other) => other !== room && eligible(other))
        .flatMap((other) =>
          other.parts.filter((part) =>
            matches(part.overlapTargets ?? other.overlapTargets),
          ),
        ),
      ...items.filter((item) => eligible(item) && matches(item.overlapTargets)),
    ];
  },

  netArea(room, deductions) {
    if (room.unused === true) return 0;
    if (
      room.parts.some((part) => part.polygon) ||
      deductions.some((part) => part.polygon)
    ) {
      let polygons = room.parts.map((part) =>
        FloorPlanGeometryOperations.footprint(part),
      );
      for (const deduction of deductions)
        polygons = polygons.flatMap((polygon) =>
          FloorPlanGeometryOperations.subtract(
            polygon,
            FloorPlanGeometryOperations.footprint(deduction),
          ),
        );
      return polygons.reduce(
        (area, polygon) => area + FloorPlanGeometryOperations.area(polygon),
        0,
      );
    }
    const intersections = room.parts.flatMap((part) =>
      deductions.flatMap((other) => {
        const x = Math.max(part.x, other.x),
          y = Math.max(part.y, other.y);
        const x1 = Math.min(part.x + part.w, other.x + other.w);
        const y1 = Math.min(part.y + part.l, other.y + other.l);
        return x1 > x && y1 > y ? [{ x, y, w: x1 - x, l: y1 - y }] : [];
      }),
    );
    // Preserve the existing summed gross area, even for overlapping parts.
    const gross = room.parts.reduce((sum, part) => sum + part.w * part.l, 0);
    const deducted = FloorPlanGeometryOperations.partitionRectangles(
      intersections,
    ).reduce((sum, part) => sum + part.w * part.l, 0);
    return gross - deducted;
  },
};

window.FloorPlanRoomArea = FloorPlanRoomArea;
