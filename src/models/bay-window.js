// Parametric bay rooms keep rectangular references and an exact convex footprint.

const FloorPlanBayWindow = {
  isBay(room) {
    return room?.type === "bay-window";
  },

  faceName(value) {
    return String(value ?? "")
      .split(".")
      .at(-1);
  },

  roofForRoom(plan, room) {
    return this.roofsForRoom(plan, room)[0];
  },

  roofsForRoom(plan, room) {
    const config = plan.currentConfig ?? {};
    const roofs = config.floors
      ? [
          ...(config.roofs ?? []),
          ...config.floors.flatMap((floor) => floor.roofs ?? []),
        ]
      : (config.roofs ?? []);
    return roofs.filter(
      (roof) => roof.type === "bay-hipped" && roof.bayRoomId === room.id,
    );
  },

  normalizeRoofs(...args) {
    return FloorPlanBayRoof.normalizeRoofs.call(this, ...args);
  },
  roofOptions(...args) {
    return FloorPlanBayRoof.roofOptions.call(this, ...args);
  },
  resolveLegacyRoofElevations(...args) {
    return FloorPlanBayRoof.resolveLegacyRoofElevations.call(this, ...args);
  },
  roofGeometry(...args) {
    return FloorPlanBayRoof.roofGeometry.call(this, ...args);
  },
  openings(...args) {
    return FloorPlanBayOpenings.openings.call(this, ...args);
  },
  windowVertical(...args) {
    return FloorPlanBayOpenings.windowVertical.call(this, ...args);
  },
  windowTopElevations(...args) {
    return FloorPlanBayOpenings.windowTopElevations.call(this, ...args);
  },
  normalizeOpening(...args) {
    return FloorPlanBayOpenings.normalizeOpening.call(this, ...args);
  },

  geometry(plan, room, geometry) {
    const roof = this.roofForRoom(plan, room);
    if (roof) this.roofOptions(plan, roof);
    if (room.parts?.length || geometry.rotation)
      throw new Error("Bay window não aceita parts ou rotação; use facing.");
    const facing = room.facing ?? "front";
    if (!["front", "rear", "left", "right"].includes(facing))
      throw new Error("Orientação inválida de bay window.");
    const angle = plan.resolve(room.angle ?? 45);
    if (!Number.isFinite(angle) || angle <= 0 || angle >= 90)
      throw new Error("O ângulo do bay window deve estar entre 0 e 90 graus.");
    const vertical = facing === "front" || facing === "rear";
    const width = vertical ? geometry.w : geometry.l;
    const depth = vertical ? geometry.l : geometry.w;
    const inset = depth / Math.tan((angle * Math.PI) / 180);
    if (!(width > 0 && depth > 0 && width - 2 * inset > 1e-8))
      throw new Error(
        "Bay window precisa de frente com largura positiva; reduza a profundidade ou aumente a largura/ângulo.",
      );
    const local = [
      [0, 0],
      [inset, depth],
      [width - inset, depth],
      [width, 0],
    ];
    const transform = ([u, v]) => {
      const { x, y, w, l } = geometry;
      if (facing === "front") return [x + u, y + l - v, 0];
      if (facing === "rear") return [x + w - u, y + v, 0];
      if (facing === "left") return [x + w - v, y + l - u, 0];
      return [x + v, y + u, 0];
    };
    const polygon = local.map(transform);
    return { ...geometry, polygon, bayFacing: facing, bayAngle: angle };
  },

  faces(geometry) {
    const p = geometry.polygon;
    return ["bay-left", "bay-front", "bay-right", "bay-rear"].map((side, i) => {
      let from = p[i],
        to = p[(i + 1) % 4];
      const horizontal = Math.abs(to[1] - from[1]) < 1e-8;
      const vertical = Math.abs(to[0] - from[0]) < 1e-8;
      if ((horizontal && from[0] > to[0]) || (vertical && from[1] > to[1]))
        [from, to] = [to, from];
      return {
        side,
        from,
        to,
        horizontal,
        diagonal: !horizontal && !vertical,
        length: Math.hypot(to[0] - from[0], to[1] - from[1]),
      };
    });
  },

  walls(plan, room, geometry, height, thickness) {
    const roofDefinition = this.roofForRoom(plan, room);
    const roof = roofDefinition
      ? this.roofGeometry(plan, roofDefinition)
      : null;
    const cap = roof
      ? [
          {
            peakZ: roof.peakZ,
            bounds: roof.nominalBounds.map(([a, b, c, d]) => [
              a,
              b,
              c,
              d - thickness,
            ]),
            slopes: roof.slopes,
          },
        ]
      : [];
    if (roof) height = roof.peakZ - geometry.z0;
    return this.faces(geometry)
      .filter((face) => face.side !== "bay-rear")
      .map((face) => {
        const { from, to, horizontal, diagonal } = face;
        const x = Math.min(from[0], to[0]) - (horizontal ? 0 : thickness / 2);
        const y = Math.min(from[1], to[1]) - (horizontal ? thickness / 2 : 0);
        const w = Math.abs(to[0] - from[0]) || thickness;
        const l = Math.abs(to[1] - from[1]) || thickness;
        return {
          id: `${room.id}-${face.side.replace(/^bay-/, "")}`,
          type: "wall",
          state: "solid",
          sourceRoomIds: [room.id],
          sourceSides: [{ roomId: room.id, side: face.side }],
          axis: diagonal ? "path" : horizontal ? "x" : "y",
          from: [...from.slice(0, 2), geometry.z0],
          to: [...to.slice(0, 2), geometry.z0],
          pos: [x, y, geometry.z0],
          size: [w, l, height],
          x,
          y,
          w,
          l,
          z0: geometry.z0,
          z1: geometry.z0 + height,
          h: height,
          thickness,
          color: plan.currentConfig.config?.walls?.color,
          undersideLimits: cap,
          roofOnly: false,
          touchedRoomIds: [room.id],
          adjacentEnclosedRoomIds: [room.id],
          bayFace: face.side,
        };
      });
  },
};

window.FloorPlanBayWindow = FloorPlanBayWindow;
