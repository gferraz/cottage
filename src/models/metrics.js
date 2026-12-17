const FloorPlanMetrics = {
  buildingEnvelope(plan) {
    const bounds = {
      x0: Infinity,
      y0: Infinity,
      z0: Infinity,
      x1: -Infinity,
      y1: -Infinity,
      z1: -Infinity,
    };
    const add = (x0, y0, z0, x1, y1, z1) => {
      if (![x0, y0, z0, x1, y1, z1].every(Number.isFinite)) return;
      bounds.x0 = Math.min(bounds.x0, x0);
      bounds.x1 = Math.max(bounds.x1, x1);
      bounds.y0 = Math.min(bounds.y0, y0);
      bounds.y1 = Math.max(bounds.y1, y1);
      bounds.z0 = Math.min(bounds.z0, z0);
      bounds.z1 = Math.max(bounds.z1, z1);
    };
    const floors = plan.model?.floors ??
      plan.currentConfig?.floors ?? [plan.currentConfig ?? {}];
    for (const entry of [...(plan.allRooms ?? []), ...(plan.allStairs ?? [])]) {
      const geometry = plan.getRoomGeometry(entry.id);
      const floor =
        floors.find((item) => item.id === entry.floorId) ?? entry.floor ?? {};
      for (const part of geometry?.normalizedParts ?? []) {
        const z0 = Number(part.z0 ?? floor.z0 ?? 0);
        const ceiling = Number(floor.h ?? 0);
        const partTop = Number(part.z1 ?? z0);
        const z1 =
          partTop > z0
            ? partTop
            : z0 + (plan.stairDefinitions?.has(entry.id) ? 0 : ceiling);
        add(part.x, part.y, z0, part.x + part.w, part.y + part.l, z1);
      }
    }
    for (const slab of plan.allSlabs ?? []) {
      for (const part of slab.parts ?? []) {
        const z1 = Number(slab.z0 ?? 0);
        add(
          part.x,
          part.y,
          z1 - Number(slab.thickness ?? 0),
          part.x + part.w,
          part.y + part.l,
          z1,
        );
      }
    }
    for (const wall of plan.independentWalls?.values() ?? []) {
      add(
        wall.x0(),
        wall.y0(),
        Number(wall.z0),
        wall.x1(),
        wall.y1(),
        Number(wall.topZ),
      );
    }
    for (const roof of plan.allRoofs ?? []) {
      try {
        if (roof.type === "bay-hipped") {
          for (const surface of FloorPlanRoofGeometry.intersectingSurfaces(
            plan,
            [roof],
          )) {
            for (const point of surface.polygons.flat())
              add(point[0], point[1], point[2], point[0], point[1], point[2]);
          }
        } else {
          const geometry =
            roof.type === "shed"
              ? FloorPlanRoofs.shedGeometry(plan, roof)
              : roof.type === "gable"
                ? FloorPlanRoofGeometry.gableGeometry(plan, roof)
                : null;
          if (geometry)
            add(
              geometry.x0,
              geometry.y0,
              geometry.minZ,
              geometry.x1,
              geometry.y1,
              geometry.peakZ,
            );
        }
      } catch {
        /* Invalid geometry is reported by the project's validation. */
      }
    }
    if (!Number.isFinite(bounds.x0)) return null;
    const floorElevations = floors
      .map((floor) => Number(floor.z0 ?? 0))
      .filter(Number.isFinite);
    if (floorElevations.length) bounds.z0 = Math.min(...floorElevations);
    return {
      ...bounds,
      width: bounds.x1 - bounds.x0,
      length: bounds.y1 - bounds.y0,
      height: bounds.z1 - bounds.z0,
    };
  },

  netRoomArea(plan, id) {
    const prepared = plan.netRoomAreas?.get(id);
    if (prepared !== undefined) return prepared;
    const definition = plan.roomDefinitions?.get(id);
    if (definition?.unused === true) return 0;
    return plan.roomReferences?.get(id)?.area() ?? 0;
  },

  floorsOverlap(plan, firstId, secondId) {
    if (firstId === secondId) return true;
    const footprint = (id) =>
      (plan.allSlabs ?? [])
        .filter((slab) => slab.floorId === id)
        .flatMap((slab) => slab.parts);
    const first = footprint(firstId),
      second = footprint(secondId);
    if (!first.length || !second.length) return true;
    return first.some((a) =>
      second.some(
        (b) =>
          Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-8 &&
          Math.min(a.y + a.l, b.y + b.l) - Math.max(a.y, b.y) > 1e-8,
      ),
    );
  },

  wallOverlapsFloor(plan, wall, floorId) {
    if (!wall.sourceRoomIds?.length) return true;
    return wall.sourceRoomIds.some((id) => {
      const sourceId =
        plan.roomFloorConfigs?.get(id)?.id ??
        plan.allRooms?.find((room) => room.id === id)?.floorId;
      return !sourceId || this.floorsOverlap(plan, sourceId, floorId);
    });
  },

  bounds(plan, { includeItems = false } = {}) {
    const elements = includeItems
      ? [...plan.roomElements, ...plan.itemElements]
      : plan.roomElements;
    if (elements.length === 0) return null;

    const x0 = Math.min(...elements.map((element) => element.x0()));
    const y0 = Math.min(...elements.map((element) => element.y0()));
    const x1 = Math.max(...elements.map((element) => element.x1()));
    const y1 = Math.max(...elements.map((element) => element.y1()));
    return { x0, y0, x1, y1, width: x1 - x0, height: y1 - y0 };
  },

  buildingReferenceBounds(plan) {
    const referenceId = plan.model?.config?.building?.reference;
    if (referenceId) {
      const reference = plan.references?.get(referenceId);
      if (!reference)
        throw new Error(`Unknown building placement reference: ${referenceId}`);
      const x0 = reference.x0(),
        y0 = reference.y0();
      const x1 = reference.x1(),
        y1 = reference.y1();
      return { x0, y0, x1, y1, width: x1 - x0, height: y1 - y0 };
    }
    const referenceRooms =
      plan.model?.floors?.flatMap((floor) => floor.rooms ?? []) ?? [];
    const geometries = referenceRooms
      .map((room) =>
        room.id && plan.roomDefinitions?.has(room.id)
          ? plan.getRoomGeometry(room.id)
          : null,
      )
      .filter(Boolean);
    if (!geometries.length) return this.bounds(plan);

    const x0 = Math.min(...geometries.map((geometry) => geometry.x0()));
    const y0 = Math.min(...geometries.map((geometry) => geometry.y0()));
    const x1 = Math.max(...geometries.map((geometry) => geometry.x1()));
    const y1 = Math.max(...geometries.map((geometry) => geometry.y1()));
    return { x0, y0, x1, y1, width: x1 - x0, height: y1 - y0 };
  },

  calculateRoomArea(plan) {
    return this.calculateUnionArea(
      plan.roomElements.flatMap((room) => room.geometryParts),
    );
  },

  calculateUnionArea(rectangles) {
    return FloorPlanModel.calculateUnionArea(rectangles);
  },

  calculateNetRoomArea(plan, id) {
    const prepared = plan.netRoomAreas?.get(id);
    if (prepared !== undefined) return prepared;
    const describeRoom = (roomId) => {
      const definition = plan.roomDefinitions.get(roomId);
      const geometry = plan.getRoomGeometry(roomId);
      return {
        id: roomId,
        unused: definition.unused === true,
        overlapTargets: plan.normalizeOverlapTargets(definition.overlaps),
        parts: geometry.normalizedParts.map((part) => ({
          ...part,
          overlapTargets: plan.normalizeOverlapTargets(
            part.overlaps ?? definition.overlaps,
          ),
        })),
      };
    };
    const rooms = [...plan.roomDefinitions.entries()]
      .filter(
        ([roomId]) =>
          !plan.invalidRoomIds?.has(roomId) &&
          !plan.stairDefinitions?.has(roomId),
      )
      .map(([roomId]) => describeRoom(roomId));
    const room = rooms.find((entry) => entry.id === id);
    if (!room) return 0;
    const items = (plan.allItems ?? []).map((item) => ({
      x: item.x,
      y: item.y,
      w: item.w,
      l: item.l,
      overlapTargets: plan.normalizeOverlapTargets(item.overlaps),
    }));
    return FloorPlanModel.calculateNetRoomArea(room, rooms, items);
  },

  subtractRectangles(rectangle, cutters) {
    let fragments = [
      { x: rectangle.x, y: rectangle.y, w: rectangle.w, l: rectangle.l },
    ];
    cutters.forEach((cutter) => {
      fragments = fragments.flatMap((fragment) => {
        const x0 = Math.max(fragment.x, cutter.x);
        const y0 = Math.max(fragment.y, cutter.y);
        const x1 = Math.min(fragment.x + fragment.w, cutter.x + cutter.w);
        const y1 = Math.min(fragment.y + fragment.l, cutter.y + cutter.l);
        if (x1 <= x0 || y1 <= y0) return [fragment];
        return [
          { x: fragment.x, y: fragment.y, w: fragment.w, l: y0 - fragment.y },
          {
            x: fragment.x,
            y: y1,
            w: fragment.w,
            l: fragment.y + fragment.l - y1,
          },
          { x: fragment.x, y: y0, w: x0 - fragment.x, l: y1 - y0 },
          { x: x1, y: y0, w: fragment.x + fragment.w - x1, l: y1 - y0 },
        ].filter((part) => part.w > 1e-9 && part.l > 1e-9);
      });
    });
    return fragments;
  },

  fragmentWalls(fragment, source, sourceWalls) {
    const epsilon = 1e-9;
    const same = (first, second) => Math.abs(first - second) <= epsilon;
    return {
      front: same(fragment.y, source.y) ? sourceWalls.front : "open",
      right: same(fragment.x + fragment.w, source.x + source.w)
        ? sourceWalls.right
        : "open",
      rear: same(fragment.y + fragment.l, source.y + source.l)
        ? sourceWalls.rear
        : "open",
      left: same(fragment.x, source.x) ? sourceWalls.left : "open",
    };
  },

  formatMeters(value) {
    return Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  },

  formatFixed(value) {
    return Number(value).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  },

  roofTypeLabel(type) {
    return (
      {
        gable: "duas águas",
        shed: "uma água",
        "bay-hipped": "três águas (bay window)",
      }[type] ||
      type ||
      "—"
    );
  },

  roofOrientationLabel(orientation) {
    return (
      { longitudinal: "longitudinal", transverse: "transversal" }[
        orientation
      ] ||
      orientation ||
      "—"
    );
  },
};

window.FloorPlanMetrics = FloorPlanMetrics;
