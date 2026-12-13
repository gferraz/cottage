const FloorPlanFacades = {
  updateRoofVisibility(plan) {
    [plan.facadeLayer, plan.secondaryFacadeLayer].forEach((layer) => {
      layer
        ?.querySelectorAll(
          ".facade-roof-occlusion, .facade-roof-face, .facade-roof, .facade-roof-eave, .facade-roof-ridge, .facade-roof-label",
        )
        .forEach((element) => {
          element.classList.toggle("roof-hidden", !plan.showRoofs);
        });
    });
  },

  render(plan, facades = []) {
    if (!plan.facadeLayer) return;
    plan.facadeLayer.replaceChildren();
    plan.secondaryFacadeLayer?.replaceChildren();
    const frontFacades = facades.filter(
      (facade) => (facade.direction || "front") === "front",
    );
    const secondaryFacades = facades.filter(
      (facade) => (facade.direction || "front") !== "front",
    );
    const frontSection = plan.facadeLayer.closest(".facade-section");
    const secondarySection =
      plan.secondaryFacadeLayer?.closest(".facade-section");
    if (frontSection && frontSection === secondarySection) {
      frontSection.toggleAttribute("hidden", facades.length === 0);
    } else {
      frontSection?.toggleAttribute("hidden", frontFacades.length === 0);
      secondarySection?.toggleAttribute(
        "hidden",
        secondaryFacades.length === 0,
      );
    }
    if (facades.length === 0) return;

    const svgNamespace = "http://www.w3.org/2000/svg";
    const scale =
      Number.parseFloat(getComputedStyle(plan.root).getPropertyValue("--m")) ||
      56;
    const floorConfigs = plan.currentConfig?.floors ?? [plan.currentConfig];
    const stairs = (plan.visibleStairs?.() ?? plan.allStairs ?? [])
      .filter(
        (entry) =>
          !plan.hiddenStairs?.has(entry.id) &&
          !plan.invalidRoomIds?.has(entry.id),
      )
      .flatMap((entry) => {
        try {
          return plan.getRoomGeometry(entry.id).normalizedParts;
        } catch {
          return [];
        }
      });
    const rooms = floorConfigs.flatMap((floorConfig) =>
      (floorConfig?.rooms ?? []).flatMap((definition) => {
        try {
          const defaultWallHeight = Number(floorConfig?.h ?? 0);
          const resolved = plan.getRoomGeometry(definition.id);
          const parts = definition.parts?.length
            ? resolved.normalizedParts
            : null;
          const geometry = resolved.nominalGeometry;
          const facadeGeometry =
            geometry.z1 > geometry.z0
              ? geometry
              : {
                  ...geometry,
                  z1: geometry.z0 + defaultWallHeight,
                  h: defaultWallHeight,
                };
          const walls = plan.normalizeWalls(definition.walls);
          const room = {
            dataset: {
              id: definition.id || "",
              label: definition.label || definition.id || "",
            },
            geometryParts: parts?.map((part) => ({
              ...part,
              sourceWalls: definition.parts.find(
                (source) => source.id === part.id,
              )?.walls,
            })) ?? [facadeGeometry],
            x0: () => facadeGeometry.x,
            x1: () => facadeGeometry.x + facadeGeometry.w,
            y0: () => facadeGeometry.y,
            y1: () => facadeGeometry.y + facadeGeometry.l,
            z0: () => facadeGeometry.z0,
            z1: () => facadeGeometry.z1,
            w: () => facadeGeometry.w,
            l: () => facadeGeometry.l,
            wallState: (side) => walls[side],
            querySelector: () => null,
          };
          room.facadeFloorId = floorConfig?.id ?? null;
          room.facadeFloorZ0 = Number(floorConfig?.z0 ?? 0);
          return [room];
        } catch {
          return [];
        }
      }),
    );
    const floorHeight = Math.max(...rooms.map((room) => room.z1()), 3);

    const roofLimits = FloorPlanWalls.roofLimits(plan);
    const visibleRoofs = (plan.allRoofs ?? []).filter(
      (roof) => !plan.hiddenRoofs?.has(roof.id),
    );
    const roofSurfaces = FloorPlanRoofs.intersectingSurfaces(
      plan,
      visibleRoofs,
    );

    facades.forEach((facade, index) => {
      const direction = facade.direction || "front";
      const side = ["left", "right"].includes(direction);
      const facadeWall =
        direction === "front"
          ? "top"
          : direction === "rear"
            ? "bottom"
            : direction === "left"
              ? "left"
              : "right";
      const facadeAxis = side ? "x" : "y";
      const facadeEdge =
        direction === "front" || direction === "left" ? "min" : "max";
      const facadeDatumRooms = rooms.filter(
        (room) =>
          !String(
            plan.roomDefinitions?.get(String(room.dataset.id || ""))?.classes ||
              "",
          )
            .split(/\s+/)
            .includes("stair-flight"),
      );
      const edgeValues = (
        facadeDatumRooms.length ? facadeDatumRooms : rooms
      ).map((room) =>
        facadeAxis === "x"
          ? facadeEdge === "min"
            ? room.x0()
            : room.x1()
          : facadeEdge === "min"
            ? room.y0()
            : room.y1(),
      );
      const edge =
        facadeEdge === "min"
          ? Math.min(...edgeValues)
          : Math.max(...edgeValues);
      const facadeDepth = Number(facade.depth ?? (side ? Infinity : 3));
      const projectedRooms = rooms.filter((room) => {
        const near = side ? room.x0() : room.y0();
        const far = side ? room.x1() : room.y1();
        const withinDepth =
          facadeEdge === "min"
            ? near <= edge + facadeDepth
            : far >= edge - facadeDepth;
        const wallState = room.wallState?.(facadeWall);
        return (
          withinDepth ||
          wallState === "solid" ||
          wallState === "virtual" ||
          (facade.depth === undefined &&
            window.FloorPlanBayWindow?.isBay(
              plan.roomDefinitions.get(room.dataset.id),
            ))
        );
      });
      const surfaceRooms = projectedRooms.flatMap((room) => {
        const roomId = String(room.dataset.id || "");
        const definition = plan.roomDefinitions?.get(roomId);
        if (definition?.parts?.length) {
          return room.geometryParts
            .filter((part, partIndex) => {
              const partDefinition = definition.parts[partIndex];
              const walls = plan.normalizeWalls(
                part.sourceWalls ?? partDefinition.walls ?? definition.walls,
              );
              const state = walls[facadeWall];
              return state === "solid" || state === "virtual";
            })
            .map((part) => ({ room, geometry: part, compoundPart: true }));
        }
        const state = room.wallState?.(facadeWall) ?? "solid";
        return state === "solid" || state === "virtual"
          ? [{ room, geometry: room, compoundPart: false }]
          : [];
      });
      const depthDirection = facadeEdge === "min" ? 1 : -1;
      const roomFacadeDepth = (room) =>
        side
          ? facadeEdge === "min"
            ? room.x0()
            : room.x1()
          : facadeEdge === "min"
            ? room.y0()
            : room.y1();
      const roomFacadeSpan = (room) =>
        side ? [room.y0(), room.y1()] : [room.x0(), room.x1()];
      const roofFacadeDepth = (geometry) =>
        side
          ? facadeEdge === "min"
            ? geometry.baseX0
            : geometry.baseX1
          : facadeEdge === "min"
            ? geometry.baseY0
            : geometry.baseY1;
      const roofFacadeSpan = (geometry) =>
        side
          ? [geometry.baseY0, geometry.baseY1]
          : [geometry.baseX0, geometry.baseX1];
      const isAtOrInFront = (candidateDepth, referenceDepth) =>
        facadeEdge === "min"
          ? candidateDepth <= referenceDepth + 0.01
          : candidateDepth >= referenceDepth - 0.01;
      const isStrictlyInFront = (candidateDepth, referenceDepth) =>
        facadeEdge === "min"
          ? candidateDepth < referenceDepth - 0.01
          : candidateDepth > referenceDepth + 0.01;
      projectedRooms.sort((first, second) => {
        const firstDepth = roomFacadeDepth(first);
        const secondDepth = roomFacadeDepth(second);
        return depthDirection * (firstDepth - secondDepth);
      });
      const roomDepthOrder = new Map(
        projectedRooms.map((room, roomIndex) => [room, roomIndex]),
      );
      surfaceRooms.sort(
        (first, second) =>
          roomDepthOrder.get(first.room) - roomDepthOrder.get(second.room),
      );
      const roomsCoveredByCloserRoom = new Set();
      surfaceRooms.forEach(({ room }) => {
        const roomId = String(room.dataset.id || "");
        const [roomStart, roomEnd] = roomFacadeSpan(room);
        const roomDepth = roomFacadeDepth(room);
        const roomZ0 = room.z0();
        const roomZ1 = room.z1();
        const isCovered = surfaceRooms.some(({ room: other }) => {
          if (other === room) return false;
          const [otherStart, otherEnd] = roomFacadeSpan(other);
          const otherDepth = roomFacadeDepth(other);
          const overlapsHeight =
            Math.min(roomZ1, other.z1()) - Math.max(roomZ0, other.z0()) > 0.001;
          const coversAxis =
            otherStart <= roomStart + 0.01 && otherEnd >= roomEnd - 0.01;
          const isCloser = isStrictlyInFront(otherDepth, roomDepth);
          return overlapsHeight && coversAxis && isCloser;
        });
        if (isCovered) roomsCoveredByCloserRoom.add(roomId);
      });
      const coordinates = projectedRooms.flatMap((room) =>
        side ? [room.y0(), room.y1()] : [room.x0(), room.x1()],
      );
      stairs.forEach((part) => {
        coordinates.push(
          ...(side ? [part.y, part.y + part.l] : [part.x, part.x + part.w]),
        );
      });
      if (coordinates.length === 0) return;
      const facadeMin = Math.min(...coordinates);
      const facadeMax = Math.max(...coordinates);
      const roofGeometry = (roof) => {
        if (roof.type === "bay-hip") {
          try {
            return FloorPlanBayWindow.roofGeometry(plan, roof);
          } catch {
            return null;
          }
        }
        if (roof.type === "shed") {
          try {
            return FloorPlanRoofs.shedGeometry(plan, roof);
          } catch {
            return null;
          }
        }
        let base;
        let floor;
        try {
          const baseDefinition = roof.base ?? roof;
          floor = FloorPlanRoofs.floorForRoof(plan, roof, baseDefinition);
          base = FloorPlanRoofs.resolveBase(plan, baseDefinition, floor);
        } catch {
          return null;
        }
        if (
          !base ||
          !["longitudinal", "transverse"].includes(roof.orientation)
        ) {
          return null;
        }
        const baseZ1 = FloorPlanRoofGeometry.baseCeilingZ(plan, base, 0, floor);
        return {
          ...FloorPlanRoofGeometry.gableGeometry(plan, roof, {
            base,
            floor,
            z0: roof.z0 !== undefined ? plan.resolve(roof.z0) : baseZ1,
          }),
          baseZ1,
        };
      };
      const roofs = plan.allRoofs ?? [];
      const facadeRoofs = [...roofs].sort((first, second) => {
        const firstGeometry = roofGeometry(first);
        const secondGeometry = roofGeometry(second);
        const firstDepth = firstGeometry
          ? side
            ? facadeEdge === "min"
              ? firstGeometry.x0
              : firstGeometry.x1
            : facadeEdge === "min"
              ? firstGeometry.y0
              : firstGeometry.y1
          : 0;
        const secondDepth = secondGeometry
          ? side
            ? facadeEdge === "min"
              ? secondGeometry.x0
              : secondGeometry.x1
            : facadeEdge === "min"
              ? secondGeometry.y0
              : secondGeometry.y1
          : 0;
        return depthDirection * (firstDepth - secondDepth);
      });
      const roofReachesFacade = (geometry) => {
        if (!geometry) return false;
        const roofNear = side ? geometry.x0 : geometry.y0;
        const roofFar = side ? geometry.x1 : geometry.y1;
        // A setback roof must remain visible when it limits a projected wall;
        // otherwise that wall appears to end without any roof above it.
        const coversProjectedWall = surfaceRooms.some(
          ({ geometry: roomGeometry, compoundPart }) => {
            const x0 = compoundPart ? roomGeometry.x : roomGeometry.x0();
            const x1 = compoundPart
              ? roomGeometry.x + roomGeometry.w
              : roomGeometry.x1();
            const y0 = compoundPart ? roomGeometry.y : roomGeometry.y0();
            const y1 = compoundPart
              ? roomGeometry.y + roomGeometry.l
              : roomGeometry.y1();
            const coordinate = side
              ? facadeEdge === "min"
                ? x0
                : x1
              : facadeEdge === "min"
                ? y0
                : y1;
            const [roofStart, roofEnd] = roofFacadeSpan(geometry);
            const start = side ? y0 : x0;
            const end = side ? y1 : x1;
            return (
              coordinate >= roofNear - 0.01 &&
              coordinate <= roofFar + 0.01 &&
              Math.min(end, roofEnd) - Math.max(start, roofStart) > 0.001
            );
          },
        );
        if (
          !FloorPlanFacadeGeometry.roofWithinDepth(geometry, {
            side,
            facadeEdge,
            edge,
            depth: facadeDepth,
            explicitDepth: facade.depth !== undefined,
            coversProjectedWall,
          })
        )
          return false;
        return rooms.some((room) => {
          const roomNear = side ? room.x0() : room.y0();
          const roomFar = side ? room.x1() : room.y1();
          return (
            Math.min(roofFar, roomFar) - Math.max(roofNear, roomNear) > 0.001
          );
        });
      };
      const roofIsInFrontAtBase = (geometry) => {
        if (!geometry) return false;
        const roofStart = side ? geometry.baseY0 : geometry.baseX0;
        const roofEnd = side ? geometry.baseY1 : geometry.baseX1;
        const roofDepth = roofFacadeDepth(geometry);
        return rooms.some((room) => {
          const wallState = room.wallState?.(facadeWall) ?? "solid";
          if (wallState !== "solid" && wallState !== "virtual") return false;
          const [roomStart, roomEnd] = roomFacadeSpan(room);
          const overlapsAxis =
            Math.min(roofEnd, roomEnd) - Math.max(roofStart, roomStart) > 0.001;
          if (!overlapsAxis) return false;
          const roomDepth = side
            ? facadeEdge === "min"
              ? room.x0()
              : room.x1()
            : facadeEdge === "min"
              ? room.y0()
              : room.y1();
          return isAtOrInFront(roofDepth, roomDepth);
        });
      };
      // Paint complete faces back to front, keeping outlines and labels with
      // their surface. Transparent theme colors need an opaque backing first.
      const facadeFaces = [];
      const addFace = (depth, elements, opaque = false) => {
        const group = document.createElementNS(svgNamespace, "g");
        if (opaque && elements[0]) {
          const backing = elements[0].cloneNode(false);
          backing.removeAttribute("class");
          backing.style.fill =
            getComputedStyle(plan.root)
              .getPropertyValue("--theme-wall-fill")
              .trim() || "#f7f7f4";
          backing.style.fillOpacity = "1";
          backing.style.stroke = "none";
          group.append(backing);
        }
        elements.forEach((element) => {
          group.append(element);
        });
        facadeFaces.push({
          depth,
          group,
          occluder: opaque ? elements[0] : null,
        });
        return group;
      };

      facadeRoofs.forEach((roof) => {
        if (!["gable", "shed", "bay-hip"].includes(roof.type)) return;
        const longitudinal = roof.orientation === "longitudinal";
        const isVisible = longitudinal ? !side : side;
        if (!isVisible && roof.type === "gable") return;
        const geometry = roofGeometry(roof);
        if (!roofReachesFacade(geometry)) return;
        const span = side
          ? [geometry.y0, geometry.y1]
          : [geometry.x0, geometry.x1];
        coordinates.push(...span);
      });
      const buildingOffsetY =
        Number.parseFloat(
          getComputedStyle(plan.root).getPropertyValue("--building-offset-y"),
        ) || 0;
      const terrainBounds = side ? plan.terrainReference?.bounds : null;
      const terrainStart = terrainBounds
        ? terrainBounds.y0 - buildingOffsetY
        : facadeMin;
      const terrainEnd = terrainBounds
        ? terrainBounds.y1 - buildingOffsetY
        : facadeMax;
      const rawMin = Math.min(...coordinates);
      const max = Math.max(...coordinates);
      const padding = 0.5;
      const width = Math.max(max - rawMin, 1);
      const configuredWidth = Number(
        plan.viewport?.size?.[0] ?? width + padding * 2,
      );
      const viewportWidth = FloorPlanFacadeGeometry.viewportWidth(
        direction,
        configuredWidth,
        width,
        padding,
      );
      const frontAligned = direction === "front";
      const terrainFrontAligned = frontAligned || direction === "rear";
      const viewportOriginX = Number(plan.viewport?.origin?.[0] ?? 0);
      const buildingOffsetX =
        Number.parseFloat(
          getComputedStyle(plan.root).getPropertyValue("--building-offset-x"),
        ) || 0;
      const horizontalOrigin = terrainFrontAligned
        ? viewportOriginX - buildingOffsetX
        : rawMin - (viewportWidth - width) / 2;
      // Keep the existing local-coordinate expressions while changing only
      // their origin for the front and rear elevations. The padding is already added
      // by those expressions, so do not include it in the origin twice.
      const min = horizontalOrigin + padding;
      const roofTop = facadeRoofs.reduce((highest, roof) => {
        if (!["gable", "shed", "bay-hip"].includes(roof.type)) return highest;
        const geometry = roofGeometry(roof);
        return roofReachesFacade(geometry)
          ? Math.max(
              highest,
              (geometry?.peakZ ?? (geometry?.z0 ?? 0) + (geometry?.rise ?? 0)) +
                Number(plan.resolve(roof.thickness ?? 0.12)),
            )
          : highest;
      }, 0);
      // floorHeight is an absolute Z reference. The roof rise used by the
      // viewport must therefore be only the part that extends above it, not
      // the roof's full rise from its own base.
      const roofRise = Math.max(0, roofTop - floorHeight);
      const roofDrop = facadeRoofs.reduce((lowest, roof) => {
        if (!["gable", "shed", "bay-hip"].includes(roof.type)) return lowest;
        const isVisible = roof.orientation === "longitudinal" ? !side : side;
        const geometry = roofGeometry(roof);
        if (!isVisible || !roofReachesFacade(geometry)) return lowest;
        return Math.max(
          lowest,
          Math.max(geometry.eave0, geometry.eave1) *
            Math.tan((geometry.pitch * Math.PI) / 180),
        );
      }, 0);
      const terrainElevationAt = (x, y) =>
        FloorPlanTerrainGeometry.elevationAt(
          plan.terrainReference,
          x + buildingOffsetX,
          y + buildingOffsetY,
        );
      const terrainAxis = side ? "y" : "x";
      const terrainOffset = side ? buildingOffsetY : buildingOffsetX;
      const terrainCoordinates = [
        terrainStart,
        ...FloorPlanTerrainGeometry.sectionBreaks(
          plan.terrainReference,
          terrainAxis,
          edge + (side ? buildingOffsetX : buildingOffsetY),
        )
          .map((value) => value - terrainOffset)
          .filter((value) => value > terrainStart && value < terrainEnd),
        terrainEnd,
      ];
      const terrainPoints = terrainCoordinates.map((coordinate) => [
        coordinate,
        side
          ? terrainElevationAt(edge, coordinate)
          : terrainElevationAt(coordinate, edge),
      ]);
      // The extended terrain profile must not resize or recenter the elevations.
      const terrainFrameCoordinates = [
        facadeMin,
        facadeMax,
        ...terrainCoordinates.filter(
          (value) => value > facadeMin && value < facadeMax,
        ),
      ];
      const terrainDrop = Math.max(
        0,
        ...terrainFrameCoordinates.map((coordinate) => {
          const z = side
            ? terrainElevationAt(edge, coordinate)
            : terrainElevationAt(coordinate, edge);
          return Number.isFinite(z) ? -z : 0;
        }),
      );
      const viewWidth = viewportWidth * scale;
      const viewY = -roofRise * scale;
      const dimensionGap = 0.35;
      const facadeDrop = Math.max(
        roofDrop,
        terrainDrop,
        0,
        ...(plan.allSlabs ?? []).map((slab) => slab.thickness - slab.z),
        ...projectedRooms.map((room) => -room.z0()),
        ...stairs.map((part) => -part.z0),
      );
      const viewHeight =
        (floorHeight + padding * 2 + roofRise + facadeDrop + dimensionGap) *
        scale;
      const svg = document.createElementNS(svgNamespace, "svg");
      svg.classList.add("facade-view");
      svg.setAttribute("width", `${viewWidth}`);
      svg.style.width =
        viewportWidth > configuredWidth ? "100%" : `${viewWidth}px`;
      svg.setAttribute("height", `${viewHeight}`);
      svg.setAttribute("viewBox", `0 ${viewY} ${viewWidth} ${viewHeight}`);
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", facade.label || `Fachada ${index + 1}`);

      const defs = document.createElementNS(svgNamespace, "defs");
      const pattern = document.createElementNS(svgNamespace, "pattern");
      pattern.setAttribute("id", `facade-grid-${index + 1}`);
      if (frontAligned) {
        pattern.setAttribute("x", `${-viewportOriginX * scale}`);
      }
      pattern.setAttribute("width", `${scale / 2}`);
      pattern.setAttribute("height", `${scale / 2}`);
      pattern.setAttribute("patternUnits", "userSpaceOnUse");
      const gridPath = document.createElementNS(svgNamespace, "path");
      gridPath.setAttribute("d", `M ${scale / 2} 0 L 0 0 0 ${scale / 2}`);
      gridPath.setAttribute(
        "stroke",
        getComputedStyle(plan.root).getPropertyValue("--theme-grid").trim() ||
          "rgba(0, 0, 0, 0.08)",
      );
      gridPath.setAttribute("stroke-width", "1");
      gridPath.setAttribute("fill", "none");
      pattern.append(gridPath);
      defs.append(pattern);
      const dimensionMarker = document.createElementNS(svgNamespace, "marker");
      dimensionMarker.setAttribute("id", `facade-dimension-arrow-${index + 1}`);
      dimensionMarker.setAttribute("markerWidth", "6");
      dimensionMarker.setAttribute("markerHeight", "6");
      dimensionMarker.setAttribute("refX", "3");
      dimensionMarker.setAttribute("refY", "3");
      dimensionMarker.setAttribute("orient", "auto-start-reverse");
      dimensionMarker.setAttribute("markerUnits", "userSpaceOnUse");
      const dimensionArrow = document.createElementNS(svgNamespace, "path");
      dimensionArrow.setAttribute("d", "M 0 0 L 6 3 L 0 6 z");
      dimensionArrow.setAttribute(
        "fill",
        getComputedStyle(plan.root).getPropertyValue("--theme-label").trim() ||
          "#263746",
      );
      dimensionMarker.append(dimensionArrow);
      defs.append(dimensionMarker);
      svg.append(defs);
      const grid = document.createElementNS(svgNamespace, "rect");
      grid.setAttribute("x", "0");
      grid.setAttribute("y", `${viewY}`);
      grid.setAttribute("width", `${viewWidth}`);
      grid.setAttribute("height", `${viewHeight}`);
      grid.setAttribute("fill", `url(#facade-grid-${index + 1})`);
      grid.classList.add("facade-grid");
      svg.append(grid);

      const dimensionStroke =
        getComputedStyle(plan.root).getPropertyValue("--theme-label").trim() ||
        "#263746";
      const dimensionY =
        (floorHeight + padding + facadeDrop + dimensionGap) * scale;
      const dimensionX0 = (facadeMin - min + padding) * scale;
      const dimensionX1 = (facadeMax - min + padding) * scale;
      const horizontalDimension = document.createElementNS(
        svgNamespace,
        "line",
      );
      horizontalDimension.setAttribute("x1", `${dimensionX0}`);
      horizontalDimension.setAttribute("x2", `${dimensionX1}`);
      horizontalDimension.setAttribute("y1", `${dimensionY}`);
      horizontalDimension.setAttribute("y2", `${dimensionY}`);
      horizontalDimension.setAttribute("stroke", dimensionStroke);
      horizontalDimension.setAttribute("stroke-width", "1");
      horizontalDimension.setAttribute(
        "marker-start",
        `url(#facade-dimension-arrow-${index + 1})`,
      );
      horizontalDimension.setAttribute(
        "marker-end",
        `url(#facade-dimension-arrow-${index + 1})`,
      );
      svg.append(horizontalDimension);

      const horizontalLabel = document.createElementNS(svgNamespace, "text");
      horizontalLabel.textContent = `${plan.formatMeters(facadeMax - facadeMin)}m`;
      horizontalLabel.setAttribute("x", `${(dimensionX0 + dimensionX1) / 2}`);
      horizontalLabel.setAttribute("y", `${dimensionY - 0.08 * scale}`);
      horizontalLabel.setAttribute("text-anchor", "middle");
      horizontalLabel.setAttribute("fill", dimensionStroke);
      horizontalLabel.setAttribute("font-size", "8");
      svg.append(horizontalLabel);

      if (frontAligned && plan.terrainReference) {
        const terrain = plan.currentConfig?.terrain;
        const boundary = terrain?.boundary_order ?? [];
        const [fromId, toId] = boundary;
        const from = terrain?.corners?.[fromId];
        const to = terrain?.corners?.[toId];
        const frontSegment = terrain?.segments?.find(
          (segment) => segment.from === fromId && segment.to === toId,
        );
        const terrainLength = Number(
          frontSegment?.distance ??
            (from && to
              ? Math.hypot(
                  Number(to.easting) - Number(from.easting),
                  Number(to.northing) - Number(from.northing),
                )
              : NaN),
        );
        const terrainStartX = Number(plan.terrainReference.frontStart.x);
        if (Number.isFinite(terrainStartX) && terrainLength > 0) {
          const terrainDimensionY = dimensionY + 0.45 * scale;
          const terrainLine = document.createElementNS(svgNamespace, "line");
          terrainLine.classList.add("facade-terrain-front");
          terrainLine.setAttribute(
            "x1",
            `${(terrainStartX - viewportOriginX) * scale}`,
          );
          terrainLine.setAttribute(
            "x2",
            `${(terrainStartX + terrainLength - viewportOriginX) * scale}`,
          );
          terrainLine.setAttribute("y1", `${terrainDimensionY}`);
          terrainLine.setAttribute("y2", `${terrainDimensionY}`);
          terrainLine.setAttribute(
            "stroke",
            getComputedStyle(plan.root)
              .getPropertyValue("--theme-terrain-boundary")
              .trim() || "#55724d",
          );
          terrainLine.setAttribute("stroke-width", "1.5");
          svg.append(terrainLine);
        }
      }

      const verticalDimension = document.createElementNS(svgNamespace, "line");
      const verticalDimensionX = frontAligned
        ? (max - min + padding + dimensionGap) * scale
        : (rawMin - min + padding - dimensionGap) * scale;
      const verticalDimensionY0 = (padding - roofRise) * scale;
      // The vertical cota measures from the highest visible point down to
      // the facade base, not to the separate horizontal dimension line.
      const verticalDimensionY1 = (floorHeight + padding) * scale;
      verticalDimension.setAttribute("x1", `${verticalDimensionX}`);
      verticalDimension.setAttribute("x2", `${verticalDimensionX}`);
      verticalDimension.setAttribute("y1", `${verticalDimensionY0}`);
      verticalDimension.setAttribute("y2", `${verticalDimensionY1}`);
      verticalDimension.setAttribute("stroke", dimensionStroke);
      verticalDimension.setAttribute("stroke-width", "1");
      verticalDimension.setAttribute(
        "marker-start",
        `url(#facade-dimension-arrow-${index + 1})`,
      );
      verticalDimension.setAttribute(
        "marker-end",
        `url(#facade-dimension-arrow-${index + 1})`,
      );
      svg.append(verticalDimension);

      const verticalLabel = document.createElementNS(svgNamespace, "text");
      const verticalLabelX =
        verticalDimensionX + (frontAligned ? 0.16 : -0.16) * scale;
      verticalLabel.textContent = `${plan.formatMeters(floorHeight + roofRise)}m`;
      verticalLabel.setAttribute("x", `${verticalLabelX}`);
      verticalLabel.setAttribute(
        "y",
        `${(verticalDimensionY0 + verticalDimensionY1) / 2}`,
      );
      verticalLabel.setAttribute("text-anchor", "middle");
      verticalLabel.setAttribute("fill", dimensionStroke);
      verticalLabel.setAttribute("font-size", "8");
      verticalLabel.setAttribute(
        "transform",
        `rotate(-90 ${verticalLabelX} ${(verticalDimensionY0 + verticalDimensionY1) / 2})`,
      );
      svg.append(verticalLabel);

      facadeRoofs.forEach((roof) => {
        if (plan.hiddenRoofs?.has(roof.id)) return;
        const geometry = roofGeometry(roof);
        if (!roofReachesFacade(geometry)) return;
        const polygons =
          roofSurfaces.find((entry) => entry.roof === roof)?.polygons ?? [];
        if (!polygons.length) return;
        const thickness = Number(plan.resolve(roof.thickness ?? 0.12));
        const solid = FloorPlanRoofGeometry.solidSurface(
          polygons,
          Math.max(0, thickness),
        );
        const topPolygons = solid.faces.slice(0, polygons.length);
        const point = ([x, y, z]) =>
          `${((side ? y : x) - min + padding) * scale},${(floorHeight - z + padding) * scale}`;
        const boundaryFaces = solid.faces
          .slice(polygons.length * 2)
          .filter((face) => {
            const [a, b] = face;
            const normal = side ? b[1] - a[1] : a[0] - b[0];
            return normal * (facadeEdge === "min" ? -1 : 1) > 1e-9;
          });
        for (const face of boundaryFaces) {
          const edge = document.createElementNS(svgNamespace, "path");
          edge.setAttribute(
            "d",
            `${face
              .map((vertex, i) => `${i ? "L" : "M"}${point(vertex)}`)
              .join(" ")} Z`,
          );
          edge.classList.add("facade-roof-thickness");
          edge.style.fill = plan.themeFillColor("casca-de-pinus");
          const depth =
            face.reduce((sum, vertex) => sum + vertex[side ? 0 : 1], 0) /
            face.length;
          addFace(depth, [edge], true).classList.add("facade-roof-face");
        }
        const surface = document.createElementNS(svgNamespace, "path");
        surface.setAttribute(
          "d",
          topPolygons
            .map((polygon) => {
              const projectedArea = polygon.reduce((sum, vertex, i) => {
                const next = polygon[(i + 1) % polygon.length];
                return (
                  sum +
                  vertex[side ? 1 : 0] * next[2] -
                  next[side ? 1 : 0] * vertex[2]
                );
              }, 0);
              const ordered =
                projectedArea < 0 ? [...polygon].reverse() : polygon;
              return `${ordered
                .map((vertex, i) => `${i ? "L" : "M"}${point(vertex)}`)
                .join(" ")} Z`;
            })
            .join(" "),
        );
        surface.classList.add("facade-roof");
        surface.style.stroke = "none";
        const inFront = String(roofIsInFrontAtBase(geometry));
        surface.dataset.roofInFront = inFront;
        svg.append(surface);
        const edges = FloorPlanRoofs.surfaceEdges(topPolygons);
        const outline = document.createElementNS(svgNamespace, "path");
        outline.setAttribute(
          "d",
          edges
            .map((vertex, i) => `${i % 2 ? "L" : "M"}${point(vertex)}`)
            .join(" "),
        );
        outline.classList.add("facade-roof-eave");
        outline.dataset.roofInFront = inFront;
        svg.append(outline);
        const roofDepth = side
          ? facadeEdge === "min"
            ? geometry.x0
            : geometry.x1
          : facadeEdge === "min"
            ? geometry.y0
            : geometry.y1;
        const roofFace = addFace(roofDepth, [surface, outline], true);
        roofFace.classList.add("facade-roof-face");
        if (roof.label || roof.id) {
          const vertices = topPolygons.flat();
          const peak = vertices.reduce((highest, vertex) =>
            vertex[2] > highest[2] ? vertex : highest,
          );
          const label = document.createElementNS(svgNamespace, "text");
          const labelX = ((side ? peak[1] : peak[0]) - min + padding) * scale;
          label.setAttribute("x", `${labelX}`);
          label.setAttribute(
            "y",
            `${(floorHeight - peak[2] + padding) * scale - 3}`,
          );
          label.setAttribute("text-anchor", "middle");
          label.classList.add("facade-roof-label");
          label.dataset.roofInFront = inFront;
          const title = document.createElementNS(svgNamespace, "tspan");
          title.textContent = roof.label || roof.id;
          title.setAttribute("x", `${labelX}`);
          title.classList.add("facade-roof-label-title");
          const details = document.createElementNS(svgNamespace, "tspan");
          const roofWidth = geometry.longitudinal
            ? geometry.x1 - geometry.x0
            : geometry.y1 - geometry.y0;
          const roofLength = geometry.longitudinal
            ? geometry.y1 - geometry.y0
            : geometry.x1 - geometry.x0;
          details.textContent = `l: ${plan.formatMeters(roofLength)}m w: ${plan.formatMeters(roofWidth)}m h: ${plan.formatMeters(geometry.rise)}m`;
          details.setAttribute("x", `${labelX}`);
          details.setAttribute("dy", "1.2em");
          details.classList.add("facade-roof-label-details");
          label.append(title, details);
          roofFace.append(label);
        }
      });

      const facadeWalls = [facadeWall];
      const facadeRoomIds = new Set(
        projectedRooms.map((room) => String(room.dataset.id || "")),
      );
      const outdoorRoomIds = new Set(
        [...(plan.roomDefinitions?.entries() ?? [])]
          .filter(([, room]) => room.type === "outdoor")
          .map(([id]) => String(id)),
      );
      const outdoorSideEdges = side
        ? [...outdoorRoomIds].flatMap((id) => {
            try {
              const room = plan.getRoomGeometry(id);
              return [room.x0(), room.x1()];
            } catch {
              return [];
            }
          })
        : [];
      const facadeOpenings = FloorPlanOpenings.rendered(plan).filter(
        (opening) =>
          (opening.to === "exterior" ||
            outdoorRoomIds.has(String(opening.to || "").split(".")[0])) &&
          (opening.diagonal || facadeWalls.includes(opening.wall)) &&
          facadeRoomIds.has(String(opening.roomId || "")),
      );
      const facadeItems =
        plan.showItems === false
          ? []
          : plan.allItems.length
            ? plan.allItems
            : plan.itemElements;
      const itemValue = (item, property) =>
        typeof item[property] === "function"
          ? item[property]()
          : item[property];
      facadeItems
        .filter((item) =>
          item.classList
            ? item.classList.contains("railing")
            : String(item.classes || "")
                .split(/\s+/)
                .includes("railing"),
        )
        .filter((item) => {
          const itemX = itemValue(item, "x");
          const itemY = itemValue(item, "y");
          const itemW = itemValue(item, "w");
          const itemL = itemValue(item, "l");
          const near = side ? itemX : itemY;
          const far = side ? itemX + itemW : itemY + itemL;
          const atEdge = side
            ? near <= edge + 0.1 && far >= edge - 0.1
            : facadeEdge === "min"
              ? near <= edge + 0.1
              : far >= edge - 0.1;
          const atOutdoorEdge =
            side &&
            outdoorSideEdges.some(
              (outdoorEdge) =>
                near <= outdoorEdge + 0.1 && far >= outdoorEdge - 0.1,
            );
          const parallel = side ? itemL >= itemW : itemW >= itemL;
          return (atEdge || atOutdoorEdge) && parallel;
        })
        .forEach((item) => {
          const itemStart = side ? itemValue(item, "y") : itemValue(item, "x");
          const itemEnd =
            itemStart + (side ? itemValue(item, "l") : itemValue(item, "w"));
          const cuts = facadeOpenings
            .filter((opening) => opening.type === "opening")
            .map((opening) => {
              const start = side ? opening.y : opening.x;
              return [start, start + Number(opening.w ?? 0)];
            })
            .filter(
              ([start, end]) =>
                Number.isFinite(start) &&
                Number.isFinite(end) &&
                start < itemEnd &&
                end > itemStart,
            )
            .sort(([first], [second]) => first - second);
          const fragmentEnds = [
            itemStart,
            ...cuts.flatMap(([start, end]) => [
              Math.max(itemStart, start),
              Math.min(itemEnd, end),
            ]),
            itemEnd,
          ];
          const z0 = itemValue(item, "z0");
          const height = itemValue(item, "h");
          for (
            let fragmentIndex = 0;
            fragmentIndex < fragmentEnds.length - 1;
            fragmentIndex += 2
          ) {
            const start = fragmentEnds[fragmentIndex];
            const end = fragmentEnds[fragmentIndex + 1];
            if (end - start <= 0.01) continue;
            const railing = document.createElementNS(svgNamespace, "g");
            const x0 = (start - min + padding) * scale;
            const run = (end - start) * scale;
            const top = (floorHeight - z0 - height + padding) * scale;
            const railThickness = Math.min(0.055, height * 0.08) * scale;
            const color = item.color || "#ffffff";
            const addBoard = (x, y, width, boardHeight, className) => {
              const board = document.createElementNS(svgNamespace, "rect");
              board.setAttribute("x", `${x}`);
              board.setAttribute("y", `${y}`);
              board.setAttribute("width", `${width}`);
              board.setAttribute("height", `${boardHeight}`);
              board.setAttribute("fill", color);
              board.classList.add("facade-railing", className);
              railing.append(board);
            };
            addBoard(x0, top, run, railThickness, "facade-railing-top");
            addBoard(
              x0,
              top + height * scale - railThickness,
              run,
              railThickness,
              "facade-railing-bottom",
            );
            const postWidth = Math.max(1, 0.045 * scale);
            const count = Math.max(2, Math.floor((end - start) / 0.16));
            const postHeight = Math.max(0, height * scale - railThickness * 2);
            for (let index = 0; index < count; index++) {
              const postX = x0 + ((index + 0.5) * run) / count - postWidth / 2;
              addBoard(
                postX,
                top + railThickness,
                postWidth,
                postHeight,
                "facade-railing-post",
              );
            }
            railing.dataset.id = item.dataset?.id || item.id || "";
            const near = side ? itemValue(item, "x") : itemValue(item, "y");
            const far =
              near + (side ? itemValue(item, "w") : itemValue(item, "l"));
            addFace(facadeEdge === "min" ? near : far, [railing]);
          }
        });

      (plan.allPaths ?? [])
        .filter(
          (path) =>
            path.type === "fence" &&
            path.visible !== false &&
            path.centerline?.length === 2,
        )
        .forEach((path) => {
          const [first, last] = path.centerline;
          const dx = last[0] - first[0];
          const dy = last[1] - first[1];
          const alongSide = Math.abs(dy) >= Math.abs(dx);
          if (alongSide !== side) return;
          const pathDepth = side
            ? (first[0] + last[0]) / 2
            : (first[1] + last[1]) / 2;
          const start = Math.max(
            facadeMin,
            side ? Math.min(first[1], last[1]) : Math.min(first[0], last[0]),
          );
          const end = Math.min(
            facadeMax,
            side ? Math.max(first[1], last[1]) : Math.max(first[0], last[0]),
          );
          const span = end - start;
          const height = Number(path.height);
          if (span <= 0.01 || height <= 0) return;
          const zAt = (coordinate) => {
            const t =
              (coordinate - (side ? first[1] : first[0])) / (side ? dy : dx);
            if (path.followsTerrain) {
              const x = first[0] + dx * t;
              const y = first[1] + dy * t;
              return terrainElevationAt(x, y) ?? 0;
            }
            return (
              Number(first[2] ?? 0) +
              (Number(last[2] ?? first[2] ?? 0) - Number(first[2] ?? 0)) * t
            );
          };
          const xAt = (coordinate) => (coordinate - min + padding) * scale;
          const yAt = (z) => (floorHeight - z + padding) * scale;
          const color = path.color || "#755d42";
          const group = document.createElementNS(svgNamespace, "g");
          const railThickness = Math.min(0.08, height * 0.09) * scale;
          const postReveal = Math.min(0.16, height * 0.14);
          const addRailLine = (elevation) => {
            const rail = document.createElementNS(svgNamespace, "polyline");
            const points = Array.from(
              { length: Math.max(2, Math.ceil(span / 0.16)) + 1 },
              (_, index) => {
                const coordinate =
                  start + (span * index) / Math.max(2, Math.ceil(span / 0.16));
                return `${xAt(coordinate)},${yAt(zAt(coordinate) + elevation)}`;
              },
            );
            rail.setAttribute("points", points.join(" "));
            rail.setAttribute("stroke", color);
            rail.setAttribute("stroke-width", `${railThickness}`);
            rail.setAttribute("stroke-linecap", "square");
            rail.setAttribute("stroke-linejoin", "round");
            rail.setAttribute("fill", "none");
            rail.classList.add("facade-fence-rail");
            group.append(rail);
          };
          addRailLine(railThickness / scale / 2);
          addRailLine(height - postReveal - railThickness / scale / 2);
          const count = Math.max(2, Math.floor(span / 0.16));
          const postWidth = Math.max(1, 0.045 * scale);
          for (let index = 0; index < count; index++) {
            const coordinate = start + ((index + 0.5) * span) / count;
            const post = document.createElementNS(svgNamespace, "rect");
            post.setAttribute("x", `${xAt(coordinate) - postWidth / 2}`);
            post.setAttribute("y", `${yAt(zAt(coordinate) + height)}`);
            post.setAttribute("width", `${postWidth}`);
            post.setAttribute("height", `${height * scale}`);
            post.setAttribute("fill", color);
            post.classList.add("facade-fence-post");
            group.append(post);
          }
          group.dataset.id = path.id;
          addFace(pathDepth, [group]);
        });

      const appendWallOutline = (polygons, className, id) => {
        const edges = FloorPlanWalls.elevationOutline(polygons);
        const outline = document.createElementNS(svgNamespace, "path");
        outline.setAttribute(
          "d",
          edges
            .map(
              ([coordinate, z], i) =>
                `${i % 2 ? "L" : "M"}${(coordinate - min + padding) * scale},${(floorHeight - z + padding) * scale}`,
            )
            .join(" "),
        );
        outline.classList.add(className);
        outline.dataset.id = id || "";
        outline.style.fill = "none";
        outline.style.stroke =
          getComputedStyle(plan.root).getPropertyValue("--theme-wall").trim() ||
          "#222";
        outline.style.strokeWidth = "1.5";
        svg.append(outline);
        return outline;
      };

      const sectionPath = (
        start,
        end,
        from,
        to,
        baseStart,
        baseEnd,
        top,
        roofOnly = false,
      ) => {
        const polygons = FloorPlanWalls.roofSection(
          [
            [0, baseStart],
            [1, baseEnd],
            [1, top],
            [0, top],
          ],
          from,
          to,
          roofLimits,
          roofOnly,
        );
        const path = polygons
          .map(
            (polygon) =>
              `${polygon
                .map(
                  ([t, z], i) =>
                    `${i ? "L" : "M"}${(start + (end - start) * t - min + padding) * scale},${(floorHeight - z + padding) * scale}`,
                )
                .join(" ")} Z`,
          )
          .join(" ");
        return { path, polygons };
      };
      const roomSection = (
        room,
        geometry,
        compoundPart,
        start,
        end,
        base,
        top,
      ) => {
        const value = (property) =>
          compoundPart
            ? property === "x0"
              ? geometry.x
              : property === "x1"
                ? geometry.x + geometry.w
                : property === "y0"
                  ? geometry.y
                  : geometry.y + geometry.l
            : geometry[property]();
        const depth = side
          ? facadeEdge === "min"
            ? value("x0")
            : value("x1")
          : facadeEdge === "min"
            ? value("y0")
            : value("y1");
        const roomId = String(room.dataset.id || "");
        const wall = [...(plan.walls?.values() ?? [])].find((candidate) =>
          candidate.sourceSides?.some(
            (source) => source.roomId === roomId && source.side === facadeWall,
          ),
        );
        const polygons = FloorPlanWalls.wallElevation(
          {
            sourceRoomIds: wall?.sourceRoomIds ?? [roomId],
            from: side ? [depth, start] : [start, depth],
            to: side ? [depth, end] : [end, depth],
            thickness:
              wall?.thickness ?? Number(plan.catalog.walls?.thickness ?? 0.12),
            baseStart: base,
            baseEnd: base,
            top:
              plan.roomDefinitions?.get(roomId)?.top !== undefined
                ? (wall?.z1 ?? top)
                : top,
            roofOnly: wall?.roofOnly,
            basePlane: wall?.basePlane,
            undersideLimits:
              wall?.undersideLimits ??
              FloorPlanWalls.undersideLimits(
                plan,
                plan.roomDefinitions?.get(roomId)?.top,
                Number(plan.catalog.walls?.thickness ?? 0.12) / 2,
              ),
          },
          roofLimits,
          side,
        );
        const path = polygons
          .map(
            (polygon) =>
              `${polygon
                .map(
                  ([coordinate, z], i) =>
                    `${i ? "L" : "M"}${(coordinate - min + padding) * scale},${(floorHeight - z + padding) * scale}`,
                )
                .join(" ")} Z`,
          )
          .join(" ");
        return { path, polygons };
      };

      const roofBehindRoom = (room) => {
        const [roomStart, roomEnd] = roomFacadeSpan(room);
        const roomDepth = roomFacadeDepth(room);
        return facadeRoofs.some((roof) => {
          if (!["gable", "shed", "bay-hip"].includes(roof.type)) return false;
          const geometry = roofGeometry(roof);
          if (!geometry || !roofReachesFacade(geometry)) return false;
          const [roofStart, roofEnd] = roofFacadeSpan(geometry);
          const overlapsAxis =
            Math.min(roomEnd, roofEnd) - Math.max(roomStart, roofStart) > 0.001;
          return (
            overlapsAxis &&
            isStrictlyInFront(roomDepth, roofFacadeDepth(geometry))
          );
        });
      };

      surfaceRooms.forEach(({ room, geometry, compoundPart }) => {
        if (
          window.FloorPlanBayWindow?.isBay(
            plan.roomDefinitions.get(room.dataset.id),
          )
        )
          return;
        if (!roofBehindRoom(room)) return;
        const start = compoundPart
          ? side
            ? geometry.y
            : geometry.x
          : side
            ? room.y0()
            : room.x0();
        const end = compoundPart
          ? side
            ? geometry.y + geometry.l
            : geometry.x + geometry.w
          : side
            ? room.y1()
            : room.x1();
        const z0 = compoundPart ? geometry.z0 : room.z0();
        const z1 = compoundPart ? geometry.z1 : room.z1();
        const occluder = document.createElementNS(svgNamespace, "path");
        occluder.setAttribute(
          "d",
          roomSection(room, geometry, compoundPart, start, end, z0, z1).path,
        );
        occluder.classList.add("facade-occluder");
        addFace(roomFacadeDepth(room), [occluder]);
      });

      surfaceRooms.forEach(({ room, geometry, compoundPart }) => {
        if (
          window.FloorPlanBayWindow?.isBay(
            plan.roomDefinitions.get(room.dataset.id),
          )
        )
          return;
        if (
          !compoundPart &&
          roomsCoveredByCloserRoom.has(String(room.dataset.id || ""))
        ) {
          return;
        }
        const start = compoundPart
          ? side
            ? geometry.y
            : geometry.x
          : side
            ? geometry.y0()
            : geometry.x0();
        const end = side
          ? compoundPart
            ? geometry.y + geometry.l
            : geometry.y1()
          : compoundPart
            ? geometry.x + geometry.w
            : geometry.x1();
        const z0 = compoundPart ? geometry.z0 : geometry.z0();
        const height = Math.max(
          (compoundPart ? geometry.z1 : geometry.z1()) - z0,
          0,
        );
        const section = roomSection(
          room,
          geometry,
          compoundPart,
          start,
          end,
          z0,
          z0 + height,
        );
        if (!section.polygons.length) return;
        const tops = section.polygons.flat().map(([, z]) => z);
        const topStart = Math.max(...tops);
        const bottomStartY = (floorHeight - z0 + padding) * scale;
        const rect = document.createElementNS(svgNamespace, "path");
        rect.setAttribute("d", section.path);
        rect.classList.add("facade-room");
        rect.style.stroke = "none";
        rect.dataset.id = compoundPart
          ? `${room.dataset.id || ""}.${geometry.id || "part"}`
          : room.dataset.id || "";
        svg.append(rect);
        const roomOutline = appendWallOutline(
          section.polygons,
          "facade-room-outline",
          rect.dataset.id,
        );
        const roomFace = addFace(
          roomFacadeDepth(room),
          [rect, roomOutline],
          true,
        );

        const roomLabel = compoundPart
          ? ""
          : room.querySelector(".room-label")?.textContent?.trim() ||
            room.dataset.label?.trim();
        if (roomLabel) {
          const label = document.createElementNS(svgNamespace, "text");
          const labelX = (start - min + padding + 0.12) * scale;
          const displayedHeight = Math.max(0, topStart - z0);
          const labelY = bottomStartY - 14;
          label.setAttribute("x", `${labelX}`);
          label.setAttribute("y", `${labelY}`);
          label.setAttribute("text-anchor", "start");
          label.classList.add("facade-room-label");
          const title = document.createElementNS(svgNamespace, "tspan");
          title.textContent = roomLabel;
          title.setAttribute("x", `${labelX}`);
          title.classList.add("facade-room-label-title");
          const dimensions = document.createElementNS(svgNamespace, "tspan");
          dimensions.textContent = `${plan.formatMeters(end - start)}m × ${plan.formatMeters(displayedHeight)}m`;
          dimensions.setAttribute("x", `${labelX}`);
          dimensions.setAttribute("dy", "1.2em");
          dimensions.classList.add("facade-room-label-details");
          label.append(title, dimensions);
          roomFace.append(label);
        }
      });

      const projectedIndependentWalls = [];
      // An open near side can expose the opposite wall, as in the garage.
      // Include those real walls and let the normal depth masks hide covered areas.
      const oppositeWalls = [...(plan.walls?.values() ?? [])]
        .filter((wall) =>
          FloorPlanFacadeGeometry.includesWall(wall, facadeWall),
        )
        .map((wall) => ({
          ...wall,
          path: { points: [wall.from.slice(0, 2), wall.to.slice(0, 2)] },
          baseZ: wall.z0,
          topZ: wall.z1,
          top: wall.roofOnly ? "roof" : undefined,
        }));
      const independentWalls = [...(plan.independentWalls?.values() ?? [])];
      [...independentWalls, ...oppositeWalls].forEach((wall) => {
        const points = wall.path?.points ?? [];
        points.slice(0, -1).forEach((point, segmentIndex) => {
          const [[x0, y0], [x1, y1]] = [point, points[segmentIndex + 1]];
          const dx = x1 - x0;
          const dy = y1 - y0;
          const length = Math.hypot(dx, dy);
          if (length <= 1e-9) return;
          const projectedLength = side ? Math.abs(dy) : Math.abs(dx);
          if (projectedLength <= 1e-7) return;
          const depth = side ? (x0 + x1) / 2 : (y0 + y1) / 2;
          const inFacadeDepth =
            facadeEdge === "min"
              ? depth <= edge + facadeDepth
              : depth >= edge - facadeDepth;
          // Recessed upper walls can remain visible above nearer rooms.
          // Only an explicit depth should omit them; visibility masks handle occlusion.
          if (facade.depth !== undefined && !inFacadeDepth) return;
          const start = side ? Math.min(y0, y1) : Math.min(x0, x1);
          const end = side ? Math.max(y0, y1) : Math.max(x0, x1);
          const startPoint = side
            ? y0 <= y1
              ? [x0, y0]
              : [x1, y1]
            : x0 <= x1
              ? [x0, y0]
              : [x1, y1];
          const endPoint = side
            ? y0 <= y1
              ? [x1, y1]
              : [x0, y0]
            : x0 <= x1
              ? [x1, y1]
              : [x0, y0];
          const startBase =
            wall.base === "terrain"
              ? terrainElevationAt(...startPoint)
              : wall.baseZ;
          const endBase =
            wall.base === "terrain"
              ? terrainElevationAt(...endPoint)
              : wall.baseZ;
          if (![startBase, endBase, wall.topZ].every(Number.isFinite)) return;
          projectedIndependentWalls.push({
            wall,
            segmentIndex,
            depth,
            start,
            end,
            startBase,
            endBase,
            startPoint,
            endPoint,
          });
        });
      });
      const independentWallFaces = new Map();
      projectedIndependentWalls
        .sort((first, second) =>
          facadeEdge === "min"
            ? second.depth - first.depth
            : first.depth - second.depth,
        )
        .forEach(
          ({ wall, depth, startBase, endBase, startPoint, endPoint }) => {
            const polygons = FloorPlanWalls.wallElevation(
              {
                sourceRoomIds: wall.sourceRoomIds,
                from: startPoint,
                to: endPoint,
                thickness: wall.thickness,
                baseStart: wall.base === "terrain" ? wall.baseZ : startBase,
                baseEnd: wall.base === "terrain" ? wall.baseZ : endBase,
                top: wall.topZ,
                terrainReference:
                  wall.base === "terrain" ? plan.terrainReference : null,
                terrainOffset: { x: buildingOffsetX, y: buildingOffsetY },
                roofOnly: ["roofs", "roof"].includes(wall.top),
                undersideLimits: wall.undersideLimits,
                basePlane: wall.basePlane,
              },
              roofLimits,
              side,
            );
            if (!polygons.length) return;
            // Adjacent segments in the same facade plane share one silhouette.
            // Outlining each separately exposes their internal vertical seam.
            const key = `${wall.id}:${depth.toFixed(8)}`;
            if (!independentWallFaces.has(key))
              independentWallFaces.set(key, { wall, depth, polygons: [] });
            independentWallFaces.get(key).polygons.push(...polygons);
          },
        );
      independentWallFaces.forEach(({ wall, depth, polygons }) => {
        const face = document.createElementNS(svgNamespace, "path");
        face.setAttribute(
          "d",
          polygons
            .map(
              (polygon) =>
                `${polygon
                  .map(
                    ([coordinate, z], i) =>
                      `${i ? "L" : "M"}${(coordinate - min + padding) * scale},${(floorHeight - z + padding) * scale}`,
                  )
                  .join(" ")} Z`,
            )
            .join(" "),
        );
        face.classList.add("facade-independent-wall");
        face.dataset.wallId = wall.id;
        face.style.fill = wall.color
          ? plan.themeFillColor(wall.color)
          : getComputedStyle(plan.root)
              .getPropertyValue("--theme-wall-fill")
              .trim() || "#f7f7f4";
        face.style.stroke = "none";
        svg.append(face);
        const outline = appendWallOutline(
          polygons,
          "facade-independent-wall-outline",
          wall.id,
        );
        addFace(depth, [face, outline], true);
        if (wall.base === "terrain")
          facadeFaces.at(-1).foundationTop = wall.topZ;
      });

      facadeOpenings.forEach((opening) => {
        let envelope = opening.components ? opening.void : opening;
        if (opening.diagonal) {
          const endX = opening.x + opening.ux * opening.w,
            endY = opening.y + opening.uy * opening.w;
          envelope = {
            ...envelope,
            x: Math.min(opening.x, endX),
            y: Math.min(opening.y, endY),
            w: Math.abs((side ? opening.uy : opening.ux) * opening.w),
          };
          if (envelope.w < 1e-8) return;
        }
        const start = side ? envelope.y : envelope.x;
        const z0 = Number(envelope.z0 ?? 0);
        const height = Number(envelope.h ?? envelope.z1 - z0);
        const featureWidth = Number(envelope.w ?? 0.8);
        if (![start, z0, height, featureWidth].every(Number.isFinite)) return;
        const depth = FloorPlanFacadeGeometry.openingDepth(
          opening,
          plan.walls?.get(opening.wallId),
          side,
        );
        const clipId = `facade-${index}-opening-${svg.querySelectorAll("clipPath").length}`;
        const clip = document.createElementNS(svgNamespace, "clipPath");
        clip.id = clipId;
        const clipShape = document.createElementNS(svgNamespace, "path");
        clipShape.setAttribute(
          "d",
          sectionPath(
            start,
            start + featureWidth,
            side ? [depth, start] : [start, depth],
            side
              ? [depth, start + featureWidth]
              : [start + featureWidth, depth],
            z0,
            z0,
            z0 + height,
          ).path,
        );
        clip.append(clipShape);
        svg.append(clip);
        const featureGroup = document.createElementNS(svgNamespace, "g");
        featureGroup.setAttribute("clip-path", `url(#${clipId})`);
        addFace(depth, [featureGroup]);
        const rect = document.createElementNS(svgNamespace, "rect");
        rect.setAttribute("x", `${(start - min + padding) * scale}`);
        rect.setAttribute(
          "y",
          `${(floorHeight - z0 - height + padding) * scale}`,
        );
        rect.setAttribute("width", `${featureWidth * scale}`);
        rect.setAttribute("height", `${height * scale}`);
        rect.classList.add(
          opening.type === "window" ? "facade-window" : "facade-opening",
        );
        rect.dataset.id = opening.id || "";
        rect.setAttribute("aria-label", opening.type || "opening");
        const title = document.createElementNS(svgNamespace, "title");
        title.textContent = `${opening.type || "Abertura"}: ${opening.id || "sem id"}`;
        rect.append(title);
        featureGroup.append(rect);
        if (opening.components) {
          rect.style.fill = "none";
          rect.style.stroke = "none";
          for (const component of opening.components ?? []) {
            const panel = document.createElementNS(svgNamespace, "rect");
            panel.setAttribute(
              "x",
              `${((side ? component.y : component.x) - min + padding) * scale}`,
            );
            panel.setAttribute(
              "y",
              `${(floorHeight - component.z1 + padding) * scale}`,
            );
            panel.setAttribute("width", `${component.w * scale}`);
            panel.setAttribute("height", `${component.h * scale}`);
            panel.setAttribute(
              "fill",
              component.kind === "frame"
                ? "#78604b"
                : component.kind === "glass"
                  ? "var(--theme-window)"
                  : "#d6b58d",
            );
            panel.setAttribute("stroke", "var(--theme-opening-line)");
            panel.setAttribute("stroke-width", "0.7");
            featureGroup.append(panel);
            if (
              opening.type === "window" &&
              opening.leaves &&
              component.kind === "glass"
            ) {
              const { glazing, framing } =
                FloorPlanOpenings.windowAppearance(opening);
              const leafStart = side ? component.y : component.x;
              const x0 = (leafStart - min + padding) * scale;
              const yTop = (floorHeight - component.z1 + padding) * scale;
              const leafWidth = component.w * scale;
              const leafHeight = component.h * scale;
              const appendGridLine = (x1, y1, x2, y2) => {
                const line = document.createElementNS(svgNamespace, "line");
                line.setAttribute("x1", `${x1}`);
                line.setAttribute("y1", `${y1}`);
                line.setAttribute("x2", `${x2}`);
                line.setAttribute("y2", `${y2}`);
                line.setAttribute("stroke", framing.color);
                line.setAttribute(
                  "stroke-width",
                  `${Math.max(1, framing.mullion * scale)}`,
                );
                line.setAttribute("pointer-events", "none");
                featureGroup.append(line);
              };
              for (let column = 1; column < glazing.columns; column += 1) {
                const x = x0 + (leafWidth * column) / glazing.columns;
                appendGridLine(x, yTop, x, yTop + leafHeight);
              }
              for (let row = 1; row < glazing.rows; row += 1) {
                const y = yTop + (leafHeight * row) / glazing.rows;
                appendGridLine(x0, y, x0 + leafWidth, y);
              }
            }
          }
          if (opening.type === "window" && opening.leaves) {
            const framing = FloorPlanOpenings.windowAppearance(opening).framing;
            opening.components.forEach((component, leafIndex) => {
              const leafX = side ? component.y : component.x;
              const normalizedX = (leafX - start) / featureWidth;
              if (leafIndex > 0) {
                const divider = document.createElementNS(svgNamespace, "line");
                if (opening.arrangement === "stacked") {
                  const y = (floorHeight - component.z0 + padding) * scale;
                  divider.setAttribute(
                    "x1",
                    `${(start - min + padding) * scale}`,
                  );
                  divider.setAttribute(
                    "x2",
                    `${(start - min + padding + featureWidth) * scale}`,
                  );
                  divider.setAttribute("y1", `${y}`);
                  divider.setAttribute("y2", `${y}`);
                } else {
                  const x =
                    (start - min + padding + normalizedX * featureWidth) *
                    scale;
                  divider.setAttribute("x1", `${x}`);
                  divider.setAttribute("x2", `${x}`);
                  divider.setAttribute(
                    "y1",
                    `${(floorHeight - z0 + padding) * scale}`,
                  );
                  divider.setAttribute(
                    "y2",
                    `${(floorHeight - z0 - height + padding) * scale}`,
                  );
                }
                divider.setAttribute("stroke", framing.color);
                divider.setAttribute(
                  "stroke-width",
                  `${Math.max(1, framing.frame * scale)}`,
                );
                featureGroup.append(divider);
              }
              if (component.leafType === "sliding") {
                const x0 = (leafX - min + padding) * scale;
                const y0 = (floorHeight - component.z1 + padding) * scale;
                const leafWidth = component.w * scale;
                const leafHeight = component.h * scale;
                const direction = component.direction;
                const points =
                  direction === "up"
                    ? [
                        [0.5, 0.85, 0.5, 0.15],
                        [0.4, 0.3, 0.5, 0.15],
                        [0.6, 0.3, 0.5, 0.15],
                      ]
                    : direction === "down"
                      ? [
                          [0.5, 0.15, 0.5, 0.85],
                          [0.4, 0.7, 0.5, 0.85],
                          [0.6, 0.7, 0.5, 0.85],
                        ]
                      : direction === "left"
                        ? [
                            [0.85, 0.5, 0.15, 0.5],
                            [0.3, 0.4, 0.15, 0.5],
                            [0.3, 0.6, 0.15, 0.5],
                          ]
                        : [
                            [0.15, 0.5, 0.85, 0.5],
                            [0.7, 0.4, 0.85, 0.5],
                            [0.7, 0.6, 0.85, 0.5],
                          ];
                points.forEach(([x1, y1, x2, y2]) => {
                  const line = document.createElementNS(svgNamespace, "line");
                  line.setAttribute("x1", `${x0 + x1 * leafWidth}`);
                  line.setAttribute("x2", `${x0 + x2 * leafWidth}`);
                  line.setAttribute("y1", `${y0 + y1 * leafHeight}`);
                  line.setAttribute("y2", `${y0 + y2 * leafHeight}`);
                  line.setAttribute("stroke", "#454545");
                  line.setAttribute("stroke-width", "1.5");
                  line.setAttribute("pointer-events", "none");
                  featureGroup.append(line);
                });
              }
              if (["casement", "awning", "tilt"].includes(component.leafType)) {
                const x0 = (leafX - min + padding) * scale;
                const y0 = (floorHeight - component.z1 + padding) * scale;
                const leafWidth = component.w * scale;
                const leafHeight = component.h * scale;
                const symbols = {
                  casement: [
                    [0.1, 0.1, 0.9, 0.5],
                    [0.9, 0.5, 0.1, 0.9],
                  ],
                  awning: [
                    [0.1, 0.1, 0.5, 0.9],
                    [0.5, 0.9, 0.9, 0.1],
                  ],
                  tilt: [
                    [0.1, 0.9, 0.5, 0.1],
                    [0.5, 0.1, 0.9, 0.9],
                  ],
                }[component.leafType];
                symbols.forEach(([x1, y1, x2, y2]) => {
                  const line = document.createElementNS(svgNamespace, "line");
                  line.setAttribute("x1", `${x0 + x1 * leafWidth}`);
                  line.setAttribute("x2", `${x0 + x2 * leafWidth}`);
                  line.setAttribute("y1", `${y0 + y1 * leafHeight}`);
                  line.setAttribute("y2", `${y0 + y2 * leafHeight}`);
                  line.setAttribute("stroke", "#454545");
                  line.setAttribute("stroke-width", "1.5");
                  line.setAttribute("pointer-events", "none");
                  featureGroup.append(line);
                });
              }
            });
          }
          if (opening.type === "door") {
            const handle = document.createElementNS(svgNamespace, "line");
            const handleGeometry = FloorPlanOpenings.doorHandle(opening);
            const handleStart = handleGeometry.start;
            handle.setAttribute(
              "x1",
              `${(handleStart - min + padding) * scale}`,
            );
            handle.setAttribute(
              "x2",
              `${(handleGeometry.end - min + padding) * scale}`,
            );
            handle.setAttribute(
              "y1",
              `${(floorHeight - handleGeometry.z + padding) * scale}`,
            );
            handle.setAttribute("y2", handle.getAttribute("y1"));
            handle.setAttribute("stroke", "#655d54");
            handle.setAttribute("stroke-width", "1.5");
            featureGroup.append(handle);
          }
        }
        if (opening.type === "window" && !opening.components) {
          const windowX = (start - min + padding) * scale;
          const windowY = (floorHeight - z0 - height + padding) * scale;
          const windowWidth = featureWidth * scale;
          const windowHeight = height * scale;
          featureGroup.dataset.windowType =
            opening.leaves?.length === 1 ? opening.leaves[0] : "composite";
          const framing = FloorPlanOpenings.windowAppearance(opening).framing;
          rect.style.stroke = framing.color;
          rect.style.strokeWidth = `${Math.max(1, framing.frame * scale)}`;
          rect.style.vectorEffect = "non-scaling-stroke";
          for (const { points, kind } of FloorPlanOpenings.windowLines(
            opening,
          )) {
            const [x1, y1, x2, y2] = FloorPlanFacadeGeometry.windowSymbolPoints(
              points,
              kind,
              direction,
              plan.model?.coordinateFrame,
            );
            const line = document.createElementNS(svgNamespace, "line");
            line.setAttribute("x1", `${windowX + x1 * windowWidth}`);
            line.setAttribute("y1", `${windowY + y1 * windowHeight}`);
            line.setAttribute("x2", `${windowX + x2 * windowWidth}`);
            line.setAttribute("y2", `${windowY + y2 * windowHeight}`);
            line.setAttribute(
              "stroke",
              kind === "opening" ? "#454545" : framing.color,
            );
            line.setAttribute(
              "stroke-width",
              kind === "opening"
                ? "1.5"
                : `${Math.max(1, framing.mullion * scale)}`,
            );
            if (kind === "opening")
              line.setAttribute("stroke-dasharray", "4 2");
            line.setAttribute("pointer-events", "none");
            featureGroup.append(line);
          }
        }
      });

      // Stairs are architectural solids independent of room walls.
      stairs.forEach((part) => {
        try {
          const flight = String(part.classes ?? "")
            .split(/\s+/)
            .includes("stair-flight");
          const boxes = flight ? FloorPlanGeometry.stairBoxes(part) : [part];
          boxes.forEach((box) => {
            if (!(box.h > 0)) return;
            const start = side ? box.y : box.x;
            const end = start + (side ? box.l : box.w);
            const depth = side
              ? box.x + (facadeEdge === "min" ? 0 : box.w)
              : box.y + (facadeEdge === "min" ? 0 : box.l);
            const bottom = (coordinate) => {
              if (!flight || part.type === "solid-flared") return box.z0;
              const plane = FloorPlanWalls.stairUndersidePlane(part);
              const x = side ? depth : coordinate,
                y = side ? coordinate : depth;
              return Math.min(
                box.z1,
                Math.max(box.z0, -plane[0] * x - plane[1] * y - plane[3]),
              );
            };
            const polygon = document.createElementNS(svgNamespace, "polygon");
            polygon.classList.add("facade-stair");
            polygon.setAttribute(
              "points",
              [
                [start, bottom(start)],
                [end, bottom(end)],
                [end, box.z1],
                [start, box.z1],
              ]
                .map(
                  ([coordinate, z]) =>
                    `${(coordinate - min + padding) * scale},${(floorHeight - z + padding) * scale}`,
                )
                .join(" "),
            );
            polygon.setAttribute("fill", part.colors?.riser || "#c5bba9");
            polygon.setAttribute("stroke", "#665e52");
            polygon.setAttribute("stroke-width", "0.75");
            addFace(depth, [polygon], true);
          });
        } catch {
          /* Invalid stairs are reported during project preparation. */
        }
      });

      // Project each concrete strip at its own depth so walls and roofs can
      // conceal it without filling the open space beneath the slab.
      for (const slab of plan.allSlabs ?? []) {
        const strips = new Map();
        for (const {
          depth,
          start,
          end,
        } of FloorPlanFacadeGeometry.slabProjection(
          slab.parts,
          side,
          facadeEdge,
        )) {
          if (!strips.has(depth)) strips.set(depth, []);
          strips.get(depth).push([start, end]);
        }
        for (const [depth, spans] of strips) {
          const merged = [];
          for (const span of spans.sort((a, b) => a[0] - b[0])) {
            const previous = merged.at(-1);
            if (previous && span[0] <= previous[1] + 1e-8)
              previous[1] = Math.max(previous[1], span[1]);
            else merged.push([...span]);
          }
          for (const [start, end] of merged) {
            const face = document.createElementNS(svgNamespace, "rect");
            face.classList.add("facade-slab");
            face.dataset.id = slab.key;
            face.setAttribute("x", `${(start - min + padding) * scale}`);
            face.setAttribute(
              "y",
              `${(floorHeight - slab.z + padding) * scale}`,
            );
            face.setAttribute("width", `${(end - start) * scale}`);
            face.setAttribute("height", `${slab.thickness * scale}`);
            const title = document.createElementNS(svgNamespace, "title");
            title.textContent = `Laje: ${slab.label} · espessura ${plan.formatMeters(slab.thickness)} m`;
            face.append(title);
            addFace(depth, [face], true);
            facadeFaces.at(-1).slabZ = slab.z;
          }
        }
      }

      // Clip hidden edges and labels as well as fills. Painter ordering alone
      // allows rear annotations to leak through translucent surfaces.
      facadeFaces.forEach((face, faceIndex) => {
        const occluders = FloorPlanFacadeGeometry.occludingFaces(
          face,
          facadeFaces,
          facadeEdge,
        );
        if (!occluders.length) return;
        const mask = document.createElementNS(svgNamespace, "mask");
        const maskId = `facade-${index}-visibility-${faceIndex}`;
        mask.id = maskId;
        mask.setAttribute("maskUnits", "userSpaceOnUse");
        mask.setAttribute("x", "0");
        mask.setAttribute("y", `${viewY}`);
        mask.setAttribute("width", `${viewWidth}`);
        mask.setAttribute("height", `${viewHeight}`);
        mask.style.maskType = "luminance";
        const background = document.createElementNS(svgNamespace, "rect");
        background.setAttribute("x", "0");
        background.setAttribute("y", `${viewY}`);
        background.setAttribute("width", `${viewWidth}`);
        background.setAttribute("height", `${viewHeight}`);
        background.setAttribute("fill", "white");
        mask.append(background);
        occluders.forEach((other) => {
          const silhouette = other.occluder.cloneNode(false);
          silhouette.removeAttribute("class");
          silhouette.removeAttribute("style");
          silhouette.setAttribute("fill", "black");
          silhouette.setAttribute("stroke", "none");
          if (other.group.classList.contains("facade-roof-face")) {
            silhouette.classList.add("facade-roof-occlusion");
          }
          mask.append(silhouette);
        });
        defs.append(mask);
        face.group.setAttribute("mask", `url(#${maskId})`);
      });
      FloorPlanFacadeGeometry.depthOrderedFaces(
        facadeFaces,
        facadeEdge,
      ).forEach(({ group }) => {
        svg.append(group);
      });

      if (plan.terrainReference) {
        if (["front", "rear", "left", "right"].includes(direction)) {
          const datum = document.createElementNS(svgNamespace, "line");
          datum.classList.add("facade-terrain-zero");
          datum.setAttribute("x1", "0");
          datum.setAttribute("x2", `${viewWidth}`);
          datum.setAttribute("y1", `${(floorHeight + padding) * scale}`);
          datum.setAttribute("y2", `${(floorHeight + padding) * scale}`);
          datum.setAttribute("stroke", "#888");
          datum.setAttribute("stroke-width", "1");
          datum.setAttribute("stroke-dasharray", "6 4");
          const title = document.createElementNS(svgNamespace, "title");
          title.textContent = "Cota 0,00 m — referência da frente do terreno";
          datum.append(title);
          svg.append(datum);
        }
        const points = terrainPoints;
        if (points.every(([, z]) => Number.isFinite(z))) {
          const profileLine = document.createElementNS(
            svgNamespace,
            "polyline",
          );
          profileLine.classList.add("facade-terrain-profile");
          profileLine.setAttribute(
            "points",
            points
              .map(
                ([coordinate, z]) =>
                  `${(coordinate - min + padding) * scale},${(floorHeight - z + padding) * scale}`,
              )
              .join(" "),
          );
          profileLine.setAttribute("fill", "none");
          profileLine.setAttribute(
            "stroke",
            getComputedStyle(plan.root)
              .getPropertyValue("--theme-terrain-boundary")
              .trim() || "#55724d",
          );
          profileLine.setAttribute("stroke-width", "2");
          if (side) {
            profileLine.setAttribute("stroke-dasharray", "1 5");
            profileLine.setAttribute("stroke-linecap", "round");
          }
          const title = document.createElementNS(svgNamespace, "title");
          title.textContent = "Perfil do terreno — cotas definidas no projeto";
          profileLine.append(title);
          svg.append(profileLine);
        }
      }

      if (
        FloorPlanFacadeGeometry.reflectsFront(
          direction,
          plan.model?.coordinateFrame,
        )
      ) {
        // Looking at the front reverses the plan's horizontal axis. Keep text
        // readable while reflecting every geometric layer in the same frame.
        const drawing = document.createElementNS(svgNamespace, "g");
        drawing.classList.add("facade-front-projection");
        drawing.setAttribute(
          "transform",
          FloorPlanFacadeGeometry.frontProjection(viewWidth),
        );
        svg.querySelectorAll("text").forEach((label) => {
          const x = Number(label.getAttribute("x") ?? 0);
          const transform = label.getAttribute("transform") || "";
          const anchor = label.getAttribute("text-anchor") || "start";
          const projected = FloorPlanFacadeGeometry.frontLabelProjection(
            x,
            transform,
            anchor,
          );
          label.setAttribute("transform", projected.transform);
          if (anchor !== "middle")
            label.setAttribute("text-anchor", projected.anchor);
        });
        [...svg.children].forEach((element) => {
          if (element !== defs) drawing.append(element);
        });
        svg.append(drawing);
      }

      const figure = document.createElement("figure");
      figure.className = "facade-view-container";
      const title = document.createElement("figcaption");
      title.textContent = facade.label || `Fachada ${direction}`;
      figure.append(title, svg);
      const target =
        direction === "front"
          ? plan.facadeLayer
          : plan.secondaryFacadeLayer || plan.facadeLayer;
      target.append(figure);
    });
    this.updateRoofVisibility(plan);
  },
};

window.FloorPlanFacades = FloorPlanFacades;
