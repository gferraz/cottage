const FloorPlanDom = {
  addRoomAnnotation(plan, {
    roomId,
    label,
    x,
    y,
    w,
    l,
    z0 = 0,
    area = null,
    part = false,
    projected = false,
    visible = true,
    dimensions = true,
  }) {
    if (!plan.annotationLayer) return null;
    if (!label && !dimensions && area === null) return null;
    const annotation = document.createElement("div");
    annotation.className = "room-annotation";
    if (!visible) annotation.classList.add("room-visibility-hidden");
    annotation.dataset.planAnnotation = "room";
    if (roomId != null) annotation.dataset.roomId = String(roomId);
    if (projected) annotation.dataset.floorProjection = "true";
    annotation.annotationGeometry = { x, y, w, l, z0 };
    annotation.style.setProperty("--annotation-x", Number(x) + Number(w) / 2);
    annotation.style.setProperty("--annotation-y", Number(y) + Number(l) / 2);
    annotation.style.setProperty("--annotation-w", Number(w));

    if (label) {
      const roomLabel = document.createElement("span");
      roomLabel.className = "room-label";
      roomLabel.textContent = label;
      annotation.append(roomLabel);
    }

    if (dimensions) {
      const size = document.createElement("small");
      if (part) size.className = "part-dimensions";
      size.textContent = `${plan.formatMeters(w)}m × ${plan.formatMeters(l)}m`;
      annotation.append(size);
    }
    if (area !== null) {
      const areaLabel = document.createElement("small");
      areaLabel.className = "area";
      areaLabel.textContent = `Área: ${plan.formatMeters(area)}m²`;
      annotation.append(areaLabel);
    }

    plan.annotationLayer.append(annotation);
    return annotation;
  },

  configureWallTooltip(plan) {
    let tooltip;
    let activeWalls = [];
    const observer = new MutationObserver((records) => {
      records.forEach(({ target }) => {
        if (target.matches?.(".plan-wall")) {
          const title = target.getAttribute("title");
          if (title) target.dataset.wallTooltipTitle = title;
          else if (!activeWalls.includes(target))
            delete target.dataset.wallTooltipTitle;
        }
      });
    });
    observer.observe(plan.root, {
      subtree: true,
      attributes: true,
      attributeFilter: ["title"],
    });
    const hide = () => {
      activeWalls.forEach((wall) => {
        wall.setAttribute("title", wall.dataset.wallTooltipTitle ?? "");
      });
      activeWalls = [];
      if (tooltip) tooltip.hidden = true;
    };
    plan.root.addEventListener("pointermove", (event) => {
      // Room fills and labels can sit above independent knee walls.
      // Inspect the full stack so every coincident wall remains identifiable.
      const walls = document
        .elementsFromPoint(event.clientX, event.clientY)
        .filter(
          (element) =>
            element.matches(".plan-wall") && plan.root.contains(element),
        );
      if (plan.pointerPan || event.pointerType === "touch") {
        hide();
        return;
      }
      const namedWalls = walls.filter(
        (wall) => wall.dataset.wallTooltipTitle || wall.title,
      );
      const names = [
        ...new Set(
          namedWalls
            .map((wall) => (wall.dataset.wallTooltipTitle ??= wall.title))
            .filter(Boolean),
        ),
      ];
      if (!names.length) {
        hide();
        return;
      }
      if (
        namedWalls.some((wall) => !activeWalls.includes(wall)) ||
        activeWalls.some((wall) => !namedWalls.includes(wall))
      ) {
        hide();
        activeWalls = namedWalls;
        activeWalls.forEach((wall) => {
          wall.removeAttribute("title");
        });
        if (!tooltip) {
          tooltip = document.createElement("div");
          tooltip.className = "wall-tooltip";
          tooltip.setAttribute("role", "tooltip");
          document.body.append(tooltip);
        }
      }
      tooltip.textContent = names.join("\n");
      tooltip.hidden = false;
      tooltip.style.left = `${Math.max(4, Math.min(event.clientX + 12, window.innerWidth - tooltip.offsetWidth - 4))}px`;
      tooltip.style.top = `${Math.max(4, Math.min(event.clientY + 16, window.innerHeight - tooltip.offsetHeight - 4))}px`;
    });
    plan.root.addEventListener("pointerleave", hide);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
  },

  applyStairAppearance(
    plan,
    element,
    geometry,
    range,
    ownerId,
    partId = geometry.id,
  ) {
    const result = plan.stairAboveHeadroom?.get(ownerId);
    const part = result?.parts.get(partId);
    if (!result?.active || !part) {
      this.applyStairGradient(element, geometry, range);
      return;
    }
    const heightBackground = this.applyStairGradient(element, geometry, range);
    // Keep the elevation fill available when the headroom bands are disabled.
    const rectangles = part.steps
      .map((step) => {
        const x = ((step.x - geometry.x) / geometry.w) * 100;
        const y = ((step.y - geometry.y) / geometry.l) * 100;
        return `<rect x="${x}" y="${y}" width="${(step.w / geometry.w) * 100}" height="${(step.l / geometry.l) * 100}" fill="${FloorPlanStairHeadroom.aboveColor(step.minimum)}"/>`;
      })
      .join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none">${rectangles}</svg>`;
    element.style.setProperty(
      "--stair-headroom-background",
      `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / 100% 100% no-repeat`,
    );
    element.style.setProperty(
      "background",
      `var(--stair-headroom-background, ${heightBackground})`,
      "important",
    );
    element.dataset.stairGradient = "headroom";
    if (geometry.h > 0)
      element.style.setProperty(
        "--stair-step",
        (geometry.stairAxis === "horizontal" ? geometry.w : geometry.l) /
          part.steps.length,
      );
    const minimum = Math.min(...part.steps.map((step) => step.minimum));
    element.title = Number.isFinite(minimum)
      ? `Altura livre mínima sobre ${geometry.h > 0 ? "o lance" : "o patamar"}: ${minimum.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} m`
      : "Altura livre sobre a escada: sem cobertura definida";
  },

  applyStairGradient(element, geometry, range) {
    const color = (z) =>
      `color-mix(in srgb, var(--theme-circulation), var(--theme-stair-gradient-dark) ${(
        (1 - FloorPlanGeometry.stairGradientRatio(z, range)) * 100
      ).toFixed(4)}%)`;
    let background = color(geometry.z0);
    if (geometry.h > 0) {
      const { treads: count, rise } = FloorPlanGeometry.stairSteps(geometry);
      const increasing =
        (geometry.stairDirection !== "reverse") ===
        (geometry.stairRise !== "down");
      const stops = Array.from({ length: count }, (_, index) => {
        const step = increasing ? index + 1 : count - index;
        return `${color(geometry.z0 + rise * step)} ${(index / count) * 100}% ${((index + 1) / count) * 100}%`;
      });
      background = `linear-gradient(to ${geometry.stairAxis === "horizontal" ? "right" : "bottom"}, ${stops.join(", ")})`;
      element.style.setProperty(
        "--stair-step",
        (geometry.stairAxis === "horizontal" ? geometry.w : geometry.l) / count,
      );
    }
    if (geometry.type === "solid-flared") {
      const horizontal = geometry.stairAxis === "horizontal";
      const increasing =
        (geometry.stairDirection !== "reverse") ===
        (geometry.stairRise !== "down");
      const cross = horizontal ? geometry.l : geometry.w;
      const layers = geometry.steps.widths
        .map((width, index) => {
          const depth = 100 * (1 - index / geometry.steps.widths.length);
          const size = (100 * width) / cross;
          const fill = color(
            geometry.z0 +
              (geometry.h * (index + 1)) / geometry.steps.widths.length,
          );
          return `linear-gradient(${fill}, ${fill}) ${horizontal ? (increasing ? "right center" : "left center") : increasing ? "center bottom" : "center top"} / ${horizontal ? `${depth}% ${size}%` : `${size}% ${depth}%`} no-repeat`;
        })
        .reverse();
      background = layers.join(", ");
      element.dataset.stairType = "solid-flared";
      element.style.setProperty("clip-path", "none");
    }
    element.dataset.stairGradient = "height";
    element.style.setProperty("background", background, "important");
    return background;
  },

  add(plan, data) {
    const {
      label = "",
      classes = "",
      title = "",
      room = false,
      showLabel = false,
      visible = true,
      container = plan.root,
    } = data;
    const normalized = plan.normalizeGeometry(data);
    const {
      x,
      y,
      w,
      l,
      z0,
      z1,
      h,
      rotation = 0,
      stairAxis,
      stairDirection = "forward",
      stairRise = h > 0 ? "up" : "flat",
    } = normalized;
    const element = document.createElement("div");
    element.projectionGeometry = normalized;
    element.className = `plan-item plan-generated${room ? " room" : ""}${classes ? ` ${classes}` : ""}${visible === false ? " plan-hidden" : ""}`;
    if (data.type) element.dataset.itemType = data.type;
    if (data.burners !== undefined)
      element.dataset.burners = String(data.burners);
    if (data.type === "round-table") {
      element.style.borderRadius = "50%";
    }
    if (data.type === "post" && data.plinth) {
      const baseWidth = Number(data.plinth.w);
      const baseLength = Number(data.plinth.l);
      const baseHeight = Number(data.plinth.h);
      if ([baseWidth, baseLength, baseHeight].every(Number.isFinite)) {
        element.style.setProperty("--post-plinth-width", baseWidth / w);
        element.style.setProperty("--post-plinth-length", baseLength / l);
        element.style.setProperty("--post-plinth-height", baseHeight / h);
        element.style.setProperty(
          "--post-plinth-color",
          plan.themeFillColor(data.plinth.color ?? data.color ?? "item"),
        );
      }
    }
    if (data.color)
      element.style.backgroundColor = plan.themeFillColor(data.color);
    element.style.setProperty("--x", x);
    element.style.setProperty("--y", y);
    element.style.setProperty("--w", w);
    element.style.setProperty("--l", l);
    element.style.setProperty("--z0", z0);
    element.style.setProperty("--z1", z1);
    element.style.setProperty("--h", h);
    if (rotation) {
      element.style.transform = `rotate(${rotation}deg)`;
      element.style.transformOrigin = "center";
    }
    element.dataset.z0 = String(z0);
    element.dataset.z1 = String(z1);
    element.dataset.height = String(h);
    if (FloorPlanGeometry.hasClass(classes, "stair-flight")) {
      element.dataset.stairAxis = stairAxis;
      element.dataset.stairDirection = stairDirection;
      element.dataset.stairRise = stairRise;
      const elevationTolerance = 1e-9;
      element.dataset.stairFace =
        plan.currentFloorHeight >= z1 - elevationTolerance ? "top" : "bottom";
      const arrow = document.createElement("span");
      arrow.className = "stair-arrow";
      arrow.setAttribute("aria-hidden", "true");
      element.append(arrow);
    }
    if (
      FloorPlanGeometry.hasClass(classes, "stair-flight") ||
      FloorPlanGeometry.hasClass(classes, "stair-landing")
    ) {
      const sourceFloor = plan.roomFloorConfigs?.get(data.id);
      const base = Number(sourceFloor?.z0 ?? plan.currentFloorHeight);
      this.applyStairAppearance(
        plan,
        element,
        normalized,
        FloorPlanGeometry.stairGradientRange(base, [normalized]),
        data.id,
      );
    }
    if (title) element.title = title;
    if (!room && showLabel && (label || title)) {
      const dimensions = `${plan.formatMeters(w)}m × ${plan.formatMeters(l)}m`;
      const itemLabel = String(label || title)
        .replace(
          /\s+\d+(?:[,.]\d+)?\s*m?\s*[×x]\s*\d+(?:[,.]\d+)?\s*m?\s*$/iu,
          "",
        )
        .trim();
      element.dataset.label = itemLabel;
      element.title = `${itemLabel} ${dimensions}`;
    }

    const walls = room ? plan.normalizeWalls(data.walls) : null;
    if (walls) {
      element.walls = walls;
      element.wallState = (side) => walls[side];
      element.hasWall = (side) => walls[side] === "solid";
    }

    element.x0 = () => Number(x);
    element.x1 = () => Number(x) + Number(w);
    element.xc = () => (element.x0() + element.x1()) / 2;
    element.y0 = () => Number(y);
    element.y1 = () => Number(y) + Number(l);
    element.yc = () => (element.y0() + element.y1()) / 2;
    element.z0 = () => Number(z0);
    element.z1 = () => Number(z1);
    element.zc = () => (element.z0() + element.z1()) / 2;
    element.h = () => Number(h);
    element.w = () => Number(w);
    element.l = () => Number(l);
    element.area = () => Number(w) * Number(l);
    FloorPlanGeometryBox.attach(element, { label: data.id || label || "room" });

    if (room) {
      if (data.id) element.dataset.id = data.id;
      element.dataset.label = label;
      if (plan.shouldRenderLabel(w, l)) {
        this.addRoomAnnotation(plan, {
          roomId: data.annotationOwnerId ?? data.id,
          label,
          x,
          y,
          w,
          l,
          z0,
          area: element.l() >= 1.5 ? element.area() : null,
          projected: String(classes).includes("multi-floor-underlay"),
          visible,
        });
      }
    }

    FloorPlanRenderer.append(container, element);
    return element;
  },

  addRoom(plan, room, { updateLayers = true, updateSummary = true } = {}) {
    const derived = room.derived === true;
    const firstClassStair = room.firstClassStair === true;
    const { container = plan.root } = room;
    const resolved =
      !derived && plan.roomDefinitions?.get(room.id) === room
        ? plan.getRoomGeometry(room.id)
        : FloorPlanGeometryDomain.normalizeRoomGeometry(plan, room);
    const parts = room.parts?.length ? resolved.normalizedParts : undefined;
    const stairParts =
      parts?.filter(
        (part) =>
          FloorPlanGeometry.hasClass(part.classes, "stair-flight") ||
          FloorPlanGeometry.hasClass(part.classes, "stair-landing"),
      ) ?? [];
    const sourceFloor = plan.roomFloorConfigs?.get(room.id);
    const stairGradient = stairParts.length
      ? FloorPlanGeometry.stairGradientRange(
          Number(sourceFloor?.z0 ?? plan.currentFloorHeight),
          stairParts,
        )
      : null;
    const geometry = resolved.nominalGeometry;
    const roomData = parts?.length
      ? {
          ...room,
          pos: [geometry.x, geometry.y, geometry.z0],
          size: [geometry.w, geometry.l, geometry.h],
        }
      : room;
    const element = plan.add({ ...roomData, room: true, container });
    if (room.type === "outdoor") element.classList.add("outdoor");
    element.normalizedParts = resolved.normalizedParts;
    element.unused = room.unused === true;
    if (element.unused) element.classList.add("room-unused");
    element.nominalGeometry = resolved.nominalGeometry;
    if (derived) {
      element.dataset.derived = "true";
      if (
        firstClassStair ||
        FloorPlanGeometry.hasClass(room.classes, "stair-flight")
      )
        element.dataset.spanningStair = "true";
    }
    element.allowedOverlaps = plan.normalizeOverlapTargets(room.overlaps);
    element.allowedOverlays = plan.normalizeOverlapTargets(room.overlays);
    element.geometryParts = parts?.length
      ? parts.map((part) => ({
          x: part.x,
          y: part.y,
          w: part.w,
          l: part.l,
          id: part.id,
          overlapTargets: plan.normalizeOverlapTargets(
            part.overlaps ?? room.overlaps,
          ),
          overlayTargets: plan.normalizeOverlapTargets(
            part.overlays ?? room.overlays,
          ),
        }))
      : [
          {
            x: element.x0(),
            y: element.y0(),
            w: element.w(),
            l: element.l(),
            id: room.id,
            overlapTargets: element.allowedOverlaps,
            overlayTargets: element.allowedOverlays,
          },
        ];
    if (parts?.length) {
      element.classList.add("compound-room");
      FloorPlanGeometryBox.attach(element, {
        compound: true,
        label: room.id || room.label || "room",
      });
      element.partReferences = new Map(
        parts.map((part) => [
          part.id,
          FloorPlanGeometryBox.fromGeometry(part, { label: part.id }),
        ]),
      );
      parts.forEach((part) => {
        const partElement = document.createElement("div");
        const partClasses = part.classes || room.classes || "";
        partElement.className = `room-part${partClasses ? ` ${partClasses}` : ""}`;
        if (
          plan.shouldRenderLabel(part.w, part.l) &&
          (parts.length > 1 || part.label)
        )
          this.addRoomAnnotation(plan, {
            roomId: room.id,
            label: part.label,
            x: part.x,
            y: part.y,
            w: part.w,
            l: part.l,
            z0: part.z0,
            part: true,
            visible: room.visible !== false,
            dimensions: parts.length > 1,
          });
        partElement.style.left = `calc((${part.x} - var(--x)) * var(--m))`;
        partElement.style.top = `calc((${part.y} - var(--y)) * var(--m))`;
        partElement.style.width = `calc(${part.w} * var(--m))`;
        partElement.style.height = `calc(${part.l} * var(--m))`;
        partElement.style.setProperty("--z0", part.z0);
        partElement.style.setProperty("--z1", part.z1);
        partElement.style.setProperty("--h", part.h);
        Object.assign(
          partElement,
          FloorPlanGeometryBox.fromGeometry(part, { label: part.id }),
        );
        const partColor = part.color ?? room.color;
        if (partColor)
          partElement.style.backgroundColor = plan.themeFillColor(partColor);
        if (
          stairGradient &&
          (FloorPlanGeometry.hasClass(partClasses, "stair-flight") ||
            FloorPlanGeometry.hasClass(partClasses, "stair-landing"))
        ) {
          this.applyStairAppearance(
            plan,
            partElement,
            part,
            stairGradient,
            room.id,
          );
        }
        if (FloorPlanGeometry.hasClass(partClasses, "stair-flight")) {
          partElement.dataset.stairAxis = part.stairAxis;
          partElement.dataset.stairDirection = part.stairDirection || "forward";
          partElement.dataset.stairRise =
            part.stairRise || (part.h > 0 ? "up" : "flat");
          const elevationTolerance = 1e-9;
          partElement.dataset.stairFace =
            plan.currentFloorHeight >= part.z1 - elevationTolerance
              ? "top"
              : "bottom";
          const arrow = document.createElement("span");
          arrow.className = "stair-arrow";
          arrow.setAttribute("aria-hidden", "true");
          partElement.append(arrow);
        }
        const walls = plan.normalizeWalls(part.walls ?? room.walls);
        partElement.walls = walls;
        partElement.dataset.overlapTargets = JSON.stringify(
          plan.normalizeOverlapTargets(part.overlaps ?? room.overlaps),
        );
        partElement.dataset.overlayTargets = JSON.stringify(
          plan.normalizeOverlapTargets(part.overlays ?? room.overlays),
        );
        partElement.dataset.partId = part.id;
        element.geometryParts.find(
          (geometryPart) => geometryPart.id === part.id,
        ).element = partElement;
        element.prepend(partElement);
      });
      element.area = () =>
        parts.reduce((total, part) => total + part.w * part.l, 0);
    }
    if (window.FloorPlanBayWindow?.isBay(room)) {
      const polygon = resolved.normalizedParts[0].polygon;
      element.style.backgroundColor = "transparent";
      element.style.border = "none";
      const surface = document.createElement("div");
      surface.className = "bay-window-floor";
      surface.style.cssText =
        "position:absolute;inset:0;z-index:-1;background:var(--theme-room, #eee3c7);pointer-events:none";
      surface.style.clipPath = `polygon(${polygon.map(([x, y]) => `${((x - geometry.x) / geometry.w) * 100}% ${((y - geometry.y) / geometry.l) * 100}%`).join(",")})`;
      element.prepend(surface);
      element.geometryParts = resolved.normalizedParts.map((part) => ({
        ...part,
        overlapTargets: element.allowedOverlaps,
        overlayTargets: element.allowedOverlays,
      }));
      element.area = () => FloorPlanGeometryOperations.area(polygon);
    }
    const roomDimensions = `${plan.formatMeters(element.w())}m × ${plan.formatMeters(element.l())}m`;
    const roomArea = `Área: ${plan.formatMeters(element.area())}m²`;
    element.title = `${room.label || room.id || "Cômodo"} — ${roomDimensions} — ${roomArea}`;
    const roomAnnotations = [
      ...(plan.annotationLayer?.querySelectorAll(
        ".room-annotation[data-room-id]",
      ) ?? []),
    ].filter((annotation) => annotation.dataset.roomId === String(room.id));
    roomAnnotations.forEach((annotation) => {
      const displayedArea = annotation.querySelector(":scope > .area");
      if (displayedArea) displayedArea.textContent = roomArea;
    });
    if (firstClassStair && container === plan.root) {
      element.dataset.kind = "stair";
      roomAnnotations.forEach((annotation) => {
        annotation.querySelectorAll(":scope > .area").forEach((area) => {
          area.remove();
        });
      });
      element.title = `${room.label || room.id || "Escada"} — ${roomDimensions}`;
      plan.stairElements.push(element);
    } else if (!derived) plan.roomElements.push(element);
    else if (
      FloorPlanGeometry.hasClass(room.classes, "stair-flight") &&
      container === plan.root
    )
      plan.stairElements.push(element);
    if (room.id) element.dataset.id = room.id;
    if (room.id && !derived) {
      plan.rooms.set(room.id, element);
      plan.references.set(room.id, element);
    }
    if (!derived && !firstClassStair) {
      if (updateLayers) plan.updateOverlaps();
      plan.roomArea += element.area();
      plan.roomCount += 1;
      if (updateSummary) plan.updateSummary();
    }
    return element;
  },
};

window.FloorPlanDom = FloorPlanDom;
