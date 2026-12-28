const FloorPlanReferenceGeometry = {
  registerTerrainCornerReferences(plan, config) {
    const terrain = config.terrain;
    if (!terrain?.corners || !terrain.boundary_order?.length) return;
    const corners = terrain.boundary_order.map((id) => ({
      id,
      ...terrain.corners[id],
    }));
    if (
      corners.some(
        (point) =>
          !Number.isFinite(Number(point.easting)) ||
          !Number.isFinite(Number(point.northing)),
      )
    )
      return;
    const frame = FloorPlanTerrainGeometry.cadastralFrame(corners, {
      cartesian: plan.model?.coordinateFrame === "cartesian",
      rotationDeg: terrain.rotation ?? 0,
    });
    const local = corners.map((point) =>
      FloorPlanTerrainGeometry.cadastralPoint(frame, point),
    );
    const minX = Math.min(...local.map((point) => point.x));
    const minY = Math.min(...local.map((point) => point.y));
    const offsetX = -minX + 2;
    const offsetY = -minY + 2;
    const bounds = plan.buildingReferenceBounds();
    const position = config.building?.position ?? { x: 0, y: 0 };
    const placementX = offsetX + Number(position.x ?? 0) - bounds.x0;
    const placementY = offsetY + Number(position.y ?? 0) - bounds.y0;
    for (const point of local) {
      if (plan.references.has(point.id)) continue;
      const x = point.x + offsetX - placementX;
      const y = point.y + offsetY - placementY;
      plan.references.set(
        point.id,
        Object.fromEntries(
          [
            ["x", x],
            ["x0", x],
            ["x1", x],
            ["xc", x],
            ["y", y],
            ["y0", y],
            ["y1", y],
            ["yc", y],
            ["z0", Number(point.z ?? 0)],
            ["z1", Number(point.z ?? 0)],
            ["zc", Number(point.z ?? 0)],
            ["w", 0],
            ["l", 0],
            ["h", 0],
            ["area", 0],
          ].map(([name, value]) => [name, () => value]),
        ),
      );
    }
  },

  guardedGeometry(id, kind, resolve) {
    let resolving = false;
    let resolved = false;
    let value;
    return () => {
      if (resolved) return value;
      if (resolving) throw new Error(`Circular ${kind} reference: ${id}`);
      resolving = true;
      try {
        value = resolve();
        resolved = true;
        return value;
      } finally {
        resolving = false;
      }
    };
  },

  registerSlabOpeningReferences(plan, config) {
    const seen = new Set();
    for (const floor of config.floors ?? [config]) {
      for (const slab of FloorPlanOpenings.slabDefinitions(floor) ?? []) {
        for (const opening of slab.openings ?? []) {
          const id = opening.id;
          if (!id) continue;
          if (
            FloorPlanValidation.isReservedId(id) ||
            seen.has(id) ||
            plan.references.has(id)
          ) {
            plan.errors.push({
              category: "opening",
              id,
              opening,
              message: `${FloorPlanValidation.isReservedId(id) ? "ID reservado" : "ID global duplicado"}: ${id}`,
            });
            continue;
          }
          seen.add(id);
          const geometry = FloorPlanReferenceGeometry.guardedGeometry(
            id,
            "opening",
            () => {
              const parts = opening.parts ?? [opening];
              if (!Array.isArray(parts) || !parts.length)
                throw new Error(
                  "A abertura precisa de ao menos uma parte em parts.",
                );
              const boxes = parts.map((part) => {
                const value = plan.normalizeGeometryAtFloor(part, floor);
                return {
                  ...value,
                  z0: value.z0 ?? floor.z0 ?? 0,
                  z1: value.z1 ?? value.z0 ?? floor.z0 ?? 0,
                };
              });
              return FloorPlanGeometryBox.envelope(boxes);
            },
          );
          plan.references.set(
            id,
            FloorPlanGeometryBox.fromGeometry(geometry, {
              compound: !!opening.parts,
              label: id,
            }),
          );
        }
      }
    }
  },

  registerGlobalPartReferences(plan) {
    plan.partOwners = new Map();
    plan.roomDefinitions.forEach((room, roomId) => {
      (room.parts ?? []).forEach((part, index) => {
        const partId = part.id || `part-${index + 1}`;
        if (plan.partOwners?.has(partId)) {
          plan.errors.push({
            category: "room",
            id: partId,
            opening: room,
            message: `ID de parte duplicado: ${partId}`,
          });
          return;
        }
        if (plan.references?.has(partId)) {
          plan.errors.push({
            category: "room",
            id: partId,
            opening: room,
            message: `ID global duplicado: ${partId}`,
          });
          return;
        }
        plan.partOwners.set(partId, roomId);
        const reference = {};
        [
          "x0",
          "x1",
          "xc",
          "y0",
          "y1",
          "yc",
          "z0",
          "z1",
          "zc",
          "h",
          "w",
          "l",
          "area",
        ].forEach((method) => {
          reference[method] = () =>
            FloorPlanRoomGeometry.getRoomGeometry(plan, roomId)
              .partReferences.get(partId)
              [method]();
        });
        FloorPlanGeometryBox.attach(reference, { label: partId });
        plan.references.set(partId, reference);
      });
    });
  },

  registerFloorReferences(plan, config) {
    (config.floors ?? [config]).forEach((floorConfig) => {
      if (
        !floorConfig.id ||
        FloorPlanValidation.isReservedId(floorConfig.id) ||
        plan.references?.has(floorConfig.id)
      )
        return;
      const height = Number(floorConfig.z0 ?? 0);
      const wallMaxHeight = Number(floorConfig.h ?? 0);
      plan.references.set(floorConfig.id, {
        z0: () => height,
        z1: () => height + wallMaxHeight,
        zc: () => height + wallMaxHeight / 2,
        h: () => wallMaxHeight,
        w: () => 0,
        l: () => 0,
        area: () => 0,
      });
    });
  },

  registerStaticGuideReferences(plan, config) {
    const floorGuides = (config.floors ?? [config]).flatMap(
      (floorConfig) => floorConfig.guides ?? [],
    );
    const guides = config.floors
      ? [...(config.guides ?? []), ...floorGuides]
      : floorGuides;
    guides.forEach((guide) => {
      if (
        !guide.id ||
        FloorPlanValidation.isReservedId(guide.id) ||
        plan.references?.has(guide.id)
      )
        return;
      const [xValue, yValue] = guide.pos ?? guide.from ?? [];
      const widthValue = guide.w;
      const lengthValue = guide.l;
      const [toXValue, toYValue] = guide.to ?? [];
      const hasEndpoint = guide.to !== undefined;
      if (
        !hasEndpoint &&
        (widthValue === undefined) === (lengthValue === undefined)
      )
        return;
      const startX = () => plan.resolve(xValue);
      const startY = () => plan.resolve(yValue);
      const endpointX = () =>
        plan.resolve(toXValue, {
          x0: startX(),
          y0: startY(),
          z0: FloorPlanGeometry.context(plan).floorZ,
        });
      const endpointY = () =>
        plan.resolve(toYValue, {
          x0: startX(),
          y0: startY(),
          z0: FloorPlanGeometry.context(plan).floorZ,
        });
      plan.references.set(guide.id, {
        x0: startX,
        x1: () =>
          hasEndpoint
            ? endpointX()
            : startX() +
              (widthValue === undefined ? 0 : plan.resolve(widthValue)),
        xc: () =>
          (startX() +
            (hasEndpoint
              ? endpointX()
              : startX() +
                (widthValue === undefined ? 0 : plan.resolve(widthValue)))) /
          2,
        y0: startY,
        y1: () =>
          hasEndpoint
            ? endpointY()
            : startY() +
              (lengthValue === undefined ? 0 : plan.resolve(lengthValue)),
        yc: () =>
          (startY() +
            (hasEndpoint
              ? endpointY()
              : startY() +
                (lengthValue === undefined ? 0 : plan.resolve(lengthValue)))) /
          2,
        w: () =>
          hasEndpoint
            ? Math.abs(endpointX() - startX())
            : widthValue === undefined
              ? 0
              : plan.resolve(widthValue),
        l: () =>
          hasEndpoint
            ? Math.abs(endpointY() - startY())
            : lengthValue === undefined
              ? 0
              : plan.resolve(lengthValue),
        area: () => 0,
      });
    });
  },

  registerStaticZoneReferences(plan, config) {
    const floors = config.floors ?? [config];
    const globalFloor = floors[0];
    const zones = [
      ...(config.floors
        ? (config.zones ?? []).map((zone) => ({ zone, floor: globalFloor }))
        : []),
      ...floors.flatMap((floor) =>
        (floor.zones ?? []).map((zone) => ({ zone, floor })),
      ),
    ];
    zones.forEach(({ zone, floor }) => {
      if (!zone.id || plan.references?.has(zone.id)) return;
      const geometry = FloorPlanReferenceGeometry.guardedGeometry(
        zone.id,
        "zone",
        () => plan.normalizeGeometryAtFloor(zone, floor),
      );
      const box = FloorPlanGeometryBox.fromGeometry(geometry, {
        label: zone.id,
      });
      plan.references.set(
        zone.id,
        Object.fromEntries(
          ["x0", "x1", "xc", "y0", "y1", "yc", "zc", "w", "l", "area"].map(
            (method) => [method, box[method]],
          ),
        ),
      );
    });
  },

  registerStaticItemReferences(plan, config) {
    for (const expanded of [false, true]) {
      (config.floors ?? [config]).forEach((floor) => {
        (expanded
          ? FloorPlanItems.items(plan, floor)
          : (floor.items ?? [])
        ).forEach((item) => {
          if (!item.id || plan.references.has(item.id)) return;
          const geometry = FloorPlanReferenceGeometry.guardedGeometry(
            item.id,
            "item",
            () =>
              FloorPlanGeometryBox.fromValues(
                plan.normalizeGeometryAtFloor(
                  plan.resolveItemType(item),
                  floor,
                ),
              ),
          );
          plan.references.set(
            item.id,
            Object.fromEntries(
              [
                "x0",
                "x1",
                "xc",
                "y0",
                "y1",
                "yc",
                "z0",
                "z1",
                "zc",
                "w",
                "l",
                "h",
                "area",
              ].map((method) => [method, () => geometry()[method]()]),
            ),
          );
        });
      });
    }
  },

  registerWallReferences(plan, config) {
    plan.wallReferences = new Map();
    const resolving = new Set();
    const floors = config.floors ?? [config];
    const ground = Number(floors[0]?.z0 ?? 0);
    for (const source of [...(config.walls ?? []), ...(config.terrain?.walls ?? [])]) {
      if (
        !source.id ||
        FloorPlanValidation.isReservedId(source.id) ||
        plan.references.has(source.id)
      )
        continue;
      const definition = { ...(config.config?.walls ?? {}), ...source };
      const guarded = (key, calculate) => {
        const token = `${source.id}.${key}`;
        if (resolving.has(token))
          throw new Error(`Referência circular de parede: ${token}`);
        resolving.add(token);
        try {
          return calculate();
        } finally {
          resolving.delete(token);
        }
      };
      // Resolve the footprint separately: a room may depend on the wall's
      // position while the wall's height depends on that room.
      const footprint = () =>
        guarded("path", () => {
          const endpoints =
            definition.from !== undefined || definition.to !== undefined;
          if (endpoints && definition.path !== undefined)
            throw new Error(
              "Use from/to ou path.points para definir a parede, sem combinar os dois formatos",
            );
          const points = endpoints
            ? [definition.from, definition.to]
            : definition.path?.points;
          if (!Array.isArray(points) || points.length < 2)
            throw new Error(
              "Parede independente precisa de from/to ou path.points com ao menos dois pontos",
            );
          let origin = null;
          const resolved = points.map((point) => {
            if (!Array.isArray(point) || point.length !== 2)
              throw new Error("Cada ponto da parede precisa ser [x, y]");
            const result = point.map((value) => plan.resolve(value, origin));
            origin = { x0: result[0], y0: result[1] };
            return result;
          });
          const thickness = Number(
            definition.thickness ?? plan.catalog.walls?.thickness ?? 0.12,
          );
          if (!Number.isFinite(thickness) || thickness <= 0)
            throw new Error("A espessura da parede precisa ser positiva");
          const x = Math.min(...resolved.map(([x]) => x));
          const y = Math.min(...resolved.map(([, y]) => y));
          return FloorPlanGeometryBox.fromValues({
            x,
            y,
            w: Math.max(...resolved.map(([x]) => x)) - x,
            l: Math.max(...resolved.map(([, y]) => y)) - y,
          });
        });
      const base = () =>
        guarded("z0", () => {
          const value = definition.base ?? "terrain";
          return value === "terrain"
            ? Math.min(
                ground,
                ...[
                  ...Object.values(config.terrain?.corners ?? {}),
                  ...(config.terrain?.grading?.profile ?? []),
                  ...(config.terrain?.grading?.profiles ?? []).flatMap(
                    (profile) => profile.profile ?? [],
                  ),
                  ...(config.terrain?.grading?.grid?.rows ?? []).flatMap(
                    (row) => row.z.map((z) => ({ z })),
                  ),
                ]
                  .map((corner) => Number(corner.z))
                  .filter(Number.isFinite),
              )
            : plan.resolve(value.level);
        });
      const top = () =>
        guarded("z1", () => {
          if (["roofs", "roof"].includes(definition.top))
            return Math.max(
              ...FloorPlanWalls.roofLimits(plan, config).map(
                (roof) => roof.peakZ,
              ),
            );
          const limits = FloorPlanWalls.undersideLimits(
            plan,
            definition.top,
            Number(
              definition.thickness ?? plan.catalog.walls?.thickness ?? 0.12,
            ) / 2,
          );
          return plan.resolve(
            FloorPlanWalls.topLevel(definition.top) ??
              (limits.length
                ? Math.max(
                    ...limits.map((limit) => limit.peakZ),
                    ...floors.map(
                      (floor) => Number(floor.z0 ?? 0) + Number(floor.h ?? 0),
                    ),
                  )
                : ground),
          );
        });
      const reference = Object.fromEntries(
        ["x0", "x1", "xc", "y0", "y1", "yc", "w", "l", "area"].map((method) => [
          method,
          () => footprint()[method](),
        ]),
      );
      Object.assign(reference, {
        z0: base,
        z1: top,
        zc: () => (base() + top()) / 2,
        h: () => top() - base(),
      });
      FloorPlanGeometryBox.attach(reference, {
        compound: true,
        label: source.id,
      });
      plan.wallReferences.set(source.id, reference);
      plan.references.set(source.id, reference);
    }
  },

  registerRoofReferences(plan, config) {
    const roofs = config.floors
      ? [
          ...(config.roofs ?? []),
          ...config.floors.flatMap((floor) => floor.roofs ?? []),
        ]
      : (config.roofs ?? []);

    let pending = roofs.filter(
      (roof) =>
        roof.id &&
        !FloorPlanValidation.isReservedId(roof.id) &&
        !plan.references.has(roof.id),
    );
    while (pending.length) {
      const unresolved = [];
      const errors = [];
      pending.forEach((roof) => {
        if (plan.references.has(roof.id)) return;
        try {
          const baseDefinition = roof.base ?? roof;
          const floor = FloorPlanRoofGeometry.floorForRoof(
            plan,
            roof,
            baseDefinition,
          );
          const base = FloorPlanRoofGeometry.resolveBase(
            plan,
            baseDefinition,
            floor,
          );
          plan.references.set(roof.id, base);
        } catch (error) {
          unresolved.push(roof);
          errors.push({
            category: "roof",
            id: roof.id,
            opening: roof,
            message: error.message,
          });
        }
      });
      if (unresolved.length === pending.length) {
        plan.errors.push(...errors);
        break;
      }
      pending = unresolved;
    }
  },
};

window.FloorPlanReferenceGeometry = FloorPlanReferenceGeometry;
