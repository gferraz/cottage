// The domain uses Cartesian coordinates; the legacy adapter is transitional.
const FloorPlanCoordinateAdapters = {
  cartesian: {
    coordinateFrame: "cartesian",
    normalize(config) {
      return FloorPlanParser.cloneWithMetadata(config);
    },
  },
  legacy: {
    coordinateFrame: "cartesian",
    normalize(config) {
      return FloorPlanLegacyCoordinateReflection.reflectX(config);
    },
  },
  // Named adapters remain available for migration tests.
  cartesianDirect: {
    coordinateFrame: "cartesian",
    normalize(config) {
      return FloorPlanParser.cloneWithMetadata(config);
    },
  },
  legacyToCartesian: {
    coordinateFrame: "cartesian",
    normalize(config) {
      return FloorPlanLegacyCoordinateReflection.reflectX(config);
    },
  },
};

const FloorPlanCoordinates = {
  normalizedKey: Symbol("normalized-coordinate-system"),
  frameKey: Symbol("normalized-coordinate-frame"),
  positionAnchorX: Symbol("position-anchor-x"),

  internalWall(value) {
    return typeof value === "string"
      ? value.replace(
          /(^|\.)(front|rear)$/,
          (_, prefix, side) => prefix + { front: "top", rear: "bottom" }[side],
        )
      : value;
  },

  publicWall(value) {
    return typeof value === "string"
      ? value.replace(
          /(^|\.)(top|bottom)$/,
          (_, prefix, side) => prefix + { top: "front", bottom: "rear" }[side],
        )
      : value;
  },

  readState(config) {
    const normalized = Boolean(config[this.normalizedKey]);
    const system =
      config[this.normalizedKey] ?? config.coordinate_system ?? "cartesian";
    if (!["cartesian", "legacy"].includes(system))
      throw new Error(`Sistema de coordenadas desconhecido: ${system}`);
    return { system, normalized };
  },

  adapterFor(state) {
    const adapter = FloorPlanCoordinateAdapters[state.system];
    if (!adapter)
      throw new Error(`Sistema de coordenadas desconhecido: ${state.system}`);
    return adapter;
  },

  axesDiffer(system, frame = "legacy") {
    return (system ?? "legacy") !== frame;
  },

  // Temporary boundary between the historical model axis and the authored
  // coordinates. Remove this conversion when the model itself is Cartesian.
  authoredX(reference, system, field = "x0") {
    if (system !== "cartesian") return reference[field]();
    const opposite = { x0: "x1", x1: "x0", xc: "xc" }[field];
    if (!opposite) throw new Error(`Referência X desconhecida: ${field}`);
    return -reference[opposite]();
  },

  terrainX(reference, bounds, position, system, field) {
    const authored = this.authoredX(reference, system, field);
    const origin = system === "cartesian" ? -bounds.x1 : bounds.x0;
    return authored - origin + Number(position ?? 0);
  },

  normalize(config, state, adapter = this.adapterFor(state)) {
    if (state.normalized) return config;
    const result = adapter.normalize(config);
    delete result.coordinate_system;
    return result;
  },

  markNormalized(config, state, frame = "legacy") {
    Object.defineProperty(config, this.normalizedKey, {
      value: state.system,
      configurable: true,
    });
    Object.defineProperty(config, this.frameKey, {
      value: frame,
      configurable: true,
    });
    return config;
  },
  reflectX(config, catalog) {
    return FloorPlanLegacyCoordinateReflection.reflectX(config, catalog);
  },
};

window.FloorPlanCoordinates = FloorPlanCoordinates;
window.FloorPlanCoordinateAdapters = FloorPlanCoordinateAdapters;
