const FloorPlanOpenings = {
  types: { fixed: "Fixa", casement: "De abrir", sliding: "De correr", awning: "Maxim-ar", tilt: "Basculante" },

  windowAppearance(opening) {
    const type = opening.windowType ?? opening.type ?? "fixed";
    if (!Object.hasOwn(this.types, type)) throw new Error(`Tipo de abertura de janela inválido: ${type}`);
    const direction = opening.direction ?? "right";
    if (!Object.hasOwn({ left: true, right: true, up: true }, direction)) {
      throw new Error(`Direção de janela deslizante inválida: ${direction}`);
    }
    const framing = opening.framing ?? {};
    if (!framing || typeof framing !== "object" || Array.isArray(framing)) throw new Error("framing precisa ser um objeto");
    const frameWidth = framing.frame ?? 0.04;
    const mullionWidth = framing.mullion ?? frameWidth * 0.6;
    if (![frameWidth, mullionWidth].every(value => Number.isFinite(value) && value >= 0 && value <= 0.2)) throw new Error("A largura da moldura e dos montantes deve estar entre 0 e 0,2 m");
    const frameColor = framing.color ?? "#454545";
    if (typeof frameColor !== "string" || !frameColor.trim()) throw new Error("A cor da moldura precisa ser um texto válido");
    const glazing = opening.glazing ?? { columns: 4, rows: 4 };
    if (!glazing || typeof glazing !== "object" || Array.isArray(glazing)) throw new Error("A grade de vidros precisa de columns e rows");
    const columns = glazing.columns ?? 1;
    const rows = glazing.rows ?? 1;
    if (![columns, rows].every(value => Number.isInteger(value) && value >= 1 && value <= 32)) {
      throw new Error("A grade de vidros precisa de 1 a 32 colunas e linhas");
    }
    return { windowType: type, direction, glazing: { columns, rows }, framing: { frame: frameWidth, mullion: mullionWidth, color: frameColor } };
  },

  windowDefaults(plan, opening = {}) {
    const configDefaults = plan.currentConfig?.config?.windows ?? {};
    const modelId = opening.model ?? configDefaults.model;
    const model = modelId ? window.FloorPlanWindowLibrary?.[modelId] : {};
    if (modelId && !model) throw new Error(`Modelo de janela desconhecido: ${modelId}`);
    const openingType = opening.type === "window" ? undefined : opening.type;
    return { ...model, ...configDefaults, ...opening, type: openingType ?? configDefaults.type ?? model?.type ?? "fixed" };
  },

  // Normalized coordinates keep facade symbols independent of scale and orientation.
  windowLines(opening) {
    const { windowType, glazing: { columns, rows } } = this.windowAppearance(opening);
    const lines = [];
    for (let i = 1; i < columns; i += 1) lines.push({ points: [i / columns, 0, i / columns, 1], kind: "grid" });
    for (let i = 1; i < rows; i += 1) lines.push({ points: [0, i / rows, 1, i / rows], kind: "grid" });
    const symbol = points => lines.push({ points, kind: "opening" });
    if (windowType === "casement") { symbol([0.1, 0.1, 0.9, 0.5]); symbol([0.9, 0.5, 0.1, 0.9]); }
    if (windowType === "awning") { symbol([0.1, 0.1, 0.5, 0.9]); symbol([0.5, 0.9, 0.9, 0.1]); }
    if (windowType === "tilt") { symbol([0.1, 0.9, 0.5, 0.1]); symbol([0.5, 0.1, 0.9, 0.9]); }
    if (windowType === "sliding") {
      const direction = this.windowAppearance(opening).direction;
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

  doorAppearance(opening) {
    const hinge = opening.hinge ?? "start";
    const opens = opening.opens ?? "inside";
    const angle = opening.angle ?? 90;
    if (!["start", "end"].includes(hinge)) throw new Error("hinge deve ser start ou end");
    if (!["inside", "outside"].includes(opens)) throw new Error("opens deve ser inside ou outside");
    if (!Number.isFinite(angle) || angle <= 0 || angle > 180) throw new Error("angle deve ser maior que 0 e no máximo 180 graus");
    return { hinge, opens, angle };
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
    window.components = this.doorComponents(window).map(component => ({
      ...component, kind: component.kind === "leaf" ? "glass" : "frame",
    }));
    const glass = window.components.pop();
    const mullion = window.framing.mullion;
    const paneWidth = (window.w - mullion) / 2;
    window.components.push(
      { ...glass, w: paneWidth },
      { ...glass, [along]: glass[along] + paneWidth, w: mullion, kind: "frame" },
      { ...glass, [along]: glass[along] + paneWidth + mullion, w: paneWidth },
    );
    return window;
  },

  doorComponents(door) {
    const frame = 0.04;
    const along = door.horizontal ? "x" : "y";
    const part = (kind, offset, w, z0, h) => ({
      ...door.element, kind, [along]: door[along] + offset, w, z0, h, z1: z0 + h,
    });
    return [
      part("frame", -frame, frame, door.z0, door.h + frame),
      part("frame", door.w, frame, door.z0, door.h + frame),
      part("frame", 0, door.w, door.z1, frame),
      part("leaf", 0, door.w, door.z0, door.h),
    ];
  },

  doorHandle(door) {
    const horizontal = door.horizontal ?? ["top", "bottom"].includes(door.wall);
    const end = door.hinge === "end";
    const inset = Math.min(0.08, door.w / 4);
    const length = Math.min(0.1, door.w / 3);
    const start = (horizontal ? door.x : door.y) + (end ? inset : door.w - inset);
    return {
      start,
      end: start + (end ? length : -length),
      z: door.z0 + Math.min(1.05, door.h / 2),
    };
  },

  doorSymbol(opening) {
    const { hinge, opens, angle } = this.doorAppearance(opening);
    const horizontal = ["top", "bottom"].includes(opening.wall);
    const width = opening.w;
    const end = hinge === "end";
    const pivot = end ? width : 0;
    const along = end ? -1 : 1;
    const inward = ["top", "left"].includes(opening.wall) ? 1 : -1;
    const across = inward * (opens === "inside" ? 1 : -1);
    const radians = angle * Math.PI / 180;
    const point = (a, b) => horizontal ? [a, b] : [b, a];
    const origin = point(pivot, 0);
    const start = point(pivot + along * width, 0);
    const finish = point(pivot + along * width * Math.cos(radians), across * width * Math.sin(radians));
    const sweep = (horizontal ? along * across : -along * across) > 0 ? 1 : 0;
    return { origin, start, finish, sweep };
  },

  collections: { openings: "opening", doors: "door", windows: "window" },

  errorForDisplay(error) {
    if (!["door", "window", "opening"].includes(error.category ?? "opening") || !error.opening) return error;
    const side = value => typeof value === "string"
      ? value.replace(/(^|\.)(top|bottom)$/, (_, prefix, name) => prefix + ({ top: "front", bottom: "rear" }[name]))
      : value;
    const opening = { ...error.opening };
    for (const key of ["from", "wall"]) if (key in opening) opening[key] = side(opening[key]);
    const reference = error.opening.from;
    const message = typeof reference === "string" && side(reference) !== reference
      ? error.message.split(reference).join(side(reference)) : error.message;
    return { ...error, opening, message };
  },

  visit(owner, callback) {
    for (const [key, category] of Object.entries(this.collections)) {
      (owner?.[key] ?? []).forEach((entry, index) => {
        const type = key === "openings" ? entry.type ?? category : category;
        callback(entry, type, key, index);
      });
    }
  },

  collect(owner, { roomId } = {}) {
    const entries = [];
    this.visit(owner, (entry, type, key) => {
      const from = String(entry.wall ?? entry.from ?? "").trim().replace(/(^|\.)(front|rear)$/, (_, prefix, side) => prefix + ({ front: "top", rear: "bottom" }[side]));
      const localSide = { front: "top", rear: "bottom" }[from] ?? from;
      const relative = roomId && /^(top|right|bottom|left)$/.test(localSide);
      const result = {
        ...entry,
        ...(key === "windows" && entry.type !== undefined ? { windowType: entry.type } : {}),
        type,
        from: relative ? `${roomId}.${localSide}` : from,
        ...(roomId ? { roomId } : {}),
      };
      entries.push(window.FloorPlanParser?.copyLocation(entry, result) ?? result);
    });
    return entries;
  },

  slabDefinitions(floor) {
    if (floor.slab === false) return [];
    if (floor.slab !== undefined) {
      if (!floor.slab || typeof floor.slab !== "object" || Array.isArray(floor.slab)) {
        throw new Error("slab precisa ser um objeto ou false.");
      }
      return [floor.slab];
    }
    return floor.slabs;
  },

  verticalForFloor(plan, floor) {
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig];
    const lower = floors.filter(candidate => candidate && Number(candidate.z0 ?? 0) < Number(floor.z0 ?? 0))
      .sort((a, b) => Number(b.z0 ?? 0) - Number(a.z0 ?? 0))[0];
    const expand = (opening) => {
      if (opening.parts !== undefined && (!Array.isArray(opening.parts) || !opening.parts.length)) {
        throw new Error("A abertura precisa de ao menos uma parte em parts.");
      }
      if (opening.parts === undefined) return [opening];
      return opening.parts.map((part, index) => ({
        ...opening, ...part, parts: undefined,
        id: opening.parts ? `${opening.id ?? "slab-opening"}-${index + 1}` : opening.id,
      }));
    };
    return [
      ...this.collect(floor).filter(opening => plan.isVerticalOpening
        ? plan.isVerticalOpening(opening) : this.isVerticalOpening(plan, opening)).flatMap(expand),
      ...(this.slabDefinitions(floor) ?? []).flatMap((slab, slabIndex) => (slab.openings ?? []).flatMap((opening, index) => expand({
        ...opening, id: opening.id ?? `slab-${slabIndex}-opening-${index}`,
        type: "opening", from: floor.id, to: lower?.id ?? floor.id,
        slabOpening: true, slabIndex,
      }))),
    ];
  },

  forFloor(plan, floor) {
    return [...this.collect(floor).filter(opening => !this.isVerticalOpening(plan, opening)),
      ...this.verticalForFloor(plan, floor), ...this.roomOpenings(plan, floor)];
  },

  rendered(plan, { type, floor, active = false } = {}) {
    const openings = !active && plan.allOpenings?.length ? plan.allOpenings : plan.openings ?? [];
    const windows = !active && plan.allWindows?.length ? plan.allWindows : plan.windows ?? [];
    return [...openings, ...windows].filter((entry) =>
      (!type || entry.type === type) && (!floor || entry.floorId === floor.id));
  },

  verticalDefaults(plan) {
    const defaults = {
      door: { w: 0.8, z0: 0, h: 2.1 },
      opening: { w: 1.0, z0: 0, h: 2.1 },
      window: { w: 0.9, z0: 0.9, h: 1.5 },
      ...(plan.catalog.openings || {}),
    };
    for (const type of Object.keys(defaults)) {
      const config = plan.currentConfig?.config ?? {};
      const key = { door: "doors", window: "windows", opening: "openings" }[type];
      const windowModel = type === "window" && config.windows?.model
        ? window.FloorPlanWindowLibrary?.[config.windows.model] ?? {}
        : {};
      const configured = { ...windowModel, ...(config.openings?.[type] ?? {}), ...(config[key] ?? {}) };
      defaults[type] = { ...defaults[type] };
      for (const key of ["w", "h", "z0"]) {
        if (configured[key] !== undefined) defaults[type][key] = configured[key];
      }
    }
    return defaults;
  },

  roomOpenings(plan, floorConfig) {
    return (floorConfig.rooms ?? []).flatMap((room) => window.FloorPlanBayWindow?.isBay(room)
      ? FloorPlanBayWindow.openings(plan, room) : this.collect(room, { roomId: room.id }));
  },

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
    const transom = this.transomForDoor(plan, passage);
    if (transom) plan.windows.push(transom);
    return passage;
  },

  isVerticalOpening(plan, opening) {
    if (opening?.slabOpening) return true;
    if (opening?.type && opening.type !== "opening") return false;
    const floors = plan.currentConfig?.floors ?? [];
    const from = String(opening?.from ?? "").trim();
    const to = String(opening?.to ?? "").trim();
    return (
      (Array.isArray(opening?.parts) || Array.isArray(opening?.size) ||
        opening?.rectangle !== undefined ||
        opening?.inset !== undefined ||
        opening?.outset !== undefined) &&
      floors.some((floor) => floor.id === from) &&
      floors.some((floor) => floor.id === to)
    );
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

    const geometry = plan.normalizeGeometryAtFloor(opening, fromFloor);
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
      classes: "floor-opening vertical-opening",
      title: `Abertura vertical: ${passage.id}`,
    });
    element.dataset.from = fromId;
    element.dataset.to = toId;
    if ((floorConfig?.id ?? plan.currentFloorId) === fromId) {
      plan.root.querySelectorAll("[data-spanning-stair]").forEach((stair) => {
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

  clipProjection(plan, element, geometry, opening) {
    if (opening.slabOpening) {
      const clips = element.slabOpeningClips ??= [];
      const x = Math.max(geometry.x, opening.x), y = Math.max(geometry.y, opening.y);
      const w = Math.min(geometry.x + geometry.w, opening.x + opening.w) - x;
      const l = Math.min(geometry.y + geometry.l, opening.y + opening.l) - y;
      if (w > 0 && l > 0) clips.push({ x, y, w, l });
      if (clips.length > 1) {
        const point = (x, y) => `${100 * (x - geometry.x) / geometry.w}% ${100 * (y - geometry.y) / geometry.l}%`;
        const rectangles = FloorPlanGeometryOperations.partitionRectangles(clips);
        const origin = point(rectangles[0].x, rectangles[0].y);
        const paths = rectangles.flatMap(rectangle => {
          const { x, y, w, l } = rectangle;
          return [point(x, y), point(x + w, y), point(x + w, y + l), point(x, y + l), point(x, y), origin];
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

  renderLowerFloorProjection(plan, floors, fromFloor, fromHeight, opening) {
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
      plan.currentFloorHeight = lowerFloorHeight;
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
      }
    });
    (window.FloorPlanElements?.items(plan, lowerFloor) ?? lowerFloor.items ?? []).forEach((item) => {
      try {
        const definition = plan.resolveItemType(item);
        addProjection(definition, plan.normalizeGeometryAtFloor(definition, lowerFloor));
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
      this.verticalForFloor(plan, sourceFloor).forEach((opening) => {
        if (!plan.isVerticalOpening(opening)) return;
        const sourceFloorId = String(opening.from ?? "").trim();
        const targetFloorId = String(opening.to ?? "").trim();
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
      });
    });
  },

  addWindow(plan, window) {
    return this.addOpening(plan, this.collect({ windows: [window] })[0]);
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
    if (feature.type === "door") {
      const { origin, start, finish, sweep } = this.doorSymbol(feature);
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.classList.add("door-swing");
      svg.setAttribute("viewBox", `${-feature.w} ${-feature.w} ${3 * feature.w} ${3 * feature.w}`);
      svg.setAttribute("aria-hidden", "true");
      svg.style.width = svg.style.height = `calc(${3 * feature.w} * var(--m))`;
      svg.style.left = `calc(${(feature.horizontal ? 0 : wallThickness / 2) - feature.w} * var(--m) - 2px)`;
      svg.style.top = `calc(${(feature.horizontal ? wallThickness / 2 : 0) - feature.w} * var(--m) - 2px)`;
      const path = document.createElementNS(svg.namespaceURI, "path");
      path.setAttribute("d", `M ${origin} L ${finish} M ${start} A ${feature.w} ${feature.w} 0 0 ${sweep} ${finish}`);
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

  normalizeOpening(plan, opening) {
    if (opening.bayRoomId) return FloorPlanBayWindow.normalizeOpening(plan, opening);
    const reference = String(opening.wall ?? opening.from ?? "").replace(/(^|\.)(front|rear)$/, (_, prefix, side) => prefix + ({ front: "top", rear: "bottom" }[side]));
    const match = reference
      .trim()
      .match(/^(.+)\.(top|left|right|bottom)$/);
    if (!match)
      throw new Error(`Invalid opening wall reference: ${opening.from}`);

    const [, roomId, wall] = match;
    const room = plan.rooms.get(roomId);
    if (!room) {
      const config = plan.currentConfig ?? {};
      const roofs = [...(config.roofs ?? []), ...(config.floors ?? []).flatMap((floor) => floor.roofs ?? [])];
      const roof = roofs.find((candidate) => candidate.id === roomId);
      const surfaceError = roof && FloorPlanValidation.roofOpeningSurfaceError(roof, wall);
      if (surfaceError) throw new Error(surfaceError);
      throw new Error(`Unknown opening room reference: ${roomId}`);
    }
    const targetReference = String(opening.to ?? "exterior").trim() || "exterior";
    let target = targetReference;
    let targetPart = null;
    if (target !== "exterior" && !plan.rooms?.has(target)) {
      const match = targetReference.match(/^([\w-]+)\.([\w-]+)$/);
      const owner = match && plan.rooms?.get(match[1]);
      if (!owner) throw new Error(`Unknown opening target: ${targetReference}`);
      targetPart = owner.partReferences?.get(match[2]);
      if (!targetPart) throw new Error(`Unknown opening target part: ${targetReference}`);
      target = match[1];
    }

    const verticalDefaults = this.verticalDefaults(plan);
    const defaults = Object.fromEntries(
      Object.entries(verticalDefaults).map(([key, definition]) => [
        key,
        definition.w,
      ]),
    );
    const type = String(opening.type ?? "opening").trim();
    if (!(type in defaults))
      throw new Error(`Unsupported opening type: ${type}`);

    if (type === "door" && opening.transom !== undefined && typeof opening.transom !== "boolean") {
      throw new Error("transom deve ser true ou false");
    }
    const horizontal = wall === "top" || wall === "bottom";
    const wallStart = horizontal ? room.x0() : room.y0();
    const wallLength = horizontal ? room.w() : room.l();
    let sharedStart = null;
    let sharedEnd = null;
    let targetRoom = null;
    const sourceWall = plan.wallSegment(room, wall);
    if (target !== "exterior") {
      targetRoom = targetPart ?? plan.rooms.get(target);
      const oppositeWall = {
        top: "bottom",
        right: "left",
        bottom: "top",
        left: "right",
      }[wall];
      const targetWall = plan.wallSegment(targetRoom, oppositeWall);
      if (Math.abs(sourceWall.coordinate - targetWall.coordinate) < 1e-9) {
        sharedStart = Math.max(sourceWall.start, targetWall.start);
        sharedEnd = Math.min(sourceWall.end, targetWall.end);
        if (sharedEnd <= sharedStart) {
          sharedStart = null;
          sharedEnd = null;
        }
      }
    }

    const sharedLength =
      sharedStart === null ? wallLength : sharedEnd - sharedStart;
    const width = Number(
      opening.w !== undefined || opening.length !== undefined
        ? plan.resolve(opening.w ?? opening.length)
        : Math.min(plan.resolve(defaults[type]), sharedLength),
    );
    if (!(width > 0))
      throw new Error("Opening width must be greater than zero");
    if (width > wallLength)
      throw new Error(`Opening is wider than wall ${opening.from}`);
    if (width > sharedLength)
      throw new Error(
        `Opening is wider than the shared wall segment ${opening.from}`,
      );

    const relativePosition = opening.dx ?? (horizontal
      ? opening.position ?? opening.x
      : opening.dy ?? opening.position ?? opening.y);
    const hasPosition = relativePosition !== undefined;
    const position = hasPosition
      ? plan.resolve(relativePosition)
      : sharedStart === null
        ? (wallLength - width) / 2
        : sharedStart - wallStart + (sharedLength - width) / 2;
    if (!(position >= 0) || position + width > wallLength) {
      throw new Error(`Opening position is outside wall ${opening.from}`);
    }

    if (target !== "exterior") {
      const openingStart = wallStart + position;
      const openingEnd = openingStart + width;
      if (sharedStart !== null) {
        if (openingStart < sharedStart || openingEnd > sharedEnd) {
          throw new Error(`Room ${target} is not connected to ${opening.from}`);
        }
      } else {
        const epsilon = 1e-9;
        const targetContainsOpening = horizontal
          ? sourceWall.coordinate >= targetRoom.y0() - epsilon &&
            sourceWall.coordinate <= targetRoom.y1() + epsilon &&
            openingStart >= targetRoom.x0() - epsilon &&
            openingEnd <= targetRoom.x1() + epsilon
          : sourceWall.coordinate >= targetRoom.x0() - epsilon &&
            sourceWall.coordinate <= targetRoom.x1() + epsilon &&
            openingStart >= targetRoom.y0() - epsilon &&
            openingEnd <= targetRoom.y1() + epsilon;
        if (!targetContainsOpening) {
          throw new Error(
            `Room ${target} is not connected to or containing the opening from ${opening.from}`,
          );
        }
      }
    }

    const shift = hasPosition ? Math.round(position * 100) : 0;
    const id = opening.id || `${roomId}-${target}-${shift}`;
    const openingDefaults = verticalDefaults[type] || {};
    const floorZ0 = Number(plan.currentFloorHeight) || 0;
    const z0 =
      opening.dz !== undefined
        ? floorZ0 + plan.resolve(opening.dz)
        : opening.z0 === undefined
        ? floorZ0 + plan.resolve(openingDefaults.z0 ?? 0)
        : plan.resolve(opening.z0);
    const height = plan.resolve(opening.h ?? openingDefaults.h ?? 2.1);
    if (![z0, height].every(Number.isFinite) || height <= 0) {
      throw new Error(
        "Opening z0 must be finite and h must be greater than zero",
      );
    }
    const configDefaults = this.windowDefaults(plan, opening);
    const normalized = {
      ...opening,
      ...(type === "door" ? this.doorAppearance(opening) : {}),
      ...(type === "window" ? this.windowAppearance({ ...configDefaults, ...opening, windowType: opening.windowType ?? (opening.type === "window" ? undefined : opening.type) ?? configDefaults.type ?? "fixed" }) : {}),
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
        ? wall === "top"
          ? room.y0()
          : room.y1()
        : wallStart + position,
      horizontal,
      z0,
      z1: z0 + height,
      h: height,
    };
    const wallObject = FloorPlanWalls.resolveRoomSide(plan, roomId, wall, normalized);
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
      normalized.components = this.doorComponents(normalized);
    }
    FloorPlanGeometryBox.attach(normalized, {
      label: normalized.id,
    });
    return window.FloorPlanParser?.copyLocation(opening, normalized) ?? normalized;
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
    const x1 = typeof geometry.x1 === "function" ? geometry.x1() : geometry.x + geometry.w;
    const y0 = typeof geometry.y0 === "function" ? geometry.y0() : geometry.y;
    const y1 = typeof geometry.y1 === "function" ? geometry.y1() : geometry.y + geometry.l;
    const horizontal = wall === "top" || wall === "bottom";
    return {
      coordinate: horizontal
        ? wall === "top"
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

window.FloorPlanOpenings = FloorPlanOpenings;
