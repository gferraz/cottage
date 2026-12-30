const FloorPlanItems = {
  bedAccessoryGap: 0.05,
  chairSource: Symbol("chair-source"),
  nightstandSource: Symbol("nightstand-source"),
  recamierSource: Symbol("recamier-source"),
  projectedSourceFloor: Symbol("projected-source-floor"),

  projectionBounds(plan, item, sourceFloor) {
    const cache = plan.projectedItemGeometryCache;
    let floorItems = cache?.get(sourceFloor);
    const cached = floorItems?.get(item);
    if (cached) return cached;
    const geometry = plan.normalizeGeometryAtFloor(
      plan.resolveItemType(item),
      sourceFloor,
    );
    const bounds = { z0: geometry.z0, z1: geometry.z1 };
    if (cache) {
      if (!floorItems) {
        floorItems = new WeakMap();
        cache.set(sourceFloor, floorItems);
      }
      floorItems.set(item, bounds);
    }
    return bounds;
  },

  items(plan, floor, { includeProjected = true } = {}) {
    const cache = plan.preparedItemLists;
    const cachedLists = cache?.get(floor);
    const cached = cachedLists?.get(includeProjected);
    if (cached) return cached.slice();
    const projectedItems = includeProjected
      ? (plan.currentConfig?.floors ?? [])
      .filter((sourceFloor) => sourceFloor !== floor)
      .flatMap((sourceFloor) =>
        (sourceFloor.items ?? [])
          .filter((item) => {
            try {
              const geometry = this.projectionBounds(plan, item, sourceFloor);
              const targetZ = plan.resolve(floor.z0 ?? 0);
              return (
                targetZ >= geometry.z0 - 1e-9 && targetZ <= geometry.z1 + 1e-9
              );
            } catch {
              return false;
            }
          })
          .map((item) => ({
            ...item,
            [this.projectedSourceFloor]: sourceFloor,
          })),
      )
      : [];
    const expandedItems = [...(floor.items ?? []), ...projectedItems].flatMap((item) => {
      const nightstand =
        item.nightstand ?? plan.itemTypes?.[item.type]?.nightstand;

      const definition = plan.itemTypes?.[item.type];
      let side =
        nightstand?.side ??
        definition?.nightstand?.side ??
        (item.type === "twin-bed" ? "right" : "both");
      // The accessory side is authored in the source frame; reflection swaps
      // the bed's local left and right even when the side comes from defaults.
      if (
        plan.model?.coordinateSystem &&
        FloorPlanCoordinates.axesDiffer(
          plan.model.coordinateSystem,
          plan.model.coordinateFrame,
        )
      ) {
        if (side === "left") side = "right";
        else if (side === "right") side = "left";
      }
      const hasNightstandDefault =
        nightstand !== undefined ||
        ["queen-bed", "twin-bed"].includes(item.type);
      const sides =
        !hasNightstandDefault || side === "none"
          ? []
          : side === "both"
            ? ["left", "right"]
            : [side];
      const recamier = item.recamier ?? definition?.recamier;
      return [
        item,
        ...this.chairItems(plan, floor, item),
        ...(recamier === true
          ? [
              {
                ...(item.id ? { id: `${item.id}-recamier` } : {}),
                [this.recamierSource]: { bed: item, floor },
              },
            ]
          : []),
        ...sides.map((side) => ({
          ...(item.id ? { id: `${item.id}-nightstand-${side}` } : {}),
          [this.nightstandSource]: { bed: item, side, floor },
        })),
      ];
    });
    if (cache) {
      const floorLists = cachedLists ?? new Map();
      floorLists.set(includeProjected, expandedItems);
      if (!cachedLists) cache.set(floor, floorLists);
    }
    return expandedItems.slice();
  },

  chairItems(plan, floor, table) {
    if (!["table", "round-table"].includes(table.type)) return [];
    let geometry, definition;
    try {
      definition = this.resolveItemType(plan, table);
      if (definition.chairs === 0) return [];
      geometry = plan.normalizeGeometryAtFloor(definition, floor);
    } catch {
      // Invalid or unresolved parent geometry is reported by the normal item path.
      return [];
    }
    const { w, l } = geometry;
    const seats = [];
    const clearance = 0.05 + 0.45 / 2;
    if (table.type === "round-table") {
      // Sample the ellipse by arc length, including circular tables.
      const xSign = plan.model?.coordinateFrame === "legacy" ? -1 : 1;
      const points = Array.from({ length: 721 }, (_, index) => {
        const angle = (index * Math.PI) / 360;
        return {
          x: (w / 2) * Math.cos(angle),
          y: (l / 2) * Math.sin(angle),
          angle,
        };
      });
      let perimeter = 0;
      points.forEach((point, index) => {
        if (index)
          perimeter += Math.hypot(
            point.x - points[index - 1].x,
            point.y - points[index - 1].y,
          );
        point.distance = perimeter;
      });
      const count = Math.max(4, Math.floor((perimeter + 1e-6) / 0.6));
      let segment = 1;
      for (let index = 0; index < count; index++) {
        const distance = (index * perimeter) / count;
        while (points[segment].distance < distance) segment++;
        const a = points[segment - 1],
          b = points[segment];
        const angle =
          a.angle +
          ((b.angle - a.angle) * (distance - a.distance)) /
            (b.distance - a.distance);
        const nx = (xSign * Math.cos(angle)) / w,
          ny = Math.sin(angle) / l;
        const norm = Math.hypot(nx, ny);
        seats.push({
          x: ((xSign * w) / 2) * Math.cos(angle) + (clearance * nx) / norm,
          y: (l / 2) * Math.sin(angle) + (clearance * ny) / norm,
          rotation: (Math.atan2(-nx, ny) * 180) / Math.PI,
        });
      }
    } else {
      const along = (length, add) => {
        const count = Math.max(1, Math.floor((length + 1e-9) / 0.6));
        for (let index = 0; index < count; index++)
          add(((index + 0.5) * length) / count - length / 2);
      };
      along(w, (x) =>
        seats.push(
          { x, y: -l / 2 - clearance, rotation: 180 },
          { x, y: l / 2 + clearance, rotation: 0 },
        ),
      );
      along(l, (y) =>
        seats.push(
          { x: -w / 2 - clearance, y, rotation: 90 },
          { x: w / 2 + clearance, y, rotation: 270 },
        ),
      );
    }
    const selected = definition.chairs;
    const angle = (geometry.rotation * Math.PI) / 180;
    const filtered = Array.isArray(selected)
      ? seats.filter((seat) => {
          const normal = (seat.rotation * Math.PI) / 180 + angle;
          const x = -Math.sin(normal),
            y = Math.cos(normal);
          const side =
            Math.abs(x) > Math.abs(y)
              ? x < 0
                ? "left"
                : "right"
              : y < 0
                ? "front"
                : "rear";
          return selected.includes(side);
        })
      : seats;
    return filtered.map((seat, index) => ({
      ...(table.id ? { id: `${table.id}-chair-${index + 1}` } : {}),
      [this.chairSource]: { table, floor, seat },
    }));
  },

  resolveChair(plan, { table, floor, seat }, id) {
    const definition = this.resolveItemType(plan, table);
    const geometry = plan.normalizeGeometryAtFloor(definition, floor);
    const angle = (geometry.rotation * Math.PI) / 180;
    return {
      [FloorPlanGeometry.itemDefinition]: true,
      ...(id ? { id } : {}),
      [FloorPlanGeometry.nominalPosition]: true,
      label: "Cadeira",
      type: "chair",
      classes: "furniture chair",
      color: "furniture",
      pos: [
        geometry.x +
          geometry.w / 2 +
          seat.x * Math.cos(angle) -
          seat.y * Math.sin(angle) -
          0.225,
        geometry.y +
          geometry.l / 2 +
          seat.x * Math.sin(angle) +
          seat.y * Math.cos(angle) -
          0.225,
        geometry.z0,
      ],
      size: [0.45, 0.45, 0.85],
      rotation: (geometry.rotation + seat.rotation + 360) % 360,
      overlaps: definition.overlaps,
      overlays: definition.overlays,
    };
  },

  resolveNightstand(plan, { bed, side, floor }, id) {
    const definition = this.resolveItemType(plan, bed);
    const geometry = plan.normalizeGeometryAtFloor(definition, floor);
    const w = plan.resolve(
      definition.nightstand?.w ?? (definition.type === "twin-bed" ? 0.4 : 0.5),
    );
    const angle = (geometry.rotation * Math.PI) / 180;
    // Rotate each square's center around the bed's center, just like the bed.
    const dx =
      (side === "left" ? -1 : 1) *
      ((geometry.w + w) / 2 + this.bedAccessoryGap);
    const dy = (w - geometry.l) / 2;
    return {
      ...(id ? { id } : {}),
      [FloorPlanGeometry.nominalPosition]: true,
      type: "nightstand",
      label: "Criado-mudo",
      title: `Criado-mudo — ${definition.title || definition.label || "Cama"}`,
      classes: "furniture storage nightstand",
      color: "furniture",
      pos: [
        geometry.x +
          geometry.w / 2 +
          dx * Math.cos(angle) -
          dy * Math.sin(angle) -
          w / 2,
        geometry.y +
          geometry.l / 2 +
          dx * Math.sin(angle) +
          dy * Math.cos(angle) -
          w / 2,
        geometry.z0,
      ],
      size: [w, w, geometry.h],
      rotation: geometry.rotation,
      overlaps: definition.overlaps,
      overlays: definition.overlays,
    };
  },

  resolveRecamier(plan, { bed, floor }, id) {
    const definition = this.resolveItemType(plan, bed);
    const geometry = plan.normalizeGeometryAtFloor(definition, floor);
    const angle = (geometry.rotation * Math.PI) / 180;
    const dy = geometry.l / 2 + this.bedAccessoryGap + 0.45 / 2;
    return {
      ...(id ? { id } : {}),
      [FloorPlanGeometry.nominalPosition]: true,
      type: "storage-chest",
      label: "Recamier",
      title: `Recamier — ${definition.title || definition.label || "Cama Queen"}`,
      classes: "furniture storage storage-chest",
      color: "furniture",
      pos: [
        geometry.x + geometry.w / 2 - dy * Math.sin(angle) - 0.45 / 2,
        geometry.y + geometry.l / 2 + dy * Math.cos(angle) - 1.4 / 2,
        geometry.z0,
      ],
      size: [0.45, 1.4, 0.45],
      rotation: (geometry.rotation + 90) % 360,
      overlaps: definition.overlaps,
      overlays: definition.overlays,
    };
  },

  resolveItemType(plan, item) {
    const scoped = FloorPlanGeometry.inContext(plan, {
      itemReferences: true,
      roomBoundsCache: plan.itemRoomBoundsCache ?? new Map(),
    });
    return this.resolveItemDefinition(scoped, item);
  },

  resolveItemDefinition(plan, item) {
    if (item[this.chairSource])
      return this.resolveChair(plan, item[this.chairSource], item.id);
    if (item[this.recamierSource]) {
      return this.resolveRecamier(plan, item[this.recamierSource], item.id);
    }
    if (item[this.nightstandSource]) {
      return this.resolveNightstand(plan, item[this.nightstandSource], item.id);
    }
    if (
      !item.type &&
      item.nightstand === undefined &&
      item.recamier === undefined &&
      item.chairs === undefined
    )
      return { ...item, [FloorPlanGeometry.itemDefinition]: true };
    const definition = item.type ? plan.itemTypes?.[item.type] : {};
    if (!definition) throw new Error(`Unknown item type: ${item.type}`);
    const result = {
      [FloorPlanGeometry.itemDefinition]: true,
      ...definition,
      ...item,
      size: item.size ?? definition.size,
      classes: item.classes ?? definition.classes,
      label: item.label ?? definition.label,
      title: item.title ?? definition.title ?? definition.label,
    };
    if (result.type === "post" && result.plinth) {
      const plinthW = result.plinth.size?.[0] ?? result.plinth.w;
      const plinthL = result.plinth.size?.[1] ?? result.plinth.l;
      const plinthH = result.plinth.size?.[2] ?? result.plinth.h;
      const plinth = {
        w: plan.resolve(plinthW),
        l: plan.resolve(plinthL),
        h: plan.resolve(plinthH),
        color: result.plinth.color ?? result.color,
      };
      if (
        ![plinth.w, plinth.l, plinth.h].every(Number.isFinite) ||
        plinth.w <= 0 ||
        plinth.l <= 0 ||
        plinth.h <= 0 ||
        plinth.w < plan.resolve(result.size?.[0] ?? result.w) ||
        plinth.l < plan.resolve(result.size?.[1] ?? result.l) ||
        plinth.h >= plan.resolve(result.size?.[2] ?? result.h)
      ) {
        throw new Error(
          "Plinto do post precisa ser maior que o fuste e menor que sua altura total",
        );
      }
      result.plinth = plinth;
    }
    if (result.burners !== undefined && result.type !== "range") {
      throw new Error("Burners só pode ser usado em fogões");
    }
    if (result.type === "range") {
      const burners = result.burners ?? 4;
      if (![4, 6].includes(burners))
        throw new Error("Burners precisa ser 4 ou 6");
      result.burners = burners;
      result.size =
        item.size ?? (burners === 6 ? [0.681, 0.778, 0.976] : definition.size);
      result.classes =
        `${result.classes || ""} kitchen-range-${burners}`.trim();
    }
    if (
      item.size === undefined && result.size && item.copy === undefined &&
      ["x0", "y0", "x1", "y1", "xc", "yc"].some((key) => item[key] !== undefined)
    ) {
      if (item.x0 === undefined || item.x1 === undefined)
        result.w ??= result.size[0];
      if (item.y0 === undefined || item.y1 === undefined)
        result.l ??= result.size[1];
      if (item.z1 === undefined) result.h ??= result.size[2];
      delete result.size;
    }
    if (item.size === undefined && result.size && item.copy === undefined) {
      result.size = [
        item.w ?? result.size[0],
        item.l ?? result.size[1],
        item.h ?? result.size[2],
      ];
    }
    if (
      result.chairs !== undefined &&
      result.chairs !== 0 &&
      !(
        result.type === "table" &&
        Array.isArray(result.chairs) &&
        result.chairs.every((side) =>
          ["front", "rear", "left", "right"].includes(side),
        ) &&
        new Set(result.chairs).size === result.chairs.length
      )
    ) {
      throw new Error(
        "Chairs aceita 0 ou uma lista de lados válidos para mesas retangulares",
      );
    }
    if (result.recamier !== undefined) {
      if (typeof result.recamier !== "boolean")
        throw new Error("Recamier precisa ser true ou false");
      if (result.type !== "queen-bed") {
        throw new Error("Recamier só pode ser usado em camas queen");
      }
    }
    if (result.nightstand !== undefined) {
      if (!["queen-bed", "twin-bed"].includes(result.type)) {
        throw new Error("Nightstand só pode ser usado em camas");
      }
      const settings = result.nightstand;
      if (
        !settings ||
        typeof settings !== "object" ||
        Array.isArray(settings) ||
        Object.keys(settings).some((key) => !["w", "side"].includes(key))
      ) {
        throw new Error(
          "Nightstand aceita { w?: largura, side?: left | right | both | none }",
        );
      }
      if (
        settings.side !== undefined &&
        !["left", "right", "both", "none"].includes(settings.side)
      ) {
        throw new Error(
          "Nightstand.side precisa ser left, right, both ou none",
        );
      }
      if (settings.side === "none" && settings.w === undefined) return result;
      const w =
        settings.w === undefined
          ? (definition.nightstand?.w ??
            (result.type === "twin-bed" ? 0.4 : 0.5))
          : settings.w;
      const width = plan.resolve(w);
      if (!Number.isFinite(width) || width <= 0) {
        throw new Error("Nightstand.w precisa ser positivo");
      }
      result.nightstand = { ...settings, w: width };
    }
    return result;
  },
};

window.FloorPlanItems = FloorPlanItems;
