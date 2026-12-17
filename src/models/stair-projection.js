// Physical plan visibility is independent of the room overlap graph.
const FloorPlanStairProjection = {
  intersection(a, b) {
    const x = Math.max(a.x, b.x),
      y = Math.max(a.y, b.y);
    const w = Math.min(a.x + a.w, b.x + b.w) - x;
    const l = Math.min(a.y + a.l, b.y + b.l) - y;
    return w > 1e-8 && l > 1e-8 ? { x, y, w, l } : null;
  },

  floorRegions(rooms, slabs = []) {
    return rooms.flatMap((room) =>
      room.parts.flatMap((part) => {
        const floorSlabs = slabs.filter(
          (slab) => (slab.floorId ?? null) === (room.floorId ?? null),
        );
        const pieces = floorSlabs.length
          ? floorSlabs.flatMap((slab) =>
              slab.parts
                .map((concrete) => this.intersection(part, concrete))
                .filter(Boolean),
            )
          : [part];
        return pieces.map((piece) => ({
          ...piece,
          z0: part.z0,
          floorId: room.floorId,
          roomId: room.id,
          partId: part.id,
          layer: room.layer ?? 0,
        }));
      }),
    );
  },

  layer(part, rooms, layers) {
    let layer = 1;
    for (const room of rooms)
      for (const floor of room.parts) {
        if (
          (floor.z0 ?? room.z0 ?? 0) > part.z1 + 1e-8 ||
          !this.intersection(part, floor)
        )
          continue;
        const roomLayer =
          layers.get(FloorPlanOverlapAnalysis.partKey(room.id, floor.id)) ?? 0;
        layer = Math.max(layer, roomLayer + 1);
      }
    return layer;
  },

  visiblePolygons(part, floors, stairParts = []) {
    if (part.rotation) return [FloorPlanGeometryOperations.rectangle(part)];
    const flight = FloorPlanGeometry.hasClass(part.classes, "stair-flight");
    const steps = flight ? FloorPlanGeometry.stairBoxes(part) : [part];
    const upperSteps = stairParts
      .filter(
        (other) =>
          other !== part &&
          !(other.ownerId === part.ownerId && other.id === part.id),
      )
      .flatMap((other) =>
        FloorPlanGeometry.hasClass(other.classes, "stair-flight")
          ? FloorPlanGeometry.stairBoxes(other)
          : [other],
      )
      .map((step) => ({ ...step, z0: step.z1 }));
    return FloorPlanGeometryOperations.union(
      steps.flatMap((step) => {
        let polygons = [FloorPlanGeometryOperations.rectangle(step)];
        for (const floor of [...floors, ...upperSteps]) {
          if (floor.z0 <= step.z1 + 1e-8 || !this.intersection(step, floor))
            continue;
          const cutter = FloorPlanGeometryOperations.rectangle(floor);
          polygons = polygons.flatMap((polygon) =>
            FloorPlanGeometryOperations.subtract(polygon, cutter),
          );
        }
        return polygons;
      }),
    );
  },
};

window.FloorPlanStairProjection = FloorPlanStairProjection;
