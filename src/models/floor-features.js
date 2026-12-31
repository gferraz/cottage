const FloorPlanFloorFeatures = {
  prepareFloorFeatures(plan, floorConfig) {
    const errors = [];
    const items = [];
    const openings = [];
    const scoped = FloorPlanGeometry.inContext(plan, {
      floorZ: Number(floorConfig.z0 ?? 0),
      floorX: plan.resolve(floorConfig.x0 ?? 0),
      floorY: plan.resolve(floorConfig.y0 ?? 0),
      floorId: floorConfig.id ?? null,
    });
    (floorConfig.zones ?? []).forEach((zone, index) => {
      try {
        scoped.normalizeGeometry(zone);
      } catch (error) {
        errors.push({
          index,
          opening: zone,
          category: "zone",
          message: error.message,
        });
      }
    });
    FloorPlanItems.items(scoped, floorConfig).forEach((item, index) => {
      try {
        const resolvedItem = scoped.resolveItemType(item);
        const geometry = scoped.normalizeGeometry(resolvedItem);
        const subordinate =
          item[FloorPlanItems.chairSource] ||
          item[FloorPlanItems.nightstandSource] ||
          item[FloorPlanItems.recamierSource];
        const parentItem =
          item[FloorPlanItems.chairSource]?.table ??
          item[FloorPlanItems.nightstandSource]?.bed ??
          item[FloorPlanItems.recamierSource]?.bed;
        const sourceFloor =
          item[FloorPlanItems.projectedSourceFloor] ??
          parentItem?.[FloorPlanItems.projectedSourceFloor];
        items.push({
          ...resolvedItem,
          ...geometry,
          ...(sourceFloor ? { sourceFloorId: sourceFloor.id } : {}),
          ...(parentItem?.sourceRoomId != null
            ? { sourceRoomId: parentItem.sourceRoomId }
            : {}),
          ...(parentItem?.id
            ? { visibilityParentId: String(parentItem.id) }
            : {}),
          ...(subordinate ? { isSubordinateItem: true } : {}),
        });
      } catch (error) {
        errors.push({
          index,
          opening: item,
          category: "item",
          message: error.message,
        });
      }
    });
    [...FloorPlanOpenings.forFloor(scoped, floorConfig)].forEach(
      (opening, index) => {
        if (scoped.isVerticalOpening(opening)) return;
        try {
          openings.push(scoped.normalizeOpening(opening));
        } catch (error) {
          errors.push({
            index,
            opening,
            category:
              opening.type === "door"
                ? "door"
                : opening.type === "window"
                  ? "window"
                  : "opening",
            message: error.message,
          });
        }
      },
    );
    return { errors, items, openings };
  },

  prepareGlobalLists(plan, config, floorFeatures = null) {
    const floors = config.floors ?? [{ id: null, label: null, ...config }];
    const itemSourceFloors = new Map();
    floors.forEach((floor) =>
      (floor.items ?? []).forEach((item) => itemSourceFloors.set(item, floor)),
    );
    plan.allStairs = (plan.model?.stairs ?? [])
      .filter(({ stair }) => plan.stairDefinitions?.get(stair.id) === stair)
      .map(({ stair, floor, floorId, floorLabel }) => ({
        id: stair.id,
        label: stair.label || stair.id,
        stair,
        floor,
        floorId,
        floorLabel,
        reference: plan.roomReferences.get(stair.id),
      }));
    plan.allRooms = [...plan.roomDefinitions.entries()]
      .filter(([id]) => !plan.stairDefinitions?.has(id))
      .map(([id, room]) => {
        const floor = floors.find((floorConfig) =>
          (floorConfig.rooms ?? []).includes(room),
        );
        const reference = plan.roomReferences.get(id);
        return {
          id,
          label: room.label || id,
          floorId: floor?.id,
          floorLabel: floor?.label,
          visible: room.visible,
          reference,
        };
      });
    plan.allItems = [];
    plan.allOpenings = [];
    plan.allWindows = [];
    plan.allRoofs = [];
    const globalRoofs = config.floors ? (config.roofs ?? []) : [];
    globalRoofs.forEach((roof) => {
      const baseDefinition = roof.base ?? roof;
      const floor = FloorPlanRoofGeometry.floorForRoof(
        plan,
        roof,
        baseDefinition,
      );
      plan.allRoofs.push({
        ...roof,
        floorId: floor?.id ?? null,
        floorLabel: floor?.label ?? null,
      });
    });
    floors.forEach((floorConfig) => {
      const scoped = FloorPlanGeometry.inContext(plan, {
        floorZ: Number(floorConfig.z0 ?? 0),
        floorX: plan.resolve(floorConfig.x0 ?? 0),
        floorY: plan.resolve(floorConfig.y0 ?? 0),
        floorId: floorConfig.id ?? null,
      });
      (floorConfig.roofs ?? []).forEach((roof) => {
        plan.allRoofs.push({
          ...roof,
          floorId: floorConfig.id,
          floorLabel: floorConfig.label,
        });
      });
      const features =
        floorFeatures?.get(floorConfig) ??
        (config.floors ? undefined : floorFeatures?.get(config)) ??
        this.prepareFloorFeatures(plan, floorConfig);
      features.items.forEach((item) => {
        const sourceFloor = itemSourceFloors.get(item);
        plan.allItems.push({
          ...item,
          floorId: floorConfig.id,
          sourceFloorId: item.sourceFloorId ?? sourceFloor?.id ?? floorConfig.id,
          floorLabel: floorConfig.label,
        });
      });
      features.openings.forEach((feature) => {
        const target =
          feature.type === "window" ? plan.allWindows : plan.allOpenings;
        target.push({
          ...feature,
          floorId: floorConfig.id,
          floorLabel: floorConfig.label,
        });
        try {
          const transom = FloorPlanOpenings.transomForDoor(scoped, feature);
          if (transom)
            plan.allWindows.push({
              ...transom,
              floorId: floorConfig.id,
              floorLabel: floorConfig.label,
            });
        } catch {
          // Validation and rendering record the error with its source data.
        }
      });
    });
  },
};

window.FloorPlanFloorFeatures = FloorPlanFloorFeatures;
