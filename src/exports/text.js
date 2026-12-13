const FloorPlanTextExport = {
  appendErrorSection(plan, lines) {
    if (!plan.errors.length) return;
    lines.push("", "## Elementos com erro", "");
    for (const error of plan.errors) {
      const { label, message, source, location } = FloorPlanDiagnostics.present(error, plan.currentConfig);
      const details = source ? ` \`${plan.markdownText(source)}\`` : "";
      const where = location ? ` (${plan.markdownText(location)})` : "";
      lines.push(`- **${label}:**${details} ${plan.markdownText(message)}${where}`);
    }
  },

  appendOpeningTables(plan, lines, features, level) {
    for (const [type, title, empty] of [
      ["door", "Portas", "Nenhuma porta definida"],
      ["window", "Janelas", "Nenhuma janela definida"],
      ["opening", "Vãos", "Nenhum vão definido"],
    ]) {
      lines.push("", `${level} ${title}`, "",
        "| ID | De | Para | Parede | Posição | Largura | z0 | Altura |",
        "|---|---|---|---|---:|---:|---:|---:|");
      const entries = features.filter((entry) => entry.type === type);
      if (!entries.length) lines.push(`| — | ${empty} |  |  |  |  |  |  |`);
      entries.forEach((entry) => {
        lines.push(
          `| ${plan.markdownText(entry.id)} | ${plan.markdownText(entry.roomId)} | ${plan.markdownText(entry.to)} | ${entry.wall} | ${plan.formatMeters(entry.position)} | ${plan.formatMeters(entry.w)} | ${plan.formatMeters(entry.z0)} | ${plan.formatMeters(entry.h)} |`,
        );
      });
    }
  },

  appendStairTable(plan, lines, entries, level = "###") {
    if (!entries.length) return;
    lines.push("", `${level} Escadas`, "",
      "| ID | Nome | Lances | Espelhos | Patamares | Cota inferior | Cota superior |",
      "|---|---|---:|---:|---:|---:|---:|");
    entries.forEach((entry) => {
      try {
        const geometry = plan.getRoomGeometry(entry.id);
        const flights = geometry.normalizedParts.filter(part => String(part.classes ?? "").split(/\s+/).includes("stair-flight"));
        const risers = flights.reduce((total, part) => total + FloorPlanGeometry.stairSteps(part).risers, 0);
        lines.push(`| ${plan.markdownText(entry.id)} | ${plan.markdownText(entry.label || entry.id)} | ${flights.length} | ${risers} | ${geometry.normalizedParts.length - flights.length} | ${plan.formatMeters(geometry.nominalGeometry.z0)} | ${plan.formatMeters(geometry.nominalGeometry.z1)} |`);
      } catch {
        lines.push(`| ${plan.markdownText(entry.id)} | Geometria inválida | | | | | |`);
      }
    });
  },

  markdownText(_plan, value) {
    return String(value ?? "")
      .replaceAll("|", "\\|")
      .replaceAll("\n", " ");
  },

  downloadMarkdownLegacy(plan, filename = "planta-terrea-layout.md") {
    if (!plan.currentConfig) {
      alert("Carregue uma planta antes de exportar o layout.");
      return;
    }

    const lines = [
      `# ${plan.currentConfig.title || "Layout da planta térrea"}`,
      "",
      "## Cômodos",
      "",
      "| # | ID | Nome | x | y | Largura | Altura | Área bruta | Área usada | Paredes |",
      "|---:|---|---|---:|---:|---:|---:|---:|---:|---|",
    ];
    const rooms = FloorPlanModel.roomEntries(plan);
    rooms.forEach((roomEntry, index) => {
      const room = roomEntry.reference || roomEntry;
      const walls =
        ["top", "right", "bottom", "left"]
          .filter((side) => room.wallState?.(side) === "solid")
          .join(", ") || "—";
      lines.push(
        `| ${index + 1} | ${plan.markdownText(roomEntry.id || room.id || "—")} | ${plan.markdownText(roomEntry.label || room.label || "Cômodo")}${roomEntry.floorLabel ? ` (${plan.markdownText(roomEntry.floorLabel)})` : ""} | ${plan.formatMeters(room.x0())} | ${plan.formatMeters(room.y0())} | ${plan.formatMeters(room.w())} | ${plan.formatMeters(room.l())} | ${plan.formatMeters(room.area())} | ${plan.formatMeters(FloorPlanMetrics.netRoomArea(plan, roomEntry.id))} | ${walls} |`,
      );
    });

    lines.push(
      "",
      `**Total:** ${plan.roomCount} cômodos · ${plan.formatMeters(plan.roomArea)} m² (área usada, com descontos de sobreposição)`,
    );
    this.appendStairTable(plan, lines, plan.allStairs ?? [], "##");
    this.appendOpeningTables(plan, lines, FloorPlanOpenings.rendered(plan), "##");

    lines.push("", "## Comunicações naturais", "");
    if (plan.naturalCommunications.length === 0) {
      lines.push("Nenhuma comunicação natural detectada.");
    } else {
      plan.naturalCommunications.forEach((communication) => {
        lines.push(
          `- **${plan.markdownText(communication.id)}:** ${plan.markdownText(communication.firstId)} → ${plan.markdownText(communication.secondId)} (${plan.formatMeters(communication.length)} m, orientação ${communication.orientation})`,
        );
      });
    }

    this.appendErrorSection(plan, lines);

    lines.push("", "## ASCII art", "", "```text", plan.asciiLayout(), "```");

    FloorPlanExport.downloadText(
      `${lines.join("\n")}\n`,
      filename,
      "text/markdown;charset=utf-8",
    );
  },

  downloadMarkdown(plan, filename = "planta-layout.md") {
    if (!plan.currentConfig) {
      alert("Carregue uma planta antes de exportar o layout.");
      return;
    }

    const lines = [`# ${plan.currentConfig.title || "Layout da planta"}`];
    const floors = FloorPlanModel.presentationFloors(plan);
    const rooms = FloorPlanModel.roomEntries(plan);
    const features = FloorPlanOpenings.rendered(plan);
    const openings = features.filter((entry) => entry.type !== "window");
    const windows = features.filter((entry) => entry.type === "window");
    const roofs = plan.allRoofs ?? [];
    const floorRows = FloorPlanModel.floorRows(
      floors,
      plan.roomDefinitions,
      plan.roomReferences,
    );
    const config = plan.currentConfig;
    const style = config.style ?? config.architectural_style ?? config.metadata?.style ?? config.project?.style;
    const description = config.summary ?? config.description ?? config.metadata?.summary
      ?? config.metadata?.description ?? config.project?.summary ?? config.project?.description;
    const coordinates = Array.isArray(config.coordinates)
      ? config.coordinates.filter(Boolean).join(" · ")
      : typeof config.coordinates === "string" ? config.coordinates
        : [config.coordinates?.latitude ?? config.coordinates?.lat,
          config.coordinates?.longitude ?? config.coordinates?.lon].filter(Boolean).join(" · ");
    lines.push("", "## Resumo do projeto", "");
    if (description) lines.push(plan.markdownText(description), "");
    if (style) lines.push(`- **Estilo:** ${plan.markdownText(style)}`);
    if (coordinates) lines.push(`- **Coordenadas:** ${plan.markdownText(coordinates)}`);
    if (plan.terrainArea > 0) lines.push(`- **Área do terreno:** ${plan.formatMeters(plan.terrainArea)} m²`);
    lines.push(
      `- **Área bruta somada:** ${plan.formatMeters(floorRows.reduce((total, row) => total + row.area, 0))} m²`,
      `- **Área usada:** ${plan.formatMeters(rooms.reduce((total, entry) => total + FloorPlanMetrics.netRoomArea(plan, entry.id), 0))} m²`,
      `- **Pavimentos:** ${new Set(floors.map((floor) => floor.storey || floor)).size}`,
      `- **Pisos:** ${floors.map((floor) => plan.markdownText(floor.label || floor.id)).join(" · ")}`,
    );
    const storeys = new Map();
    floors.forEach((floor) => {
      const key = floor.storey || floor;
      if (!storeys.has(key)) storeys.set(key, []);
      storeys.get(key).push(floor);
    });
    const asciiByStorey = [...storeys.entries()].map(([key, levels], index) => ({
      label: typeof key === "string" ? key : levels[0].label || levels[0].id || `Pavimento ${index + 1}`,
      layout: FloorPlanAsciiExport.layout(plan, { floorIds: levels.map((floor) => floor.id) }),
    }));
    const independentWalls = [...(plan.independentWalls?.values() ?? [])];
    const appendIndependentWalls = (floorWallEntries) => {
      lines.push(
        "",
        "### Paredes independentes",
        "",
        "| ID | Traçado (x, y) | Espessura (m) | Base | Cota base (m) | Cota superior (m) | Altura (m) | Cômodos tocados |",
        "|---|---|---:|---|---:|---:|---:|---|",
      );
      if (floorWallEntries.length === 0) {
        lines.push("| — | Nenhuma parede independente definida |  |  |  |  |  |  |");
        return;
      }
      floorWallEntries.forEach((wall) => {
        const path = (wall.path?.points ?? [])
          .map(([x, y]) => `(${plan.formatMeters(x)}, ${plan.formatMeters(y)})`)
          .join(" → ");
        const touchedRooms = (wall.touchedRoomIds ?? [])
          .map((roomId) => plan.roomDefinitions.get(roomId)?.label || roomId)
          .join(", ") || "—";
        lines.push(
          `| ${plan.markdownText(wall.id)} | ${plan.markdownText(path || "—")} | ${plan.formatMeters(wall.thickness)} | ${wall.base === "terrain" ? "Terreno" : "Nível"} | ${plan.formatMeters(wall.baseZ)} | ${plan.formatMeters(wall.topZ)} | ${plan.formatMeters(wall.h)} | ${plan.markdownText(touchedRooms)} |`,
        );
      });
    };

    const appendRoofSection = (heading, roofEntries) => {
      if (roofEntries.length === 0) return;
      lines.push(
        "",
        `### ${heading}`,
        "",
        "| Telhado | Tipo | Cumeeira / borda alta | Dimensões (m) | Cota base (m) | Altura (m) | Superfície (m²) | Inclinação | Beiral (m) | Empena (m) |",
        "|---|---|---|---:|---:|---:|---:|---:|---:|---:|",
      );
      roofEntries.forEach((roof) => {
        const metrics = FloorPlanExport.roofMetrics(plan, roof);
        if (!metrics) {
          lines.push(
            `| ${plan.markdownText(roof.label || roof.id || "Telhado")} | geometria inválida |  |  |  |  |  |  |  |  |`,
          );
          return;
        }
        lines.push(
          `| ${plan.markdownText(roof.label || roof.id || "Telhado")} | ${plan.markdownText(plan.roofTypeLabel(roof.type))} | ${plan.markdownText(FloorPlanRoofs.axisLabel(plan, roof, metrics.ridgeLength))} | ${plan.formatMeters(metrics.roofWidth)} × ${plan.formatMeters(metrics.roofLength)} | ${plan.formatMeters(metrics.baseElevation)} | ${plan.formatMeters(metrics.rise)} | ${plan.formatMeters(metrics.surfaceArea)} | ${plan.formatMeters(metrics.pitch)}°${roof.eaves?.pitch !== undefined ? ` / beiral ${plan.formatMeters(FloorPlanRoofs.eavePitch(roof))}°` : ""} | ${FloorPlanRoofs.formatOverhang(plan, metrics.eave)} | ${FloorPlanRoofs.formatOverhang(plan, metrics.rake)} |`,
        );
      });
    };

    appendRoofSection(
      "Telhados globais",
      roofs.filter(
        (roof) => (roof.floorId ?? null) === null && floors.length > 1,
      ),
    );

    floors.forEach((floor, floorIndex) => {
      const floorId = floor.id ?? null;
      const floorName = floor.label || floor.id || `Piso ${floorIndex + 1}`;
      const floorRooms = rooms.filter(
        (entry) => (entry.floorId ?? null) === floorId,
      );
      const floorOpenings = openings.filter(
        (opening) => (opening.floorId ?? null) === floorId,
      );
      const floorWindows = windows.filter(
        (window) => (window.floorId ?? null) === floorId,
      );
      const floorRoofs = roofs.filter(
        (roof) => (roof.floorId ?? null) === floorId,
      );
      const floorWalls = independentWalls.filter(
        (wall) => FloorPlanModel.independentWallFloorIndex(wall, floors) === floorIndex,
      );

      lines.push("", `## 05.${floorIndex + 1} — ${plan.markdownText(floorName)}`);
      const floorGrossArea = floorRooms.reduce(
        (total, entry) => total + (entry.reference || entry).area(),
        0,
      );
      const floorWidth = floorRows[floorIndex]?.width ?? 0;
      const floorLength = floorRows[floorIndex]?.height ?? 0;
      lines.push(
        "",
        `**Resumo:** ${floorRooms.length} cômodos · área bruta somada: ${plan.formatMeters(floorGrossArea)} m² · envelope: ${plan.formatMeters(floorWidth)} × ${plan.formatMeters(floorLength)} m`,
      );
      lines.push(
        "",
        "### Cômodos",
        "",
        "| # | ID | Nome | x | y | Largura | Comprimento | Área bruta | Área usada | Altura mín. → máx. (m) | Área ≥ 2,10 m (m²) | Paredes |",
        "|---:|---|---|---:|---:|---:|---:|---:|---:|---|---:|---|",
      );
      if (floorRooms.length === 0) {
        lines.push("| — | Nenhum cômodo definido |  |  |  |  |  |  |  |  |  |  |");
      } else {
        let grossTotal = 0;
        let netTotal = 0;
        let usableHeightTotal = 0;
        floorRooms.forEach((entry, index) => {
          const room = entry.reference || entry;
          const walls =
            ["top", "right", "bottom", "left"]
              .filter((side) => room.wallState?.(side) === "solid")
              .join(", ") || "—";
          const grossArea = room.area();
          const netArea = FloorPlanMetrics.netRoomArea(plan, entry.id);
          const analysis = plan.headroomResults?.get(entry.id);
          const heightRange = analysis?.heightRange
            ? `${plan.formatMeters(analysis.heightRange.min)} → ${plan.formatMeters(analysis.heightRange.max)}` : "—";
          const usableHeight = analysis?.areas.find((area) => Math.abs(area.height - 2.1) < 1e-9)?.area;
          usableHeightTotal += usableHeight ?? 0;
          grossTotal += grossArea;
          netTotal += netArea;
          lines.push(
            `| ${index + 1} | ${plan.markdownText(entry.id || room.id || "—")} | ${plan.markdownText(entry.label || room.label || "Cômodo")} | ${plan.formatMeters(room.x0())} | ${plan.formatMeters(room.y0())} | ${plan.formatMeters(room.w())} | ${plan.formatMeters(room.l())} | ${plan.formatMeters(grossArea)} | ${plan.formatMeters(netArea)} | ${heightRange} | ${usableHeight === undefined ? "—" : plan.formatMeters(usableHeight)} | ${walls} |`,
          );
        });
        lines.push(
          `|  |  | **Total do piso** |  |  | — | — | **${plan.formatMeters(grossTotal)}** | **${plan.formatMeters(netTotal)}** | — | **${plan.formatMeters(usableHeightTotal)}** |  |`,
        );
      }

      this.appendStairTable(plan, lines, (plan.allStairs ?? []).filter((entry) =>
        (entry.floorId ?? null) === floorId));
      appendIndependentWalls(floorWalls);

      appendRoofSection("Telhados", floorRoofs);

      this.appendOpeningTables(plan, lines, [...floorOpenings, ...floorWindows], "###");

      const floorCommunications = plan.communicationResults
        ? plan.communicationResults.filter((entry) => (entry.floorId ?? null) === (floor.id ?? null))
        : FloorPlanCommunications.fromReferences(plan, floorRooms.map((entry) => entry.reference || entry));
      lines.push("", "### Comunicações naturais", "");
      if (floorCommunications.length === 0) {
        lines.push("Nenhuma comunicação natural detectada neste piso.");
      } else {
        floorCommunications.forEach((communication) => {
          lines.push(
            `- **${plan.markdownText(communication.id)}:** ${plan.markdownText(communication.firstLabel)} → ${plan.markdownText(communication.secondLabel)} (${plan.formatMeters(communication.length)} m, orientação ${communication.orientation})`,
          );
        });
      }
    });

    if (plan.warnings?.length) {
      lines.push("", `## ${FloorPlanDiagnostics.warningsTitle(plan.warnings)}`, "");
      plan.warnings.forEach((warning) => {
        const { message, source } = FloorPlanDiagnostics.presentWarning(warning);
        lines.push(`- ${plan.markdownText(message)}${source ? ` (${plan.markdownText(source)})` : ""}`);
      });
    }

    this.appendErrorSection(plan, lines);

    lines.push("", "## ASCII art");
    asciiByStorey.forEach(({ label, layout }) => {
      lines.push("", `### ${plan.markdownText(label)}`, "", "```text", layout, "```");
    });
    FloorPlanExport.downloadText(
      `${lines.join("\n")}\n`,
      filename,
      "text/markdown;charset=utf-8",
    );
  },
};

window.FloorPlanTextExport = FloorPlanTextExport;
