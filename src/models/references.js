const FloorPlanReferences = {
  prepareRoomReferences(plan, config) {
    // These collections are part of the plan state even before the first
    // configuration is prepared. Keep the preparation safe for a fresh plan
    // and for callers that reload a configuration more than once.
    plan.references ??= new Map();
    plan.rooms ??= new Map();
    plan.roomReferences ??= new Map();
    plan.roomDefinitions ??= new Map();
    plan.roomGeometryCache ??= new Map();
    plan.roomGeometryStack ??= new Set();
    plan.partOwners ??= new Map();
    plan.globalObjectIds ??= new Set();
    plan.validZoneIds ??= new Set();
    plan.itemRoomBoundsCache = new Map();
    plan.projectedItemGeometryCache = new WeakMap();
    plan.preparedItemLists = new WeakMap();
    plan.roomDefinitions.clear();
    plan.roomFloorConfigs = new Map();
    plan.roomGeometryCache.clear();
    plan.roomGeometryStack.clear();
    plan.invalidRoomIds.clear();
    plan.rooms.clear();
    plan.roomReferences.clear();
    plan.references.clear();
    plan.errors.push(...FloorPlanValidation.validateFloors(config));
    plan.errors.push(...FloorPlanValidation.validateBayHippedRoofs(config));
    plan.errors.push(...FloorPlanValidation.validateRoofOpenings(config));
    const collected = FloorPlanValidation.collectRoomDefinitions(
      plan.model || FloorPlanModel.fromConfig(config),
    );
    plan.roomDefinitions = collected.definitions;
    plan.errors.push(...collected.errors);
    plan.stairDefinitions = new Map();
    const owners = [
      config,
      ...(config.terrain ? [config.terrain] : []),
      ...(config.floors ?? []),
    ];
    const nonStairIds = new Set(
      owners
        .flatMap((owner) => [
          ...(owner === config && config.floors ? [] : [owner.id]),
          ...["walls", "roofs", "items", "zones", "guides", "paths"].flatMap((key) =>
            (Array.isArray(owner[key]) ? owner[key] : []).map(
              (object) => object.id,
            ),
          ),
        ])
        .filter(Boolean),
    );
    for (const { stair, floor } of plan.model?.stairs ?? []) {
      const fail = (message) =>
        plan.errors.push({
          category: "stair",
          id: stair.id,
          opening: stair,
          message,
        });
      if (
        stair.kind !== undefined &&
        !["flight", "landing"].includes(stair.kind)
      ) {
        fail(`Tipo de escada inválido: ${stair.kind}`);
        continue;
      }
      if (!stair.id) {
        fail("Escada sem id global");
        continue;
      }
      if (FloorPlanValidation.isReservedId(stair.id)) {
        fail(`ID reservado: ${stair.id}`);
        continue;
      }
      if (plan.roomDefinitions.has(stair.id) || nonStairIds.has(stair.id)) {
        fail(`ID global duplicado: ${stair.id}`);
        continue;
      }
      if (!floor) {
        fail(`Piso de escada desconhecido: ${stair.scope}`);
        continue;
      }
      const invalidKind = (stair.parts ?? []).find(
        (part) =>
          part.kind !== undefined && !["flight", "landing"].includes(part.kind),
      );
      if (invalidKind) {
        fail(`Tipo de parte de escada inválido: ${invalidKind.kind}`);
        continue;
      }
      const invalidPart = (stair.parts ?? []).find(
        (part) => part.id && FloorPlanValidation.isReservedId(part.id),
      );
      if (invalidPart) {
        fail(`Parte com ID reservado: ${invalidPart.id}`);
        continue;
      }
      plan.stairDefinitions.set(stair.id, stair);
      plan.roomDefinitions.set(stair.id, stair);
      plan.roomFloorConfigs.set(stair.id, floor);
    }

    const floors = config.floors ?? [config];
    floors.forEach((floor) => {
      (floor.rooms ?? []).forEach((room) => {
        plan.roomFloorConfigs.set(room.id, floor);
      });
    });

    plan.roomDefinitions.forEach((_room, id) => {
      const reference = FloorPlanRoomGeometry.createRoomReference(plan, id);
      plan.rooms.set(id, reference);
      plan.roomReferences.set(id, reference);
      plan.references.set(id, reference);
    });
    plan.registerGlobalPartReferences();
    plan.registerFloorReferences(config);
    plan.registerStaticGuideReferences(config);
    plan.registerStaticZoneReferences(config);
    FloorPlanReferenceGeometry.registerStaticItemReferences(plan, config);
    FloorPlanReferenceGeometry.registerWallReferences(plan, config);
    plan.registerRoofReferences(config);
    FloorPlanReferenceGeometry.registerSlabOpeningReferences(plan, config);
    plan.roomDefinitions.forEach((_room, id) => {
      try {
        FloorPlanRoomGeometry.getRoomGeometry(plan, id);
      } catch (error) {
        plan.invalidRoomIds.add(id);
        plan.errors.push({
          category: plan.stairDefinitions.has(id) ? "stair" : "room",
          id,
          opening: plan.roomDefinitions.get(id),
          message: error.message,
        });
      }
    });
    FloorPlanWalls.normalizeRoomWalls(plan, config);
    // Early item references expand items before independent walls are fully
    // normalized. Rebuild both caches once every reference is available.
    plan.itemRoomBoundsCache = new Map();
    plan.projectedItemGeometryCache = new WeakMap();
    plan.preparedItemLists = new WeakMap();
    plan.validateGlobalObjectIds(config);
  },

  validateGlobalObjectIds(plan, config) {
    plan.globalObjectIds = new Set([
      ...plan.roomDefinitions.keys(),
      ...(plan.partOwners?.keys() ?? []),
      ...(plan.walls?.keys() ?? []),
      ...(plan.independentWalls?.keys() ?? []),
    ]);
    plan.validZoneIds = new Set();
    const floorConfigs = config.floors ?? [config];
    const globalGuides = config.floors ? (config.guides ?? []) : [];
    globalGuides.forEach((guide) => {
      if (guide.id && FloorPlanValidation.isReservedId(guide.id)) {
        plan.errors.push({
          category: "guide",
          id: guide.id,
          opening: guide,
          message: `ID reservado: ${guide.id}`,
        });
      }
    });
    floorConfigs.forEach((floorConfig) => {
      if (floorConfig.id && FloorPlanValidation.isReservedId(floorConfig.id)) {
        plan.errors.push({
          category: "floor",
          id: floorConfig.id,
          opening: floorConfig,
          message: `ID reservado: ${floorConfig.id}`,
        });
      }
      (floorConfig.guides ?? []).forEach((guide) => {
        if (guide.id && FloorPlanValidation.isReservedId(guide.id)) {
          plan.errors.push({
            category: "guide",
            id: guide.id,
            opening: guide,
            message: `ID reservado: ${guide.id}`,
          });
        }
      });
    });
    const globalZones = config.floors ? (config.zones ?? []) : [];
    [
      ...globalZones,
      ...floorConfigs.flatMap((floorConfig) => floorConfig.zones ?? []),
    ].forEach((zone) => {
      if (!zone.id) {
        plan.errors.push({
          category: "zone",
          opening: zone,
          message: "Zona sem id global",
        });
      } else if (FloorPlanValidation.isReservedId(zone.id)) {
        plan.errors.push({
          category: "zone",
          id: zone.id,
          opening: zone,
          message: `ID reservado: ${zone.id}`,
        });
      } else if (plan.globalObjectIds?.has(zone.id)) {
        plan.errors.push({
          category: "zone",
          id: zone.id,
          opening: zone,
          message: `ID global duplicado: ${zone.id}`,
        });
      } else {
        plan.globalObjectIds.add(zone.id);
        plan.validZoneIds.add(zone.id);
      }
    });
    floorConfigs.forEach((floorConfig) => {
      [
        ...FloorPlanItems.items(plan, floorConfig, { includeProjected: false }),
        ...FloorPlanOpenings.forFloor(plan, floorConfig),
      ].forEach((object) => {
        if (!object.id) return;
        if (FloorPlanValidation.isReservedId(object.id)) {
          plan.errors.push({
            category: "object",
            id: object.id,
            opening: object,
            message: `ID reservado: ${object.id}`,
          });
        } else if (plan.globalObjectIds?.has(object.id)) {
          plan.errors.push({
            category: "object",
            id: object.id,
            opening: object,
            message: `ID global duplicado: ${object.id}`,
          });
        } else {
          plan.globalObjectIds.add(object.id);
        }
      });
    });
  },

  visibleZones(_plan, config, floorConfig) {
    const globalZones = config.floors ? (config.zones ?? []) : [];
    return [...globalZones, ...(floorConfig.zones ?? [])];
  },

  visibleGuides(_plan, config, floorConfig) {
    const globalGuides = config.floors ? (config.guides ?? []) : [];
    return [...globalGuides, ...(floorConfig.guides ?? [])];
  },
};

window.FloorPlanReferences = FloorPlanReferences;
