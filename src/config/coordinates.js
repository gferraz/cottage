const FloorPlanCoordinates = {
  normalizedKey: Symbol("normalized-coordinate-system"),
  reflectedPosition: Symbol("reflected-position"),

  internalWall(value) {
    return typeof value === "string"
      ? value.replace(/(^|\.)(front|rear)$/, (_, prefix, side) => prefix + ({ front: "top", rear: "bottom" }[side]))
      : value;
  },

  publicWall(value) {
    return typeof value === "string"
      ? value.replace(/(^|\.)(top|bottom)$/, (_, prefix, side) => prefix + ({ top: "front", bottom: "rear" }[side]))
      : value;
  },

  readState(config) {
    const normalized = Boolean(config[this.normalizedKey]);
    const system = config[this.normalizedKey] ?? config.coordinate_system ?? "cartesian";
    if (!["cartesian", "legacy"].includes(system)) throw new Error(`Sistema de coordenadas desconhecido: ${system}`);
    return { system, normalized };
  },

  normalize(config, state) {
    const result = state.system === "cartesian" && !state.normalized ? this.reflectX(config) : config;
    delete result.coordinate_system;
    return result;
  },

  markNormalized(config, state) {
    Object.defineProperty(config, this.normalizedKey, { value: state.system, configurable: true });
    return config;
  },
  reflectX(config, catalog) {
    return FloorPlanLegacyCoordinateReflection.reflectX(config, catalog);
  },
};

window.FloorPlanCoordinates = FloorPlanCoordinates;
