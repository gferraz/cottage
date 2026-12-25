const FloorPlanOpeningGeometry = {
  windowComponents(opening, { sashes, arrangement, framing, direction }) {
    const sashWidth = opening.w / sashes.length;
    const sashHeight = opening.h / sashes.length;
    const ux = opening.diagonal ? opening.ux : opening.horizontal ? 1 : 0;
    const uy = opening.diagonal ? opening.uy : opening.horizontal ? 0 : 1;
    const atOffset = (offset) => ({
      x: opening.x + ux * offset,
      y: opening.y + uy * offset,
    });
    const components = sashes.map((sash, index) => ({
      ...opening,
      ...(arrangement === "stacked"
        ? {
            z0: opening.z0 + (sashes.length - 1 - index) * sashHeight,
            h: sashHeight,
            z1: opening.z0 + (sashes.length - index) * sashHeight,
            w: opening.w,
          }
        : {
            ...atOffset(index * sashWidth),
            w: sashWidth,
            h: opening.h,
            z1: opening.z1,
          }),
      kind: "glass",
      sashType: sash,
      type: "window",
      direction:
        sash === "sliding"
          ? arrangement === "stacked"
            ? sashes.length === 1
              ? (direction ?? "up")
              : sashes.slice(0, index).includes("fixed")
                ? "up"
                : sashes.slice(index + 1).includes("fixed")
                  ? "down"
                  : index < sashes.length / 2
                    ? "down"
                    : "up"
            : sashes.length === 1
              ? (direction ?? "right")
              : index < sashes.length / 2
                ? "left"
                : "right"
          : undefined,
    }));

    if (framing.sill > 0) {
      components.push({
        ...opening,
        ...atOffset(-framing.casing),
        w: opening.w + 2 * framing.casing,
        z0: opening.z0 - framing.sill,
        z1: opening.z0,
        h: framing.sill,
        kind: "sill",
        projection: framing.sillProjection,
        type: "window",
      });
    }
    if (framing.casing > 0) {
      components.push(
        {
          ...opening,
          ...atOffset(-framing.casing),
          w: framing.casing,
          z0: opening.z0,
          h: opening.h + framing.casing,
          z1: opening.z1 + framing.casing,
          kind: "casing",
          type: "window",
        },
        {
          ...opening,
          ...atOffset(opening.w),
          w: framing.casing,
          z0: opening.z0,
          h: opening.h + framing.casing,
          z1: opening.z1 + framing.casing,
          kind: "casing",
          type: "window",
        },
        {
          ...opening,
          ...atOffset(-framing.casing),
          w: opening.w + 2 * framing.casing,
          z0: opening.z1,
          h: framing.casing,
          z1: opening.z1 + framing.casing,
          kind: "casing",
          type: "window",
        },
      );
    }
    return components;
  },

  normalizeOpening(plan, opening) {
    if (opening.bayRoomId)
      return FloorPlanBayWindow.normalizeOpening(plan, opening);
    const reference = FloorPlanCoordinates.internalWall(
      String(opening.wall ?? opening.from ?? ""),
    );
    const match = reference
      .trim()
      .match(
        /^(.+)\.(front|left|right|rear|bay-left|bay-front|bay-right|bay-rear)$/,
      );
    if (!match)
      throw new Error(`Invalid opening wall reference: ${opening.from}`);

    const [, roomId, wall] = match;
    const type = String(opening.type ?? "opening").trim();
    const authoredZ0 = opening.z0;
    const authoredDz = opening.dz;
    const selectedWindowModel =
      type === "window"
        ? FloorPlanOpeningDefinitions.localModel(
            plan.currentConfig,
            "window",
            opening.model,
          ) ??
          window.FloorPlanWindowLibrary?.[
            opening.model ?? plan.currentConfig?.config?.windows?.model
          ] ??
          {}
        : {};
    opening = FloorPlanOpeningDefinitions.withLocalModel(plan, opening);
    if (!wall.startsWith("bay-")) {
      FloorPlanOpeningDefinitions.positionField(
        opening,
        ["front", "rear"].includes(wall) ? "xc" : "yc",
      );
    }
    const room = plan.rooms.get(roomId);
    if (room?.type === "bay-window" && wall.startsWith("bay-")) {
      return FloorPlanBayWindow.normalizeOpening(plan, {
        ...opening,
        bayRoomId: roomId,
        baySide: wall,
      });
    }
    if (!room) {
      const config = plan.currentConfig ?? {};
      const roofs = [
        ...(config.roofs ?? []),
        ...(config.floors ?? []).flatMap((floor) => floor.roofs ?? []),
      ];
      const roof = roofs.find((candidate) => candidate.id === roomId);
      const surfaceError =
        roof && FloorPlanValidation.roofOpeningSurfaceError(roof, wall);
      if (surfaceError) throw new Error(surfaceError);
      throw new Error(`Unknown opening room reference: ${roomId}`);
    }
    const inferredTarget =
      type === "door" && opening.to === undefined
        ? this.inferDoorTarget(plan, roomId, wall, opening)
        : null;
    const targetReference =
      String(opening.to ?? inferredTarget ?? "exterior").trim() || "exterior";
    let target = targetReference;
    let targetPart = null;
    if (target !== "exterior" && !plan.rooms?.has(target)) {
      const match = targetReference.match(/^([\w-]+)\.([\w-]+)$/);
      const owner = match && plan.rooms?.get(match[1]);
      if (!owner) throw new Error(`Unknown opening target: ${targetReference}`);
      targetPart = owner.partReferences?.get(match[2]);
      if (!targetPart)
        throw new Error(`Unknown opening target part: ${targetReference}`);
      target = match[1];
    }

    const verticalDefaults = FloorPlanOpeningDefinitions.verticalDefaults(plan);
    const defaults = Object.fromEntries(
      Object.entries(verticalDefaults).map(([key, definition]) => [
        key,
        definition.w,
      ]),
    );
    if (!(type in defaults))
      throw new Error(`Unsupported opening type: ${type}`);

    if (
      type === "door" &&
      opening.transom !== undefined &&
      typeof opening.transom !== "boolean"
    ) {
      throw new Error("transom deve ser true ou false");
    }
    const horizontal = wall === "front" || wall === "rear";
    const wallStart = horizontal ? room.x0() : room.y0();
    const wallLength = horizontal ? room.w() : room.l();
    let sharedIntervals = [];
    let targetRoom = null;
    const sourceWall = plan.wallSegment(room, wall);
    const segment = (geometry, side) => {
      const x0 =
        typeof geometry.x0 === "function"
          ? geometry.x0()
          : (geometry.x0 ?? geometry.x);
      const y0 =
        typeof geometry.y0 === "function"
          ? geometry.y0()
          : (geometry.y0 ?? geometry.y);
      const x1 =
        typeof geometry.x1 === "function"
          ? geometry.x1()
          : (geometry.x1 ?? x0 + geometry.w);
      const y1 =
        typeof geometry.y1 === "function"
          ? geometry.y1()
          : (geometry.y1 ?? y0 + geometry.l);
      const horizontalSide = side === "front" || side === "rear";
      return {
        coordinate: horizontalSide
          ? side === "front"
            ? y0
            : y1
          : side === "left"
            ? x0
            : x1,
        start: horizontalSide ? x0 : y0,
        end: horizontalSide ? x1 : y1,
        x0,
        x1,
        y0,
        y1,
      };
    };
    const oppositeWall = {
      front: "rear",
      right: "left",
      rear: "front",
      left: "right",
    }[wall];
    if (target !== "exterior") {
      targetRoom = targetPart ?? plan.rooms.get(target);
      const targetParts = targetPart
        ? [targetPart]
        : (targetRoom.normalizedParts ?? [targetRoom]);
      sharedIntervals = targetParts
        .flatMap((part) => {
          const targetWall = segment(part, oppositeWall);
          if (Math.abs(sourceWall.coordinate - targetWall.coordinate) >= 1e-9)
            return [];
          const start = Math.max(sourceWall.start, targetWall.start);
          const end = Math.min(sourceWall.end, targetWall.end);
          return end > start ? [[start, end]] : [];
        })
        .sort((a, b) => a[0] - b[0])
        .reduce((merged, [start, end]) => {
          const previous = merged.at(-1);
          if (previous && start <= previous[1] + 1e-9)
            previous[1] = Math.max(previous[1], end);
          else merged.push([start, end]);
          return merged;
        }, []);
    }

    const sharedLength = sharedIntervals.length
      ? Math.max(...sharedIntervals.map(([start, end]) => end - start))
      : wallLength;
    const configDefaults =
      type === "window"
        ? FloorPlanOpeningDefinitions.windowDefaults(plan, opening)
        : {};
    const sashes =
      type === "window"
        ? FloorPlanOpeningDefinitions.windowSashes(configDefaults.sashes)
        : null;
    const arrangement = configDefaults.arrangement ?? "side-by-side";
    const width = Number(
      opening.w !== undefined || opening.length !== undefined
        ? plan.resolve(opening.w ?? opening.length)
        : Math.min(
            plan.resolve(configDefaults.w ?? defaults[type]),
            sharedLength,
          ),
    );
    if (!(width > 0))
      throw new Error("Opening width must be greater than zero");
    if (width > wallLength)
      throw new Error(`Opening is wider than wall ${opening.from}`);
    if (width > sharedLength)
      throw new Error(
        `Opening is wider than the shared wall segment ${opening.from}`,
      );

    const relativePosition = FloorPlanOpeningDefinitions.wallOffset(
      plan, opening, horizontal, wallStart, width,
    );
    const hasPosition = relativePosition !== undefined;
    const position = hasPosition
      ? relativePosition
      : sharedIntervals.length
        ? (() => {
            const [start, end] =
              sharedIntervals.find(([a, b]) => b - a >= width - 1e-9) ??
              sharedIntervals[0];
            return start - wallStart + (end - start - width) / 2;
          })()
        : (wallLength - width) / 2;
    if (!(position >= 0) || position + width > wallLength) {
      throw new Error(`Opening position is outside wall ${opening.from}`);
    }

    if (target !== "exterior") {
      const openingStart = wallStart + position;
      const openingEnd = openingStart + width;
      if (sharedIntervals.length) {
        if (
          !sharedIntervals.some(
            ([start, end]) =>
              openingStart >= start - 1e-9 && openingEnd <= end + 1e-9,
          )
        ) {
          throw new Error(`Room ${target} is not connected to ${opening.from}`);
        }
      } else {
        const epsilon = 1e-9;
        const targetParts = targetPart
          ? [targetPart]
          : (targetRoom.normalizedParts ?? [targetRoom]);
        const targetContainsOpening = targetParts.some((part) => {
          const { x0, x1, y0, y1 } = segment(part, oppositeWall);
          return horizontal
            ? sourceWall.coordinate >= y0 - epsilon &&
                sourceWall.coordinate <= y1 + epsilon &&
                openingStart >= x0 - epsilon &&
                openingEnd <= x1 + epsilon
            : sourceWall.coordinate >= x0 - epsilon &&
                sourceWall.coordinate <= x1 + epsilon &&
                openingStart >= y0 - epsilon &&
                openingEnd <= y1 + epsilon;
        });
        if (!targetContainsOpening) {
          throw new Error(
            `Room ${target} is not connected to or containing the opening from ${opening.from}`,
          );
        }
      }
    }

    // IDs describe the physical Cartesian offset, independent of the model frame.
    const authoredPosition =
      horizontal && plan.model?.coordinateFrame === "legacy"
        ? wallLength - width - position
        : position;
    const shift = hasPosition ? Math.round(authoredPosition * 100 + 1e-9) : 0;
    const id = opening.id || `${roomId}-${target}-${shift}`;
    const openingDefaults = verticalDefaults[type] || {};
    const floorZ0 = Number(plan.currentFloorHeight) || 0;
    const z0 =
      authoredDz !== undefined
        ? floorZ0 + plan.resolve(authoredDz)
        : authoredZ0 === undefined
          ? floorZ0 +
            plan.resolve(
              (type === "window"
                ? selectedWindowModel.z0 ??
                  selectedWindowModel.dz ??
                  configDefaults.z0 ??
                  configDefaults.dz
                : undefined) ??
                openingDefaults.z0 ??
                0,
            )
          : plan.resolve(authoredZ0);
    const height = plan.resolve(
      opening.h ??
        (type === "window" ? configDefaults.h : undefined) ??
        openingDefaults.h ??
        2.1,
    );
    if (![z0, height].every(Number.isFinite) || height <= 0) {
      throw new Error(
        "Opening z0 must be finite and h must be greater than zero",
      );
    }
    const normalized = {
      ...opening,
      ...(type === "door"
        ? FloorPlanOpeningDefinitions.doorAppearance({ ...opening, wall })
        : {}),
      ...(type === "window"
        ? FloorPlanOpeningDefinitions.windowAppearance({
            ...configDefaults,
            ...opening,
            sashes,
            arrangement,
          })
        : {}),
      id,
      from: reference,
      to: target,
      ...(targetPart ? { targetPart: targetReference } : {}),
      type,
      position,
      w: width,
      roomId,
      wall,
      wallLength,
      x: horizontal
        ? wallStart + position
        : wall === "left"
          ? room.x0()
          : room.x1(),
      y: horizontal
        ? wall === "front"
          ? room.y0()
          : room.y1()
        : wallStart + position,
      horizontal,
      z0,
      z1: z0 + height,
      h: height,
    };
    const wallObject = FloorPlanWalls.resolveRoomSide(
      plan,
      roomId,
      wall,
      normalized,
    );
    normalized.wallId = wallObject.id;
    normalized.wallSegment = wallObject.pathSegment ?? null;
    const openingGeometry = {
      x: normalized.x,
      y: normalized.y,
      z0: normalized.z0,
      z1: normalized.z1,
      w: normalized.w,
      h: normalized.h,
      wall: normalized.wall,
      wallId: normalized.wallId,
      horizontal: normalized.horizontal,
      roomId: normalized.roomId,
    };
    normalized.void = { ...openingGeometry };
    normalized.element =
      type === "opening"
        ? null
        : {
            ...openingGeometry,
            type,
          };
    if (type === "door") {
      const frame = 0.04;
      const along = horizontal ? "x" : "y";
      normalized.void = {
        ...openingGeometry,
        [along]: normalized[along] - frame,
        w: width + 2 * frame,
        h: height + frame,
        z1: normalized.z1 + frame,
      };
      normalized.components =
        FloorPlanOpeningDefinitions.doorComponents(normalized);
    }
    if (type === "window" && sashes) {
      const framing = FloorPlanOpeningDefinitions.windowAppearance({
        ...configDefaults,
        ...opening,
        sashes,
      }).framing;
      normalized.components = this.windowComponents(normalized, {
        sashes,
        arrangement,
        framing,
        direction: configDefaults.direction,
      });
      normalized.sashes = sashes;
      normalized.arrangement = arrangement;
    }
    FloorPlanGeometryBox.attach(normalized, {
      label: normalized.id,
    });
    return (
      window.FloorPlanParser?.copyLocation(opening, normalized) ?? normalized
    );
  },

  inferDoorTarget(plan, roomId, wall, opening) {
    const source = plan.rooms.get(roomId);
    const floor = plan.roomFloorConfigs?.get(roomId);
    if (!source || !floor) return null;
    const oppositeWall = {
      front: "rear",
      right: "left",
      rear: "front",
      left: "right",
    }[wall];
    const horizontal = wall === "front" || wall === "rear";
    const sourceSegment = plan.wallSegment(source, wall);
    const openingWidth = Number(
      opening.w ?? opening.length ??
        FloorPlanOpeningDefinitions.verticalDefaults(plan).door.w,
    );
    if (!(openingWidth > 0)) return null;
    let position;
    try {
      position = FloorPlanOpeningDefinitions.wallOffset(
        plan, opening, horizontal, sourceSegment.start, openingWidth,
      ) ?? (sourceSegment.end - sourceSegment.start - openingWidth) / 2;
    } catch {
      return null;
    }
    if (
      !Number.isFinite(position) ||
      position < 0 ||
      position + openingWidth > sourceSegment.end - sourceSegment.start
    )
      return null;
    const openingStart = sourceSegment.start + position;
    const openingEnd = openingStart + openingWidth;
    const epsilon = 1e-9;
    const candidates = [];
    for (const [candidateId, definition] of plan.roomDefinitions ?? []) {
      if (candidateId === roomId || plan.roomFloorConfigs?.get(candidateId) !== floor)
        continue;
      if (definition.type === "outdoor") continue;
      const candidate = plan.rooms.get(candidateId);
      if (!candidate) continue;
      const targetSegment = plan.wallSegment(candidate, oppositeWall);
      if (
        Math.abs(sourceSegment.coordinate - targetSegment.coordinate) > epsilon ||
        openingStart < targetSegment.start - epsilon ||
        openingEnd > targetSegment.end + epsilon
      )
        continue;
      candidates.push(candidateId);
    }
    return candidates.length === 1 ? candidates[0] : null;
  },

  wallSegment(plan, room, wall) {
    // Keep this helper compatible with older callers that passed only
    // (room, wall) while the public facade now passes (plan, room, wall).
    if (wall === undefined && typeof room === "string") {
      wall = room;
      room = plan;
      plan = null;
    }
    const geometry =
      typeof room.x0 === "function" &&
      typeof room.x1 === "function" &&
      typeof room.y0 === "function" &&
      typeof room.y1 === "function"
        ? room
        : typeof plan?.normalizeGeometry === "function"
          ? plan.normalizeGeometry(room)
          : room;
    const x0 = typeof geometry.x0 === "function" ? geometry.x0() : geometry.x;
    const x1 =
      typeof geometry.x1 === "function"
        ? geometry.x1()
        : geometry.x + geometry.w;
    const y0 = typeof geometry.y0 === "function" ? geometry.y0() : geometry.y;
    const y1 =
      typeof geometry.y1 === "function"
        ? geometry.y1()
        : geometry.y + geometry.l;
    const horizontal = wall === "front" || wall === "rear";
    return {
      coordinate: horizontal
        ? wall === "front"
          ? y0
          : y1
        : wall === "left"
          ? x0
          : x1,
      start: horizontal ? x0 : y0,
      end: horizontal ? x1 : y1,
    };
  },
};

window.FloorPlanOpeningGeometry = FloorPlanOpeningGeometry;
