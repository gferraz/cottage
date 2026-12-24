const FloorPlanOpenings = {
  types: FloorPlanOpeningDefinitions.types,

  // Normalized coordinates keep facade symbols independent of scale and orientation.
  windowLines(opening) {
    const {
      windowType,
      glazing: { columns, rows },
    } = FloorPlanOpeningDefinitions.windowAppearance(opening);
    const lines = [];
    for (let i = 1; i < columns; i += 1)
      lines.push({ points: [i / columns, 0, i / columns, 1], kind: "grid" });
    for (let i = 1; i < rows; i += 1)
      lines.push({ points: [0, i / rows, 1, i / rows], kind: "grid" });
    const symbol = (points) => lines.push({ points, kind: "opening" });
    if (windowType === "casement") {
      symbol([0.1, 0.1, 0.9, 0.5]);
      symbol([0.9, 0.5, 0.1, 0.9]);
    }
    if (windowType === "awning") {
      symbol([0.1, 0.1, 0.5, 0.9]);
      symbol([0.5, 0.9, 0.9, 0.1]);
    }
    if (windowType === "tilt") {
      symbol([0.1, 0.9, 0.5, 0.1]);
      symbol([0.5, 0.1, 0.9, 0.9]);
    }
    if (windowType === "sliding") {
      const direction =
        FloorPlanOpeningDefinitions.windowAppearance(opening).direction;
      if (direction === "up") {
        symbol([0.5, 0.85, 0.5, 0.15]);
        symbol([0.4, 0.3, 0.5, 0.15]);
        symbol([0.6, 0.3, 0.5, 0.15]);
      } else if (direction === "left") {
        symbol([0.85, 0.5, 0.15, 0.5]);
        symbol([0.3, 0.4, 0.15, 0.5]);
        symbol([0.3, 0.6, 0.15, 0.5]);
      } else {
        symbol([0.15, 0.5, 0.85, 0.5]);
        symbol([0.7, 0.4, 0.85, 0.5]);
        symbol([0.7, 0.6, 0.85, 0.5]);
      }
    }
    return lines;
  },

  transomForDoor(plan, door) {
    if (door.type !== "door" || door.transom !== true) return null;
    // Derive from the resolved door so defaults, expressions and shared walls
    // place both parts at exactly the same position.
    const definition = {
      id: `${door.id}-transom`,
      type: "window",
      from: door.from,
      to: door.to,
      position: door.position,
      w: door.w,
      h: door.w / 2,
      z0: door.void.z1,
      windowType: "fixed",
      glazing: { columns: 2, rows: 1 },
      framing: { frame: 0.04, color: "#78604b" },
    };
    const window = plan.normalizeOpening(definition);
    window.parentDoorId = door.id;
    // The door header is also the bottom rail of the transom.
    const frame = 0.04;
    const along = window.horizontal ? "x" : "y";
    window.void = {
      ...window.void,
      [along]: window[along] - frame,
      w: window.w + 2 * frame,
      h: window.h + frame,
      z1: window.z1 + frame,
    };
    window.components = FloorPlanOpeningDefinitions.doorComponents(window).map(
      (component) => ({
        ...component,
        kind: component.kind === "sash" ? "glass" : "frame",
      }),
    );
    const glass = window.components.pop();
    const mullion = window.framing.mullion;
    const paneWidth = (window.w - mullion) / 2;
    window.components.push(
      { ...glass, w: paneWidth },
      {
        ...glass,
        [along]: glass[along] + paneWidth,
        w: mullion,
        kind: "frame",
      },
      { ...glass, [along]: glass[along] + paneWidth + mullion, w: paneWidth },
    );
    return window;
  },

  doorHandle(door) {
    const horizontal = door.horizontal ?? ["front", "rear"].includes(door.wall);
    const end = door.hinge === "end";
    const inset = Math.min(0.08, door.w / 4);
    const length = Math.min(0.1, door.w / 3);
    const start =
      (horizontal ? door.x : door.y) + (end ? inset : door.w - inset);
    return {
      start,
      end: start + (end ? length : -length),
      z: door.z0 + Math.min(1.05, door.h / 2),
    };
  },

  doorSymbol(opening) {
    const { hinge, opens, angle } =
      FloorPlanOpeningDefinitions.doorAppearance(opening);
    const horizontal = ["front", "rear"].includes(opening.wall);
    const width = opening.w;
    const end = hinge === "end";
    const pivot = end ? width : 0;
    const along = end ? -1 : 1;
    const inward = ["front", "left"].includes(opening.wall) ? 1 : -1;
    const across = inward * (opens === "inside" ? 1 : -1);
    const radians = (angle * Math.PI) / 180;
    const point = (a, b) => (horizontal ? [a, b] : [b, a]);
    const origin = point(pivot, 0);
    const start = point(pivot + along * width, 0);
    const finish = point(
      pivot + along * width * Math.cos(radians),
      across * width * Math.sin(radians),
    );
    const sweep = (horizontal ? along * across : -along * across) > 0 ? 1 : 0;
    return { origin, start, finish, sweep };
  },

  collections: { openings: "opening", doors: "door", windows: "window" },

  errorForDisplay(error) {
    if (
      !["door", "window", "opening"].includes(error.category ?? "opening") ||
      !error.opening
    )
      return error;
    const side = (value) => FloorPlanCoordinates.publicWall(value);
    const opening = { ...error.opening };
    for (const key of ["from", "wall"])
      if (key in opening) opening[key] = side(opening[key]);
    const reference = error.opening.from;
    const message =
      typeof reference === "string" && side(reference) !== reference
        ? error.message.split(reference).join(side(reference))
        : error.message;
    return { ...error, opening, message };
  },

  visit(owner, callback) {
    for (const [key, category] of Object.entries(this.collections)) {
      (owner?.[key] ?? []).forEach((entry, index) => {
        const type = key === "openings" ? (entry.type ?? category) : category;
        callback(entry, type, key, index);
      });
    }
  },

  collect(owner, { roomId } = {}) {
    const entries = [];
    this.visit(owner, (entry, type, key) => {
      const from = FloorPlanCoordinates.internalWall(
        String(entry.wall ?? entry.from ?? "").trim(),
      );
      const localSide = from;
      const relative =
        roomId &&
        /^(front|right|rear|left|bay-front|bay-right|bay-rear|bay-left)$/.test(
          localSide,
        );
      const result = {
        ...entry,
        ...(key === "windows" && entry.type !== undefined
          ? { windowType: entry.type }
          : {}),
        type,
        from: relative ? `${roomId}.${localSide}` : from,
        ...(entry.wall !== undefined
          ? { wall: relative ? `${roomId}.${localSide}` : from }
          : {}),
        ...(roomId ? { roomId } : {}),
      };
      entries.push(
        window.FloorPlanParser?.copyLocation(entry, result) ?? result,
      );
    });
    return entries;
  },

  slabDefinitions(floor) {
    if (floor.slab === false) return [];
    if (floor.slab !== undefined) {
      if (
        !floor.slab ||
        typeof floor.slab !== "object" ||
        Array.isArray(floor.slab)
      ) {
        throw new Error("slab precisa ser um objeto ou false.");
      }
      return [floor.slab];
    }
    return floor.slabs;
  },

  verticalFootprint({ from: _sourceFloor, to: _targetFloor, ...footprint }) {
    // The floor IDs select the cut and its projection.
    return footprint;
  },

  verticalForFloor(plan, floor) {
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig];
    const lower = floors
      .filter(
        (candidate) =>
          candidate && Number(candidate.z0 ?? 0) < Number(floor.z0 ?? 0),
      )
      .sort((a, b) => Number(b.z0 ?? 0) - Number(a.z0 ?? 0))[0];
    const expand = (opening) => {
      if (
        opening.parts !== undefined &&
        (!Array.isArray(opening.parts) || !opening.parts.length)
      ) {
        throw new Error("A abertura precisa de ao menos uma parte em parts.");
      }
      if (opening.parts === undefined) return [opening];
      return opening.parts.map((part, index) => ({
        ...opening,
        ...part,
        parts: undefined,
        id: opening.parts
          ? `${opening.id ?? "slab-opening"}-${index + 1}`
          : opening.id,
      }));
    };
    return [
      ...this.collect(floor)
        .filter((opening) =>
          plan.isVerticalOpening
            ? plan.isVerticalOpening(opening)
            : this.isVerticalOpening(plan, opening),
        )
        .flatMap(expand),
      ...(this.slabDefinitions(floor) ?? []).flatMap((slab, slabIndex) =>
        (slab.openings ?? []).flatMap((opening, index) =>
          expand({
            ...opening,
            id: opening.id ?? `slab-${slabIndex}-opening-${index}`,
            type: "opening",
            from: floor.id,
            to: lower?.id ?? floor.id,
            slabOpening: true,
            slabIndex,
          }),
        ),
      ),
    ];
  },

  forFloor(plan, floor) {
    return [
      ...this.collect(floor).filter(
        (opening) => !this.isVerticalOpening(plan, opening),
      ),
      ...this.verticalForFloor(plan, floor),
      ...this.roomOpenings(plan, floor),
    ];
  },

  rendered(plan, { type, floor, active = false } = {}) {
    const openings =
      !active && plan.allOpenings?.length
        ? plan.allOpenings
        : (plan.openings ?? []);
    const windows =
      !active && plan.allWindows?.length
        ? plan.allWindows
        : (plan.windows ?? []);
    return [...openings, ...windows].filter(
      (entry) =>
        (!type || entry.type === type) &&
        (!floor || entry.floorId === floor.id),
    );
  },

  roomOpenings(plan, floorConfig) {
    return (floorConfig.rooms ?? []).flatMap((room) =>
      window.FloorPlanBayWindow?.isBay(room)
        ? FloorPlanBayWindow.openings(plan, room)
        : this.collect(room, { roomId: room.id }),
    );
  },

  isVerticalOpening(plan, opening) {
    if (opening?.slabOpening) return true;
    if (opening?.type && opening.type !== "opening") return false;
    const floors = plan.currentConfig?.floors ?? [];
    const from = String(opening?.from ?? "").trim();
    const to = String(opening?.to ?? "").trim();
    return (
      (Array.isArray(opening?.parts) ||
        Array.isArray(opening?.size) ||
        opening?.rectangle !== undefined ||
        opening?.inset !== undefined ||
        opening?.outset !== undefined) &&
      floors.some((floor) => floor.id === from) &&
      floors.some((floor) => floor.id === to)
    );
  },

  normalizeOpening(plan, opening) {
    return FloorPlanOpeningGeometry.normalizeOpening(plan, opening);
  },

  wallSegment(plan, room, wall) {
    return FloorPlanOpeningGeometry.wallSegment(plan, room, wall);
  },
};

window.FloorPlanOpenings = FloorPlanOpenings;
