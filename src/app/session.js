const FloorPlanSession = {
  measurements: [],
  visibilityStorageKey: "floor-plan-visibility-v1",
  presentationStorageKey: "floor-plan-3d-presentation-v1",
  projectionDetails: [
    "floor-plan-section",
    "secondary-facade-section",
    "facade-3d-section",
    "technical-section",
  ],
  visibilityKey(plan) {
    const config = plan.currentConfig ?? {};
    const identity = config.id ?? config.title ?? config.name ?? "default";
    return `${window.location.pathname}:${identity}`;
  },
  read3dPresentation(plan) {
    try {
      const all = JSON.parse(
        window.sessionStorage.getItem(this.presentationStorageKey) || "{}",
      );
      const state = all[this.visibilityKey(plan)];
      if (!state || typeof state !== "object") return false;
      if (state.camera && typeof state.camera === "object")
        plan.facade3dCamera = { ...plan.facade3dCamera, ...state.camera };
      if (typeof state.season === "string") plan.solarSeason = state.season;
      if (typeof state.time === "string") plan.solarTime = state.time;
      if (typeof state.sunlightEnabled === "boolean")
        plan.sunlightEnabled = state.sunlightEnabled;
      return true;
    } catch {
      return false;
    }
  },
  save3dPresentation(plan) {
    try {
      const all = JSON.parse(
        window.sessionStorage.getItem(this.presentationStorageKey) || "{}",
      );
      all[this.visibilityKey(plan)] = {
        camera: plan.facade3dCamera,
        season: plan.solarSeason,
        time: plan.solarTime,
        sunlightEnabled: plan.sunlightEnabled !== false,
      };
      window.sessionStorage.setItem(
        this.presentationStorageKey,
        JSON.stringify(all),
      );
    } catch {
      // The view remains usable when session storage is unavailable.
    }
  },
  readVisibility(plan) {
    try {
      const all = JSON.parse(
        window.localStorage.getItem(this.visibilityStorageKey) || "{}",
      );
      const state = all[this.visibilityKey(plan)];
      if (!state || typeof state !== "object") return false;
      const floors = new Set(
        (plan.currentConfig?.floors ?? [plan.currentConfig]).map((floor) =>
          String(floor.id),
        ),
      );
      plan.selectedFloorIds = new Set(
        (state.floors ?? []).filter((id) => floors.has(String(id))),
      );
      plan.showAllFloors = plan.selectedFloorIds.size !== 1;
      const ids = (entries) => new Set(entries.map((entry) => entry.id));
      const roofs = ids(plan.allRoofs ?? []);
      const stairs = ids(plan.allStairs ?? []);
      const itemFloors = new Set(
        FloorPlanVisibilityControls.itemFloorIds(plan),
      );
      const paths = new Set((plan.allPaths ?? []).map((path) => path.id));
      const terrainWalls = new Set(
        FloorPlanVisibilityControls.terrainWalls(plan).map((wall) => wall.id),
      );
      const slabs = new Set((plan.allSlabs ?? []).map((slab) => slab.key));
      plan.hiddenRoofs = new Set(
        (state.hiddenRoofs ?? [...(plan.hiddenRoofs ?? [])]).filter((id) =>
          roofs.has(id),
        ),
      );
      plan.showRoofs =
        roofs.size > 0 && [...roofs].some((id) => !plan.hiddenRoofs.has(id));
      if (typeof state.showTerrain === "boolean")
        plan.showTerrain = state.showTerrain;
      plan.hiddenStairs = new Set(
        (state.hiddenStairs ?? [...(plan.hiddenStairs ?? [])]).filter((id) =>
          stairs.has(id),
        ),
      );
      plan.hiddenItemFloorIds = new Set(
        (state.hiddenItems ?? [...(plan.hiddenItemFloorIds ?? [])]).filter(
          (id) => itemFloors.has(String(id)),
        ),
      );
      plan.hiddenPaths =
        state.hiddenPaths === undefined
          ? new Set([...(plan.hiddenPaths ?? [])].filter((id) => paths.has(id)))
          : new Set(state.hiddenPaths.filter((id) => paths.has(id)));
      plan.hiddenTerrainWallIds = new Set(
        (state.hiddenTerrainWalls ?? [...(plan.hiddenTerrainWallIds ?? [])]).filter(
          (id) => terrainWalls.has(id),
        ),
      );
      plan.hiddenSlabs = new Set(
        (state.hiddenSlabs ?? [...(plan.hiddenSlabs ?? [])]).filter((key) =>
          slabs.has(key),
        ),
      );
      plan.collapsedVisibilityGroups = new Set(
        state.collapsedVisibilityGroups ?? [],
      );
      plan.visibilityTreeState =
        state.visibilityTreeState && typeof state.visibilityTreeState === "object"
          ? { ...state.visibilityTreeState }
          : undefined;
      plan.visibilityTreeDisclosureState =
        state.visibilityTreeDisclosureState &&
        typeof state.visibilityTreeDisclosureState === "object"
          ? { ...state.visibilityTreeDisclosureState }
          : {};
      plan.expandedVisibilityGroups = new Set(
        state.expandedVisibilityGroups ?? [],
      );
      plan.collapsedProjectionDetails = new Set(
        state.collapsedProjectionDetails ?? [],
      );
      return true;
    } catch {
      return false;
    }
  },
  saveVisibility(plan) {
    try {
      const all = JSON.parse(
        window.localStorage.getItem(this.visibilityStorageKey) || "{}",
      );
      all[this.visibilityKey(plan)] = {
        floors: [...(plan.selectedFloorIds ?? [])],
        hiddenRoofs: [...(plan.hiddenRoofs ?? [])],
        hiddenStairs: [...(plan.hiddenStairs ?? [])],
        hiddenItems: [...(plan.hiddenItemFloorIds ?? [])],
        visibilityTreeState: plan.visibilityTreeState,
        visibilityTreeDisclosureState:
          plan.visibilityTreeDisclosureState ?? {},
        hiddenPaths: [...(plan.hiddenPaths ?? [])],
        hiddenTerrainWalls: [...(plan.hiddenTerrainWallIds ?? [])],
        showTerrain: plan.showTerrain,
        hiddenSlabs: [...(plan.hiddenSlabs ?? [])],
        collapsedVisibilityGroups: [...(plan.collapsedVisibilityGroups ?? [])],
        expandedVisibilityGroups: [...(plan.expandedVisibilityGroups ?? [])],
        collapsedProjectionDetails: [
          ...(plan.collapsedProjectionDetails ?? []),
        ],
      };
      window.localStorage.setItem(
        this.visibilityStorageKey,
        JSON.stringify(all),
      );
    } catch {
      // Storage can be unavailable in private browsing or restricted contexts.
    }
  },
  initializeVisibility(plan) {
    plan.resetVisibility();
    this.readVisibility(plan);
  },
  restoreProjectionDetails(plan) {
    const collapsed = plan.collapsedProjectionDetails ?? new Set();
    for (const id of this.projectionDetails) {
      const details = document.getElementById(id);
      if (!details) continue;
      details.open = !collapsed.has(id);
      if (!details.dataset.projectionStateBound) {
        details.dataset.projectionStateBound = "true";
        details.addEventListener("toggle", () => {
          plan.collapsedProjectionDetails ??= new Set();
          if (details.open) plan.collapsedProjectionDetails.delete(id);
          else plan.collapsedProjectionDetails.add(id);
          this.saveVisibility(plan);
        });
      }
    }
  },
  measure(name, callback) {
    const start = performance.now();
    try {
      return callback();
    } finally {
      const duration = performance.now() - start;
      if (typeof performance.measure === "function") {
        performance.measure(`floor-plan:${name}`, {
          start,
          duration,
          detail: { section: name },
        });
      }
      this.measurements.push({ name, duration });
      if (this.measurements.length > 100) this.measurements.shift();
      console.info(`[floor-plan timing] ${name}: ${duration.toFixed(2)} ms`);
    }
  },
  record(name, duration) {
    this.measurements.push({ name, duration });
    if (this.measurements.length > 100) this.measurements.shift();
  },
  selectFloor(plan, id) {
    const floors = plan.currentConfig?.floors;
    if (!Array.isArray(floors)) return plan;
    const all = id === "__all_floors__";
    const index = floors.findIndex(
      (floor) => String(floor.id) === String(all ? plan.currentFloorId : id),
    );
    if (!all && index < 0) return plan;
    return plan.renderView({
      activeFloor: Math.max(0, index),
      showAllFloors: all,
      visibilityOnly: true,
    });
  },

  selectFloors(plan, ids) {
    const floors = plan.currentConfig?.floors;
    if (!Array.isArray(floors)) return plan;
    const selected = floors.filter((floor) => ids.includes(floor.id));
    const index = selected.length ? floors.indexOf(selected[0]) : 0;
    return plan.renderView({
      activeFloor: index,
      selectedFloorIds: selected.map((floor) => floor.id),
      visibilityOnly: true,
    });
  },

  setFloorSelection(plan, selectedFloorIds, activeFloor = null) {
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig];
    const selected = new Set(selectedFloorIds);
    const index = Number.isInteger(activeFloor)
      ? activeFloor
      : Math.max(
          0,
          floors.findIndex((floor) => selected.has(String(floor.id))),
        );
    const result = plan.renderView({
      activeFloor: index,
      selectedFloorIds: selected,
      showAllFloors: selected.size !== 1,
      visibilityOnly: true,
    });
    this.saveVisibility(plan);
    return result;
  },

  toggleFloor(plan, id, checked) {
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig];
    const selected = new Set(
      plan.visibleFloors().map((floor) => String(floor.id)),
    );
    if (id === "__all_floors__") {
      plan.showRoofs = checked;
      plan.showTerrain = Boolean(plan.currentConfig?.terrain) && checked;
      plan.hiddenRoofs = new Set(
        checked ? [] : (plan.allRoofs ?? []).map((roof) => roof.id),
      );
      plan.hiddenStairs = new Set(
        checked ? [] : (plan.allStairs ?? []).map((stair) => stair.id),
      );
      plan.hiddenPaths = new Set(
        checked ? [] : (plan.allPaths ?? []).map((path) => path.id),
      );
      plan.hiddenTerrainWallIds = new Set(
        checked
          ? []
          : FloorPlanVisibilityControls.terrainWalls(plan).map(
              (wall) => wall.id,
            ),
      );
      selected.clear();
      (checked ? floors : []).forEach((floor) => {
        selected.add(String(floor.id));
      });
    } else if (checked) selected.add(String(id));
    else selected.delete(String(id));
    const result = FloorPlanSession.setFloorSelection(plan, selected);
    FloorPlanVisibilityControls.updateTerrainVisibility(plan);
    FloorPlanVisibilityControls.updateTerrainWallVisibility(plan);
    plan.observeFacade3D();
    return result;
  },

  load(
    plan,
    config,
    { preservePresentation = false, sourceFilename = "" } = {},
  ) {
    this.measure("preparo do projeto", () => plan.prepareProject(config));
    if (!preservePresentation) plan.resetVisibility();
    plan.configureViewport(plan.model.viewport);
    plan.centerTerrainFrontOnNextRender = !preservePresentation;
    const result = plan.renderView({ preservePresentation });
    if (typeof window !== "undefined") window.FloorPlanBootstrap?.clear();
    const sourceElement = document.querySelector("#project-source");
    if (sourceElement) {
      sourceElement.textContent = sourceFilename
        ? `Arquivo: ${sourceFilename}`
        : "";
      sourceElement.hidden = !sourceFilename;
    }
    return result;
  },

  renderFloorContents(plan, config, floorConfig) {
    const previousErrors = new Set(plan.errors);
    plan.renderPlanFloors(config, floorConfig);
    if (plan.roomElements?.length)
      window.FloorPlanVisibilityControlsV2View?.applyRoomVisibility(plan);
    if (plan.heightAnalysisReady) FloorPlanStairHeadroomView.render(plan);
    FloorPlanStairAccessView.render(plan);
    plan.updateLayerVisibility();
    plan.renderMultiFloorUnderlay(floorConfig);
    if (plan.heightAnalysisReady) {
      FloorPlanHeadroomView.render(plan);
      FloorPlanStairHeadroomView.renderOutlines(plan);
    }
    plan.floorPresentationErrors = new Set(
      plan.errors.filter((error) => !previousErrors.has(error)),
    );
  },

  renderStairVisibility(plan, changedStairIds = null) {
    return this.measure("alternância de escadas", () => {
      const config = plan.currentConfig;
      const floorConfig =
        config.floors?.find(
          (floor) => (floor.id || null) === plan.currentFloorId,
        ) ?? config;
      const changed = new Set(changedStairIds ?? []);
      const renderedStairs = new Set(
        (plan.stairElements ?? [])
          .filter((element) => element.dataset.kind === "stair")
          .map((element) => element.dataset.id),
      );
      const allStairIds = new Set((plan.allStairs ?? []).map((stair) => stair.id));
      if (
        changed.size &&
        [...allStairIds].every((id) => renderedStairs.has(id)) &&
        [...changed].every((id) => renderedStairs.has(id))
      ) {
        return this.updateStairVisibilityIncrementally(plan, config, changed);
      }
      plan.errors = plan.errors.filter(
        (error) =>
          !plan.floorPresentationErrors?.has(error) &&
          error.source !== "facade-3d",
      );
      plan.renderVisibilityOptions();
      window.FloorPlanVisibilityControlsV2View?.render(plan);
      plan.clearFloorView();
      FloorPlanProject.restoreReferences(plan);
      this.renderFloorContents(plan, config, floorConfig);
      plan.updateRoofVisibility();
      plan.observeFacade3D();
      plan.updateVisibilitySummary();
      return plan;
    });
  },

  updateStairVisibilityIncrementally(plan, config, changedStairIds) {
    const walls = [...(plan.walls?.values?.() ?? plan.walls ?? [])];
    const changedParts = new Set(
      [...changedStairIds].flatMap((id) =>
        plan.getRoomGeometry(id).normalizedParts.map((part) => part.id),
      ),
    );
    const affectedWallIds = new Set(
      walls
        .filter(
          (wall) =>
            wall.sourceRoomIds.some((id) => changedStairIds.has(id)) ||
            (wall.undersideLimits ?? []).some((limit) =>
              changedParts.has(limit.id),
            ),
        )
        .map((wall) => wall.id),
    );
    for (const element of plan.stairElements ?? []) {
      if (!changedStairIds.has(element.dataset.id)) continue;
      element.classList.toggle(
        "plan-hidden",
        plan.hiddenStairs?.has(element.dataset.id) ?? false,
      );
    }
    for (const element of plan.root.querySelectorAll(
      ".stair-step-outline-overlay",
    )) {
      const ownerId = element.dataset.stairOutlineOwner;
      if (changedStairIds.has(ownerId))
        element.classList.toggle(
          "plan-hidden",
          plan.hiddenStairs?.has(ownerId) ?? false,
        );
    }
    if (affectedWallIds.size) {
      plan.root.querySelectorAll(".plan-wall[data-id]").forEach((element) => {
        if (affectedWallIds.has(element.dataset.id)) element.remove();
      });
      const visibleFloors = FloorPlanVisibilityControls.visibleFloors(plan, config);
      const visibleFloorIds = new Set(
        visibleFloors.map((floor) => floor.id ?? null),
      );
      const floors = new Set(visibleFloors);
      const floorById = new Map(
        (config.floors ?? [config]).map((floor) => [floor.id ?? null, floor]),
      );
      for (const entry of plan.allStairs ?? []) {
        const floor = floorById.get(entry.floorId ?? null);
        if (floor) floors.add(floor);
      }
      const original = [
        plan.currentFloorId,
        plan.currentFloorHeight,
        plan.currentFloorX,
        plan.currentFloorY,
      ];
      try {
        for (const floor of floors) {
          plan.currentFloorId = floor.id ?? null;
          plan.currentFloorHeight = Number(floor.z0 ?? 0);
          plan.currentFloorX = plan.resolve(floor.x0 ?? 0);
          plan.currentFloorY = plan.resolve(floor.y0 ?? 0);
          plan.renderWallsForFloor(floor, {
            wallIds: affectedWallIds,
            stairsOnly: !visibleFloorIds.has(floor.id ?? null),
          });
        }
      } finally {
        [
          plan.currentFloorId,
          plan.currentFloorHeight,
          plan.currentFloorX,
          plan.currentFloorY,
        ] = original;
      }
    }
    plan.errors = plan.errors.filter(
      (error) => !["collision", "overlap"].includes(error.category),
    );
    plan.updateOverlaps();
    if (affectedWallIds.size) {
      const wallsById = new Map(walls.map((wall) => [wall.id, wall]));
      plan.root.querySelectorAll(".plan-wall[data-id]").forEach((element) => {
        if (!affectedWallIds.has(element.dataset.id)) return;
        const wall = wallsById.get(element.dataset.id);
        if (!wall) return;
        const layers = [...plan.roomElements, ...(plan.stairElements ?? [])]
          .filter(
            (room) =>
              !room.classList.contains("plan-hidden") &&
              wall.sourceRoomIds.includes(room.dataset.id),
          )
          .map((room) => Number(room.dataset.layer ?? 0));
        const layer = layers.length ? Math.min(...layers) : 0;
        element.dataset.layer = String(layer);
        element.style.setProperty("--layer", layer);
      });
      if (plan.roomElements?.length)
        window.FloorPlanVisibilityControlsV2View?.applyRoomVisibility(plan);
      plan.updateLayerVisibility();
    }
    if (plan.heightAnalysisReady)
      FloorPlanStairHeadroomView.renderOutlines(plan);
    plan.renderVisibilityOptions();
    window.FloorPlanVisibilityControlsV2View?.render(plan);
    plan.updateRoofVisibility();
    plan.observeFacade3D();
    plan.updateVisibilitySummary();
    return plan;
  },

  renderView(
    plan,
    {
      activeFloor = null,
      showAllFloors = plan.showAllFloors,
      selectedFloorIds = activeFloor === null &&
      showAllFloors === plan.showAllFloors
        ? plan.selectedFloorIds
        : null,
      preservePresentation = true,
      visibilityOnly = false,
    } = {},
  ) {
    if (!plan.preparedProject)
      throw new Error("Prepare um projeto antes de construir a vista");
    const config = plan.currentConfig;
    plan.showAllFloors = showAllFloors;
    document.querySelector("#empty-state")?.setAttribute("hidden", "");
    document.querySelector("#plan-workspace")?.removeAttribute("hidden");
    document.body?.classList.remove("page-empty");
    document.body?.classList.add("page-has-plan");
    if (!preservePresentation) {
      this.initializeVisibility(plan);
      selectedFloorIds = plan.selectedFloorIds;
      plan.facade3dCamera = { azimuthStep: 0, elevation: 30, zoom: 1 };
      plan.solarSeason = config.solar?.season ?? "equinox";
      plan.solarTime = config.solar?.time ?? "12:00";
      plan.sunlightEnabled = true;
      this.read3dPresentation(plan);
    }
    this.restoreProjectionDetails(plan);
    if (plan.solarSeasonSelect) {
      const availableSeason = [...plan.solarSeasonSelect.options].some(
        (option) => option.value === plan.solarSeason,
      );
      plan.solarSeasonSelect.value = availableSeason
        ? plan.solarSeason
        : "equinox";
      plan.solarSeason = plan.solarSeasonSelect.value;
    }
    if (plan.solarLightEnabledInput)
      plan.solarLightEnabledInput.checked = plan.sunlightEnabled !== false;
    plan.updateSolarTimeControls();
    plan.theme = {
      ...plan.theme,
      ...(config.theme || {}),
      colors: {
        ...plan.theme.colors,
        ...(plan.catalog.colors || {}),
        ...(config.theme?.colors || {}),
      },
    };
    const requestedFloor = activeFloor ?? config.activeFloor;
    const configuredFloorIndex = Number.isInteger(requestedFloor)
      ? requestedFloor
      : config.floors?.findIndex(
          (floorConfig) => floorConfig.id === plan.currentFloorId,
        );
    const floorIndex = Math.max(configuredFloorIndex, 0);
    const floorConfig = config.floors?.[floorIndex] || config;
    plan.selectedFloorIds = selectedFloorIds
      ? new Set(selectedFloorIds)
      : new Set(
          (plan.showAllFloors
            ? (config.floors ?? [config])
            : [floorConfig]
          ).map((floor) => String(floor.id)),
        );
    plan.showAllFloors = plan.selectedFloorIds.size !== 1;
    plan.currentFloorId = floorConfig.id || null;
    plan.currentFloorHeight = Number(floorConfig.z0 ?? 0);
    plan.currentFloorX = plan.resolve(floorConfig.x0 ?? 0);
    plan.currentFloorY = plan.resolve(floorConfig.y0 ?? 0);
    if (!Number.isFinite(plan.currentFloorHeight)) {
      throw new Error("floor.z0 precisa ser numérico");
    }
    this.measure("controles e metadados", () => {
      plan.renderVisibilityOptions({ force: !visibilityOnly });
      window.FloorPlanVisibilityControlsV2View?.render(plan);
      const title = config.title || "Estudo da planta";
      if (plan.titleElement) plan.titleElement.textContent = title;
      if (typeof document !== "undefined") document.title = title;
      document.querySelector("#project-overview")?.removeAttribute("hidden");
    });
    this.measure("limpeza e restauração", () => {
      if (visibilityOnly) plan.clearFloorView();
      else plan.clearView();
      FloorPlanProject.restoreReferences(plan);
      plan.errors = [
        ...plan.preparedProject.errors,
        ...plan
          .visibleFloors()
          .filter((floor) => floor !== floorConfig)
          .flatMap(
            (floor) => plan.preparedProject.floorErrors.get(floor) ?? [],
          ),
      ];
      plan.warnings = plan.preparedProject.warnings;
      plan.hiddenSlabs ??= new Set();
      FloorPlanSlabs.updateList(plan);
    });
    this.measure(
      "terreno e planta baixa (cômodos, paredes, itens e aberturas)",
      () => {
        try {
          if (!visibilityOnly) {
            plan.renderTerrain(config.terrain);
            FloorPlanVisibilityControls.updateTerrainVisibility(plan);
          }
        } catch (error) {
          plan.errors.push({
            category: "presentation",
            message: error.message,
          });
        }
        this.renderFloorContents(plan, config, floorConfig);
      },
    );
    this.measure("caminhos, telhados, pé-direito, guias e fachadas 2D", () => {
      try {
        if (!visibilityOnly) plan.applyBuildingPlacement(config.building);
      } catch (error) {
        plan.errors.push({ category: "presentation", message: error.message });
      }
      if (visibilityOnly) FloorPlanPathView.updateVisibility(plan);
      else FloorPlanPathView.render(plan);
      plan.renderRoofs(plan.allRoofs);
      plan.updateRoofVisibility();
      plan.renderGuides(
        plan.showAllFloors && config.floors
          ? [
              ...(config.guides ?? []),
              ...plan.visibleFloors().flatMap((floor) => floor.guides ?? []),
            ]
          : plan.visibleGuides(config, floorConfig),
      );
      const defaultFacades = [
        { id: "front", label: "Fachada frontal", direction: "front" },
        { id: "rear", label: "Fachada posterior", direction: "rear" },
        { id: "left", label: "Fachada lateral esquerda", direction: "left" },
        { id: "right", label: "Fachada lateral direita", direction: "right" },
      ];
      if (!visibilityOnly) {
        const facades = config.facades ?? defaultFacades;
        plan.renderFacades(facades);
      }
      plan.observeFacade3D();
    });
    this.measure("resumo e quadro técnico", () => {
      if (visibilityOnly) plan.updateVisibilitySummary();
      else plan.updateSummary();
      FloorPlanExportControls.setVisible(plan, true);
    });
    if (
      typeof window !== "undefined" &&
      typeof window.dispatchEvent === "function" &&
      typeof Event !== "undefined"
    )
      window.dispatchEvent(new Event("floorplan:loaded"));
    return plan;
  },
};

window.FloorPlanSession = FloorPlanSession;
window.FloorPlanPerformance = {
  latest() {
    const latest = new Map();
    for (const entry of FloorPlanSession.measurements) {
      latest.set(entry.name, entry.duration);
    }
    return [...latest].map(([section, milliseconds]) => ({
      section,
      milliseconds: Number(milliseconds.toFixed(2)),
    }));
  },
  history() {
    return FloorPlanSession.measurements.map((entry) => ({
      section: entry.name,
      milliseconds: Number(entry.duration.toFixed(2)),
    }));
  },
};
