const FloorPlanMetrics = {
  netRoomArea(plan, id, reference) {
    return plan.netRoomAreas?.get(id) ?? reference.netArea
      ?? (reference.unused === true ? 0 : reference.area());
  },

  floorsOverlap(plan, firstId, secondId) {
    if (firstId === secondId) return true;
    const footprint = (id) => (plan.allSlabs ?? []).filter((slab) => slab.floorId === id)
      .flatMap((slab) => slab.parts);
    const first = footprint(firstId), second = footprint(secondId);
    if (!first.length || !second.length) return true;
    return first.some((a) => second.some((b) =>
      Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-8 &&
      Math.min(a.y + a.l, b.y + b.l) - Math.max(a.y, b.y) > 1e-8));
  },

  wallOverlapsFloor(plan, wall, floorId) {
    if (!wall.sourceRoomIds?.length) return true;
    return wall.sourceRoomIds.some((id) => {
      const sourceId = plan.roomFloorConfigs?.get(id)?.id
        ?? plan.allRooms?.find((room) => room.id === id)?.floorId;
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
      if (!reference) throw new Error(`Unknown building placement reference: ${referenceId}`);
      const x0 = reference.x0(), y0 = reference.y0();
      const x1 = reference.x1(), y1 = reference.y1();
      return { x0, y0, x1, y1, width: x1 - x0, height: y1 - y0 };
    }
    const referenceRooms = plan.model?.floors?.flatMap((floor) => floor.rooms ?? []) ?? [];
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

  calculateNetRoomArea(plan, room) {
    const prepared = plan.netRoomAreas?.get(room.dataset.id);
    if (prepared !== undefined) return prepared;
    return FloorPlanModel.calculateNetRoomArea(
      room,
      plan.roomElements,
      plan.itemElements,
    );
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
      top: same(fragment.y, source.y) ? sourceWalls.top : "open",
      right: same(fragment.x + fragment.w, source.x + source.w)
        ? sourceWalls.right
        : "open",
      bottom: same(fragment.y + fragment.l, source.y + source.l)
        ? sourceWalls.bottom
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
    return { gable: "duas águas", shed: "uma água", "bay-hip": "três águas (bay window)" }[type] || type || "—";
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
