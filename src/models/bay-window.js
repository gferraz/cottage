// Parametric bay rooms keep rectangular references and an exact convex footprint.
const FloorPlanBayWindow = {
  isBay(room) { return room?.type === "bay-window"; },

  geometry(plan, room, geometry) {
    if (room.parts?.length || geometry.rotation) throw new Error("Bay window não aceita parts ou rotação; use facing.");
    const facing = { front: "top", rear: "bottom" }[room.facing] ?? room.facing ?? "top";
    if (!["top", "bottom", "left", "right"].includes(facing)) throw new Error("Orientação inválida de bay window.");
    const angle = plan.resolve(room.angle ?? 45);
    if (!Number.isFinite(angle) || angle <= 0 || angle >= 90) throw new Error("O ângulo do bay window deve estar entre 0 e 90 graus.");
    const vertical = facing === "top" || facing === "bottom";
    const width = vertical ? geometry.w : geometry.l;
    const depth = vertical ? geometry.l : geometry.w;
    const inset = depth / Math.tan(angle * Math.PI / 180);
    if (!(width > 0 && depth > 0 && width - 2 * inset > 1e-8)) throw new Error("Bay window precisa de frente com largura positiva; reduza a profundidade ou aumente a largura/ângulo.");
    const local = [[0, 0], [inset, depth], [width - inset, depth], [width, 0]];
    const transform = ([u, v]) => {
      const { x, y, w, l } = geometry;
      if (facing === "top") return [x + u, y + l - v, 0];
      if (facing === "bottom") return [x + w - u, y + v, 0];
      if (facing === "left") return [x + w - v, y + l - u, 0];
      return [x + v, y + u, 0];
    };
    const polygon = local.map(transform);
    return { ...geometry, polygon, bayFacing: facing, bayAngle: angle };
  },

  faces(geometry) {
    const p = geometry.polygon;
    return ["left", "front", "right", "back"].map((side, i) => {
      let from = p[i], to = p[(i + 1) % 4];
      const horizontal = Math.abs(to[1] - from[1]) < 1e-8;
      const vertical = Math.abs(to[0] - from[0]) < 1e-8;
      if ((horizontal && from[0] > to[0]) || (vertical && from[1] > to[1])) [from, to] = [to, from];
      return { side, from, to, horizontal, diagonal: !horizontal && !vertical,
        length: Math.hypot(to[0] - from[0], to[1] - from[1]) };
    });
  },

  walls(plan, room, geometry, height, thickness) {
    return this.faces(geometry).filter(face => face.side !== "back").map(face => {
      const { from, to, horizontal, diagonal } = face;
      const x = Math.min(from[0], to[0]) - (horizontal ? 0 : thickness / 2);
      const y = Math.min(from[1], to[1]) - (horizontal ? thickness / 2 : 0);
      const w = Math.abs(to[0] - from[0]) || thickness;
      const l = Math.abs(to[1] - from[1]) || thickness;
      return { id: `${room.id}-${face.side}`, type: "wall", state: "solid",
        sourceRoomIds: [room.id], sourceSides: [{ roomId: room.id, side: face.side }],
        axis: diagonal ? "path" : horizontal ? "x" : "y", from: [...from.slice(0, 2), geometry.z0],
        to: [...to.slice(0, 2), geometry.z0], pos: [x, y, geometry.z0], size: [w, l, height],
        x, y, w, l, z0: geometry.z0, z1: geometry.z0 + height, h: height, thickness,
        color: plan.currentConfig.config?.walls?.color, undersideLimits: [], roofOnly: false,
        touchedRoomIds: [room.id], adjacentEnclosedRoomIds: [room.id], bayFace: face.side };
    });
  },

  openings(plan, room) {
    const defaults = ["left", "front", "right"].map(side => ({
      id: `${room.id}-window-${side}`, from: side,
    }));
    const supplied = room.windows ?? [];
    if (!Array.isArray(supplied)) throw new Error("windows precisa ser uma lista.");
    const faceName = value => ({ top: "front", bottom: "back" }[value] ?? value);
    const windows = defaults.map(entry => {
      const override = supplied.find(window => faceName(window.from) === entry.from || window.id === entry.id);
      return { ...entry, ...override, bayRoomId: room.id, baySide: entry.from };
    });
    const extra = supplied.filter(window => !defaults.some(entry => faceName(window.from) === entry.from || window.id === entry.id));
    return [
      ...FloorPlanOpenings.collect({ windows: [...windows, ...extra] }, { roomId: room.id }),
      { id: `${room.id}-opening-back`, type: "opening", from: `${room.id}.back`, bayRoomId: room.id, baySide: "back" },
      ...FloorPlanOpenings.collect({ doors: room.doors, openings: room.openings }, { roomId: room.id }),
    ];
  },

  normalizeOpening(plan, opening) {
    const roomId = opening.bayRoomId;
    const room = plan.getRoomGeometry(roomId);
    const geometry = room.normalizedParts[0];
    const face = this.faces(geometry).find(face => face.side === opening.baySide);
    const floor = plan.roomFloorConfigs.get(roomId);
    const height = geometry.h > 0 ? geometry.h : Number(floor.ceiling_height ?? floor.wall_max_height);
    const back = face.side === "back";
    const defaults = FloorPlanOpenings.windowDefaults(plan, opening);
    const margin = back ? 0 : Math.min(0.12, face.length / 5);
    const w = back ? face.length : plan.resolve(opening.w ?? face.length - 2 * margin);
    const position = back ? 0 : plan.resolve(opening.dx ?? (face.length - w) / 2);
    const z0 = back ? geometry.z0 : opening.dz !== undefined ? geometry.z0 + plan.resolve(opening.dz)
      : opening.z0 !== undefined ? plan.resolve(opening.z0) : geometry.z0 + plan.resolve(defaults.z0 ?? 0.9);
    const h = back ? height : plan.resolve(opening.h ?? defaults.h ?? 1.2);
    if (![w, position, z0, h].every(Number.isFinite) || w <= 0 || position < 0 || position + w > face.length + 1e-8 || h <= 0 || z0 < geometry.z0 || z0 + h > geometry.z0 + height + 1e-8) {
      throw new Error(`Abertura ${opening.id}: dimensões fora da face do bay window.`);
    }
    const ux = (face.to[0] - face.from[0]) / face.length, uy = (face.to[1] - face.from[1]) / face.length;
    const x = face.from[0] + position * ux, y = face.from[1] + position * uy;
    const wall = face.diagonal ? face.side : face.horizontal
      ? (Math.abs(y - geometry.y) < 1e-8 ? "top" : "bottom")
      : (Math.abs(x - geometry.x) < 1e-8 ? "left" : "right");
    const feature = { ...opening, ...(back ? {} : FloorPlanOpenings.windowAppearance(defaults)),
      roomId, from: `${roomId}.${face.side}`, to: "exterior", type: back ? "opening" : "window",
      wall, wallId: `${roomId}-${face.side}`, wallLength: face.length, position,
      x, y, w, z0, z1: z0 + h, h, horizontal: face.horizontal,
      ...(face.diagonal ? { diagonal: true, ux, uy } : {}) };
    if (back) {
      const adjacent = [...plan.roomDefinitions.keys()].find(id => {
        if (id === roomId || plan.roomFloorConfigs.get(id) !== floor || plan.invalidRoomIds.has(id)) return false;
        const other = plan.getRoomGeometry(id);
        return face.horizontal ? (Math.abs(y - other.y0()) < 1e-8 || Math.abs(y - other.y1()) < 1e-8) && x >= other.x0() - 1e-8 && x + w <= other.x1() + 1e-8
          : (Math.abs(x - other.x0()) < 1e-8 || Math.abs(x - other.x1()) < 1e-8) && y >= other.y0() - 1e-8 && y + w <= other.y1() + 1e-8;
      });
      if (adjacent) feature.to = adjacent;
    }
    feature.void = { ...feature };
    feature.element = back ? null : { ...feature };
    return FloorPlanGeometryBox.attach(feature, { label: feature.id });
  },
};
window.FloorPlanBayWindow = FloorPlanBayWindow;
