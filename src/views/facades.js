const FloorPlanFacades = {
  elevationView(plan) {
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig];
    return Object.assign(Object.create(plan), {
      showRoofs: plan.showRoofs,
      hiddenRoofs: new Set(plan.hiddenRoofs ?? []),
      hiddenStairs: new Set(),
      hiddenTerrainWallIds: new Set(),
      hiddenItemFloorIds: new Set(),
      selectedFloorIds: new Set(
        floors.filter(Boolean).map((floor) => String(floor.id ?? "")),
      ),
    });
  },

  updateRoofVisibility(plan) {
    [plan.facadeLayer, plan.secondaryFacadeLayer].forEach((layer) => {
      layer
        ?.querySelectorAll(
          ".facade-roof-occlusion, .facade-roof-face, .facade-roof, .facade-roof-eave, .facade-roof-ridge, .facade-roof-label",
        )
        .forEach((element) => {
          element.classList.toggle(
            "roof-hidden",
            !plan.showRoofs || plan.hiddenRoofs?.has(element.dataset.id),
          );
        });
    });
  },

  roomProjection(plan, definition, floor) {
    const { nominalGeometry, normalizedParts } = plan.getRoomGeometry(
      definition.id,
    );
    const defaultWallHeight = Number(floor?.h ?? 0);
    const geometry =
      nominalGeometry.z1 > nominalGeometry.z0
        ? nominalGeometry
        : {
            ...nominalGeometry,
            z1: nominalGeometry.z0 + defaultWallHeight,
            h: defaultWallHeight,
          };
    const id = String(definition.id || "");
    const registered = plan.roomDefinitions?.get(id);
    return {
      id,
      label: definition.label || definition.id || "",
      classes: registered?.classes,
      bay: window.FloorPlanBayWindow?.isBay(registered) ?? false,
      geometry,
      walls: plan.normalizeWalls(definition.walls),
      parts: registered?.parts?.length
        ? normalizedParts.map((part, index) => ({
            geometry: part,
            walls: plan.normalizeWalls(
              definition.parts?.find((source) => source.id === part.id)?.walls ??
                registered.parts[index]?.walls ??
                registered.walls,
            ),
          }))
        : null,
    };
  },

  render(plan, facades = []) {
    if (!plan.facadeLayer) return;
    const elevationPlan = this.elevationView(plan);
    plan.facadeLayer.replaceChildren();
    plan.secondaryFacadeLayer?.replaceChildren();
    const frontFacades = facades.filter(
      (facade) => (facade.direction || "front") === "front",
    );
    const secondaryFacades = facades.filter(
      (facade) => (facade.direction || "front") !== "front",
    );
    const frontSection = plan.facadeLayer.closest(".facade-section");
    const secondarySection =
      plan.secondaryFacadeLayer?.closest(".facade-section");
    if (frontSection && frontSection === secondarySection) {
      frontSection.toggleAttribute("hidden", facades.length === 0);
    } else {
      frontSection?.toggleAttribute("hidden", frontFacades.length === 0);
      secondarySection?.toggleAttribute(
        "hidden",
        secondaryFacades.length === 0,
      );
    }
    if (facades.length === 0) return;

    const svgNamespace = "http://www.w3.org/2000/svg";
    const style = FloorPlanViewStyle.read(plan);
    const scale = Number.parseFloat(style.value("--m")) || 56;
    const floorConfigs =
      elevationPlan.currentConfig?.floors ?? [elevationPlan.currentConfig];
    const stairs =
      (elevationPlan.visibleStairs?.() ?? elevationPlan.allStairs ?? [])
        .filter(
          (entry) =>
            !elevationPlan.hiddenStairs?.has(entry.id) &&
            !elevationPlan.invalidRoomIds?.has(entry.id),
        )
        .flatMap((entry) => {
          try {
            return elevationPlan.getRoomGeometry(entry.id).normalizedParts;
          } catch {
            return [];
          }
        });
    const rooms = floorConfigs.flatMap((floorConfig) =>
      (floorConfig?.rooms ?? []).flatMap((definition) => {
        try {
          return [this.roomProjection(elevationPlan, definition, floorConfig)];
        } catch {
          return [];
        }
      }),
    );
    const floorHeight = Math.max(...rooms.map(({ geometry }) => geometry.z1), 3);

    const visibleRoofs = (elevationPlan.allRoofs ?? []).filter(
      (roof) => !elevationPlan.hiddenRoofs?.has(roof.id),
    );
    const roofSurfaces = FloorPlanRoofs.intersectingSurfaces(
      elevationPlan,
      visibleRoofs,
    );
    const wallSilhouettes = FloorPlanFacadeGeometry.wallSilhouetteCache();

    facades.forEach((facade, index) => {
      FloorPlanFacadeElevation.render(elevationPlan, facade, index, {
        svgNamespace,
        scale,
        stairs,
        rooms,
        floorHeight,
        roofSurfaces,
        wallSilhouettes,
      });
    });
    this.updateRoofVisibility(elevationPlan);
  },
};

window.FloorPlanFacades = FloorPlanFacades;
