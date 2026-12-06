// Prepare one project revision independently of any rendered view.
const FloorPlanProject = {
  prepare(plan, source, { coordinateAdapter } = {}) {
    const model = FloorPlanModel.fromConfig(source, coordinateAdapter);
    const config = model.config;
    model.cartesianSite = config.site_coordinate_system === "cartesian";
    plan.preparedProject = null;
    plan.model = model;
    plan.currentConfig = config;
    plan.currentFloorHeight ??= 0;
    plan.partReferenceStack ??= [];
    for (const key of ["references", "rooms", "roomReferences", "roomDefinitions",
      "roomGeometryCache", "partOwners"]) plan[key] ??= new Map();
    for (const key of ["roomGeometryStack", "globalObjectIds", "validZoneIds", "invalidRoomIds"])
      plan[key] ??= new Set();
    plan.errors = [];
    plan.warnings = model.warnings;
    plan.itemTypes = { ...(plan.catalog.items ?? {}), ...(config["item-types"] ?? {}) };
    plan.prepareRoomReferences(config);
    // Temporary bridge for migrated site coordinates while the model still
    // renders its historical X axis. Remove when the model becomes Cartesian.
    if (config.site_coordinate_system === "cartesian" && model.coordinateFrame === "legacy") {
      if (config.building?.position) {
        config.building.position.x = -Number(config.building.position.x) - plan.buildingReferenceBounds().width;
      }
      const grid = config.terrain?.grading?.grid;
      if (grid) {
        const corners = config.terrain.boundary_order.map(id => config.terrain.corners[id]);
        const frontLength = FloorPlanTerrainGeometry.cadastralFrame(corners).length;
        grid.x = grid.x.map(value => typeof value === "number" ? value + frontLength : `(${value}) + ${frontLength}`);
      }
      delete config.site_coordinate_system;
    }
    if (config.terrain?.grading?.grid) config.terrain.grading = FloorPlanTerrainGeometry.resolveGrid(plan, config.terrain.grading);
    for (const { stair } of model.stairs) {
      if (!FloorPlanStairPath.isPath(stair) || plan.invalidRoomIds.has(stair.id)) continue;
      const flights = plan.getRoomGeometry(stair.id).normalizedParts.filter(part => part.kind === 'flight');
      const rises = flights.map(part => FloorPlanGeometry.stairSteps(part).rise);
      if (rises.some(rise => Math.abs(rise - rises[0]) > 1e-7)) plan.warnings.push({
        code: 'stair-path-risers', path: stair.id,
        message: `Escada ${stair.id}: os lances têm alturas de espelho diferentes (${flights.map((part, i) => `${part.id}: ${(rises[i] * 100).toFixed(2)} cm`).join('; ')}). Ajuste as cotas ou risers para uniformizar.`,
      });
    }
    const floorFeatures = new Map(model.floors.map((floor) =>
      [floor, FloorPlanFloorFeatures.prepareFloorFeatures(plan, floor)]));
    const floorErrors = new Map([...floorFeatures].map(([floor, features]) => [floor, features.errors]));
    FloorPlanFloorFeatures.prepareGlobalLists(plan, config, floorFeatures);
    FloorPlanRoomArea.prepareNetAreas(plan);
    plan.allPaths = config.paths === undefined ? [] : FloorPlanPaths.prepare(plan, config.paths);
    plan.allSlabs = FloorPlanSlabs.collect(plan);
    FloorPlanHeadroom.prepare(plan);
    FloorPlanCommunications.prepare(plan);
    const stairParts = [...plan.allRooms, ...(plan.allStairs ?? [])].filter((room) => !plan.invalidRoomIds.has(room.id))
      .flatMap((room) => plan.getRoomGeometry(room.id).normalizedParts);
    plan.stairConnectivity = FloorPlanStairConnectivity.analyze(stairParts, model.floors);
    plan.stairSourceLayers = FloorPlanStairHeadroom.sourceLayers(plan);
    plan.derivedZones = FloorPlanStairAccess.generate(plan.stairConnectivity,
      { depth: config.stair_access_depth ?? 1.2 });
    const overheadSurfaces = [...FloorPlanRoofGeometry.intersectingSurfaces(plan),
      ...FloorPlanHeadroomAnalysis.slabSurfaces(plan.allSlabs)];
    const floorRegions = FloorPlanStairHeadroom.floorRegions(plan.allRooms
      .filter(room => !plan.invalidRoomIds.has(room.id))
      .map(room => ({ floorId: room.floorId, parts: plan.getRoomGeometry(room.id).normalizedParts })));
    plan.stairHeadroomResults = FloorPlanStairHeadroom.analyze(stairParts, model.floors, overheadSurfaces, floorRegions);
    plan.stairAboveHeadroom = FloorPlanStairHeadroom.above(stairParts, overheadSurfaces);
    plan.preparedProject = {
      model,
      references: new Map(plan.references),
      rooms: new Map(plan.rooms),
      errors: [...plan.errors],
      warnings: model.warnings,
      floorErrors,
      analyses: {
        slabs: plan.allSlabs, headroom: plan.headroomResults,
        communications: plan.communicationResults, stairConnectivity: plan.stairConnectivity,
        stairSourceLayers: plan.stairSourceLayers, stairHeadroom: plan.stairHeadroomResults,
        stairAboveHeadroom: plan.stairAboveHeadroom, derivedZones: plan.derivedZones,
      },
    };
    return plan.preparedProject;
  },

  restoreReferences(plan) {
    const prepared = plan.preparedProject;
    for (const key of ["references", "rooms"]) {
      plan[key].clear();
      prepared[key].forEach((value, id) => plan[key].set(id, value));
    }
  },

  viewErrors(prepared, floor, showAllFloors) {
    // Visible features still report detailed errors through their renderer.
    // Reuse validation for inactive floors without duplicating those messages.
    return [...prepared.errors, ...(!showAllFloors
      ? [...prepared.floorErrors].flatMap(([candidate, errors]) => candidate === floor ? [] : errors)
      : [])];
  },
};

window.FloorPlanProject = FloorPlanProject;
