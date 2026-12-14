const FloorPlanLayers = {
  isLayerVisible(layer, cutoff) {
    return cutoff === "above-zero"
      ? layer > 0
      : cutoff === null || layer <= cutoff;
  },

  calculateRoomArea(plan) {
    return FloorPlanMetrics.calculateRoomArea(plan);
  },

  calculateUnionArea(_plan, rectangles) {
    return FloorPlanMetrics.calculateUnionArea(rectangles);
  },

  calculateNetRoomArea(plan, id) {
    return FloorPlanMetrics.calculateNetRoomArea(plan, id);
  },

  subtractRectangles(_plan, rectangle, cutters) {
    return FloorPlanMetrics.subtractRectangles(rectangle, cutters);
  },

  fragmentWalls(_plan, fragment, source, sourceWalls) {
    return FloorPlanMetrics.fragmentWalls(fragment, source, sourceWalls);
  },
};

window.FloorPlanLayers = FloorPlanLayers;
