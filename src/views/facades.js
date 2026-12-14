const FloorPlanFacades = {
  updateRoofVisibility(plan) {
    [plan.facadeLayer, plan.secondaryFacadeLayer].forEach((layer) => {
      layer
        ?.querySelectorAll(
          ".facade-roof-occlusion, .facade-roof-face, .facade-roof, .facade-roof-eave, .facade-roof-ridge, .facade-roof-label",
        )
        .forEach((element) => {
          element.classList.toggle("roof-hidden", !plan.showRoofs);
        });
    });
  },

  render(plan, facades = []) {
    if (!plan.facadeLayer) return;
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
    const scale =
      Number.parseFloat(getComputedStyle(plan.root).getPropertyValue("--m")) ||
      56;
    const floorConfigs = plan.currentConfig?.floors ?? [plan.currentConfig];
    const stairs = (plan.visibleStairs?.() ?? plan.allStairs ?? [])
      .filter(
        (entry) =>
          !plan.hiddenStairs?.has(entry.id) &&
          !plan.invalidRoomIds?.has(entry.id),
      )
      .flatMap((entry) => {
        try {
          return plan.getRoomGeometry(entry.id).normalizedParts;
        } catch {
          return [];
        }
      });
    const rooms = floorConfigs.flatMap((floorConfig) =>
      (floorConfig?.rooms ?? []).flatMap((definition) => {
        try {
          const defaultWallHeight = Number(floorConfig?.h ?? 0);
          const resolved = plan.getRoomGeometry(definition.id);
          const parts = definition.parts?.length
            ? resolved.normalizedParts
            : null;
          const geometry = resolved.nominalGeometry;
          const facadeGeometry =
            geometry.z1 > geometry.z0
              ? geometry
              : {
                  ...geometry,
                  z1: geometry.z0 + defaultWallHeight,
                  h: defaultWallHeight,
                };
          const walls = plan.normalizeWalls(definition.walls);
          const room = {
            dataset: {
              id: definition.id || "",
              label: definition.label || definition.id || "",
            },
            geometryParts: parts?.map((part) => ({
              ...part,
              sourceWalls: definition.parts.find(
                (source) => source.id === part.id,
              )?.walls,
            })) ?? [facadeGeometry],
            x0: () => facadeGeometry.x,
            x1: () => facadeGeometry.x + facadeGeometry.w,
            y0: () => facadeGeometry.y,
            y1: () => facadeGeometry.y + facadeGeometry.l,
            z0: () => facadeGeometry.z0,
            z1: () => facadeGeometry.z1,
            w: () => facadeGeometry.w,
            l: () => facadeGeometry.l,
            wallState: (side) => walls[side],
            querySelector: () => null,
          };
          room.facadeFloorId = floorConfig?.id ?? null;
          room.facadeFloorZ0 = Number(floorConfig?.z0 ?? 0);
          return [room];
        } catch {
          return [];
        }
      }),
    );
    const floorHeight = Math.max(...rooms.map((room) => room.z1()), 3);

    const roofLimits = FloorPlanWalls.roofLimits(plan);
    const visibleRoofs = (plan.allRoofs ?? []).filter(
      (roof) => !plan.hiddenRoofs?.has(roof.id),
    );
    const roofSurfaces = FloorPlanRoofs.intersectingSurfaces(
      plan,
      visibleRoofs,
    );

    facades.forEach((facade, index) => {
      FloorPlanFacadeElevation.render(plan, facade, index, {
        svgNamespace,
        scale,
        stairs,
        rooms,
        floorHeight,
        roofLimits,
        roofSurfaces,
      });
    });
    this.updateRoofVisibility(plan);
  },
};

window.FloorPlanFacades = FloorPlanFacades;
