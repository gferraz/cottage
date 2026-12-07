class FloorPlan {
  /**
   * Cria a fachada da planta e conecta os elementos da interface.
   * @param {Object} options Opções e referências aos elementos HTML da aplicação.
   * @param {HTMLElement} options.root Elemento que recebe o desenho da planta.
   * @param {Object|null} [options.catalog] Catálogo de tipos e cores reutilizáveis.
   * @param {number} [options.scale=56] Escala inicial em pixels por metro.
   */
  constructor(options) {
    this.initState(options);
    this.initLayers();
    this.bindViewport();
    this.bindExports();
    this.bindVisibilityControls();
    this.bindSolarAndCameraControls();
    this.bindFileInput();
  }

  initState({ root, catalog = null, terrainLayer = null, guidesLayer = null, facadeLayer = null, secondaryFacadeLayer = null, facade3dLayer = null, facade3dCameraControls = null, solarSeasonSelect = null, solarTimeDisplay = null, solarTimePrevious = null, solarTimeNext = null, viewportSummary = null, titleElement = null, floorOptions = null, roomList = null, itemList = null, roofList = null, floorSummary = null, roomCountSummary = null, summary = null, usefulAreaSummary = null, boundsSummary = null, terrainSummary = null, openingList = null, windowList = null, naturalList = null, errorList = null, downloadButton = null, markdownButton = null, dxfButton = null, multiFloorSwitch = null, roofSwitch = null, headroomSwitch = null, itemsSwitch = null, visibilityHeading = null, jsonInput = null, layerOptions = null, scale = 56 }) {
    this.root = root;
    this.catalog = catalog || window.FloorPlanCatalog || { colors: {}, items: {}, openings: {} };
    this.terrainLayer = terrainLayer;
    this.guidesLayer = guidesLayer;
    this.facadeLayer = facadeLayer;
    this.secondaryFacadeLayer = secondaryFacadeLayer;
    this.facade3dLayer = facade3dLayer;
    this.facade3dCameraControls = facade3dCameraControls;
    this.facade3dCamera = { azimuthStep: 0, elevation: 30, zoom: 1 };
    this.solarSeasonSelect = solarSeasonSelect;
    this.solarTimeDisplay = solarTimeDisplay;
    this.solarTimePrevious = solarTimePrevious;
    this.solarTimeNext = solarTimeNext;
    this.solarSeason = solarSeasonSelect?.value || "equinox";
    this.solarTime = solarTimeDisplay?.value || solarTimeDisplay?.textContent || "12:00";
    this.viewportSummary = viewportSummary;
    this.titleElement = titleElement;
    this.floorOptions = floorOptions;
    this.roomList = roomList;
    this.itemList = itemList;
    this.roofList = roofList;
    this.floorSummary = floorSummary;
    this.roomCountSummary = roomCountSummary;
    this.summary = summary;
    this.usefulAreaSummary = usefulAreaSummary;
    this.boundsSummary = boundsSummary;
    this.terrainSummary = terrainSummary;
    this.openingList = openingList;
    this.windowList = windowList;
    this.naturalList = naturalList;
    this.errorList = errorList;
    this.downloadButton = downloadButton;
    this.markdownButton = markdownButton;
    this.dxfButton = dxfButton;
    this.multiFloorSwitch = multiFloorSwitch;
    this.roofSwitch = roofSwitch;
    this.visibilityHeading = visibilityHeading;
    this.jsonInput = jsonInput;
    this.layerOptions = layerOptions;
    this.roomArea = 0;
    this.roomCount = 0;
    this.rooms = new Map();
    this.roomReferences = new Map();
    this.references = new Map();
    this.roomElements = [];
    this.stairElements = [];
    this.itemElements = [];
    this.zoneElements = [];
    this.openings = [];
    this.windows = [];
    this.naturalCommunications = [];
    this.errors = [];
    this.warnings = [];
    this.currentConfig = null;
    this.currentFloorId = null;
    this.showAllFloors = true;
    this.currentFloorHeight = 0;
    this.resolutionContext = null;
    this.currentSourceText = null;
    this.model = null;
    this.itemTypes = {};
    this.roomDefinitions = new Map();
    this.walls = new Map();
    this.roomGeometryCache = new Map();
    this.roomGeometryStack = new Set();
    this.partReferenceStack = [];
    this.partOwners = new Map();
    this.globalObjectIds = new Set();
    this.validZoneIds = new Set();
    this.invalidRoomIds = new Set();
    this.allRooms = [];
    this.allStairs = [];
    this.allItems = [];
    this.allOpenings = [];
    this.allWindows = [];
    this.allRoofs = [];
    this.terrainArea = 0;
    this.terrainDimensions = null;
    this.terrainReference = null;
    this.theme = { colors: { red: "#c94c4c", blue: "#4d7899", green: "#628b5a", gray: "#777", circulation: "#f5eede", hazel: "var(--theme-hazel)" } };
    this.viewport = { size: [20, 20], origin: [-4.25, -4.25] };
    this.viewportScale = scale;
    this.pointerPan = null;
    this.layerCutoff = null;
  }

  initLayers() {
    this.projectionLayer = document.createElement("div");
    this.projectionLayer.className = "floor-projection-layer";
    this.root.prepend(this.projectionLayer);
    this.multiFloorLayer = document.createElement("div");
    this.multiFloorLayer.className = "multi-floor-layer";
    this.root.prepend(this.multiFloorLayer);
    this.multiFloorMode = false;
    this.showRoofs = true;

    this.root.style.setProperty("--m", `${this.viewportScale}px`);
  }

  bindViewport() {
    this.root.addEventListener("pointerdown", (event) => this.beginViewportPan(event));
    this.root.addEventListener("pointermove", (event) => this.updateViewportPan(event));
    this.root.addEventListener("pointerup", (event) => this.endViewportPan(event));
    this.root.addEventListener("pointercancel", (event) => this.endViewportPan(event));
    this.root.addEventListener("lostpointercapture", () => { this.pointerPan = null; });
    FloorPlanDom.configureWallTooltip(this);
    if (typeof ResizeObserver !== "undefined") {
      this.viewportResizeObserver = new ResizeObserver(() => this.resizeViewport());
      this.viewportResizeObserver.observe(this.root.parentElement || this.root);
    } else if (typeof window !== "undefined") {
      window.addEventListener("resize", () => this.resizeViewport());
    }
  }

  hideControl(control, selector, { hideInput = false } = {}) {
    if (hideInput) control.hidden = true;
    control.closest(selector)?.toggleAttribute("hidden", true);
  }

  bindExports() {
    if (this.downloadButton) this.downloadButton.addEventListener("click", () => this.downloadHtml());
    if (this.markdownButton) this.markdownButton.addEventListener("click", () => this.downloadMarkdown());
    if (this.dxfButton) this.dxfButton.addEventListener("click", () => FloorPlanExport.downloadDxf(this));
    [this.downloadButton, this.markdownButton, this.dxfButton].forEach((button) => {
      if (button) button.hidden = true;
    });
  }

  bindVisibilityControls() {
    if (this.multiFloorSwitch) {
      this.hideControl(this.multiFloorSwitch, ".visibility-switch", { hideInput: true });
      this.multiFloorSwitch.checked = false;
      this.multiFloorSwitch.addEventListener("change", () => {
        this.multiFloorMode = this.multiFloorSwitch.checked;
        this.renderMultiFloorUnderlay();
      });
    }
    this.showItems = this.itemsSwitch?.checked ?? true;
    this.itemsSwitch?.addEventListener("change", () => {
      this.showItems = this.itemsSwitch.checked;
      this.root.classList.toggle("hide-items", !this.showItems);
      if (!this.currentConfig) return;
      this.renderFacades(this.facadeDefinitions);
      this.renderFacade3D();
    });
    if (this.headroomSwitch) {
      this.headroomSwitch.checked = true;
      this.headroomSwitch.addEventListener("change", () => {
        this.root.classList.toggle("hide-headroom", !this.headroomSwitch.checked);
      });
    }
    if (this.roofSwitch) {
      this.hideControl(this.roofSwitch, ".visibility-switch", { hideInput: true });
      this.roofSwitch.checked = false;
      this.roofSwitch.addEventListener("change", () => {
        this.showRoofs = this.roofSwitch.checked;
        this.hiddenRoofs = new Set(this.showRoofs ? [] : (this.allRoofs ?? []).map(roof => roof.id));
        this.renderView();
        this.updateRoofVisibility();
        if (this.currentConfig) this.renderFacade3D();
      });
    }
    if (this.layerOptions) {
      this.hideControl(this.layerOptions, ".layer-selector");
      this.layerOptions.addEventListener("change", (event) => {
        this.layerCutoff = event.target.value === "all"
          ? null
          : event.target.value === "above-zero" ? "above-zero" : Number(event.target.value);
        this.updateLayerVisibility();
      });
    }
    if (this.floorOptions) {
      this.hideControl(this.floorOptions, ".floor-selector");
      this.floorOptions.addEventListener("change", (event) => {
        const input = event.target;
        if (input.name === "floor-selection") this.toggleFloor(input.value, input.checked);
      });
    }
  }

  bindSolarAndCameraControls() {
    if (this.solarSeasonSelect) {
      this.solarSeasonSelect.addEventListener("change", () => {
        this.solarSeason = this.solarSeasonSelect.value;
        this.updateSolarTimeControls();
        if (this.currentConfig) this.renderFacade3D();
      });
    }
    if (this.facade3dCameraControls) {
      this.facade3dCameraControls.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-camera-action]");
        if (button) this.adjustFacade3DCamera(button.dataset.cameraAction);
      });
    }
    this.solarTimePrevious?.addEventListener("click", () => this.adjustSolarTime(-1));
    this.solarTimeNext?.addEventListener("click", () => this.adjustSolarTime(1));
  }

  bindFileInput() {
    if (this.jsonInput) {
      this.jsonInput.addEventListener("change", async (event) => {
        const [file] = event.target.files;
        if (!file) return;

        try {
          await this.loadFile(file);
        } catch (error) {
          const details = error.stack ? `\n\n${error.stack}` : "";
          alert(`Não foi possível carregar a planta: ${error.message}${details}`);
        } finally {
          event.target.value = "";
        }
      });
    }
    if (typeof window !== "undefined") {
      window.addEventListener("beforeprint", () => this.preparePrint());
      window.addEventListener("afterprint", () => this.clearPrintScale());
    }
  }

  configureViewport(viewport) {
    return FloorPlanViewport.configure(this, viewport);
  }

  resizeViewport() {
    return FloorPlanViewport.resize(this);
  }

  updateViewportSummary() {
    return FloorPlanViewport.updateSummary(this);
  }

  beginViewportPan(event) {
    return FloorPlanViewport.beginPan(this, event);
  }

  updateViewportPan(event) {
    return FloorPlanViewport.updatePan(this, event);
  }

  endViewportPan(event) {
    return FloorPlanViewport.endPan(this, event);
  }

  updateTerrainViewport() {
    return FloorPlanViewport.updateTerrain(this);
  }

  themeColor(color) {
    const value = this.theme.colors?.[color];
    return typeof value === "string" ? value : (value?.line || color || "#777");
  }

  themeFillColor(color) {
    const value = this.theme.colors?.[color];
    return typeof value === "string" ? value : (value?.fill || value?.line || color || "transparent");
  }

  normalizeOverlapTargets(value) {
    if (value === undefined) return [];
    const values = Array.isArray(value) ? value : [value];
    return values.map((target) => {
      if (target && typeof target === "object") return String(target.with ?? target.target ?? "").trim();
      return String(target).trim();
    }).filter(Boolean);
  }

  shouldRenderLabel(w, l) {
    return Number(w) >= 1 && Number(l) >= 1;
  }

  /**
   * Adiciona uma definição ao modelo e à representação visual.
   * @param {Object} data Definição de cômodo, item, zona ou abertura.
   * @returns {Object|null} Elemento criado, quando a definição produz um elemento.
   */
  add(data) {
    return FloorPlanDom.add(this, data);
  }

  /**
   * Adiciona um cômodo retangular ou composto por partes.
   * @param {Object} room Definição com `id` e geometria (`pos`/`size` ou `parts`).
   * @returns {Object|null} Elemento visual do cômodo.
   */
  addRoom(room) {
    return FloorPlanDom.addRoom(this, room);
  }
  normalizeGeometryAtFloor(data, floorConfig) {
    return FloorPlanGeometryDomain.normalizeGeometryAtFloor(this, data, floorConfig);
  }

  addSpanningStairs(config, floorConfig) {
    return FloorPlanGeometryDomain.addSpanningStairs(this, config, floorConfig);
  }
  addRooms(rooms) {
    let pending = [...rooms];
    while (pending.length > 0) {
      const next = [];
      let added = 0;

      pending.forEach((room) => {
        try {
          this.addRoom(room);
          added += 1;
        } catch (error) {
          if (error.message.startsWith("Unknown room reference:") || error.message.startsWith("Unknown room reference")) {
            next.push(room);
          } else {
            this.errors.push({ category: "room", id: room.id, opening: room, message: error.message });
          }
        }
      });

      if (added === 0) {
        next.forEach((room) => {
          this.errors.push({
            category: "room",
            id: room.id,
            opening: room,
            message: "Não foi possível resolver as referências geométricas do cômodo"
          });
        });
        break;
      }
      pending = next;
    }
  }

  renderPlanFloors(config, selectedFloor) {
    const floors = this.selectedFloorIds ? this.visibleFloors(config)
      : this.showAllFloors ? (config.floors ?? [config]) : [selectedFloor];
    const stairs = this.visibleStairs();
    const renderFloors = [...floors];
    for (const entry of stairs) {
      const floor = entry.floor ?? (config.floors ?? [config]).find(floor => (floor.id ?? null) === (entry.floorId ?? null));
      if (floor && !renderFloors.includes(floor)) renderFloors.push(floor);
    }
    const keys = ["roomElements", "stairElements", "itemElements", "openings", "windows"];
    const combined = Object.fromEntries(keys.map((key) => [key, []]));
    const collisionErrors = [];
    const originalFloorId = this.currentFloorId;
    const originalHeight = this.currentFloorHeight;
    this.projectedStairIds = new Set();
    this.visibleStairOwnerIds = new Set((this.allStairs ?? []).map(entry => entry.id));
    try {
      for (const floorConfig of renderFloors) {
        const floorVisible = floors.includes(floorConfig);
        this.currentFloorId = floorConfig.id || null;
        this.currentFloorHeight = Number(floorConfig.z0 ?? 0);
        keys.forEach((key) => { this[key] = []; });
        const invalidRoomIds = this.invalidRoomIds ?? new Set();
        const validRooms = (floorVisible ? floorConfig.rooms ?? [] : []).filter((room) => room.id
          && this.roomDefinitions.get(room.id) === room
          && !invalidRoomIds.has(room.id));
        this.addRooms(validRooms);
        stairs.filter((entry) => (entry.floorId ?? null) === (floorConfig.id ?? null))
          .filter((entry) => !invalidRoomIds.has(entry.id))
          .forEach((entry) => this.addRoom({ ...entry.stair, firstClassStair: true, derived: !floorVisible }));
        if (floorVisible && !this.showAllFloors)
          this.addSpanningStairs(config, floorConfig);
        this.updateOverlaps();
        this.renderWallsForFloor(floorConfig, { stairsOnly: !floorVisible });
        if (!floorVisible) {
          this.stairElements.forEach(entry => { if (entry.dataset) entry.dataset.floorId = floorConfig.id || ""; });
          combined.stairElements.push(...this.stairElements);
          collisionErrors.push(...this.errors.filter(error => ["collision", "overlap"].includes(error.category)));
          continue;
        }
        this.addVisibleVerticalOpenings(config, floorConfig);
        const validZoneIds = this.validZoneIds ?? new Set();
        this.addZones(this.visibleZones(this.showAllFloors ? { ...config, zones: [] } : config, floorConfig).filter((zone) => validZoneIds.has(zone.id)));
        FloorPlanItems.items(this, floorConfig).forEach((item, index) => {
          try {
            this.addItem(item);
          } catch (error) {
            this.errors.push({ index, opening: item, category: "item", message: error.message });
          }
        });
        this.updateOverlaps();
        FloorPlanOpenings.forFloor(this, floorConfig).forEach((opening, index) => {
          if (this.isVerticalOpening(opening)) return;
          try {
            this.addOpening(opening);
          } catch (error) {
            this.errors.push({ index, opening, category: opening.type === "door" ? "door" : opening.type === "window" ? "window" : "opening", message: error.message });
          }
        });
        keys.forEach((key) => {
          this[key].forEach((entry) => {
            if (entry.dataset) entry.dataset.floorId = floorConfig.id || "";
          });
          combined[key].push(...this[key]);
        });
        collisionErrors.push(...this.errors.filter((error) => ["collision", "overlap"].includes(error.category)));
      }
      keys.forEach((key) => { this[key] = combined[key]; });
      this.errors = [...this.errors.filter((error) => !["collision", "overlap"].includes(error.category)), ...collisionErrors];
      if (this.showAllFloors && config.floors) {
        this.addZones((config.zones ?? []).filter((zone) => this.validZoneIds?.has(zone.id)));
      }
    } finally {
      this.currentFloorId = originalFloorId;
      this.currentFloorHeight = originalHeight;
      delete this.projectedStairIds;
      delete this.visibleStairOwnerIds;
    }
    FloorPlanWalls.renderIndependentWalls(this);
  }

  renderWallsForFloor(floorConfig, { stairsOnly = false } = {}) {
    const visibleStairs = this.visibleStairs();
    const visibleStairIds = new Set(visibleStairs.map(stair => stair.id));
    const visibleStairPartIds = new Set(visibleStairs.flatMap(stair =>
      this.getRoomGeometry(stair.id).normalizedParts.map(part => part.id)));
    const roomIds = new Set([
      ...(stairsOnly ? [] : floorConfig.rooms ?? []).map((room) => room.id),
      ...this.visibleStairs().filter((stair) => (stair.floorId ?? null) === (floorConfig.id ?? null))
        .map((stair) => stair.id),
    ]);
    const roofs = FloorPlanWalls.roofLimits(this, this.currentConfig);
    this.walls.forEach((wall) => {
      if (wall.sourceRoomIds.every(id => this.hiddenStairs?.has(id))) return;
      const ownFloor = wall.sourceRoomIds.some((roomId) => roomIds.has(roomId));
      if (stairsOnly && !ownFloor) return;
      const stairWall = wall.sourceRoomIds.some(id => visibleStairIds.has(id));
      if (stairWall && !ownFloor) return;
      if (!stairWall && !this.showAllFloors && !FloorPlanMetrics.wallOverlapsFloor(this, wall, floorConfig.id)) return;
      const parts = ownFloor ? [wall] : this.showAllFloors ? []
        : FloorPlanWalls.spanningPlanParts(wall, Number(floorConfig.z0 ?? 0), roofs);
      if (wall.bayFace && wall.axis === "path" && ownFloor) {
        const length = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
        const element = this.add({ pos: [wall.from[0], wall.from[1] - wall.thickness / 2], size: [length, wall.thickness], classes: "plan-wall", color: wall.color });
        element.dataset.id = wall.id;
        element.style.transformOrigin = `0 calc(${wall.thickness / 2} * var(--m))`;
        element.style.transform = `rotate(${Math.atan2(wall.to[1] - wall.from[1], wall.to[0] - wall.from[0])}rad)`;
        return;
      }
      parts.flatMap(part => FloorPlanWalls.planPartsOutsideStairs(part, wall, visibleStairPartIds)).forEach((part) => {
        const element = this.add({
          id: wall.id,
          title: `Parede: ${wall.sourceSides?.length ? wall.id.replace(/-(top|bottom|left|right)$/, (_, side) => `-${{ top: "front", bottom: "rear", left: "right", right: "left" }[side]}`) : wall.id}`,
          color: wall.color,
          pos: part.pos,
          size: part.size,
          classes: `plan-wall${wall.state === "virtual" ? " plan-wall-virtual" : ""}`,
        });
        if (element) {
          element.dataset.id = wall.id;
          const sourceLayers = [...this.roomElements, ...(this.stairElements ?? [])]
            .filter((room) => wall.sourceRoomIds.includes(room.dataset.id))
            .map((room) => Number(room.dataset.layer ?? 0));
          const layer = sourceLayers.length ? Math.min(...sourceLayers) : 0;
          element.dataset.layer = String(layer);
          element.style.setProperty("--layer", layer);
        }
      });
    });
  }

  prepareRoomReferences(config) {
    return FloorPlanReferences.prepareRoomReferences(this, config);
  }

  registerGlobalPartReferences() {
    return FloorPlanReferences.registerGlobalPartReferences(this);
  }

  registerFloorReferences(config) {
    return FloorPlanReferences.registerFloorReferences(this, config);
  }

  registerRoofReferences(config) {
    return FloorPlanReferences.registerRoofReferences(this, config);
  }

  registerStaticGuideReferences(config) {
    return FloorPlanReferences.registerStaticGuideReferences(this, config);
  }

  registerStaticZoneReferences(config) {
    return FloorPlanReferences.registerStaticZoneReferences(this, config);
  }

  validateGlobalObjectIds(config) {
    return FloorPlanReferences.validateGlobalObjectIds(this, config);
  }

  visibleZones(config, floorConfig) {
    return FloorPlanReferences.visibleZones(this, config, floorConfig);
  }

  visibleRoofs(config, floorConfig) {
    return FloorPlanReferences.visibleRoofs(this, config, floorConfig);
  }

  visibleGuides(config, floorConfig) {
    return FloorPlanReferences.visibleGuides(this, config, floorConfig);
  }

  validateInactiveFloorFeatures(config, activeFloorIndex) {
    return FloorPlanReferences.validateInactiveFloorFeatures(this, config, activeFloorIndex);
  }

  prepareGlobalLists(config, floorFeatures) {
    return FloorPlanReferences.prepareGlobalLists(this, config, floorFeatures);
  }

  createRoomReference(id) {
    return FloorPlanReferences.createRoomReference(this, id);
  }

  normalizeParts(parts) {
    return FloorPlanReferences.normalizeParts(this, parts);
  }

  getRoomGeometry(id) {
    return FloorPlanReferences.getRoomGeometry(this, id);
  }
  normalizeGeometry(data) {
    return FloorPlanGeometryDomain.normalizeGeometry(this, data);
  }

  normalizeWalls(walls) {
    return FloorPlanGeometryDomain.normalizeWalls(this, walls);
  }
  clearTerrain() {
    return FloorPlanTerrain.clear(this);
  }

  applyBuildingPlacement(building = null) {
    return FloorPlanTerrain.applyBuildingPlacement(this, building);
  }

  renderTerrain(terrain) {
    return FloorPlanTerrain.render(this, terrain);
  }

  renderGuides(guides = []) {
    return FloorPlanGuides.render(this, guides);
  }

  renderFacades(facades = []) {
    this.facadeDefinitions = facades;
    return FloorPlanFacades.render(this, facades);
  }

  renderFacade3D() {
    if (!this.facade3dActivated) return;
    this.errors = this.errors.filter((error) => error.source !== "facade-3d");
    const result = window.FloorPlanFacades3D?.render(this, { direction: "front" });
    this.updateErrorList();
    return result;
  }

  activateFacade3D() {
    if (!this.currentConfig || !this.facade3dLayer) return;
    this.facade3dActivated = true;
    this.facade3dObserver?.disconnect();
    try {
      this.renderFacade3D();
    } catch (error) {
      const detail = error?.stack || error?.message || String(error);
      this.errors.push({ category: "presentation", message: `Falha ao renderizar a fachada 3D: ${detail}` });
      this.facade3dLayer.replaceChildren();
      const message = document.createElement("pre");
      message.className = "facade-3d-error";
      message.textContent = `Falha ao renderizar a fachada 3D:\n${detail}`;
      this.facade3dLayer.append(message);
      this.updateErrorList();
    }
  }

  observeFacade3D() {
    const section = this.facade3dLayer?.closest(".facade-3d-section");
    if (!section) return;
    section.hidden = false;
    if (this.facade3dActivated) {
      this.activateFacade3D();
    } else if (typeof IntersectionObserver === "undefined") {
      this.activateFacade3D();
    } else if (!this.facade3dObserver) {
      this.facade3dObserver = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) this.activateFacade3D();
      }, { rootMargin: "300px" });
      this.facade3dObserver.observe(section);
    }
  }

  formatSolarTime(hour) {
    const minutes = Math.round(hour * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }

  availableSolarHours() {
    const fallbackHours = Array.from({ length: 25 }, (_, index) => index / 2 + 6);
    if (!this.currentConfig || !window.FloorPlan3DSun?.position) return fallbackHours;
    const hours = [];
    let hasSolarPosition = false;
    for (let hour = 0; hour < 24; hour += 0.5) {
      const time = this.formatSolarTime(hour);
      const position = window.FloorPlan3DSun.position(
        {
          ...this.currentConfig,
          solar: {
            ...this.currentConfig.solar,
            season: this.solarSeason,
            time,
          },
        },
        this.terrainReference,
      );
      if (position) hasSolarPosition = true;
      if (position?.elevation > 0) hours.push(hour);
    }
    return hasSolarPosition ? hours : fallbackHours;
  }

  updateSolarTimeControls() {
    const hours = this.availableSolarHours();
    const currentHour = this.solarTime.split(":").reduce((hours, value, index) => hours + Number(value) / (index === 0 ? 1 : 60), 0);
    let selectedIndex = hours.indexOf(currentHour);
    if (selectedIndex < 0 && hours.length) {
      selectedIndex = hours.reduce((closest, hour, index) =>
        Math.abs(hour - currentHour) < Math.abs(hours[closest] - currentHour)
          ? index
          : closest,
      0);
      this.solarTime = this.formatSolarTime(hours[selectedIndex]);
    }
    if (this.solarTimeDisplay) this.solarTimeDisplay.textContent = this.solarTime;
    if (this.solarTimePrevious) {
      this.solarTimePrevious.disabled = selectedIndex <= 0;
    }
    if (this.solarTimeNext) {
      this.solarTimeNext.disabled = selectedIndex < 0 || selectedIndex >= hours.length - 1;
    }
  }

  adjustSolarTime(direction) {
    const hours = this.availableSolarHours();
    if (!hours.length) return;
    const currentHour = this.solarTime.split(":").reduce((hours, value, index) => hours + Number(value) / (index === 0 ? 1 : 60), 0);
    const currentIndex = hours.indexOf(currentHour);
    const startIndex = currentIndex < 0
      ? hours.reduce((closest, hour, index) =>
        Math.abs(hour - currentHour) < Math.abs(hours[closest] - currentHour)
          ? index
          : closest,
      0)
      : currentIndex;
    const nextIndex = Math.max(0, Math.min(hours.length - 1, startIndex + direction));
    if (nextIndex === startIndex && currentIndex >= 0) return;
    this.solarTime = this.formatSolarTime(hours[nextIndex]);
    this.updateSolarTimeControls();
    if (this.currentConfig) this.renderFacade3D();
  }

  adjustFacade3DCamera(action) {
    const camera = this.facade3dCamera;
    if (!camera) return;
    if (action === "azimuth-left") camera.azimuthStep = (camera.azimuthStep + 23) % 24;
    else if (action === "azimuth-right") camera.azimuthStep = (camera.azimuthStep + 1) % 24;
    else if (action === "elevation-up") camera.elevation = Math.min(90, camera.elevation + 15);
    else if (action === "elevation-down") camera.elevation = Math.max(0, camera.elevation - 15);
    else if (action === "zoom-in") camera.zoom = Math.min(2.5, camera.zoom * 1.25);
    else if (action === "zoom-out") camera.zoom = Math.max(0.65, camera.zoom / 1.25);
    else return;
    this.facade3dLayer?._updateFacadeCamera?.();
  }

  renderRoofs(roofs = []) {
    return FloorPlanRoofs.render(this, roofs);
  }

  updateRoofVisibility() {
    this.root.querySelectorAll(".roof-plan").forEach((roof) => {
      roof.classList.toggle("roof-hidden", !this.showRoofs || this.hiddenRoofs?.has(roof.dataset.id));
    });
    FloorPlanFacades.updateRoofVisibility(this);
    this.updateVisibilityHeading();
    const all = this.floorOptions?.closest(".floor-selector")?.querySelector("#floor-option-all");
    if (all) {
      const floors = this.currentConfig?.floors ?? [this.currentConfig];
      const selected = this.selectedFloorIds?.size ?? 0;
      const hasRoofs = (this.allRoofs?.length ?? 0) > 0;
      const allRoofsVisible = (this.allRoofs ?? []).every(roof => !this.hiddenRoofs?.has(roof.id));
      const stairs = this.allStairs ?? [];
      const visibleStairs = stairs.filter(stair => !this.hiddenStairs?.has(stair.id)).length;
      all.checked = selected === floors.length && (!hasRoofs || (this.showRoofs && allRoofsVisible))
        && visibleStairs === stairs.length;
      all.indeterminate = !all.checked && (selected > 0 || (hasRoofs && this.showRoofs) || visibleStairs > 0);
    }
  }

  updateVisibilityHeading() {
    this.headroomSwitch?.closest(".visibility-switch")?.toggleAttribute("hidden", !this.currentConfig);
    this.itemsSwitch?.closest(".visibility-switch")?.toggleAttribute("hidden", !this.currentConfig);
    const hasSwitch = Boolean(
      (this.itemsSwitch && this.currentConfig) ||
      (this.headroomSwitch && this.currentConfig) ||
      (this.multiFloorSwitch && !this.multiFloorSwitch.hidden),
    );
    this.visibilityHeading?.toggleAttribute("hidden", !hasSwitch);
  }
  resolveExpression(expression, localOrigin = null) {
    return FloorPlanGeometry.resolveExpression.call(this, expression, localOrigin);
  }

  resolve(value, localOrigin = null) {
    return FloorPlanGeometry.resolve.call(this, value, localOrigin);
  }

  /**
   * Adiciona um item físico, como escada, cama ou lareira.
   * @param {Object} item Definição do item e sua geometria.
   * @returns {Object|null} Elemento visual criado.
   */
  addItem(item) {
    return FloorPlanElements.addItem(this, item);
  }

  resolveItemType(item) {
    return FloorPlanItems.resolveItemType(this, item);
  }

  /**
   * Adiciona uma zona de referência, que pode ser virtual.
   * @param {Object} zone Definição da zona.
   * @returns {Object|null} Elemento visual criado.
   */
  addZone(zone) {
    return FloorPlanElements.addZone(this, zone);
  }

  addZones(zones) {
    return FloorPlanElements.addZones(this, zones);
  }

  /**
   * Adiciona uma passagem entre uma parede e outro cômodo ou o exterior.
   * @param {Object} opening Definição com `from`, `to`, `type` e dimensões opcionais.
   * @returns {Object|null} Elemento visual da passagem.
   */
  addOpening(opening) {
    return FloorPlanOpeningView.addOpening(this, opening);
  }

  roomOpenings(floorConfig) {
    return FloorPlanOpenings.roomOpenings(this, floorConfig);
  }

  isVerticalOpening(opening) {
    return FloorPlanOpenings.isVerticalOpening(this, opening);
  }

  addVerticalOpening(opening, floorConfig = null) {
    return FloorPlanOpeningView.addVerticalOpening(this, opening, floorConfig);
  }

  clipProjection(element, geometry, opening) {
    return FloorPlanOpeningView.clipProjection(this, element, geometry, opening);
  }

  renderLowerFloorProjection(floors, fromFloor, fromHeight, opening) {
    return FloorPlanOpeningView.renderLowerFloorProjection(this, floors, fromFloor, fromHeight, opening);
  }

  addVisibleVerticalOpenings(config, floorConfig) {
    return FloorPlanOpeningView.addVisibleVerticalOpenings(this, config, floorConfig);
  }

  /**
   * Adiciona uma janela. O destino é opcional quando a janela dá para o exterior.
   * @param {Object} window Definição da janela, incluindo `from` e, opcionalmente, `to`.
   * @returns {Object|null} Elemento visual da janela.
   */
  addWindow(window) {
    return FloorPlanOpeningView.addWindow(this, window);
  }

  renderWallFeature(feature, baseClass) {
    return FloorPlanOpeningView.renderWallFeature(this, feature, baseClass);
  }

  normalizeOpening(opening) {
    return FloorPlanOpenings.normalizeOpening(this, opening);
  }

  wallSegment(room, wall) {
    return FloorPlanOpenings.wallSegment(this, room, wall);
  }
  /**
   * Calcula os limites geométricos dos elementos da planta corrente.
   * @param {Object} [options] Opções do cálculo.
   * @param {boolean} [options.includeItems=false] Inclui itens nos limites.
   * @returns {{x0:number,y0:number,x1:number,y1:number,w:number,h:number}} Limites calculados.
   */
  bounds({ includeItems = false } = {}) {
    return FloorPlanMetrics.bounds(this, { includeItems });
  }

  /**
   * Calcula os limites da construção, sem incluir terreno e referências auxiliares.
   * @returns {{x0:number,y0:number,x1:number,y1:number,w:number,h:number}|null} Limites ou `null`.
   */
  buildingReferenceBounds() {
    return FloorPlanMetrics.buildingReferenceBounds(this);
  }

  calculateRoomArea() {
    return FloorPlanMetrics.calculateRoomArea(this);
  }

  calculateNetRoomArea(room) {
    return FloorPlanMetrics.calculateNetRoomArea(this, room);
  }

  subtractRectangles(rectangle, cutters) {
    return FloorPlanMetrics.subtractRectangles(rectangle, cutters);
  }

  fragmentWalls(fragment, source, sourceWalls) {
    return FloorPlanMetrics.fragmentWalls(fragment, source, sourceWalls);
  }

  updateOverlaps() {
    return FloorPlanLayerView.updateOverlaps(this);
  }

  cycleLayer() {
    return FloorPlanLayerView.cycleLayer(this);
  }

  updateLayerVisibility() {
    return FloorPlanLayerView.updateLayerVisibility(this);
  }

  renderMultiFloorUnderlay(floorConfig = null) {
    return FloorPlanLayerView.renderMultiFloorUnderlay(this, floorConfig);
  }
  clearView() {
    FloorPlanRenderer.clearGenerated(this.root);
    this.projectionLayer.replaceChildren();
    this.multiFloorLayer.replaceChildren();
    this.clearTerrain();
    this.stairElements = [];
    this.roomElements = [];
    this.itemElements = [];
    this.zoneElements = [];
    this.openings = [];
    this.windows = [];
    this.roomArea = 0;
    this.roomCount = 0;
    this.layerCutoff = null;
    this.maxLayer = 0;
  }

  clear() {
    this.clearView();
    this.rooms.clear();
    this.roomReferences.clear();
    this.references.clear();
    this.allRoofs = [];
    this.headroomResults = new Map();
    this.communicationResults = null;
    this.stairConnectivity = null;
    this.stairSourceLayers = null;
    this.stairHeadroomResults = [];
    this.derivedZones = [];
    this.naturalCommunications = [];
    this.errors = [];
    this.warnings = [];
    this.preparedProject = null;
  }

  prepareProject(config, options) {
    return FloorPlanProject.prepare(this, config, options);
  }

  visibleFloors(config = this.currentConfig) {
    const floors = config?.floors ?? [config];
    return floors.filter(floor => this.selectedFloorIds
      ? this.selectedFloorIds.has(String(floor.id))
      : this.showAllFloors || floor.id === this.currentFloorId);
  }

  visibleStairs() {
    return (this.allStairs ?? []).filter(entry => !this.hiddenStairs?.has(entry.id)
      && !this.invalidRoomIds?.has(entry.id));
  }

  toggleStairs(ids, checked) {
    this.hiddenStairs ??= new Set();
    ids.forEach(id => checked ? this.hiddenStairs.delete(id) : this.hiddenStairs.add(id));
    return this.renderView();
  }

  renderVisibilityOptions() {
    if (!this.floorOptions) return;
    const collapsed = new Set([...this.floorOptions.querySelectorAll("details")]
      .filter(group => !group.open).map(group => group.dataset.group));
    this.floorOptions.replaceChildren();
    const floors = FloorPlanModel.presentationFloors(this);
    const selected = this.selectedFloorIds ?? new Set();
    const roofs = this.allRoofs ?? [];
    const stairs = this.allStairs ?? [];
    const option = (text, checked, change, partial = false) => {
      const label = document.createElement("label");
      label.className = "floor-option";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = checked;
      input.indeterminate = partial;
      input.addEventListener("change", event => {
        event.stopPropagation();
        change(input.checked);
      });
      const caption = document.createElement("span");
      caption.textContent = text;
      label.append(input, caption);
      return label;
    };
    const group = (key, title, entries, isSelected, change, leaf) => {
      const details = document.createElement("details");
      details.className = "visibility-group";
      details.dataset.group = key;
      details.open = !collapsed.has(key);
      const summary = document.createElement("summary");
      const count = entries.filter(isSelected).length;
      const label = option(title, count === entries.length, change, count > 0 && count < entries.length);
      // The disclosure arrow expands the group; its checkbox only changes visibility.
      label.addEventListener("click", event => event.stopPropagation());
      summary.append(label);
      details.append(summary);
      const children = document.createElement("div");
      children.className = "visibility-children";
      entries.forEach(entry => children.append(leaf(entry)));
      details.append(children);
      this.floorOptions.append(details);
    };
    const visibleCount = floors.filter(floor => selected.has(String(floor.id))).length +
      roofs.filter(roof => this.showRoofs && !this.hiddenRoofs?.has(roof.id)).length +
      stairs.filter(stair => !this.hiddenStairs?.has(stair.id)).length;
    const total = floors.length + roofs.length + stairs.length;
    const all = option("Todos", total > 0 && visibleCount === total,
      checked => this.toggleFloor("__all_floors__", checked), visibleCount > 0 && visibleCount < total);
    all.querySelector("input").id = "floor-option-all";
    this.floorOptions.append(all);
    const storeys = new Map();
    floors.forEach(floor => {
      const key = floor.storey ? `storey:${floor.storey}` : `floor:${floor.id}`;
      if (!storeys.has(key)) storeys.set(key, []);
      storeys.get(key).push(floor);
    });
    storeys.forEach((entries, key) => {
      const storey = entries[0].storey;
      const title = ({ ground: "Térreo", upper: "Superior", basement: "Subsolo" })[storey] ||
        storey || entries[0].label || entries[0].id || "Pavimento";
      group(key, title, entries, floor => selected.has(String(floor.id)), checked => {
        const next = new Set(selected);
        entries.forEach(floor => checked ? next.add(String(floor.id)) : next.delete(String(floor.id)));
        this.renderView({ selectedFloorIds: next,
          activeFloor: Math.max(0, (this.currentConfig.floors ?? []).findIndex(floor => next.has(String(floor.id)))),
          showAllFloors: next.size !== 1 });
      }, floor => option(floor.label || floor.id || "Piso", selected.has(String(floor.id)),
        checked => this.toggleFloor(floor.id, checked)));
    });
    if (stairs.length) group("stairs", "Escadas", stairs,
      stair => !this.hiddenStairs?.has(stair.id), checked => this.toggleStairs(stairs.map(stair => stair.id), checked),
      stair => option(stair.stair.label || stair.id || "Escada", !this.hiddenStairs?.has(stair.id),
        checked => this.toggleStairs([stair.id], checked)));
    const toggleRoofs = (entries, checked) => {
      this.hiddenRoofs ??= new Set();
      entries.forEach(roof => checked ? this.hiddenRoofs.delete(roof.id) : this.hiddenRoofs.add(roof.id));
      this.showRoofs = roofs.some(roof => !this.hiddenRoofs.has(roof.id));
      this.renderView();
    };
    if (roofs.length) group("roofs", "Telhados", roofs,
      roof => this.showRoofs && !this.hiddenRoofs?.has(roof.id), checked => toggleRoofs(roofs, checked),
      roof => option(roof.label || roof.id || "Telhado", this.showRoofs && !this.hiddenRoofs?.has(roof.id),
        checked => toggleRoofs([roof], checked)));
    this.floorOptions.closest(".floor-selector")?.toggleAttribute("hidden", total === 0);
  }

  toggleFloor(id, checked) {
    const floors = this.currentConfig?.floors ?? [this.currentConfig];
    const selected = new Set(this.visibleFloors().map(floor => String(floor.id)));
    if (id === "__all_floors__") {
      this.showRoofs = checked;
      this.hiddenRoofs = new Set(checked ? [] : (this.allRoofs ?? []).map(roof => roof.id));
      this.hiddenStairs = new Set(checked ? [] : (this.allStairs ?? []).map(stair => stair.id));
      selected.clear();
      (checked ? floors : []).forEach(floor => selected.add(String(floor.id)));
    } else if (checked) selected.add(String(id));
    else selected.delete(String(id));
    const activeFloor = Math.max(0, floors.findIndex(floor => selected.has(String(floor.id))));
    return this.renderView({ activeFloor, selectedFloorIds: selected, showAllFloors: selected.size !== 1 });
  }

  selectFloor(id) {
    const floors = this.currentConfig?.floors;
    if (!Array.isArray(floors)) return this;
    const all = id === "__all_floors__";
    const index = floors.findIndex((floor) => String(floor.id) === String(all ? this.currentFloorId : id));
    if (!all && index < 0) return this;
    return this.renderView({ activeFloor: Math.max(0, index), showAllFloors: all });
  }

  selectFloors(ids) {
    const floors = this.currentConfig?.floors;
    if (!Array.isArray(floors)) return this;
    const selected = floors.filter((floor) => ids.includes(floor.id));
    const index = selected.length ? floors.indexOf(selected[0]) : 0;
    return this.renderView({ activeFloor: index, selectedFloorIds: selected.map((floor) => floor.id) });
  }

  /**
   * Carrega uma configuração JSON e renderiza todos os seus dados.
   * @param {Object} config Configuração da planta, incluindo pisos e objetos.
   * @param {Object} [options] Opções para preservar estado de apresentação.
   * @param {boolean} [options.preservePresentation=false] Mantém o estado de apresentação atual.
   * @returns {FloorPlan} A própria instância, para encadeamento.
   */
  load(config, { preservePresentation = false, sourceFilename = "" } = {}) {
    this.prepareProject(config);
    if (!preservePresentation) this.resetVisibility();
    this.configureViewport(this.model.viewport);
    this.centerTerrainFrontOnNextRender = !preservePresentation;
    const result = this.renderView({ preservePresentation });
    const sourceElement = document.querySelector("#project-source");
    if (sourceElement) {
      sourceElement.textContent = sourceFilename ? `Arquivo: ${sourceFilename}` : "";
      sourceElement.hidden = !sourceFilename;
    }
    return result;
  }

  resetVisibility() {
    const floors = this.currentConfig.floors ?? [this.currentConfig];
    this.selectedFloorIds = new Set(floors.filter(floor => floor.visible !== false).map(floor => String(floor.id)));
    this.showAllFloors = this.selectedFloorIds.size !== 1;
    this.hiddenRoofs = new Set(this.allRoofs.filter(roof => roof.visible === false).map(roof => roof.id));
    this.showRoofs = this.allRoofs.some(roof => !this.hiddenRoofs.has(roof.id));
    this.hiddenStairs = new Set((this.allStairs ?? []).filter(entry => entry.stair.visible === false).map(entry => entry.id));
    this.hiddenSlabs = new Set(this.allSlabs.filter(slab => slab.visible === false).map(slab => slab.key));
  }

  renderView({ activeFloor = null, showAllFloors = this.showAllFloors, selectedFloorIds = activeFloor === null && showAllFloors === this.showAllFloors ? this.selectedFloorIds : null, preservePresentation = true } = {}) {
    if (!this.preparedProject) throw new Error("Prepare um projeto antes de construir a vista");
    const config = this.currentConfig;
    this.showAllFloors = showAllFloors;
    document.querySelector("#empty-state")?.setAttribute("hidden", "");
    document.querySelector("#plan-workspace")?.removeAttribute("hidden");
    document.body?.classList.remove("page-empty");
    document.body?.classList.add("page-has-plan");
    if (!preservePresentation) {
      this.resetVisibility();
      selectedFloorIds = this.selectedFloorIds;
      this.facade3dCamera = { azimuthStep: 0, elevation: 30, zoom: 1 };
      this.solarSeason = config.solar?.season ?? "equinox";
      this.solarTime = config.solar?.time ?? "12:00";
    }
    if (this.solarSeasonSelect) {
      const availableSeason = [...this.solarSeasonSelect.options].some(
        (option) => option.value === this.solarSeason,
      );
      this.solarSeasonSelect.value = availableSeason ? this.solarSeason : "equinox";
      this.solarSeason = this.solarSeasonSelect.value;
    }
    this.updateSolarTimeControls();
    this.theme = {
      ...this.theme,
      ...(config.theme || {}),
      colors: { ...this.theme.colors, ...(this.catalog.colors || {}), ...(config.theme?.colors || {}) }
    };
    const requestedFloor = activeFloor ?? config.activeFloor;
    const configuredFloorIndex = Number.isInteger(requestedFloor)
      ? requestedFloor
      : config.floors?.findIndex((floorConfig) => floorConfig.id === this.currentFloorId);
    const floorIndex = configuredFloorIndex >= 0 ? configuredFloorIndex : 0;
    const floorConfig = config.floors?.[floorIndex] || config;
    this.selectedFloorIds = selectedFloorIds ? new Set(selectedFloorIds)
      : new Set((this.showAllFloors ? (config.floors ?? [config]) : [floorConfig]).map(floor => String(floor.id)));
    this.showAllFloors = this.selectedFloorIds.size !== 1;
    this.currentFloorId = floorConfig.id || null;
    this.currentFloorHeight = Number(floorConfig.z0 ?? 0);
    if (!Number.isFinite(this.currentFloorHeight)) {
      throw new Error("floor.z0 precisa ser numérico");
    }
    this.renderVisibilityOptions();
    const title = config.title || "Estudo da planta";
    if (this.titleElement) this.titleElement.textContent = title;
    if (typeof document !== "undefined") document.title = title;
    document.querySelector("#project-overview")?.removeAttribute("hidden");
    this.clearView();
    FloorPlanProject.restoreReferences(this);
    this.errors = [...this.preparedProject.errors, ...this.visibleFloors().filter(floor => floor !== floorConfig)
      .flatMap(floor => this.preparedProject.floorErrors.get(floor) ?? [])];
    this.warnings = this.preparedProject.warnings;
    this.hiddenSlabs ??= new Set();
    FloorPlanSlabs.updateList(this);
    try {
      this.renderTerrain(config.terrain);
    } catch (error) {
      this.errors.push({ category: "presentation", message: error.message });
    }
    this.renderPlanFloors(config, floorConfig);
    FloorPlanStairHeadroomView.render(this);
    FloorPlanStairAccessView.render(this);
    this.updateLayerVisibility();
    this.renderMultiFloorUnderlay(floorConfig);
    try {
      this.applyBuildingPlacement(config.building);
    } catch (error) {
      this.errors.push({ category: "presentation", message: error.message });
    }
    FloorPlanPathView.render(this);
    const visibleRoofs = this.allRoofs;
    this.renderRoofs(visibleRoofs);
    FloorPlanHeadroomView.render(this);
    if (this.roofSwitch) {
      const hasRoofs = this.allRoofs.length > 0;
      this.roofSwitch.hidden = !hasRoofs;
      this.roofSwitch.checked = this.showRoofs;
      this.roofSwitch.indeterminate = this.showRoofs && this.allRoofs.some(roof => this.hiddenRoofs?.has(roof.id));
      this.roofSwitch.closest(".visibility-switch")?.toggleAttribute("hidden", true);
    }
    this.updateRoofVisibility();
    this.renderGuides(this.showAllFloors && config.floors
      ? [...(config.guides ?? []), ...this.visibleFloors().flatMap((floor) => floor.guides ?? [])]
      : this.visibleGuides(config, floorConfig));
    const defaultFacades = [
      { id: "front", label: "Fachada frontal", direction: "front" },
      { id: "rear", label: "Fachada posterior", direction: "rear" },
      { id: "left", label: "Fachada lateral esquerda", direction: "left" },
      { id: "right", label: "Fachada lateral direita", direction: "right" },
    ];
    const facades = config.facades ?? defaultFacades;
    this.renderFacades(facades);
    this.observeFacade3D();
    this.updateSummary();
    this.updateErrorList();
    [this.downloadButton, this.markdownButton, this.dxfButton].forEach(
      (button) => {
        if (button) button.hidden = false;
      },
    );
    return this;
  }

  /**
   * Lê um arquivo JSON selecionado pelo usuário e carrega sua configuração.
   * @param {File} file Arquivo JSON local.
   * @returns {Promise<FloorPlan>} A instância após o carregamento.
   */
  async loadFile(file) {
    await Promise.all([window.FloorPlanWindowLibraryReady, window.FloorPlanItemLibraryReady]);
    const sourceText = await file.text();
    const config = FloorPlanParser.parse(sourceText, { filename: file.name });
    this.currentSourceText = sourceText;
    return this.load(config, { sourceFilename: file.name });
  }

  formatMeters(value) {
    return FloorPlanMetrics.formatMeters(value);
  }

  roofTypeLabel(type) {
    return FloorPlanMetrics.roofTypeLabel(type);
  }

  roofOrientationLabel(orientation) {
    return FloorPlanMetrics.roofOrientationLabel(orientation);
  }

  formatFixed(value) {
    return FloorPlanMetrics.formatFixed(value);
  }

  preparePrint() {
    return FloorPlanViewport.preparePrint(this);
  }

  clearPrintScale() {
    return FloorPlanViewport.clearPrintScale(this);
  }

  updateSummary() {
    return FloorPlanLists.updateSummary(this);
  }

  updateRoomList() {
    return FloorPlanLists.updateRoomList(this);
  }

  updateFloorSummary() {
    return FloorPlanLists.updateFloorSummary(this);
  }

  updateItemList() {
    return FloorPlanLists.updateItemList(this);
  }

  updateRoofList() {
    return FloorPlanLists.updateRoofList(this);
  }

  updateOpeningList() {
    return FloorPlanLists.updateOpeningList(this);
  }

  updateWindowList() {
    return FloorPlanLists.updateWindowList(this);
  }

  findNaturalCommunications() {
    return FloorPlanCommunications.fromReferences(this, this.roomElements);
  }

  updateNaturalList() {
    return FloorPlanLists.updateNaturalList(this);
  }

  updateErrorList() {
    return FloorPlanLists.updateErrorList(this);
  }
  /**
   * Gera a representação ASCII do piso corrente.
   * @returns {string} Layout textual da planta.
   */
  asciiLayout() {
    return FloorPlanTextExport.asciiLayout(this);
  }

  markdownText(value) {
    return FloorPlanTextExport.markdownText(this, value);
  }

  downloadMarkdownLegacy(filename = "planta-terrea-layout.md") {
    return FloorPlanTextExport.downloadMarkdownLegacy(this, filename);
  }

  /**
   * Gera e baixa o layout textual em Markdown.
   * @param {string} [filename="planta-layout.md"] Nome do arquivo baixado.
   * @returns {void} Inicia o download no navegador.
   */
  downloadMarkdown(filename = "planta-layout.md") {
    return FloorPlanTextExport.downloadMarkdown(this, filename);
  }
  /**
   * Gera e baixa uma cópia HTML portátil da planta atual.
   * @param {string} [filename="planta-terrea-gerada.html"] Nome do arquivo baixado.
   * @returns {Promise<void>} Conclusão da preparação e do download.
   */
  async downloadHtml(filename = "planta-terrea-gerada.html") {
    return FloorPlanHtmlExport.downloadHtml(this, filename);
  }

}

window.FloorPlan = FloorPlan;
