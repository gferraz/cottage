const FloorPlanWallView = {
  renderIndependentWalls(plan) {
    plan.wallElements = [];
    if (plan.selectedFloorIds?.size === 0) return;
    plan.independentWalls.forEach((wall) => {
      if (
        wall.scopeFloorId &&
        (plan.selectedFloorIds
          ? !plan.selectedFloorIds.has(String(wall.scopeFloorId))
          : !plan.showAllFloors && wall.scopeFloorId !== plan.currentFloorId)
      )
        return;
      const floors =
        plan.currentConfig?.floors ??
        (plan.currentConfig ? [plan.currentConfig] : []);
      const visibleFloors = floors.filter((floor) =>
        wall.scopeFloorId
          ? floor.id === wall.scopeFloorId
          : plan.selectedFloorIds
            ? plan.selectedFloorIds.has(String(floor.id))
            : plan.showAllFloors || floor.id === plan.currentFloorId,
      );
      // Walls entirely below the floor cut are omitted. Terrain plinths that
      // end exactly at floor level still need to be visible in the plan.
      if (
        visibleFloors.length &&
        visibleFloors.every(
          (floor) => wall.z1 < plan.resolve(floor.z0 ?? 0) - 1e-9,
        )
      )
        return;
      const points = wall.path.points;
      points.slice(0, -1).forEach((point, index) => {
        const [[x0, y0], [x1, y1]] = FloorPlanWalls.wallSegment(
          wall,
          point,
          points[index + 1],
        );
        const length = Math.hypot(x1 - x0, y1 - y0);
        if (length <= 1e-9) return;
        const element = plan.add({
          id: `${wall.id}-segment-${index + 1}`,
          title: `Muro: ${wall.id}`,
          label: "",
          color: wall.color,
          pos: [
            (x0 + x1) / 2 - length / 2,
            (y0 + y1) / 2 - wall.thickness / 2,
            wall.z0,
          ],
          size: [length, wall.thickness, wall.h],
          classes: `plan-wall independent-wall${wall.stairFootprints?.length ? " wall-under-stair" : ""}`,
          showLabel: false,
        });
        const angle = Math.atan2(y1 - y0, x1 - x0);
        if (element.projectionGeometry)
          element.projectionGeometry.rotation = angle * 180 / Math.PI;
        element.style.transform = `rotate(${angle}rad)`;
        element.style.transformOrigin = "center";
        element.dataset.wallId = wall.id;
        if (wall.terrainOwned)
          element.toggleAttribute?.(
            "hidden",
            plan.hiddenTerrainWallIds?.has(wall.id) ?? false,
          );
        FloorPlanStairProjectionView.register(element, {
          role: "wall",
          occludes: true,
        });
        plan.wallElements.push(element);
      });
    });
  },
};

window.FloorPlanWallView = FloorPlanWallView;
