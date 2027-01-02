const FloorPlanTextExport = {
  appendErrorSection(plan, lines) {
    if (!plan.errors.length) return;
    lines.push("", "## Elementos com erro", "");
    for (const error of plan.errors) {
      const { label, message, source, location } = FloorPlanDiagnostics.present(
        error,
        plan.currentConfig,
      );
      const details = source ? ` \`${plan.markdownText(source)}\`` : "";
      const where = location ? ` (${plan.markdownText(location)})` : "";
      lines.push(
        `- **${label}:**${details} ${plan.markdownText(message)}${where}`,
      );
    }
  },

  appendOpeningTables(plan, lines, features, level) {
    for (const [type, title, empty] of [
      ["door", "Portas", "Nenhuma porta definida"],
      ["window", "Janelas", "Nenhuma janela definida"],
      ["opening", "Vãos", "Nenhum vão definido"],
    ]) {
      lines.push(
        "",
        `${level} ${title}`,
        "",
        "| ID | De | Para | Parede | Posição | Largura | z0 | Altura |",
        "|---|---|---|---|---:|---:|---:|---:|",
      );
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
    lines.push(
      "",
      `${level} Escadas`,
      "",
      "| ID | Nome | Lances | Espelhos | Patamares | Cota inferior | Cota superior |",
      "|---|---|---:|---:|---:|---:|---:|",
    );
    entries.forEach((entry) => {
      try {
        const geometry = plan.getRoomGeometry(entry.id);
        const flights = geometry.normalizedParts.filter((part) =>
          FloorPlanGeometry.hasClass(part.classes, "stair-flight"),
        );
        const risers = flights.reduce(
          (total, part) => total + FloorPlanGeometry.stairSteps(part).risers,
          0,
        );
        lines.push(
          `| ${plan.markdownText(entry.id)} | ${plan.markdownText(entry.label || entry.id)} | ${flights.length} | ${risers} | ${geometry.normalizedParts.length - flights.length} | ${plan.formatMeters(geometry.nominalGeometry.z0)} | ${plan.formatMeters(geometry.nominalGeometry.z1)} |`,
        );
      } catch {
        lines.push(
          `| ${plan.markdownText(entry.id)} | Geometria inválida | | | | | |`,
        );
      }
    });
  },

  appendRoomTypeCounts(plan, lines, floors) {
    const counts = FloorPlanModel.sortedRoomTypeCounts(
      floors,
      plan.roomDefinitions,
    );
    if (!counts.length) return;
    lines.push("", "### Programa de cômodos", "");
    counts.forEach(([type, count]) => {
      lines.push(
        `- ${plan.markdownText(FloorPlanModel.roomTypeLabel(type))}: ${String(count).padStart(2, "0")}`,
      );
    });
  },

  markdownText(_plan, value) {
    return String(value ?? "")
      .replaceAll("|", "\\|")
      .replaceAll("\n", " ");
  },

  planSvg(plan, filename, storeys) {
    if (typeof document === "undefined" || !storeys.length) return null;
    const floors = plan.currentConfig.floors ?? [plan.currentConfig];
    const site = document.querySelector("#floor-plan");
    if (!site || typeof XMLSerializer === "undefined") return null;
    const original = {
      activeFloor: Math.max(
        0,
        floors.findIndex((floor) => floor.id === plan.currentFloorId),
      ),
      showAllFloors: plan.showAllFloors,
      selectedFloorIds: plan.selectedFloorIds
        ? new Set(plan.selectedFloorIds)
        : null,
      multiFloorMode: plan.multiFloorMode,
    };
    const panels = [];
    const namespace = "http://www.w3.org/1999/xhtml";
    const serializer = new XMLSerializer();
    const width = site.offsetWidth || site.getBoundingClientRect().width;
    const height = site.offsetHeight || site.getBoundingClientRect().height;
    if (!(width > 0 && height > 0)) return null;

    try {
      storeys.forEach((storey, index) => {
        const selected = new Set(
          storey.floorIds
            .filter((id) => id !== null && id !== undefined)
            .map(String),
        );
        const activeFloor = Math.max(
          0,
          floors.findIndex((floor) => selected.has(String(floor.id))),
        );
        plan.renderView({
          activeFloor,
          selectedFloorIds: selected,
          showAllFloors: selected.size !== 1,
        });
        const liveSite = document.querySelector("#floor-plan");
        const snapshot = liveSite.cloneNode(true);
        snapshot.querySelectorAll(".roof-overlay-layer").forEach((layer) => {
          layer.replaceChildren();
        });
        window.FloorPlanHtmlExport?.namespaceSvgReferences(
          snapshot,
          `markdown-storey-${index + 1}`,
        );
        snapshot.style.width = `${width}px`;
        snapshot.style.height = `${height}px`;
        snapshot.style.margin = "0";
        const wrapper = document.createElementNS(namespace, "div");
        wrapper.setAttribute("xmlns", namespace);
        wrapper.setAttribute(
          "style",
          `display:block;width:${width}px;height:${height}px`,
        );
        wrapper.append(snapshot);
        panels.push({
          label: storey.label,
          content: serializer.serializeToString(wrapper),
        });
      });
      const roofSnapshot = window.FloorPlanHtmlExport?.captureRoofView(
        plan,
        () => {
          const liveSite = document.querySelector("#floor-plan");
          const snapshot = liveSite.cloneNode(true);
          [...snapshot.children].forEach((child) => {
            if (!child.matches(".roof-overlay-layer")) child.remove();
          });
          return snapshot;
        },
      );
      if (roofSnapshot) {
        window.FloorPlanHtmlExport.namespaceSvgReferences(
          roofSnapshot,
          "svg-roofs",
        );
        roofSnapshot.style.width = `${width}px`;
        roofSnapshot.style.height = `${height}px`;
        roofSnapshot.style.margin = "0";
        const wrapper = document.createElementNS(namespace, "div");
        wrapper.setAttribute("xmlns", namespace);
        wrapper.setAttribute(
          "style",
          `display:block;width:${width}px;height:${height}px`,
        );
        wrapper.append(roofSnapshot);
        panels.push({
          label: "Telhados",
          content: serializer.serializeToString(wrapper),
        });
      }
    } finally {
      plan.renderView({
        activeFloor: original.activeFloor,
        showAllFloors: original.showAllFloors,
        selectedFloorIds: original.selectedFloorIds,
      });
      plan.multiFloorMode = original.multiFloorMode;
      plan.updateLayerVisibility();
      plan.renderMultiFloorUnderlay();
    }

    const styles = [...document.styleSheets]
      .flatMap((sheet) => {
        try {
          return [...sheet.cssRules].map((rule) => rule.cssText);
        } catch {
          return [];
        }
      })
      .join("\n")
      .replaceAll("]]>", "]]]]><![CDATA[>");
    const margin = 24;
    const headingHeight = 34;
    const panelHeight = height + headingHeight + margin;
    const svgHeight = margin + panels.length * panelHeight;
    const panelMarkup = panels
      .map((panel, index) => {
        const y = margin + index * panelHeight;
        const label = String(panel.label ?? "Pavimento")
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;");
        return `<text x="${margin}" y="${y + 22}" class="storey-title">${label}</text><foreignObject x="${margin}" y="${y + headingHeight}" width="${width}" height="${height}">${panel.content}</foreignObject>`;
      })
      .join("\n");
    return {
      filename,
      content: `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width + margin * 2}px" height="${svgHeight}px" viewBox="0 0 ${width + margin * 2} ${svgHeight}" role="img" aria-label="Plantas baixas por pavimento"><style><![CDATA[${styles}\n.storey-title{font:600 18px system-ui,sans-serif;fill:#263746}]]></style><rect width="100%" height="100%" fill="#fff"/>${panelMarkup}\n</svg>`,
    };
  },

  downloadPlanSvg(plan, filename = "planta-baixa.svg") {
    if (!plan.currentConfig) {
      window.FloorPlanBootstrap?.report(
        new Error("Carregue uma planta antes de exportar a imagem."),
        {
          title: "Nenhuma planta carregada",
          message: "Carregue uma planta antes de exportar a imagem.",
        },
      );
      return;
    }
    const storeys = FloorPlanModel.presentationStoreys(plan);
    const svg = this.planSvg(plan, filename, storeys);
    if (!svg) return;
    FloorPlanExport.downloadText(
      svg.content,
      svg.filename,
      "image/svg+xml;charset=utf-8",
    );
  },

  terrainSides(config) {
    const terrain = config?.terrain;
    const order = terrain?.boundary_order ?? [];
    const corners = terrain?.corners ?? {};
    const segmentByPair = new Map(
      (terrain?.segments ?? []).map((segment) => [
        [segment.from, segment.to].sort().join("|"),
        Number(segment.distance),
      ]),
    );
    const namedSides = [
      ["Frente", terrain?.front?.edge],
      ["Direita", terrain?.right?.edge],
      ["Fundos", terrain?.rear?.edge],
      ["Esquerda", terrain?.left?.edge],
    ];
    const sides = order
      .map((from, index) => {
        const to = order[(index + 1) % order.length];
        const name = namedSides.find(
          ([, edge]) =>
            edge?.length === 2 && [from, to].every((id) => edge.includes(id)),
        )?.[0];
        const explicit = segmentByPair.get([from, to].sort().join("|"));
        const first = corners[from];
        const second = corners[to];
        const distance = Number.isFinite(explicit)
          ? explicit
          : first && second
            ? Math.hypot(
                Number(second.easting) - Number(first.easting),
                Number(second.northing) - Number(first.northing),
              )
            : NaN;
        return Number.isFinite(distance) && distance > 0
          ? { from, to, name, distance }
          : null;
      })
      .filter(Boolean);
    const unnamed = sides.filter((side) => !side.name);
    if (unnamed.length === 2) {
      unnamed[0].name = "Direita";
      unnamed[1].name = "Esquerda";
    }
    return sides.map((side, index) => ({
      ...side,
      name: side.name ?? `Lado ${index + 1}`,
    }));
  },

  async downloadMarkdown(plan, filename = "planta-layout.md") {
    if (!plan.currentConfig) {
      if (typeof window !== "undefined") {
        window.FloorPlanBootstrap?.report(
          new Error("Carregue uma planta antes de exportar o layout."),
          {
            title: "Nenhuma planta carregada",
            message: "Carregue uma planta antes de exportar o layout.",
          },
        );
      }
      return;
    }

    if (typeof plan.ensureHeightAnalysis === "function") {
      plan.ensureHeightAnalysis();
      plan.updateSummary?.();
    }

    const lines = [`# ${plan.currentConfig.title || "Layout da planta"}`];
    const floors = FloorPlanModel.presentationFloors(plan);
    const storeys = FloorPlanModel.presentationStoreys(plan);
    const rooms = FloorPlanModel.roomEntries(plan);
    const features = FloorPlanOpenings.rendered(plan);
    const openings = features.filter((entry) => entry.type !== "window");
    const windows = features.filter((entry) => entry.type === "window");
    const roofs = plan.allRoofs ?? [];
    const floorRows = FloorPlanModel.floorRows(
      storeys,
      plan.roomDefinitions,
      plan.roomReferences,
    );
    const config = plan.currentConfig;
    const style =
      config.style ??
      config.architectural_style ??
      config.metadata?.style ??
      config.project?.style;
    const description =
      config.summary ??
      config.description ??
      config.metadata?.summary ??
      config.metadata?.description ??
      config.project?.summary ??
      config.project?.description;
    const coordinates = Array.isArray(config.coordinates)
      ? config.coordinates.filter(Boolean).join(" · ")
      : typeof config.coordinates === "string"
        ? config.coordinates
        : [
            config.coordinates?.latitude ?? config.coordinates?.lat,
            config.coordinates?.longitude ?? config.coordinates?.lon,
          ]
            .filter(Boolean)
            .join(" · ");
    lines.push("", "## Resumo do projeto", "");
    if (description) lines.push(plan.markdownText(description), "");
    if (style) lines.push(`- **Estilo:** ${plan.markdownText(style)}`);
    if (coordinates)
      lines.push(`- **Coordenadas:** ${plan.markdownText(coordinates)}`);
    if (plan.terrainArea > 0)
      lines.push(
        `- **Área do terreno:** ${plan.formatMeters(plan.terrainArea)} m²`,
      );
    const envelope = FloorPlanMetrics.buildingEnvelope(plan);
    lines.push(
      `- **Área total:** ${plan.formatMeters(floorRows.reduce((total, row) => total + row.area, 0))} m²`,
      `- **Área usada:** ${plan.formatMeters(rooms.reduce((total, entry) => total + FloorPlanMetrics.netRoomArea(plan, entry.id), 0))} m²`,
      `- **Envelope:** ${envelope ? `${plan.formatMeters(envelope.width)} × ${plan.formatMeters(envelope.length)} × ${plan.formatMeters(envelope.height)} m` : "—"}`,
      `- **Pavimentos:** ${storeys.length}`,
    );
    const terrainSides = this.terrainSides(config);
    if (terrainSides.length)
      lines.push(
        `- **Lados do terreno:** ${terrainSides.map(({ name, distance }) => `${name}: ${plan.formatMeters(distance)} m`).join(" · ")}`,
      );
    lines.push(
      `- **Pisos:** ${floors.map((floor) => plan.markdownText(floor.label || floor.id)).join(" · ")}`,
    );
    this.appendRoomTypeCounts(plan, lines, floors);
    const asciiByStorey = storeys.map((storey) => ({
      label: storey.label,
      layout: FloorPlanAsciiExport.layout(plan, {
        floorIds: storey.floorIds,
      }),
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
        lines.push(
          "| — | Nenhuma parede independente definida |  |  |  |  |  |  |",
        );
        return;
      }
      floorWallEntries.forEach((wall) => {
        const path = (wall.path?.points ?? [])
          .map(([x, y]) => `(${plan.formatMeters(x)}, ${plan.formatMeters(y)})`)
          .join(" → ");
        const touchedRooms =
          (wall.touchedRoomIds ?? [])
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

    storeys.forEach((floor, floorIndex) => {
      const floorName = floor.label || `Pavimento ${floorIndex + 1}`;
      const floorRooms = rooms.filter((entry) =>
        floor.floorIds.includes(entry.floorId ?? null),
      );
      const floorOpenings = openings.filter((opening) =>
        floor.floorIds.includes(opening.floorId ?? null),
      );
      const floorWindows = windows.filter((window) =>
        floor.floorIds.includes(window.floorId ?? null),
      );
      const floorRoofs = roofs.filter((roof) =>
        floor.floorIds.includes(roof.floorId ?? null),
      );
      const floorWalls = independentWalls.filter((wall) =>
        floor.floorIds.includes(
          floors[FloorPlanModel.independentWallFloorIndex(wall, floors)]?.id ??
            null,
        ),
      );

      lines.push(
        "",
        `## 05.${floorIndex + 1} — ${plan.markdownText(floorName)}`,
      );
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
        lines.push(
          "| — | Nenhum cômodo definido |  |  |  |  |  |  |  |  |  |  |",
        );
      } else {
        let grossTotal = 0;
        let netTotal = 0;
        let usableHeightTotal = 0;
        floorRooms.forEach((entry, index) => {
          const room = entry.reference || entry;
          const walls =
            ["front", "right", "rear", "left"]
              .filter((side) => room.wallState?.(side) === "solid")
              .join(", ") || "—";
          const grossArea = room.area();
          const netArea = FloorPlanMetrics.netRoomArea(plan, entry.id);
          const analysis = plan.headroomResults?.get(entry.id);
          const heightRange = analysis?.heightRange
            ? `${plan.formatMeters(analysis.heightRange.min)} → ${plan.formatMeters(analysis.heightRange.max)}`
            : "—";
          const usableHeight = analysis?.areas.find(
            (area) => Math.abs(area.height - 2.1) < 1e-9,
          )?.area;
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

      this.appendStairTable(
        plan,
        lines,
        (plan.allStairs ?? []).filter((entry) =>
          floor.floorIds.includes(entry.floorId ?? null),
        ),
      );
      appendIndependentWalls(floorWalls);

      appendRoofSection("Telhados", floorRoofs);

      this.appendOpeningTables(
        plan,
        lines,
        [...floorOpenings, ...floorWindows],
        "###",
      );

      const floorCommunications = plan.communicationResults
        ? plan.communicationResults.filter((entry) =>
            floor.floorIds.includes(entry.floorId ?? null),
          )
        : FloorPlanCommunications.fromReferences(
            plan,
            floorRooms.map((entry) => entry.reference || entry),
          );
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
      lines.push(
        "",
        `## ${FloorPlanDiagnostics.warningsTitle(plan.warnings)}`,
        "",
      );
      plan.warnings.forEach((warning) => {
        const { message, source } =
          FloorPlanDiagnostics.presentWarning(warning);
        lines.push(
          `- ${plan.markdownText(message)}${source ? ` (${plan.markdownText(source)})` : ""}`,
        );
      });
    }

    this.appendErrorSection(plan, lines);

    lines.push("", "## ASCII art");
    asciiByStorey.forEach(({ label, layout }) => {
      lines.push(
        "",
        `### ${plan.markdownText(label)}`,
        "",
        "```text",
        layout,
        "```",
      );
    });
    FloorPlanExport.downloadText(
      `${lines.join("\n")}\n`,
      filename,
      "text/markdown;charset=utf-8",
    );
  },
};

window.FloorPlanTextExport = FloorPlanTextExport;
