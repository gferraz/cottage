const FloorPlanDiagnostics = {
  labels: {
    window: "Janela",
    item: "Item",
    room: "Cômodo",
    presentation: "Apresentação",
    opening: "Vão",
    door: "Porta",
    collision: "Colisão",
    overlap: "Sobreposição",
    zone: "Zona",
    object: "Objeto",
    guide: "Guia",
    floor: "Piso",
    wall: "Parede",
  },

  warningsTitle(warnings) {
    return warnings.some((warning) => warning.code === "stair-path-risers")
      ? "Avisos"
      : "Avisos de depreciação";
  },

  presentWarning(warning) {
    return {
      message: warning.message,
      source: warning.location
        ? FloorPlanParser.formatLocation(warning.location)
        : warning.path,
    };
  },

  present(error, config) {
    const displayed = FloorPlanOpenings.errorForDisplay(error);
    const category = displayed.category ?? "opening";
    const name =
      displayed.id ||
      (displayed.index === undefined ? "" : String(displayed.index + 1));
    const location =
      error.location ?? FloorPlanParser.errorLocation(error, config);
    return {
      label: `${this.labels[category] || "Erro"}${name ? ` ${name}` : ""}`,
      message: displayed.message,
      source:
        displayed.opening === undefined
          ? ""
          : JSON.stringify(displayed.opening),
      location: location ? FloorPlanParser.formatLocation(location) : "",
    };
  },
};

window.FloorPlanDiagnostics = FloorPlanDiagnostics;
