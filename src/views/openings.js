const FloorPlanOpeningView = {
  addOpening(plan, opening) {
    if (plan.isVerticalOpening(opening)) {
      return plan.addVerticalOpening(opening);
    }
    const passage = plan.normalizeOpening(opening);
    if (passage.type === "window") {
      plan.windows.push(passage);
      plan.renderWallFeature(passage, "plan-window");
      return passage;
    }
    plan.openings.push(passage);

    plan.renderWallFeature(passage, "plan-opening");
    const transom = FloorPlanOpenings.transomForDoor(plan, passage);
    if (transom) plan.windows.push(transom);
    return passage;
  },

  addVerticalOpening(plan, opening, floorConfig = null) {
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig];
    const fromId = String(opening.from ?? "").trim();
    const toId = String(opening.to ?? "").trim();
    const fromFloor = floors.find((floor) => floor.id === fromId);
    const toFloor = floors.find((floor) => floor.id === toId);
    if (!fromFloor)
      throw new Error(`Unknown vertical opening source floor: ${fromId}`);
    if (!toFloor)
      throw new Error(`Unknown vertical opening target floor: ${toId}`);
    if (fromId === toId && !opening.slabOpening)
      throw new Error("Abertura vertical precisa conectar pisos diferentes");
    const fromHeight = Number(fromFloor.z0 ?? 0);
    const toHeight = Number(toFloor.z0 ?? 0);
    if (
      ![fromHeight, toHeight].every(Number.isFinite) ||
      (fromHeight === toHeight && !opening.slabOpening)
    ) {
      throw new Error(
        "Os pisos da abertura vertical precisam ter elevações diferentes",
      );
    }

    const geometryDefinition = FloorPlanOpenings.verticalFootprint(opening);
    const geometry = plan.normalizeGeometryAtFloor(
      geometryDefinition,
      fromFloor,
    );
    const { x, y, w: width, l: length } = geometry;
    if (
      ![x, y, width, length].every(Number.isFinite) ||
      width <= 0 ||
      length <= 0
    ) {
      throw new Error("Abertura vertical precisa de dimensões válidas");
    }

    const passage = {
      ...opening,
      id: opening.id || `${fromId}-${toId}-vertical`,
      x,
      y,
      w: width,
      l: length,
      z0: fromHeight,
      h: 0,
      from: fromId,
      to: toId,
    };
    const element = plan.add({
      pos: [x, y, fromHeight],
      size: [width, length, 0],
      classes: "plan-opening floor-opening vertical-opening",
      title: `Abertura vertical: ${passage.id}`,
    });
    FloorPlanStairProjectionView.register(element, {
      role: "opening",
      roomFloor: true,
      occludes: false,
    });
    element.dataset.from = fromId;
    element.dataset.to = toId;
    if ((floorConfig?.id ?? plan.currentFloorId) === fromId) {
      plan.root.querySelectorAll("[data-spanning-stair]").forEach((stair) => {
        if (
          opening.slabOpening &&
          stair.normalizedParts?.length &&
          !stair.normalizedParts.some(
            (part) => part.z0 < fromHeight && part.z1 >= fromHeight - 1e-8,
          )
        )
          return;
        plan.clipProjection(
          stair,
          { x: stair.x0(), y: stair.y0(), w: stair.w(), l: stair.l() },
          passage,
        );
      });
      if (!plan.showAllFloors)
        plan.renderLowerFloorProjection(floors, fromFloor, fromHeight, passage);
    }
    return passage;
  },

  clipProjection(_plan, element, geometry, opening) {
    if (opening.slabOpening) {
      let clips = element.slabOpeningClips;
      if (!clips) {
        clips = [];
        element.slabOpeningClips = clips;
      }
      const x = Math.max(geometry.x, opening.x),
        y = Math.max(geometry.y, opening.y);
      const w = Math.min(geometry.x + geometry.w, opening.x + opening.w) - x;
      const l = Math.min(geometry.y + geometry.l, opening.y + opening.l) - y;
      if (w > 0 && l > 0) clips.push({ x, y, w, l });
      if (clips.length > 1) {
        const point = (x, y) =>
          `${(100 * (x - geometry.x)) / geometry.w}% ${(100 * (y - geometry.y)) / geometry.l}%`;
        const rectangles =
          FloorPlanGeometryOperations.partitionRectangles(clips);
        const origin = point(rectangles[0].x, rectangles[0].y);
        const paths = rectangles.flatMap((rectangle) => {
          const { x, y, w, l } = rectangle;
          return [
            point(x, y),
            point(x + w, y),
            point(x + w, y + l),
            point(x, y + l),
            point(x, y),
            origin,
          ];
        });
        element.style.clipPath = `polygon(evenodd, ${paths.join(", ")})`;
        return;
      }
      if (!clips.length) {
        element.style.clipPath = "inset(50%)";
        return;
      }
      // A later part outside this stair must preserve the earlier intersection.
      opening = clips[0];
    }
    const top = Math.max(0, opening.y - geometry.y);
    const right = Math.max(
      0,
      geometry.x + geometry.w - (opening.x + opening.w),
    );
    const bottom = Math.max(
      0,
      geometry.y + geometry.l - (opening.y + opening.l),
    );
    const left = Math.max(0, opening.x - geometry.x);
    element.style.clipPath = `inset(calc(${top} * var(--m)) calc(${right} * var(--m)) calc(${bottom} * var(--m)) calc(${left} * var(--m)))`;
  },

  renderLowerFloorProjection(plan, floors, _fromFloor, fromHeight, opening) {
    const lowerFloors = floors
      .filter((floor) => Number(floor.z0 ?? 0) < fromHeight)
      .sort((first, second) => Number(second.z0 ?? 0) - Number(first.z0 ?? 0));
    const lowerFloor = lowerFloors[0];
    if (!lowerFloor) return;
    const lowerFloorHeight = Number(lowerFloor.z0 ?? 0);

    const compoundGeometry = (definition) => {
      const parts = plan.normalizeParts(definition.parts);
      const x = Math.min(...parts.map((part) => part.x));
      const y = Math.min(...parts.map((part) => part.y));
      const x1 = Math.max(...parts.map((part) => part.x + part.w));
      const y1 = Math.max(...parts.map((part) => part.y + part.l));
      const z0 = Math.min(...parts.map((part) => part.z0));
      const z1 = Math.max(...parts.map((part) => part.z1));
      return { x, y, w: x1 - x, l: y1 - y, z0, z1, h: z1 - z0 };
    };

    const addProjection = (definition, geometry, room = false) => {
      const overlaps =
        geometry.x < opening.x + opening.w &&
        geometry.x + geometry.w > opening.x &&
        geometry.y < opening.y + opening.l &&
        geometry.y + geometry.l > opening.y;
      if (!overlaps || (geometry.z1 < fromHeight && geometry.z0 < fromHeight))
        return;
      const projected = room
        ? plan.addRoom({
            ...definition,
            derived: true,
            container: plan.projectionLayer,
            pos: [geometry.x, geometry.y, geometry.z0],
            size: [geometry.w, geometry.l, geometry.h],
            classes: `${definition.classes || ""} floor-projection`.trim(),
          })
        : plan.add({
            ...definition,
            container: plan.projectionLayer,
            pos: [geometry.x, geometry.y, geometry.z0],
            size: [geometry.w, geometry.l, geometry.h],
            classes: `${definition.classes || ""} floor-projection`.trim(),
            showLabel: false,
          });
      plan.clipProjection(projected, geometry, opening);
    };

    (lowerFloor.rooms ?? []).forEach((room) => {
      const previousHeight = plan.currentFloorHeight;
      const previousX = plan.currentFloorX;
      const previousY = plan.currentFloorY;
      plan.currentFloorHeight = lowerFloorHeight;
      plan.currentFloorX = plan.resolve(lowerFloor.x0 ?? 0);
      plan.currentFloorY = plan.resolve(lowerFloor.y0 ?? 0);
      try {
        const geometry = room.parts?.length
          ? compoundGeometry(room)
          : plan.normalizeGeometry(room);
        addProjection(room, geometry, true);
      } catch (error) {
        plan.errors.push({
          opening: room,
          category: "projection",
          message: error.message,
        });
      } finally {
        plan.currentFloorHeight = previousHeight;
        plan.currentFloorX = previousX;
        plan.currentFloorY = previousY;
      }
    });
    FloorPlanItems.items(plan, lowerFloor).forEach((item) => {
      try {
        const definition = plan.resolveItemType(item);
        addProjection(
          definition,
          plan.normalizeGeometryAtFloor(definition, lowerFloor),
        );
      } catch (error) {
        plan.errors.push({
          opening: item,
          category: "projection",
          message: error.message,
        });
      }
    });
  },

  addVisibleVerticalOpenings(plan, config, floorConfig) {
    const floors = config.floors ?? [config];
    const currentFloorId = floorConfig.id;
    floors.forEach((sourceFloor) => {
      FloorPlanOpenings.verticalForFloor(plan, sourceFloor).forEach(
        (opening) => {
          if (!plan.isVerticalOpening(opening)) return;
          const sourceFloorId = String(opening.from ?? "").trim();
          const targetFloorId = String(opening.to ?? "").trim();
          if (plan.selectedFloorIds && !plan.selectedFloorIds.has(sourceFloorId))
            return;
          // In combined views draw the opening once, on its source floor.
          // Single-floor views also retain the lower-floor projection.
          if (plan.showAllFloors && currentFloorId !== sourceFloorId) return;
          if (
            currentFloorId !== sourceFloorId &&
            currentFloorId !== targetFloorId
          )
            return;
          try {
            plan.addVerticalOpening(opening, floorConfig);
          } catch (error) {
            plan.errors.push({
              opening,
              category: "opening",
              message: error.message,
            });
          }
        },
      );
    });
  },

  addWindow(plan, window) {
    return this.addOpening(
      plan,
      FloorPlanOpenings.collect({ windows: [window] })[0],
    );
  },

  renderWallFeature(plan, feature, baseClass) {
    const wallThickness = 0.14;
    const element = plan.add({
      x: feature.horizontal ? feature.x : feature.x - wallThickness / 2,
      y: feature.horizontal ? feature.y - wallThickness / 2 : feature.y,
      w: feature.horizontal ? feature.w : wallThickness,
      l: feature.horizontal ? wallThickness : feature.w,
      classes: `${baseClass} opening-${feature.type} opening-${feature.horizontal ? "horizontal" : "vertical"}`,
      title: `${feature.type}: ${feature.id}`,
    });
    if (feature.diagonal) {
      element.style.setProperty("--x", feature.x);
      element.style.setProperty("--y", feature.y - wallThickness / 2);
      element.style.setProperty("--w", feature.w);
      element.style.setProperty("--l", wallThickness);
      element.style.transformOrigin = `0 calc(${wallThickness / 2} * var(--m))`;
      element.style.transform = `rotate(${Math.atan2(feature.uy, feature.ux)}rad)`;
    }
    element.dataset.openingRoomId = feature.roomId;
    FloorPlanStairProjectionView.register(element, {
      role: "opening",
      roomFloor: true,
      occludes: false,
      floorOnly: true,
      elevation: Number(plan.roomFloorConfigs?.get(feature.roomId)?.z0
        ?? plan.currentFloorHeight ?? element.projectionGeometry?.z0 ?? 0),
      margin: feature.type === "door" ? feature.w + 0.05 : 0,
    });
    if (feature.diagonal) {
      element.projectionGeometry = {
        ...element.projectionGeometry,
        x: feature.x,
        y: feature.y - wallThickness / 2,
        w: feature.w,
        l: wallThickness,
        rotation: Math.atan2(feature.uy, feature.ux) * 180 / Math.PI,
      };
    }
    if (feature.type === "door") {
      const { origin, start, finish, sweep } =
        FloorPlanOpenings.doorSymbol(feature);
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.classList.add("door-swing");
      svg.setAttribute(
        "viewBox",
        `${-feature.w} ${-feature.w} ${3 * feature.w} ${3 * feature.w}`,
      );
      svg.setAttribute("aria-hidden", "true");
      svg.style.width = svg.style.height = `calc(${3 * feature.w} * var(--m))`;
      svg.style.left = `calc(${(feature.horizontal ? 0 : wallThickness / 2) - feature.w} * var(--m) - 2px)`;
      svg.style.top = `calc(${(feature.horizontal ? wallThickness / 2 : 0) - feature.w} * var(--m) - 2px)`;
      const path = document.createElementNS(svg.namespaceURI, "path");
      path.setAttribute(
        "d",
        `M ${origin} L ${finish} M ${start} A ${feature.w} ${feature.w} 0 0 ${sweep} ${finish}`,
      );
      svg.append(path);
      element.append(svg);
    }
    if (feature.type === "opening") {
      const sourceRoom = plan.rooms.get(feature.roomId);
      const sourceBackground = sourceRoom
        ? getComputedStyle(sourceRoom).backgroundColor
        : "";
      if (sourceBackground)
        element.style.setProperty(
          "--opening-source-background",
          sourceBackground,
        );
    }
  },
};

window.FloorPlanOpeningView = FloorPlanOpeningView;
