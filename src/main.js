const FloorPlanNavigation = {
  storageKey: "floor-plan-navigation-v1",

  bind({ navigation, document, window }) {
    const links = () =>
      [...(navigation?.querySelectorAll?.("a[href^='#']") ?? [])];
    const linkId = (link) => {
      try {
        return decodeURIComponent(link.getAttribute("href").slice(1));
      } catch {
        return "";
      }
    };
    const select = (id) => {
      const link = links().find((entry) => linkId(entry) === id);
      if (!link) return null;
      links().forEach((entry) => {
        if (entry === link) entry.setAttribute("aria-current", "location");
        else entry.removeAttribute("aria-current");
      });
      try {
        window.localStorage?.setItem(this.storageKey, id);
      } catch {
        // Navigation still works when browser storage is unavailable.
      }
      return link;
    };
    const openTarget = (id) => {
      if (!select(id)) return false;
      const target = document.getElementById(id);
      const accordion = target?.closest("details");
      if (accordion) accordion.open = true;
      return true;
    };
    const savedTarget = () => {
      try {
        const saved = window.localStorage?.getItem(this.storageKey);
        return links().some((link) => linkId(link) === saved) ? saved : "";
      } catch {
        return "";
      }
    };
    const restoreSavedTarget = () => {
      let id = "";
      try {
        id = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        id = "";
      }
      if (!links().some((link) => linkId(link) === id)) id = savedTarget();
      if (!id || !openTarget(id)) return;
      document.getElementById(id)?.scrollIntoView?.({
        behavior: "smooth",
        block: "start",
      });
    };
    let restoreAfterSharedPlan = window.location.hash.startsWith("#json=");
    if (restoreAfterSharedPlan) {
      window.addEventListener("floorplan:loaded", () => {
        if (!restoreAfterSharedPlan) return;
        restoreAfterSharedPlan = false;
        restoreSavedTarget();
      });
    }
    const openHashTarget = () => {
      let id;
      try {
        id = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      return id ? openTarget(id) : false;
    };
    navigation?.addEventListener("click", (event) => {
      const link = event.target.closest?.("a[href^='#']");
      if (!link) return;
      event.preventDefault?.();
      const id = linkId(link);
      if (!openTarget(id)) return;
      document.getElementById(id)?.scrollIntoView?.({
        behavior: "smooth",
        block: "start",
      });
    });
    window.addEventListener("hashchange", openHashTarget);
    if (window.location.hash) {
      if (openHashTarget()) return;
      // Shared-plan hashes are left intact until the plan finishes loading.
      return;
    }
    restoreSavedTarget();
  },
};
window.FloorPlanNavigation = FloorPlanNavigation;
if (typeof document !== "undefined")
  FloorPlanNavigation.bind({
    navigation: document.querySelector(".project-navigation"),
    document,
    window,
  });

class FloorPlan {
  /**
   * Cria a fachada da planta e conecta os elementos da interface.
   * @param {Object} options Opções e referências aos elementos HTML da aplicação.
   * @param {Object} options.dom Referências aos elementos HTML da aplicação.
   * @param {HTMLElement} options.dom.root Elemento que recebe o desenho da planta.
   * @param {Object|null} [options.catalog] Catálogo de tipos e cores reutilizáveis.
   * @param {number} [options.scale=56] Escala inicial em pixels por metro.
   */
  constructor(options) {
    this.initState(options);
    this.initLayers();
    this.bindViewport();
    this.bindExports();
    this.bindVisibilityControls();
    this.bindProjectionAccordions();
    this.bindSolarAndCameraControls();
    this.bindFileInput();
  }

  initState({ dom = {}, catalog = null, scale = 56 }) {
    Object.assign(this, dom);
    this.catalog = catalog ||
      window.FloorPlanCatalog || { colors: {}, items: {}, openings: {} };
    this.facade3dCamera = { azimuthStep: 0, elevation: 30, zoom: 1 };
    this.solarSeason = this.solarSeasonSelect?.value || "equinox";
    this.sunlightEnabled = this.solarLightEnabledInput?.checked ?? true;
    this.solarTime =
      this.solarTimeDisplay?.value ||
      this.solarTimeDisplay?.textContent ||
      "12:00";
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
    this.currentFloorX = 0;
    this.currentFloorY = 0;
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
    this.theme = {
      colors: {
        red: "#c94c4c",
        blue: "#4d7899",
        green: "#628b5a",
        gray: "#777",
        circulation: "#f5eede",
        hazel: "var(--theme-hazel)",
      },
    };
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
    this.roofLayer = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
    this.roofLayer.classList.add("roof-overlay-layer");
    this.roofLayer.setAttribute("aria-label", "Telhados");
    this.root.append(this.roofLayer);
    this.annotationLayer = document.createElement("div");
    this.annotationLayer.className = "plan-annotations-layer";
    this.root.append(this.annotationLayer);
    this.multiFloorMode = true;
    this.showRoofs = true;

    this.root.style.setProperty("--m", `${this.viewportScale}px`);
  }

  bindViewport() {
    this.root.addEventListener("pointerdown", (event) =>
      this.beginViewportPan(event),
    );
    this.root.addEventListener("pointermove", (event) =>
      this.updateViewportPan(event),
    );
    this.root.addEventListener("pointerup", (event) =>
      this.endViewportPan(event),
    );
    this.root.addEventListener("pointercancel", (event) =>
      this.endViewportPan(event),
    );
    this.root.addEventListener("lostpointercapture", () => {
      this.pointerPan = null;
    });
    FloorPlanDom.configureWallTooltip(this);
    if (typeof ResizeObserver !== "undefined") {
      FloorPlanViewport.observeWidth(this, ResizeObserver);
    } else if (typeof window !== "undefined") {
      window.addEventListener("resize", () => this.resizeViewport());
    }
  }

  hideControl(control, selector, { hideInput = false } = {}) {
    return FloorPlanVisibilityControls.hideControl(control, selector, {
      hideInput,
    });
  }

  bindExports() {
    return FloorPlanExportControls.bind(this);
  }

  bindVisibilityControls() {
    return FloorPlanVisibilityControls.bind(this);
  }

  bindProjectionAccordions() {
    this.planLayoutSection = this.root?.closest(".plan-layout");
    this.elevationsSection = this.facadeLayer?.closest(
      ".facade-secondary-section",
    );
    this.facade3dSection = this.facade3dLayer?.closest(".facade-3d-section");
    this.elevationsSection?.addEventListener("toggle", () => {
      if (!this.elevationsSection.open || !this.facadesDirty) return;
      const render = () => this.renderFacades(this.facadeDefinitions);
      if (window.FloorPlanSession?.measure)
        window.FloorPlanSession.measure("elevações 2D sob demanda", render);
      else render();
    });
    this.facade3dSection?.addEventListener("toggle", () => {
      if (this.facade3dSection.open) this.activateFacade3D();
    });
  }

  bindSolarAndCameraControls() {
    return FloorPlanSolarCameraControls.bind(this);
  }

  bindFileInput() {
    if (this.jsonInput) {
      this.jsonInput.addEventListener("change", async (event) => {
        const [file] = event.target.files;
        if (!file) return;

        try {
          await this.loadFile(file);
        } catch (error) {
          window.FloorPlanBootstrap?.report(error, {
            title: "Não foi possível carregar a planta",
            message: error.message,
          });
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
    return FloorPlanColors.themedValue(this, color, "line");
  }

  themeFillColor(color) {
    return FloorPlanColors.themedValue(this, color, "fill");
  }

  normalizeOverlapTargets(value) {
    if (value === undefined) return [];
    const values = Array.isArray(value) ? value : [value];
    return values
      .map((target) => {
        if (target && typeof target === "object")
          return String(target.with ?? target.target ?? "").trim();
        return String(target).trim();
      })
      .filter(Boolean);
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
   * @param {Object} [options] Opções de atualização da apresentação.
   * @returns {Object|null} Elemento visual do cômodo.
   */
  addRoom(room, options) {
    return FloorPlanDom.addRoom(this, room, options);
  }
  normalizeGeometryAtFloor(data, floorConfig) {
    return FloorPlanGeometryDomain.normalizeGeometryAtFloor(
      this,
      data,
      floorConfig,
    );
  }

  addSpanningStairs(config, floorConfig) {
    return FloorPlanGeometryDomain.addSpanningStairs(this, config, floorConfig);
  }
  addRooms(rooms) {
    return FloorPlanViewRendering.addRooms.call(this, rooms);
  }

  renderPlanFloors(config, selectedFloor) {
    return FloorPlanViewRendering.renderPlanFloors.call(
      this,
      config,
      selectedFloor,
    );
  }

  renderWallsForFloor(floorConfig, options = {}) {
    return FloorPlanViewRendering.renderWallsForFloor.call(
      this,
      floorConfig,
      options,
    );
  }

  prepareRoomReferences(config) {
    return FloorPlanReferences.prepareRoomReferences(this, config);
  }

  registerGlobalPartReferences() {
    return FloorPlanReferenceGeometry.registerGlobalPartReferences(this);
  }

  registerFloorReferences(config) {
    return FloorPlanReferenceGeometry.registerFloorReferences(this, config);
  }

  registerRoofReferences(config) {
    return FloorPlanReferenceGeometry.registerRoofReferences(this, config);
  }

  registerStaticGuideReferences(config) {
    return FloorPlanReferenceGeometry.registerStaticGuideReferences(
      this,
      config,
    );
  }

  registerStaticZoneReferences(config) {
    return FloorPlanReferenceGeometry.registerStaticZoneReferences(
      this,
      config,
    );
  }

  validateGlobalObjectIds(config) {
    return FloorPlanReferences.validateGlobalObjectIds(this, config);
  }

  visibleZones(config, floorConfig) {
    return FloorPlanReferences.visibleZones(this, config, floorConfig);
  }

  visibleGuides(config, floorConfig) {
    return FloorPlanReferences.visibleGuides(this, config, floorConfig);
  }

  createRoomReference(id) {
    return FloorPlanRoomGeometry.createRoomReference(this, id);
  }

  normalizeParts(parts) {
    return FloorPlanRoomGeometry.normalizeParts(this, parts);
  }

  getRoomGeometry(id) {
    return FloorPlanRoomGeometry.getRoomGeometry(this, id);
  }
  normalizeGeometry(data) {
    return FloorPlanGeometryDomain.normalizeGeometry(this, data);
  }

  normalizeWalls(walls) {
    return FloorPlanGeometryDomain.normalizeWalls(walls);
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

  renderFacades(facades = [], { force = false } = {}) {
    this.facadeDefinitions = facades;
    const section = this.facadeLayer?.closest(".facade-secondary-section");
    if (!force && section && !section.open) {
      this.facadeLayer.replaceChildren();
      this.secondaryFacadeLayer?.replaceChildren();
      section.hidden = facades.length === 0;
      this.facadesDirty = true;
      return;
    }
    this.facadesDirty = false;
    return FloorPlanFacades.render(this, facades);
  }

  renderFacade3D() {
    if (!this.facade3dActivated) return;
    this.errors = this.errors.filter((error) => error.source !== "facade-3d");
    const result = window.FloorPlanSession?.measure
      ? window.FloorPlanSession.measure("perspectiva 3D", () =>
          window.FloorPlanFacades3D?.render(this, { direction: "front" }),
        )
      : window.FloorPlanFacades3D?.render(this, { direction: "front" });
    this.updateSummary();
    return result;
  }

  updateFacadeObjectVisibility({ rebuild = false } = {}) {
    if (rebuild && this.facade3dActivated) {
      this.renderFacade3D();
      return;
    }
    const update = this.facade3dLayer?._updateFacadeObjects;
    if (update) {
      if (FloorPlanSession.measure("visibilidade de lajes e itens 3D", update))
        this.updateSummary();
    } else if (this.facade3dSection?.open) {
      this.activateFacade3D();
    }
  }

  activateFacade3D() {
    if (!this.currentConfig || !this.facade3dLayer) return;
    this.facade3dActivated = true;
    this.facade3dObserver?.disconnect();
    try {
      this.renderFacade3D();
    } catch (error) {
      const detail = error?.stack || error?.message || String(error);
      this.errors.push({
        category: "presentation",
        message: `Falha ao renderizar a fachada 3D: ${detail}`,
        source: "facade-3d",
      });
      window.FloorPlanFacades3D?.clear(this.facade3dLayer);
      const message = document.createElement("pre");
      message.className = "facade-3d-error";
      message.textContent = `Falha ao renderizar a fachada 3D:\n${detail}`;
      this.facade3dLayer.append(message);
      this.updateSummary();
    }
  }

  observeFacade3D() {
    const section = this.facade3dLayer?.closest(".facade-3d-section");
    if (!section) return;
    section.hidden = false;
    if (section.open) this.activateFacade3D();
    else if (this.facade3dActivated) {
      this.facade3dActivated = false;
      window.FloorPlanFacades3D?.clear(this.facade3dLayer);
    }
  }

  formatSolarTime(hour) {
    const minutes = Math.round(hour * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }

  availableSolarHours() {
    return FloorPlanSolarCameraControls.availableSolarHours(this);
  }

  updateSolarTimeControls() {
    return FloorPlanSolarCameraControls.updateSolarTimeControls(this);
  }

  adjustSolarTime(direction) {
    return FloorPlanSolarCameraControls.adjustSolarTime(this, direction);
  }

  adjustFacade3DCamera(action) {
    return FloorPlanSolarCameraControls.adjustFacade3DCamera(this, action);
  }

  renderRoofs(roofs = []) {
    return FloorPlanRoofs.render(this, roofs);
  }

  updateRoofVisibility() {
    return FloorPlanVisibilityControls.updateRoofVisibility(this);
  }

  updateVisibilityHeading() {
    return FloorPlanVisibilityControls.updateVisibilityHeading(this);
  }
  resolveExpression(expression, localOrigin = null) {
    return FloorPlanGeometry.resolveExpression.call(
      this,
      expression,
      localOrigin,
    );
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
    return FloorPlanOpeningView.clipProjection(
      this,
      element,
      geometry,
      opening,
    );
  }

  renderLowerFloorProjection(floors, fromFloor, fromHeight, opening) {
    return FloorPlanOpeningView.renderLowerFloorProjection(
      this,
      floors,
      fromFloor,
      fromHeight,
      opening,
    );
  }

  addVisibleVerticalOpenings(config, floorConfig) {
    return FloorPlanOpeningView.addVisibleVerticalOpenings(
      this,
      config,
      floorConfig,
    );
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

  calculateNetRoomArea(roomId) {
    return FloorPlanMetrics.calculateNetRoomArea(this, roomId);
  }

  subtractRectangles(rectangle, cutters) {
    return FloorPlanMetrics.subtractRectangles(rectangle, cutters);
  }

  fragmentWalls(fragment, source, sourceWalls) {
    return FloorPlanMetrics.fragmentWalls(fragment, source, sourceWalls);
  }

  updateOverlaps(options) {
    return FloorPlanLayerView.updateOverlaps(this, options);
  }

  syncOverlayLayers() {
    return FloorPlanLayerView.syncOverlayLayers(this);
  }

  cycleLayer() {
    return FloorPlanLayerView.cycleLayer(this);
  }

  updateLayerVisibility() {
    return FloorPlanVisibilityControls.updateLayerVisibility(this);
  }

  renderMultiFloorUnderlay(floorConfig = null) {
    return FloorPlanVisibilityControls.renderMultiFloorUnderlay(
      this,
      floorConfig,
    );
  }
  clearView() {
    this.clearFloorView();
    this.clearTerrain();
  }

  clearFloorView() {
    FloorPlanRenderer.clearGenerated(this.root);
    this.projectionLayer.replaceChildren();
    this.multiFloorLayer.replaceChildren();
    this.roofLayer?.replaceChildren();
    this.annotationLayer.replaceChildren();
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

  ensureHeightAnalysis() {
    return FloorPlanProject.prepareHeightAnalysis(this);
  }

  visibleFloors(config = this.currentConfig) {
    return FloorPlanVisibilityControls.visibleFloors(this, config);
  }

  visibleStairs() {
    return FloorPlanVisibilityControls.visibleStairs(this);
  }

  toggleStairs(ids, checked) {
    return FloorPlanVisibilityControls.toggleStairs(this, ids, checked);
  }

  renderStairVisibility(changedStairIds) {
    return FloorPlanSession.renderStairVisibility(this, changedStairIds);
  }

  renderVisibilityOptions(options) {
    return FloorPlanVisibilityControls.renderVisibilityOptions(this, options);
  }

  toggleFloor(id, checked) {
    return FloorPlanVisibilityControls.toggleFloor(this, id, checked);
  }

  selectFloor(id) {
    return FloorPlanSession.selectFloor(this, id);
  }

  selectFloors(ids) {
    return FloorPlanSession.selectFloors(this, ids);
  }

  /**
   * Carrega uma configuração JSON e renderiza todos os seus dados.
   * @param {Object} config Configuração da planta, incluindo pisos e objetos.
   * @param {Object} [options] Opções para preservar estado de apresentação.
   * @param {boolean} [options.preservePresentation=false] Mantém o estado de apresentação atual.
   * @returns {FloorPlan} A própria instância, para encadeamento.
   */
  load(config, { preservePresentation = false, sourceFilename = "" } = {}) {
    return FloorPlanSession.load(this, config, {
      preservePresentation,
      sourceFilename,
    });
  }

  resetVisibility() {
    return FloorPlanVisibilityControls.resetVisibility(this);
  }

  renderView({
    activeFloor = null,
    showAllFloors = this.showAllFloors,
    visibilityOnly = false,
    selectedFloorIds = activeFloor === null &&
    showAllFloors === this.showAllFloors
      ? this.selectedFloorIds
      : null,
    preservePresentation = true,
  } = {}) {
    return FloorPlanSession.renderView(this, {
      activeFloor,
      showAllFloors,
      selectedFloorIds,
      preservePresentation,
      visibilityOnly,
    });
  }

  /**
   * Lê um arquivo JSON selecionado pelo usuário e carrega sua configuração.
   * @param {File} file Arquivo JSON local.
   * @returns {Promise<FloorPlan>} A instância após o carregamento.
   */
  async loadFile(file) {
    await Promise.all([
      window.FloorPlanWindowLibraryReady,
      window.FloorPlanItemLibraryReady,
    ]);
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

  updateVisibilitySummary() {
    return FloorPlanLists.updateVisibilitySummary(this);
  }

  findNaturalCommunications() {
    return FloorPlanLists.findNaturalCommunications(this);
  }
  /**
   * Gera a representação ASCII do piso corrente.
   * @returns {string} Layout textual da planta.
   */
  asciiLayout() {
    return FloorPlanAsciiExport.layout(this);
  }

  markdownText(value) {
    return FloorPlanTextExport.markdownText(this, value);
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
