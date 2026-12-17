const FloorPlanSvg = {
  namespace: "http://www.w3.org/2000/svg",

  create(name, attributes = {}) {
    const element = document.createElementNS(FloorPlanSvg.namespace, name);
    for (const [key, value] of Object.entries(attributes))
      element.setAttribute(key, value);
    return element;
  },
};

window.FloorPlanSvg = FloorPlanSvg;
