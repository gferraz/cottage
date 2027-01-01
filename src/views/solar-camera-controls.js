const FloorPlanSolarCameraControls = {
  bind(plan) {
    if (plan.solarSeasonSelect) {
      plan.solarSeasonSelect.addEventListener("change", () => {
        plan.solarSeason = plan.solarSeasonSelect.value;
        this.updateSolarTimeControls(plan);
        this.updateLighting(plan);
        FloorPlanSession.save3dPresentation(plan);
      });
    }
    plan.solarLightEnabledInput?.addEventListener("change", () => {
      plan.sunlightEnabled = plan.solarLightEnabledInput.checked;
      this.updateLighting(plan);
      FloorPlanSession.save3dPresentation(plan);
    });
    if (plan.facade3dCameraControls) {
      plan.facade3dCameraControls.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-camera-action]");
        if (button)
          this.adjustFacade3DCamera(plan, button.dataset.cameraAction);
      });
    }
    plan.solarTimePrevious?.addEventListener("click", () =>
      this.adjustSolarTime(plan, -1),
    );
    plan.solarTimeNext?.addEventListener("click", () =>
      this.adjustSolarTime(plan, 1),
    );
  },

  updateLighting(plan) {
    if (!plan.facade3dSection?.open) return;
    const update = plan.facade3dLayer?._updateFacadeSun;
    if (update) FloorPlanSession.measure("iluminação da perspectiva 3D", update);
  },

  availableSolarHours(plan) {
    const fallbackHours = Array.from(
      { length: 25 },
      (_, index) => index / 2 + 6,
    );
    if (!plan.currentConfig || !window.FloorPlan3DSun?.position)
      return fallbackHours;
    const hours = [];
    let hasSolarPosition = false;
    const twilightElevation = window.FloorPlan3DSun.twilightElevation ?? -6;
    for (let hour = 0; hour < 24; hour += 0.5) {
      const time = plan.formatSolarTime(hour);
      const position = window.FloorPlan3DSun.position(
        {
          ...plan.currentConfig,
          solar: {
            ...plan.currentConfig.solar,
            season: plan.solarSeason,
            time,
          },
        },
        plan.terrainReference,
      );
      if (position) hasSolarPosition = true;
      if (position && position.elevation >= twilightElevation) hours.push(hour);
    }
    return hasSolarPosition ? hours : fallbackHours;
  },

  updateSolarTimeControls(plan) {
    const hours = this.availableSolarHours(plan);
    const currentHour = plan.solarTime
      .split(":")
      .reduce(
        (hours, value, index) => hours + Number(value) / (index === 0 ? 1 : 60),
        0,
      );
    let selectedIndex = hours.indexOf(currentHour);
    if (selectedIndex < 0 && hours.length) {
      selectedIndex = hours.reduce(
        (closest, hour, index) =>
          Math.abs(hour - currentHour) < Math.abs(hours[closest] - currentHour)
            ? index
            : closest,
        0,
      );
      plan.solarTime = plan.formatSolarTime(hours[selectedIndex]);
    }
    if (plan.solarTimeDisplay)
      plan.solarTimeDisplay.textContent = plan.solarTime;
    if (plan.solarTimePrevious) {
      plan.solarTimePrevious.disabled = selectedIndex <= 0;
    }
    if (plan.solarTimeNext) {
      plan.solarTimeNext.disabled =
        selectedIndex < 0 || selectedIndex >= hours.length - 1;
    }
  },

  adjustSolarTime(plan, direction) {
    const hours = this.availableSolarHours(plan);
    if (!hours.length) return;
    const currentHour = plan.solarTime
      .split(":")
      .reduce(
        (hours, value, index) => hours + Number(value) / (index === 0 ? 1 : 60),
        0,
      );
    const currentIndex = hours.indexOf(currentHour);
    const startIndex =
      currentIndex < 0
        ? hours.reduce(
            (closest, hour, index) =>
              Math.abs(hour - currentHour) <
              Math.abs(hours[closest] - currentHour)
                ? index
                : closest,
            0,
          )
        : currentIndex;
    const nextIndex = Math.max(
      0,
      Math.min(hours.length - 1, startIndex + direction),
    );
    if (nextIndex === startIndex && currentIndex >= 0) return;
    plan.solarTime = plan.formatSolarTime(hours[nextIndex]);
    this.updateSolarTimeControls(plan);
    this.updateLighting(plan);
    FloorPlanSession.save3dPresentation(plan);
  },

  adjustFacade3DCamera(plan, action) {
    const camera = plan.facade3dCamera;
    if (!camera) return;
    if (action === "azimuth-left")
      camera.azimuthStep = (camera.azimuthStep + 23) % 24;
    else if (action === "azimuth-right")
      camera.azimuthStep = (camera.azimuthStep + 1) % 24;
    else if (action === "elevation-up")
      camera.elevation = Math.min(90, camera.elevation + 15);
    else if (action === "elevation-down")
      camera.elevation = Math.max(0, camera.elevation - 15);
    else if (action === "zoom-in")
      camera.zoom = Math.min(2.5, camera.zoom * 1.25);
    else if (action === "zoom-out")
      camera.zoom = Math.max(0.65, camera.zoom / 1.25);
    else return;
    FloorPlanSession.save3dPresentation(plan);
    plan.facade3dLayer?._updateFacadeCamera?.();
  },
};

window.FloorPlanSolarCameraControls = FloorPlanSolarCameraControls;
