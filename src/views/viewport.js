const FLOOR_PLAN_MIN_SCALE = 40;
const FloorPlanViewport = {
  observeWidth(plan, Observer, scheduleFrame = requestAnimationFrame) {
    const target = plan.root?.parentElement || plan.root;
    if (!target) return;
    let previousWidth = null;
    let resizeScheduled = false;
    plan.viewportResizeObserver = new Observer((entries) => {
      const width = entries[0]?.contentRect?.width;
      if (Number.isFinite(width)) {
        if (width === previousWidth) return;
        previousWidth = width;
      }
      if (resizeScheduled) return;
      resizeScheduled = true;
      scheduleFrame(() => {
        resizeScheduled = false;
        plan.resizeViewport();
      });
    });
    plan.viewportResizeObserver.observe(target);
  },

  // The historical view reverses both screen axes; the Cartesian view reverses Y.
  originAfterDrag(origin, dx, dy, scale, frame = "legacy") {
    return [
      origin[0] + (frame === "cartesian" ? -dx : dx) / scale,
      origin[1] + dy / scale,
    ];
  },

  configure(plan, viewport) {
    const size = Array.isArray(viewport?.size)
      ? viewport.size.map(Number)
      : [20, 20];
    const origin = [0, 0];
    if (size.length !== 2 || size.some((value) => !(value > 0))) {
      throw new Error("Viewport size must contain two positive metre values");
    }
    if (
      origin.length !== 2 ||
      origin.some((value) => !Number.isFinite(value))
    ) {
      throw new Error("Viewport origin must contain two numeric metre values");
    }
    plan.viewport = { size, origin };
    plan.viewportTerrainOffset = [0, 0];
    if (plan.root.dataset)
      plan.root.dataset.coordinateFrame =
        plan.model?.coordinateFrame ?? "legacy";
    plan.root.style.setProperty("--viewport-width", size[0]);
    plan.root.style.setProperty("--viewport-height", size[1]);
    plan.root.style.setProperty("--viewport-origin-x", origin[0]);
    plan.root.style.setProperty("--viewport-origin-y", origin[1]);
    this.resize(plan);
  },

  setTerrainOffset(plan, x = 0, y = 0) {
    if (!plan.viewport || plan.model?.coordinateFrame !== "cartesian") return;
    const previous = plan.viewportTerrainOffset ?? [0, 0];
    plan.viewport.origin[0] += x - previous[0];
    plan.viewport.origin[1] += y - previous[1];
    plan.viewportTerrainOffset = [x, y];
    plan.root.style.setProperty("--viewport-origin-x", plan.viewport.origin[0]);
    plan.root.style.setProperty("--viewport-origin-y", plan.viewport.origin[1]);
    this.updateTerrain(plan);
    this.updateSummary(plan);
  },

  centerOnX(plan, coordinate) {
    if (!plan.viewport || !Number.isFinite(coordinate)) return;
    plan.viewport.origin[0] = coordinate - plan.viewport.size[0] / 2;
    plan.root.style.setProperty("--viewport-origin-x", plan.viewport.origin[0]);
    this.updateTerrain(plan);
    this.updateSummary(plan);
  },

  centerOn(plan, x, y) {
    if (!plan.viewport || !Number.isFinite(x) || !Number.isFinite(y)) return;
    plan.viewport.origin[0] = x - plan.viewport.size[0] / 2;
    plan.viewport.origin[1] = y - plan.viewport.size[1] / 2;
    plan.root.style.setProperty("--viewport-origin-x", plan.viewport.origin[0]);
    plan.root.style.setProperty("--viewport-origin-y", plan.viewport.origin[1]);
    this.updateTerrain(plan);
    this.updateSummary(plan);
  },

  resize(plan) {
    const previousScale = plan.viewportScale;
    const [width] = plan.viewport.size;
    const availableWidth =
      plan.root.parentElement?.getBoundingClientRect?.().width ||
      plan.root.parentElement?.clientWidth ||
      width * plan.viewportScale;
    plan.viewportScale = Math.max(
      FLOOR_PLAN_MIN_SCALE,
      availableWidth / width,
    );
    plan.root.style.setProperty("--m", `${plan.viewportScale}px`);
    this.updateSummary(plan);
    if (
      previousScale !== plan.viewportScale &&
      plan.facadeDefinitions?.length &&
      plan.facadeLayer?.querySelector(".facade-view")
    ) {
      plan.renderFacades(plan.facadeDefinitions);
    }
  },

  updateSummary(plan) {
    if (!plan.viewportSummary) return;
    const [width, height] = plan.viewport.size;
    const offset = plan.viewportTerrainOffset ?? [0, 0];
    const [originX, originY] = plan.viewport.origin.map(
      (value, index) => value - offset[index],
    );
    plan.viewportSummary.textContent = `Viewport: ${plan.formatMeters(width)}m × ${plan.formatMeters(height)}m · origem (${plan.formatMeters(originX)}, ${plan.formatMeters(originY)})m · escala ${plan.viewportScale.toFixed(2)} px/m`;
  },

  beginPan(plan, event) {
    if (event.button !== 0 || event.target.closest("button, select, input, a"))
      return;
    plan.pointerPan = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      origin: [...plan.viewport.origin],
    };
    plan.root.setPointerCapture(event.pointerId);
    plan.root.classList.add("is-panning");
  },

  updatePan(plan, event) {
    if (!plan.pointerPan || event.pointerId !== plan.pointerPan.id) return;
    const dx = event.clientX - plan.pointerPan.x;
    const dy = event.clientY - plan.pointerPan.y;
    const origin = this.originAfterDrag(
      plan.pointerPan.origin,
      dx,
      dy,
      plan.viewportScale,
      plan.model?.coordinateFrame,
    );
    plan.viewport.origin[0] = origin[0];
    plan.viewport.origin[1] = origin[1];
    plan.root.style.setProperty("--viewport-origin-x", plan.viewport.origin[0]);
    plan.root.style.setProperty("--viewport-origin-y", plan.viewport.origin[1]);
    this.updateTerrain(plan);
    this.updateSummary(plan);
  },

  endPan(plan, event) {
    if (plan.pointerPan && (!event || event.pointerId === plan.pointerPan.id)) {
      plan.pointerPan = null;
      plan.root.classList.remove("is-panning");
    }
  },

  updateTerrain(plan) {
    const [width, height] = plan.viewport.size;
    const [originX, originY] = plan.viewport.origin;
    const viewBox = `${originX} ${originY} ${width} ${height}`;
    plan.terrainLayer?.setAttribute("viewBox", viewBox);
    plan.guidesLayer?.setAttribute("viewBox", viewBox);
    plan.roofLayer?.setAttribute("viewBox", viewBox);
  },

  preparePrint(plan) {
    const [siteWidth, siteHeight] = plan.viewport.size;
    if (!(siteWidth > 0) || !(siteHeight > 0)) return;

    const mmToPx = 96 / 25.4;
    const printableWidth = 200 * mmToPx;
    const printableHeight = (287 - 24) * mmToPx;
    const maxScale = Math.min(
      printableWidth / siteWidth,
      printableHeight / siteHeight,
    );
    const printScale = Math.max(1, Math.floor(maxScale * 10) / 10);
    plan.root.style.setProperty("--print-m", `${printScale}px`);
    plan.root.dataset.printSplitRequired = "false";
  },

  clearPrintScale(plan) {
    plan.root.style.removeProperty("--print-m");
    delete plan.root.dataset.printSplitRequired;
  },
};

window.FloorPlanViewport = FloorPlanViewport;
