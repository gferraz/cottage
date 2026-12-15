const FloorPlanHeadroom = {
  thresholds: [1.3, 1.8, 2.1, 2.3, 3.1, 4],

  enabled(plan, roomId) {
    return (
      plan.roomDefinitions.get(roomId)?.comfort_zones ??
      plan.roomFloorConfigs.get(roomId)?.comfort_zones ??
      plan.currentConfig?.comfort_zones ??
      true
    );
  },

  area(polygon) {
    return FloorPlanGeometryOperations.area(polygon);
  },

  rectangle({ x, y, w, l }) {
    return FloorPlanGeometryOperations.rectangle({ x, y, w, l });
  },

  // Subtract a convex footprint, preserving disjoint convex pieces.
  subtract(polygon, cutter) {
    return FloorPlanGeometryOperations.subtract(polygon, cutter);
  },

  union(polygons) {
    return FloorPlanGeometryOperations.union(polygons);
  },

  calculate(
    parts,
    surfaces,
    floorZ,
    deductions = [],
    thresholds = this.thresholds,
  ) {
    return FloorPlanHeadroomAnalysis.calculate(
      parts,
      surfaces,
      floorZ,
      deductions,
      thresholds,
    );
  },

  prepare(plan) {
    const phaseTimes = new Map();
    const phaseCounts = new Map();
    const measure = (name, callback) => {
      const start = performance.now();
      try {
        return callback();
      } finally {
        const duration = performance.now() - start;
        phaseTimes.set(name, (phaseTimes.get(name) ?? 0) + duration);
      }
    };
    const rooms = measure("preparo de cômodos e polígonos", () =>
      [...plan.roomDefinitions.entries()]
        .filter(([id]) => !plan.invalidRoomIds?.has(id))
        .map(([id, definition]) => {
          const reference = plan.getRoomGeometry(id);
          return {
            id,
            independentStair: plan.stairDefinitions?.has(id) ?? false,
            floorId: plan.roomFloorConfigs.get(id)?.id,
            z0: reference.z0(),
            overlapTargets: plan.normalizeOverlapTargets(definition.overlaps),
            parts: reference.normalizedParts.map((part) => ({
              ...part,
              overlapTargets: plan.normalizeOverlapTargets(
                part.overlaps ?? definition.overlaps,
              ),
            })),
          };
        }),
    );
    const items = measure("preparo de itens", () =>
      plan.allItems.map((item) => ({
        x: item.x,
        y: item.y,
        w: item.w,
        l: item.l,
        floorId: item.floorId,
        overlapTargets: plan.normalizeOverlapTargets(item.overlaps),
      })),
    );
    const surfaces = measure("coleta de telhados, lajes e escadas", () => [
      ...FloorPlanRoofGeometry.intersectingSurfaces(plan),
      ...FloorPlanHeadroomAnalysis.slabSurfaces(plan.allSlabs),
      ...FloorPlanHeadroomAnalysis.stairSurfaces(rooms),
    ]);
    const results = measure(
      "análise por cômodo",
      () =>
        new Map(
          rooms.map((room) => {
            const deductions = measure(
              "deduções e superfícies por cômodo",
              () =>
                FloorPlanRoomArea.deductionsFor(room, rooms, items, {
                  sameFloor: true,
                }),
            );
            const overhead = surfaces.filter(
              (surface) => surface.ownerId !== room.id,
            );
            return [
              room.id,
              FloorPlanHeadroomAnalysis.analyzeRoom(
                room,
                overhead,
                deductions,
                this.thresholds,
                (phase, duration, details) => {
                  const key = `  ${phase}`;
                  phaseTimes.set(key, (phaseTimes.get(key) ?? 0) + duration);
                  if (details) {
                    const counts = phaseCounts.get(key) ?? {};
                    for (const [name, value] of Object.entries(details))
                      counts[name] = (counts[name] ?? 0) + value;
                    phaseCounts.set(key, counts);
                  }
                },
              ),
            ];
          }),
        ),
    );
    plan.headroomResults ??= new Map();
    plan.headroomResults.clear();
    results.forEach((result, id) => {
      plan.headroomResults.set(id, result);
    });
    for (const [name, duration] of phaseTimes)
      console.info(`[floor-plan headroom] ${name}: ${duration.toFixed(2)} ms`);
    for (const [name, counts] of phaseCounts)
      console.info(`[floor-plan headroom] ${name}: ${JSON.stringify(counts)}`);
    return plan.headroomResults;
  },
};
window.FloorPlanHeadroom = FloorPlanHeadroom;
