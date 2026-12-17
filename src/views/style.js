const FloorPlanViewStyle = {
  read(plan) {
    const declaration = getComputedStyle(plan.root);
    return {
      value(name, fallback = "") {
        return declaration.getPropertyValue(name).trim() || fallback;
      },
      number(name, fallback = 0) {
        const value = Number.parseFloat(declaration.getPropertyValue(name));
        return Number.isFinite(value) ? value : fallback;
      },
    };
  },
};

window.FloorPlanViewStyle = FloorPlanViewStyle;
