// Transitional adapters target the historical internal axis until the domain
// is migrated. Afterwards only the legacy adapter will need reflection.
const FloorPlanCoordinateAdapters = {
  cartesian: {
    normalize(config) { return FloorPlanLegacyCoordinateReflection.reflectX(config); },
  },
  legacy: {
    normalize(config) { return FloorPlanParser.cloneWithMetadata(config); },
  },
};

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

  adapterFor(state) {
    const adapter = FloorPlanCoordinateAdapters[state.system];
    if (!adapter) throw new Error(`Sistema de coordenadas desconhecido: ${state.system}`);
    return adapter;
  },

  normalize(config, state, adapter = this.adapterFor(state)) {
    if (state.normalized) return config;
    const result = adapter.normalize(config);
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
window.FloorPlanCoordinateAdapters = FloorPlanCoordinateAdapters;
