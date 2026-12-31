const floorPlanRoofOcclusionCache = new WeakMap();
const FloorPlanStairProjectionView = {
  floors(plan) {
    const selected = new Set(
      (plan.visibleFloors?.() ?? []).map((floor) => floor.id ?? null),
    );
    const hiddenRooms = new Set((plan.roomElements ?? [])
      .filter((room) => room.classList?.contains?.("room-visibility-hidden"))
      .map((room) => room.dataset.id));
    const rooms = (plan.allRooms ?? [])
      .filter(
        (room) =>
          selected.has(room.floorId ?? null) &&
          !plan.invalidRoomIds?.has(room.id) && !hiddenRooms.has(room.id),
      )
      .map((room) => ({
        id: room.id,
        floorId: room.floorId,
        parts: plan.getRoomGeometry(room.id).normalizedParts,
      }));
    return FloorPlanStairProjection.floorRegions(rooms, plan.allSlabs ?? []);
  },

  footprint(target, piece) {
    if (
      !target.classList.contains("water-tank") &&
      target.dataset.itemType !== "round-table"
    ) return FloorPlanGeometryOperations.rectangle(piece);

    const radiusX = piece.w / 2;
    const radiusY = piece.l / 2;
    return Array.from({ length: 48 }, (_, index) => {
      const angle = index * Math.PI / 24;
      return [
        piece.x + radiusX * (1 + Math.cos(angle)),
        piece.y + radiusY * (1 + Math.sin(angle)),
        0,
      ];
    });
  },

  register(element, policy = {}) {
    element.dataset.planProjection = "";
    const role = policy.role ?? "annotation";
    element.planProjection = {
      ...policy,
      role,
      occludes: role !== "annotation" && policy.occludes === true,
    };
  },

  update(plan, { targetFilter = null } = {}) {
    const entries = [];
    const add = (target, part, {
      role = "annotation",
      owner = target,
      roomFloor = false,
      occludes = false,
      margin = 0,
      floorOnly = false,
      occlusionMode = "physical",
    } = {}) => {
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
      const subject = (piece) => ({
        x: piece.x - margin,
        y: piece.y - margin,
        w: piece.w + 2 * margin,
        l: piece.l + 2 * margin,
      });
      const surfaces = pieces.map((piece) => ({
        owner,
        plane: piece.topPlane ?? [0, 0, roomFloor ? piece.z0 : piece.z1],
        polygon: FloorPlanGeometryOperations.rectangle(subject(piece)).map((point) => rotate(point, angle)),
      }));
      const footprints = occludes ? pieces.map((piece, index) => ({
        ...surfaces[index],
        polygon: this.footprint(target, piece).map((point) => rotate(point, angle)),
      })) : [];
      entries.push({ target, owner, part, surfaces, footprints, role, occludes, roomFloor, margin, floorOnly, occlusionMode, local: (point) => rotate(point, -angle) });
    };
    const visible = (element) =>
      !["plan-hidden", "layer-hidden", "item-hidden", "room-visibility-hidden"].some(
        (name) => element.classList.contains(name),
      );
    for (const element of [...(plan.roomElements ?? []), ...(plan.stairElements ?? [])]) {
      for (const part of element.normalizedParts ?? []) {
        const target = element.geometryParts.find((entry) => entry.id === part.id)?.element ?? element;
        if (visible(element) && visible(target))
          add(target, part, {
            role: element.dataset.kind === "stair" ? "stair" : "floor",
            owner: element,
            roomFloor: element.dataset.kind !== "stair",
            occludes: true,
          });
      }
    }
    for (const element of plan.root.querySelectorAll("[data-plan-projection]")) {
      const { elevation, updateWhenHidden, ...policy } = element.planProjection;
      const geometry = element.projectionGeometry;
      if (geometry && (updateWhenHidden || visible(element)))
        add(element, elevation === undefined ? geometry : {
          ...geometry, z0: elevation, topPlane: undefined,
        }, policy);
    }
    const floorSurfaces = this.floors(plan).map((floor) => ({
      owner: floor,
      plane: [0, 0, floor.z0],
      polygon: FloorPlanGeometryOperations.rectangle(floor),
    }));
    const visibleRoofs = (plan.allRoofs ?? []).filter(
      (roof) =>
        plan.showRoofs !== false &&
        roof.visible !== false &&
        !plan.hiddenRoofs?.has(roof.id),
    );
    let roofCache = floorPlanRoofOcclusionCache.get(plan);
    const roofCacheMatches =
      Boolean(roofCache) &&
      roofCache.roofs === plan.allRoofs &&
      roofCache.config === plan.currentConfig &&
      roofCache.visible.length === visibleRoofs.length &&
      roofCache.visible.every((roof, index) => roof === visibleRoofs[index]);
    if (!roofCacheMatches) {
      roofCache = {
        roofs: plan.allRoofs,
        config: plan.currentConfig,
        visible: visibleRoofs,
        surfaces: FloorPlanRoofGeometry.intersectingSurfaces(
          plan,
          visibleRoofs,
        ).flatMap(({ roof, polygons }) =>
          polygons
            .map((vertices) =>
              FloorPlanPlanCompositor.surfaceFromVertices(vertices, roof),
            )
            .filter(Boolean),
        ),
      };
      floorPlanRoofOcclusionCache.set(plan, roofCache);
    }
    const roofSurfaces = roofCache.surfaces;
    const scene = FloorPlanPlanCompositor.occludingSurfaces(
      entries,
      floorSurfaces,
      roofSurfaces,
    );
    const planScene = FloorPlanPlanCompositor.occludingSurfaces(
      entries,
      floorSurfaces,
      [],
    );
    const floorScene = entries.filter((entry) => entry.roomFloor)
      .filter((entry) => entry.occludes)
      .flatMap(({ footprints }) => footprints);
    floorScene.push(...floorSurfaces);
    for (const [index, { target, part, surfaces, local, margin, floorOnly, roomFloor, role, occlusionMode }] of entries.entries()) {
      if (targetFilter && !targetFilter(target)) continue;
      if (occlusionMode === "overlay") {
        target.querySelector(":scope > .stair-projection-clip")?.remove();
        target.style.clipPath = "";
        continue;
      }
      const polygons = FloorPlanPlanCompositor.exposedSurfaces(
        surfaces,
        roomFloor || role === "item" || role === "stair"
          ? planScene
          : floorOnly
            ? floorScene
            : scene,
      );
      const localPolygons = polygons.map((polygon) => polygon.map(local));
      this.applyClip(target, part, localPolygons, index, margin
        ? FloorPlanGeometryOperations.area(surfaces[0].polygon)
        : part.w * part.l);
      if (target.dataset.kind === "stair")
        target.classList.toggle("stair-occluded", !polygons.length);
    }
    if (targetFilter) return;
    const annotations = plan.annotationLayer?.querySelectorAll(
      ".room-annotation[data-room-id]",
    ) ?? [];
    for (const [annotationIndex, annotation] of [...annotations].entries()) {
      const geometry = annotation.annotationGeometry;
      if (!geometry || annotation.dataset.floorProjection === "true") continue;
      const owner = [
        ...(plan.roomElements ?? []),
        ...(plan.stairElements ?? []),
      ].find((element) => element.dataset.id === annotation.dataset.roomId);
      const scale = Number(plan.viewportScale);
      const width = Number(annotation.offsetWidth) / scale;
      const length = Number(annotation.offsetHeight) / scale;
      const footprint = Number.isFinite(width) && width > 0 &&
        Number.isFinite(length) && length > 0
        ? {
            x: geometry.x + geometry.w / 2 - width / 2,
            y: geometry.y + geometry.l / 2 - length / 2,
            w: width,
            l: length,
          }
        : {
            x: geometry.x + geometry.w / 2 - 0.005,
            y: geometry.y + geometry.l / 2 - 0.005,
            w: 0.01,
            l: 0.01,
          };
      const polygons = FloorPlanPlanCompositor.exposedSurfaces(
        [{
          owner,
          plane: [0, 0, geometry.z0],
          polygon: FloorPlanGeometryOperations.rectangle(footprint),
        }],
        planScene,
      );
      annotation.classList.toggle(
        "annotation-occluded",
        owner?.classList.contains("stair-occluded") || !polygons.length,
      );
      this.applyClip(
        annotation,
        footprint,
        polygons,
        entries.length + annotationIndex,
        footprint.w * footprint.l,
      );
    }
    for (const outline of plan.root.querySelectorAll(".stair-step-outline-overlay")) {
      outline.style.clipPath =
        outline.stairProjectionTarget?.style.clipPath ?? "";
    }
  },

  applyClip(target, part, polygons, index, fullArea = part.w * part.l) {
    target.querySelector(":scope > .stair-projection-clip")?.remove();
    if (!polygons.length) {
      target.style.clipPath = "polygon(0 0, 0 0, 0 0)";
      return;
    }
    const area = polygons.reduce(
      (total, polygon) => total + FloorPlanGeometryOperations.area(polygon),
      0,
    );
    if (Math.abs(area - fullArea) < 1e-8) {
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
