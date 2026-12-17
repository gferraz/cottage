// Prepare one project revision independently of any rendered view.
const FloorPlanProject = {
  prepare(plan, source, { coordinateAdapter } = {}) {
    const measure = (name, callback) => {
      const start = performance.now();
      try {
        return callback();
      } finally {
        console.info(
          `[floor-plan prepare] ${name}: ${(performance.now() - start).toFixed(2)} ms`,
        );
      }
    };
    const model = measure("normalização do modelo", () =>
      FloorPlanModel.fromConfig(source, coordinateAdapter),
    );
    const config = model.config;
    plan.preparedProject = null;
    plan.headroomRequest = (plan.headroomRequest ?? 0) + 1;
    plan.headroomResults = new Map();
    plan.stairHeadroomResults = [];
    if (plan.headroomSwitch) {
      plan.headroomSwitch.checked = false;
      plan.headroomSwitch.disabled = false;
      plan.headroomSwitch.removeAttribute("aria-busy");
      const status = plan.headroomSwitch
        .closest(".visibility-switch")
        ?.querySelector("[data-headroom-status]");
      if (status) status.textContent = "";
    }
    plan.root?.classList.add("hide-headroom");
    if (plan.planLayoutSection) plan.planLayoutSection.open = true;
    if (plan.elevationsSection) plan.elevationsSection.open = false;
    if (plan.facade3dSection) plan.facade3dSection.open = false;
    plan.facadesDirty = true;
    plan.facade3dActivated = false;
    plan.facade3dObserver?.disconnect();
    plan.facade3dLayer?._threeRenderer?.dispose?.();
    if (plan.facade3dLayer) {
      plan.facade3dLayer._threeRenderer = null;
      plan.facade3dLayer.replaceChildren();
    }
    plan.model = model;
    plan.currentConfig = config;
    plan.currentFloorHeight ??= 0;
    plan.partReferenceStack ??= [];
    for (const key of [
      "references",
      "rooms",
      "roomReferences",
      "roomDefinitions",
      "roomGeometryCache",
      "partOwners",
    ])
      plan[key] ??= new Map();
    for (const key of [
      "roomGeometryStack",
      "globalObjectIds",
      "validZoneIds",
      "invalidRoomIds",
    ])
      plan[key] ??= new Set();
    plan.errors = [];
    plan.warnings = model.warnings;
    const rejectUnsupportedBayRoofClearance = (roof) => {
      if (roof.type === "bay-hipped" && Object.hasOwn(roof, "clearance")) {
        plan.errors.push({
          category: "roof",
          id: roof.id,
          opening: roof,
          message: "Remova clearance da cobertura; use z0 para definir a cota.",
        });
      }
    };
    (source.roofs ?? []).forEach(rejectUnsupportedBayRoofClearance);
    for (const floor of source.floors ?? [source]) {
      (floor.roofs ?? []).forEach(rejectUnsupportedBayRoofClearance);
      for (const room of floor.rooms ?? []) {
        if (
          room.type === "bay-window" &&
          room.roof &&
          typeof room.roof === "object" &&
          Object.hasOwn(room.roof, "clearance")
        ) {
          plan.errors.push({
            category: "roof",
            id: room.id,
            opening: room,
            message:
              "Remova clearance da cobertura; use z0 para definir a cota.",
          });
        }
      }
    }
    plan.itemTypes = {
      ...(plan.catalog.items ?? {}),
      ...(config["item-types"] ?? {}),
    };
    measure("referências e geometria-base", () => {
      plan.prepareRoomReferences(config);
      FloorPlanReferenceGeometry.registerTerrainCornerReferences(plan, config);
    });
    FloorPlanBayWindow.resolveLegacyRoofElevations(plan, config);
    if (
      model.coordinateSystem === "legacy" &&
      model.coordinateFrame === "cartesian" &&
      !FloorPlanCoordinates.readState(source).normalized
    ) {
      FloorPlanLegacyCoordinateReflection.prepareSitePlacement(plan, config);
    }
    if (config.terrain?.grading?.grid)
      config.terrain.grading = FloorPlanTerrainGeometry.resolveGrid(
        plan,
        config.terrain.grading,
      );
    measure("validação da geometria dos lances", () => {
      for (const { stair } of model.stairs) {
        if (
          !FloorPlanStairPath.isPath(stair) ||
          plan.invalidRoomIds.has(stair.id)
        )
          continue;
        const flights = plan
          .getRoomGeometry(stair.id)
          .normalizedParts.filter((part) => part.kind === "flight");
        const rises = flights.map(
          (part) => FloorPlanGeometry.stairSteps(part).rise,
        );
        if (rises.some((rise) => Math.abs(rise - rises[0]) > 1e-7))
          plan.warnings.push({
            code: "stair-path-risers",
            path: stair.id,
            message: `Escada ${stair.id}: os lances têm alturas de espelho diferentes (${flights.map((part, i) => `${part.id}: ${(rises[i] * 100).toFixed(2)} cm`).join("; ")}). Ajuste as cotas ou risers para uniformizar.`,
          });
      }
    });
    const floorFeatures = measure(
      "itens, aberturas e zonas",
      () =>
        new Map(
          model.floors.map((floor) => [
            floor,
            FloorPlanFloorFeatures.prepareFloorFeatures(plan, floor),
          ]),
        ),
    );
    const floorErrors = new Map(
      [...floorFeatures].map(([floor, features]) => [floor, features.errors]),
    );
    measure("listas, áreas, caminhos e lajes", () => {
      FloorPlanFloorFeatures.prepareGlobalLists(plan, config, floorFeatures);
      FloorPlanRoomArea.prepareNetAreas(plan);
      plan.allPaths =
        config.paths === undefined
          ? []
          : FloorPlanPaths.prepare(plan, config.paths);
      plan.allSlabs = FloorPlanSlabs.collect(plan);
    });
    measure("comunicações entre cômodos", () =>
      FloorPlanCommunications.prepare(plan),
    );
    const stairParts = measure("coleta das partes de escada", () =>
      [...plan.allRooms, ...(plan.allStairs ?? [])]
        .filter((room) => !plan.invalidRoomIds.has(room.id))
        .flatMap((room) => plan.getRoomGeometry(room.id).normalizedParts),
    );
    measure("conectividade e zonas de acesso das escadas", () => {
      plan.stairConnectivity = FloorPlanStairConnectivity.analyze(
        stairParts,
        model.floors,
      );
      plan.stairSourceLayers = FloorPlanStairHeadroom.sourceLayers(plan);
      plan.derivedZones = FloorPlanStairAccess.generate(
        plan.stairConnectivity,
        {
          depth: config.stair_access_depth ?? 1.2,
        },
      );
    });
    const overheadSurfaces = measure("coleta de superfícies superiores", () => [
      ...FloorPlanRoofGeometry.intersectingSurfaces(plan),
      ...FloorPlanHeadroomAnalysis.slabSurfaces(plan.allSlabs),
    ]);
    plan.stairAboveHeadroom = measure("alturas de degraus", () =>
      FloorPlanStairHeadroom.above(stairParts, overheadSurfaces),
    );
    plan.heightAnalysisContext = { stairParts, overheadSurfaces };
    plan.heightAnalysisReady = false;
    plan.preparedProject = {
      model,
      references: new Map(plan.references),
      rooms: new Map(plan.rooms),
      errors: [...plan.errors],
      warnings: model.warnings,
      floorErrors,
      analyses: {
        slabs: plan.allSlabs,
        headroom: plan.headroomResults,
        communications: plan.communicationResults,
        stairConnectivity: plan.stairConnectivity,
        stairSourceLayers: plan.stairSourceLayers,
        stairHeadroom: plan.stairHeadroomResults,
        stairAboveHeadroom: plan.stairAboveHeadroom,
        derivedZones: plan.derivedZones,
      },
    };
    return plan.preparedProject;
  },

  prepareHeightAnalysis(plan) {
    if (plan.heightAnalysisReady) return plan.headroomResults;
    const startedAt = performance.now();
    const context = plan.heightAnalysisContext;
    const floorRegions = FloorPlanStairHeadroom.floorRegions(
      plan.allRooms
        .filter((room) => !plan.invalidRoomIds.has(room.id))
        .map((room) => ({
          floorId: room.floorId,
          parts: plan.getRoomGeometry(room.id).normalizedParts,
        })),
    );
    const stairResults = FloorPlanStairHeadroom.analyze(
      context.stairParts,
      plan.model.floors,
      context.overheadSurfaces,
      floorRegions,
    );
    FloorPlanHeadroom.prepare(plan);
    plan.stairHeadroomResults.splice(
      0,
      plan.stairHeadroomResults.length,
      ...stairResults,
    );
    plan.preparedProject.analyses.headroom = plan.headroomResults;
    plan.preparedProject.analyses.stairHeadroom = plan.stairHeadroomResults;
    plan.heightAnalysisReady = true;
    const duration = performance.now() - startedAt;
    console.info(
      `[floor-plan timing] análise de pé-direito sob demanda: ${duration.toFixed(2)} ms`,
    );
    window.FloorPlanSession?.record?.(
      "análise de pé-direito sob demanda",
      duration,
    );
    return plan.headroomResults;
  },

  restoreReferences(plan) {
    const prepared = plan.preparedProject;
    for (const key of ["references", "rooms"]) {
      plan[key].clear();
      prepared[key].forEach((value, id) => {
        plan[key].set(id, value);
      });
    }
  },

  viewErrors(prepared, floor, showAllFloors) {
    // Visible features still report detailed errors through their renderer.
    // Reuse validation for inactive floors without duplicating those messages.
    return [
      ...prepared.errors,
      ...(!showAllFloors
        ? [...prepared.floorErrors].flatMap(([candidate, errors]) =>
            candidate === floor ? [] : errors,
          )
        : []),
    ];
  },
};

window.FloorPlanProject = FloorPlanProject;
