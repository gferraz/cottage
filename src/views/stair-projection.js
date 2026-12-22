const FloorPlanStairProjectionView = {
  floors(plan) {
    const selected = new Set(
      (plan.visibleFloors?.() ?? []).map((floor) => floor.id ?? null),
    );
    const rooms = (plan.allRooms ?? [])
      .filter(
        (room) =>
          selected.has(room.floorId ?? null) &&
          !plan.invalidRoomIds?.has(room.id),
      )
      .map((room) => ({
        id: room.id,
        floorId: room.floorId,
        parts: plan.getRoomGeometry(room.id).normalizedParts,
      }));
    return FloorPlanStairProjection.floorRegions(rooms, plan.allSlabs ?? []);
  },

  update(plan) {
    const entries = [];
    const add = (target, part, roomFloor = false) => {
      const angle = (part.rotation ?? 0) * Math.PI / 180;
      const cx = part.x + part.w / 2;
      const cy = part.y + part.l / 2;
      const rotate = ([x, y], radians) => [
        cx + (x - cx) * Math.cos(radians) - (y - cy) * Math.sin(radians),
        cy + (x - cx) * Math.sin(radians) + (y - cy) * Math.cos(radians),
        0,
      ];
      const pieces = FloorPlanGeometry.hasClass(part.classes, "stair-flight")
        ? FloorPlanGeometry.stairBoxes(part)
        : [part];
      const surfaces = pieces.map((piece) => ({
        owner: target,
        plane: piece.topPlane ?? [0, 0, roomFloor ? piece.z0 : piece.z1],
        polygon: FloorPlanGeometryOperations.rectangle(piece).map((point) => rotate(point, angle)),
      }));
      entries.push({ target, part, surfaces, local: (point) => rotate(point, -angle) });
    };
    const visible = (element) =>
      !["plan-hidden", "layer-hidden", "item-hidden"].some(
        (name) => element.classList.contains(name),
      );
    for (const element of [...(plan.roomElements ?? []), ...(plan.stairElements ?? [])]) {
      for (const part of element.normalizedParts ?? []) {
        const target = element.geometryParts.find((entry) => entry.id === part.id)?.element ?? element;
        if (visible(element) && visible(target))
          add(target, part, element.dataset.kind !== "stair");
      }
    }
    for (const element of plan.root.querySelectorAll(
      ".plan-furniture, .plan-wall:not(.plan-wall-virtual)",
    )) {
      if (visible(element) && element.projectionGeometry)
        add(element, element.projectionGeometry);
    }
    const scene = entries.flatMap(({ surfaces }) => surfaces);
    for (const floor of this.floors(plan)) {
      scene.push({
        owner: floor,
        plane: [0, 0, floor.z0],
        polygon: FloorPlanGeometryOperations.rectangle(floor),
      });
    }
    for (const [index, { target, part, surfaces, local }] of entries.entries()) {
      const polygons = FloorPlanStairProjection.exposedSurfaces(surfaces, scene);
      const localPolygons = polygons.map((polygon) => polygon.map(local));
      this.applyClip(target, part, localPolygons, index);
      if (target.dataset.kind === "stair")
        target.classList.toggle("stair-occluded", !polygons.length);
    }
    for (const outline of plan.root.querySelectorAll(".stair-step-outline-overlay")) {
      outline.style.clipPath =
        outline.stairProjectionTarget?.style.clipPath ?? "";
    }
  },

  applyClip(target, part, polygons, index) {
    target.querySelector(":scope > .stair-projection-clip")?.remove();
    if (!polygons.length) {
      target.style.clipPath = "polygon(0 0, 0 0, 0 0)";
      return;
    }
    const area = polygons.reduce(
      (total, polygon) => total + FloorPlanGeometryOperations.area(polygon),
      0,
    );
    if (Math.abs(area - part.w * part.l) < 1e-8) {
      target.style.clipPath = "";
      return;
    }
    const svg = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
    svg.classList.add("stair-projection-clip");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.position = "absolute";
    const defs = document.createElementNS(svg.namespaceURI, "defs");
    const clip = document.createElementNS(svg.namespaceURI, "clipPath");
    clip.id = `stair-projection-${index}`;
    clip.setAttribute("clipPathUnits", "objectBoundingBox");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute(
      "d",
      polygons
        .map(
          (polygon) =>
            `M${polygon
              .map(
                ([x, y]) =>
                  `${(x - part.x) / part.w},${(y - part.y) / part.l}`,
              )
              .join("L")}Z`,
        )
        .join(" "),
    );
    clip.append(path);
    defs.append(clip);
    svg.append(defs);
    target.append(svg);
    target.style.clipPath = `url(#${clip.id})`;
  },
};

window.FloorPlanStairProjectionView = FloorPlanStairProjectionView;
