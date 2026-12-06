const FloorPlanLayers = {
  isLayerVisible(layer, cutoff) {
    return cutoff === "above-zero" ? layer > 0 : cutoff === null || layer <= cutoff;
  },

  calculateRoomArea(plan) {
    return FloorPlanMetrics.calculateRoomArea(plan);
  },

  calculateUnionArea(plan, rectangles) {
    return FloorPlanMetrics.calculateUnionArea(rectangles);
  },

  calculateNetRoomArea(plan, room) {
    return FloorPlanMetrics.calculateNetRoomArea(plan, room);
  },

  subtractRectangles(plan, rectangle, cutters) {
    return FloorPlanMetrics.subtractRectangles(rectangle, cutters);
  },

  fragmentWalls(plan, fragment, source, sourceWalls) {
    return FloorPlanMetrics.fragmentWalls(fragment, source, sourceWalls);
  },
};

window.FloorPlanLayers = FloorPlanLayers;
