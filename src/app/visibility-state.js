// Visibility decisions and JSON defaults live outside DOM-facing controls.
const FloorPlanVisibilityState = {
  itemVisibilityId(item, index = 0) {
    const parent =
      item?.[FloorPlanItems.chairSource]?.table ??
      item?.[FloorPlanItems.nightstandSource]?.bed ??
      item?.[FloorPlanItems.recamierSource]?.bed;
    const ownerId = parent?.id ?? item?.visibilityParentId ?? item?.id;
    if (ownerId != null && String(ownerId).trim()) return `item:${ownerId}`;
    const floorId = String(item?.sourceFloorId ?? item?.floorId ?? "");
    return `item:${floorId}:generated-${index}`;
  },

  itemVisible(plan, itemId, floorId) {
    return (
      this.itemFloorVisible(plan, floorId) &&
      plan.visibilityTreeState?.[itemId] !== false
    );
  },

  visibleFloors(plan, config = plan.currentConfig) {
    const floors = config?.floors ?? [config];
    return floors.filter((floor) =>
      plan.selectedFloorIds
        ? plan.selectedFloorIds.has(String(floor.id))
        : plan.showAllFloors || floor.id === plan.currentFloorId,
    );
  },

  visibleStairs(plan) {
    return (plan.allStairs ?? []).filter(
      (entry) =>
        !plan.hiddenStairs?.has(entry.id) &&
        !plan.invalidRoomIds?.has(entry.id),
    );
  },

  itemFloorVisible(plan, floorId) {
    const id = String(floorId ?? "");
    return (
      !plan.hiddenItemFloorIds?.has(id) &&
      (!plan.selectedFloorIds || plan.selectedFloorIds.has(id))
    );
  },

  pathVisible(plan, path) {
    return !plan.hiddenPaths?.has(path.id) &&
      !(path.type === "fence" && plan.hiddenTerrainWallIds?.has(path.id));
  },

  terrainWalls(plan) {
    return [
      ...(plan.independentWalls?.values() ?? []),
      ...(plan.allPaths ?? []).filter((path) => path.type === "fence"),
    ].filter((wall) => wall.terrainOwned || wall.type === "fence");
  },

  terrainWallVisible(plan, wall) {
    return wall.type === "fence"
      ? this.pathVisible(plan, wall) && !plan.hiddenTerrainWallIds?.has(wall.id)
      : !plan.hiddenTerrainWallIds?.has(wall.id);
  },

  reset(plan) {
    plan.collapsedVisibilityGroups = new Set();
    plan.expandedVisibilityGroups = new Set();
    plan.visibilityTreeDisclosureState = {};
    plan.collapsedProjectionDetails = new Set();
    const floors = plan.currentConfig.floors ?? [plan.currentConfig];
    plan.selectedFloorIds = new Set(
      floors
        .filter((floor) => floor.visible !== false)
        .map((floor) => String(floor.id)),
    );
    plan.showAllFloors = plan.selectedFloorIds.size !== 1;
    plan.showTerrain = Boolean(plan.currentConfig.terrain);
    plan.hiddenRoofs = new Set(
      plan.allRoofs
        .filter((roof) => roof.visible === false)
        .map((roof) => roof.id),
    );
    plan.showRoofs = plan.allRoofs.some(
      (roof) => !plan.hiddenRoofs.has(roof.id),
    );
    plan.hiddenStairs = new Set(
      (plan.allStairs ?? [])
        .filter((entry) => entry.stair.visible === false)
        .map((entry) => entry.id),
    );
    plan.hiddenItemFloorIds = new Set();
    plan.hiddenPaths = new Set(
      (plan.allPaths ?? [])
        .filter((path) => path.visible === false)
        .map((path) => path.id),
    );
    plan.hiddenTerrainWallIds = new Set(
      this.terrainWalls(plan)
        .filter((wall) => wall.visible === false)
        .map((wall) => wall.id),
    );
    plan.hiddenSlabs = new Set(
      (plan.allSlabs ?? [])
        .filter((slab) => slab.visible === false)
        .map((slab) => slab.key),
    );
  },
};

window.FloorPlanVisibilityState = FloorPlanVisibilityState;
