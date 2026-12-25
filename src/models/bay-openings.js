class FloorPlanBayWindowOpeningError extends Error {}

const FloorPlanBayOpenings = {
  openings(_plan, room) {
    const defaults = ["bay-left", "bay-front", "bay-right"].map((side) => ({
      id: `${room.id}-window-${side.replace(/^bay-/, "")}`,
      from: side,
    }));
    const supplied = room.windows ?? [];
    if (!Array.isArray(supplied))
      throw new Error("windows precisa ser uma lista.");
    const faceName = (value) => this.faceName(value);
    for (const opening of supplied) {
      if (
        !defaults.some((entry) => entry.id === opening.id) &&
        !defaults.some(
          (entry) => faceName(opening.wall ?? opening.from) === entry.from,
        )
      ) {
        throw new Error(
          `Face inválida para janela de bay-window: ${opening.wall ?? opening.from}. Use bay-left, bay-front ou bay-right.`,
        );
      }
    }
    const windows = defaults.map((entry) => {
      const override = supplied.find(
        (window) =>
          faceName(window.wall ?? window.from) === entry.from ||
          window.id === entry.id,
      );
      return { ...entry, ...override, bayRoomId: room.id, baySide: entry.from };
    });
    const extra = supplied.filter(
      (window) =>
        !defaults.some(
          (entry) =>
            faceName(window.wall ?? window.from) === entry.from ||
            window.id === entry.id,
        ),
    );
    return [
      ...FloorPlanOpenings.collect(
        { windows: [...windows, ...extra] },
        { roomId: room.id },
      ),
      {
        id: `${room.id}-opening-rear`,
        type: "opening",
        from: `${room.id}.bay-rear`,
        bayRoomId: room.id,
        baySide: "bay-rear",
      },
      ...FloorPlanOpenings.collect(
        { doors: room.doors, openings: room.openings },
        { roomId: room.id },
      ),
    ];
  },

  windowVertical(plan, geometry, opening) {
    opening = FloorPlanOpeningDefinitions.withLocalModel(plan, opening);
    const defaults = FloorPlanOpeningDefinitions.windowDefaults(plan, opening);
    const z0 =
      (opening.dz ?? defaults.dz) !== undefined
        ? geometry.z0 + plan.resolve(opening.dz ?? defaults.dz)
        : opening.z0 !== undefined
          ? plan.resolve(opening.z0)
          : geometry.z0 + plan.resolve(defaults.z0 ?? 0.9);
    const h = plan.resolve(opening.h ?? defaults.h ?? 1.2);
    if (![z0, h].every(Number.isFinite) || h <= 0 || z0 < geometry.z0) {
      throw new FloorPlanBayWindowOpeningError(
        `Abertura ${opening.id}: altura e peitoril inválidos para o bay window.`,
      );
    }
    return { z0, h, z1: z0 + h };
  },

  windowTopElevations(plan, room) {
    const values = [];
    const errors = [];
    let geometry;
    let openings;
    try {
      geometry = plan.getRoomGeometry(room.id).normalizedParts[0];
      openings = this.openings(plan, room).filter(
        (opening) => opening.type === "window" && opening.baySide,
      );
    } catch (error) {
      return { values, errors: [{ opening: room, message: error.message }] };
    }
    for (const opening of openings) {
      try {
        values.push(this.windowVertical(plan, geometry, opening).z1);
      } catch (error) {
        errors.push({ opening, message: error.message });
      }
    }
    return { values, errors };
  },

  normalizeOpening(plan, opening) {
    opening = FloorPlanOpeningDefinitions.withLocalModel(plan, opening);
    const roomId = opening.bayRoomId;
    const room = plan.getRoomGeometry(roomId);
    const geometry = room.normalizedParts[0];
    FloorPlanOpeningDefinitions.positionField(opening);
    const baySide = this.faceName(opening.baySide);
    const face = this.faces(geometry).find((face) => face.side === baySide);
    const floor = plan.roomFloorConfigs.get(roomId);
    const height = geometry.h > 0 ? geometry.h : Number(floor.h);
    const rear = face.side === "bay-rear";
    const defaults = FloorPlanOpeningDefinitions.windowDefaults(plan, opening);
    const margin = rear ? 0 : Math.min(0.12, face.length / 5);
    const w = rear
      ? face.length
      : plan.resolve(opening.w ?? defaults.w ?? face.length - 2 * margin);
    const position = rear
      ? 0
      : plan.resolve(opening.offset ?? opening.dx ?? (face.length - w) / 2);
    const vertical = rear ? null : this.windowVertical(plan, geometry, opening);
    const z0 = rear ? geometry.z0 : vertical.z0;
    const bayRoom = plan.roomDefinitions.get(roomId);
    const roofDefinitions = rear ? this.roofsForRoom(plan, bayRoom) : [];
    const roofHeights = roofDefinitions.map(
      (roofDefinition) => this.roofGeometry(plan, roofDefinition).z0,
    );
    const lowestRoofZ0 = roofHeights.length ? Math.min(...roofHeights) : null;
    // A rectangular connecting opening must fit below the lowest roof edge.
    const h = rear
      ? Math.min(
          height,
          lowestRoofZ0 === null ? height : lowestRoofZ0 - geometry.z0,
        )
      : vertical.h;
    if (
      ![w, position, z0, h].every(Number.isFinite) ||
      w <= 0 ||
      position < 0 ||
      position + w > face.length + 1e-8 ||
      h <= 0 ||
      z0 < geometry.z0 ||
      z0 + h > geometry.z0 + height + 1e-8
    ) {
      throw new Error(
        `Abertura ${opening.id}: dimensões fora da face do bay window.`,
      );
    }
    const ux = (face.to[0] - face.from[0]) / face.length,
      uy = (face.to[1] - face.from[1]) / face.length;
    const x = face.from[0] + position * ux,
      y = face.from[1] + position * uy;
    const wall = face.diagonal
      ? face.side
      : face.horizontal
        ? Math.abs(y - geometry.y) < 1e-8
          ? "front"
          : "rear"
        : Math.abs(x - geometry.x) < 1e-8
          ? "left"
          : "right";
    const feature = {
      ...opening,
      ...(rear ? {} : FloorPlanOpeningDefinitions.windowAppearance(defaults)),
      roomId,
      from: `${roomId}.${face.side}`,
      to: "exterior",
      type: rear ? "opening" : "window",
      wall,
      wallId: `${roomId}-${face.side.replace(/^bay-/, "")}`,
      wallLength: face.length,
      position,
      x,
      y,
      w,
      z0,
      z1: z0 + h,
      h,
      horizontal: face.horizontal,
      ...(face.diagonal ? { diagonal: true, ux, uy } : {}),
    };
    if (rear) {
      const adjacent = [...plan.roomDefinitions.keys()].find((id) => {
        if (
          id === roomId ||
          plan.roomFloorConfigs.get(id) !== floor ||
          plan.invalidRoomIds.has(id)
        )
          return false;
        const other = plan.getRoomGeometry(id);
        return face.horizontal
          ? (Math.abs(y - other.y0()) < 1e-8 ||
              Math.abs(y - other.y1()) < 1e-8) &&
              x >= other.x0() - 1e-8 &&
              x + w <= other.x1() + 1e-8
          : (Math.abs(x - other.x0()) < 1e-8 ||
              Math.abs(x - other.x1()) < 1e-8) &&
              y >= other.y0() - 1e-8 &&
              y + w <= other.y1() + 1e-8;
      });
      if (adjacent) feature.to = adjacent;
    }
    feature.void = { ...feature };
    feature.element = rear ? null : { ...feature };
    if (!rear) {
      const appearance = FloorPlanOpeningDefinitions.windowAppearance(defaults);
      feature.sashes = FloorPlanOpeningDefinitions.windowSashes(
        defaults.sashes,
      );
      feature.arrangement = appearance.arrangement;
      feature.components = FloorPlanOpeningGeometry.windowComponents(feature, {
        sashes: feature.sashes,
        arrangement: feature.arrangement,
        framing: appearance.framing,
        direction: appearance.direction,
      });
    }
    return FloorPlanGeometryBox.attach(feature, { label: feature.id });
  },
};

window.FloorPlanBayOpenings = FloorPlanBayOpenings;
