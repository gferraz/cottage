const FloorPlanTextExport = {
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
      entries.forEach((entry) => lines.push(
        `| ${plan.markdownText(entry.id)} | ${plan.markdownText(entry.roomId)} | ${plan.markdownText(entry.to)} | ${entry.wall} | ${plan.formatMeters(entry.position)} | ${plan.formatMeters(entry.w)} | ${plan.formatMeters(entry.z0)} | ${plan.formatMeters(entry.h)} |`,
      ));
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

  independentWallFloorIndex(plan, wall, floors) {
    if (wall.base === "level") {
      const basedFloor = floors.findIndex(
        (floor) => Math.abs(Number(floor.z0 ?? 0) - wall.baseZ) <= 1e-7,
      );
      if (basedFloor >= 0) return basedFloor;
    }

    const roomFloorIndexes = new Map();
    floors.forEach((floor, floorIndex) => {
      (floor.rooms ?? []).forEach((room) => roomFloorIndexes.set(room.id, floorIndex));
    });
    const touchedFloorIndexes = [...new Set(
      (wall.touchedRoomIds ?? [])
        .map((roomId) => roomFloorIndexes.get(roomId))
        .filter((index) => index !== undefined),
    )];
    if (touchedFloorIndexes.length) return Math.min(...touchedFloorIndexes);

    const intersectingFloor = floors.findIndex((floor, index) => {
      const floorZ0 = Number(floor.z0 ?? 0);
      const nextZ0 = Number(floors[index + 1]?.z0);
      const floorTop = Number.isFinite(nextZ0)
        ? nextZ0
        : floorZ0 + Number(floor.ceiling_height ?? floor.wall_max_height ?? 0);
      return wall.baseZ < floorTop && wall.topZ > floorZ0;
    });
    return intersectingFloor >= 0 ? intersectingFloor : null;
  },

  asciiLayout(plan, { floorIds = null } = {}) {
    const selectedFloors = floorIds && new Set(floorIds.map((id) => id ?? null));
    const rooms = selectedFloors
      ? plan.allRooms.filter((entry) => selectedFloors.has(entry.floorId ?? null))
        .map((entry) => entry.reference || entry)
      : plan.roomElements;
    const bounds = rooms.length ? {
      x0: Math.min(...rooms.map((room) => room.x0())),
      y0: Math.min(...rooms.map((room) => room.y0())),
      width: Math.max(...rooms.map((room) => room.x1())) - Math.min(...rooms.map((room) => room.x0())),
      height: Math.max(...rooms.map((room) => room.y1())) - Math.min(...rooms.map((room) => room.y0())),
    } : null;
    if (!bounds) return "(nenhum cômodo carregado)";

    const step = 0.25;
    const columns = Math.ceil(bounds.width / step) + 1;
    const rows = Math.ceil(bounds.height / step) + 1;
    const grid = Array.from({ length: rows }, () =>
      Array.from({ length: columns }, () => ({ mask: 0, character: " " })),
    );
    const directions = { north: 1, east: 2, south: 4, west: 8 };
    const column = (value) =>
      Math.max(
        0,
        Math.min(columns - 1, Math.round((value - bounds.x0) / step)),
      );
    const row = (value) =>
      Math.max(0, Math.min(rows - 1, Math.round((value - bounds.y0) / step)));
    const connect = (x, y, direction) => {
      if (x < 0 || x >= columns || y < 0 || y >= rows) return;
      grid[y][x].mask |= direction;
    };
    const remove = (x, y, direction) => {
      if (x < 0 || x >= columns || y < 0 || y >= rows) return;
      grid[y][x].mask &= ~direction;
    };
    const setVirtual = (x, y, character) => {
      if (x < 0 || x >= columns || y < 0 || y >= rows) return;
      if (grid[y][x].mask === 0) grid[y][x].character = character;
    };
    const addHorizontal = (x, y, state) => {
      if (state === "open") return;
      if (state === "virtual") return setVirtual(x, y, "┄");
      connect(x, y, directions.east | directions.west);
    };
    const addVertical = (x, y, state) => {
      if (state === "open") return;
      if (state === "virtual") return setVirtual(x, y, "┆");
      connect(x, y, directions.north | directions.south);
    };
    const glyphs = {
      0: "  ",
      1: "│ ",
      2: "──",
      3: "└─",
      4: "│ ",
      5: "│ ",
      6: "┌─",
      7: "├─",
      8: "─ ",
      9: "┘ ",
      10: "──",
      11: "┴ ",
      12: "┐ ",
      13: "┤ ",
      14: "┬ ",
      15: "┼ ",
    };

    rooms.forEach((room) => {
      const left = column(room.x0());
      const right = column(room.x1());
      const top = row(room.y0());
      const bottom = row(room.y1());
      const walls = room.walls || Object.fromEntries(
        ["top", "right", "bottom", "left"].map((side) => [side, room.wallState?.(side)]),
      );
      const horizontal = (y, state) => {
        for (let x = left; x <= right; x += 1) addHorizontal(x, y, state);
      };
      const vertical = (x, state) => {
        for (let y = top; y <= bottom; y += 1) addVertical(x, y, state);
      };
      horizontal(top, walls.top);
      horizontal(bottom, walls.bottom);
      vertical(left, walls.left);
      vertical(right, walls.right);

      const label = (
        room.dataset.label ||
        room.dataset.id ||
        "Cômodo"
      ).toUpperCase();
      const labelRow = Math.min(
        bottom - 1,
        Math.max(top + 1, Math.round((top + bottom) / 2)),
      );
      const available = Math.max(0, right - left - 1);
      if (available > 1) {
        const text = label.slice(0, available);
        const start =
          left + 1 + Math.max(0, Math.floor((available - text.length) / 2));
        [...text].forEach((character, index) => {
          if (start + index < right && grid[labelRow][start + index].mask === 0)
            grid[labelRow][start + index].character = character;
        });
      }
    });

    const floors = plan.currentConfig?.floors ?? [plan.currentConfig ?? {}];
    const activeFloorIndex = Math.max(
      0,
      floors.findIndex((floor) => floor.id === plan.currentFloorId),
    );
    (plan.independentWalls?.values?.() ?? []).forEach((wall) => {
      const wallFloorIndex = this.independentWallFloorIndex(plan, wall, floors);
      if (selectedFloors
        ? wallFloorIndex === null || !selectedFloors.has(floors[wallFloorIndex]?.id ?? null)
        : wallFloorIndex !== activeFloorIndex) return;
      (wall.path?.points ?? []).slice(0, -1).forEach((from, index) => {
        const to = wall.path.points[index + 1];
        const x0 = column(from[0]);
        const y0 = row(from[1]);
        const x1 = column(to[0]);
        const y1 = row(to[1]);
        if (Math.abs(to[1] - from[1]) <= 1e-7) {
          for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 1) {
            addHorizontal(x, row(from[1]), "solid");
          }
        } else if (Math.abs(to[0] - from[0]) <= 1e-7) {
          for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y += 1) {
            addVertical(column(from[0]), y, "solid");
          }
        } else {
          const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
          for (let stepIndex = 0; stepIndex <= steps; stepIndex += 1) {
            const progress = steps ? stepIndex / steps : 0;
            const x = Math.round(x0 + (x1 - x0) * progress);
            const y = Math.round(y0 + (y1 - y0) * progress);
            if (grid[y]?.[x]?.mask === 0) {
              grid[y][x].character = (x1 - x0) * (y1 - y0) >= 0 ? "\\\\" : "/";
            }
          }
        }
      });
    });

    const roomById = new Map(rooms.map((room) => [room.dataset.id, room]));
    FloorPlanOpenings.rendered(plan, { active: !selectedFloors })
      .filter((entry) => entry.type !== "window" &&
        (!selectedFloors || selectedFloors.has(entry.floorId ?? null))).forEach((opening) => {
      const room = roomById.get(opening.roomId);
      if (!room) return;
      const wall = opening.wall;
      const start = opening.position;
      const end = start + opening.w;
      const horizontal = wall === "top" || wall === "bottom";
      const startPoint = horizontal ? room.x0() : room.y0();
      const from = Math.round(
        (startPoint + start - (horizontal ? bounds.x0 : bounds.y0)) / step,
      );
      const to = Math.round(
        (startPoint + end - (horizontal ? bounds.x0 : bounds.y0)) / step,
      );
      const fixed = horizontal
        ? row(wall === "top" ? room.y0() : room.y1())
        : column(wall === "left" ? room.x0() : room.x1());
      for (let position = from; position <= to; position += 1) {
        if (horizontal) {
          grid[fixed][position].mask = 0;
          grid[fixed][position].character = " ";
        } else {
          grid[position][fixed].mask = 0;
          grid[position][fixed].character = " ";
        }
      }
      if (to > from) {
        if (horizontal) {
          remove(from - 1, fixed, directions.east);
          remove(to + 1, fixed, directions.west);
          const inward = wall === "top" ? directions.south : directions.north;
          grid[fixed][from].mask =
            wall === "top"
              ? directions.south | directions.west
              : directions.north | directions.west;
          grid[fixed][to].mask =
            wall === "top"
              ? directions.south | directions.east
              : directions.north | directions.east;
          grid[fixed][from].mask |= inward;
          grid[fixed][to].mask |= inward;
        } else {
          remove(fixed, from - 1, directions.south);
          remove(fixed, to + 1, directions.north);
          const inward = wall === "left" ? directions.east : directions.west;
          grid[from][fixed].mask =
            wall === "left"
              ? directions.north | directions.east
              : directions.north | directions.west;
          grid[to][fixed].mask =
            wall === "left"
              ? directions.south | directions.east
              : directions.south | directions.west;
          grid[from][fixed].mask |= inward;
          grid[to][fixed].mask |= inward;
        }
      }
    });

    return grid
      .map((line) =>
        line
          .map((cell) =>
            cell.mask
              ? glyphs[cell.mask]
              : cell.character === "┄"
                ? "┄┄"
                : cell.character === "┆"
                  ? "┆ "
                  : `${cell.character} `,
          )
          .join("")
          .replace(/ +$/u, ""),
      )
      .join("\n");
  },

  markdownText(plan, value) {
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
    const rooms = plan.allRooms.length
      ? plan.allRooms
      : plan.roomElements.map((reference) => ({ reference }));
    rooms.forEach((roomEntry, index) => {
      const room = roomEntry.reference || roomEntry;
      const walls =
        ["top", "right", "bottom", "left"]
          .filter((side) => room.wallState?.(side) === "solid")
          .join(", ") || "—";
      const activeRoom = plan.roomElements.find(
        (candidate) => candidate.dataset.id === roomEntry.id,
      );
      lines.push(
        `| ${index + 1} | ${plan.markdownText(roomEntry.id || room.dataset?.id || "—")} | ${plan.markdownText(roomEntry.label || room.dataset?.label || "Cômodo")}${roomEntry.floorLabel ? ` (${plan.markdownText(roomEntry.floorLabel)})` : ""} | ${plan.formatMeters(room.x0())} | ${plan.formatMeters(room.y0())} | ${plan.formatMeters(room.w())} | ${plan.formatMeters(room.l())} | ${plan.formatMeters(room.area())} | ${plan.formatMeters(FloorPlanMetrics.netRoomArea(plan, roomEntry.id, activeRoom ?? room))} | ${walls} |`,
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

    if (plan.errors.length > 0) {
      lines.push(
        "",
        "## Elementos com erro",
        "",
        ...plan.errors.map((error) => {
          const { opening, id, category = "opening", message } = FloorPlanOpenings.errorForDisplay(error);
          const labels = {
            window: "Janela",
            item: "Item",
            room: "Cômodo",
            presentation: "Apresentação",
            opening: "Passagem",
            collision: "Colisão",
            overlap: "Sobreposição",
            zone: "Zona",
            object: "Objeto",
            guide: "Guia",
            floor: "Piso",
          };
          const label = `${labels[category] || "Erro"}${id ? ` ${id}` : ""}`;
          const source =
            opening === undefined
              ? ""
              : ` \`${plan.markdownText(JSON.stringify(opening))}\``;
          return `- **${label}:**${source} ${plan.markdownText(message)}`;
        }),
      );
    }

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
    const rooms = plan.allRooms.length
      ? plan.allRooms
      : plan.roomElements.map((reference) => ({
          reference,
          floorId: plan.currentFloorId,
        }));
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
      `- **Área usada:** ${plan.formatMeters(rooms.reduce((total, entry) => total + FloorPlanMetrics.netRoomArea(plan, entry.id, entry.reference ?? entry), 0))} m²`,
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
      layout: FloorPlanTextExport.asciiLayout(plan, { floorIds: levels.map((floor) => floor.id) }),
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
        (wall) => this.independentWallFloorIndex(plan, wall, floors) === floorIndex,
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
          const activeRoom = plan.roomElements.find(
            (candidate) => candidate.dataset.id === entry.id,
          );
          const grossArea = room.area();
          const netArea = FloorPlanMetrics.netRoomArea(plan, entry.id, activeRoom ?? room);
          const analysis = plan.headroomResults?.get(entry.id);
          const heightRange = analysis?.heightRange
            ? `${plan.formatMeters(analysis.heightRange.min)} → ${plan.formatMeters(analysis.heightRange.max)}` : "—";
          const usableHeight = analysis?.areas.find((area) => Math.abs(area.height - 2.1) < 1e-9)?.area;
          usableHeightTotal += usableHeight ?? 0;
          grossTotal += grossArea;
          netTotal += netArea;
          lines.push(
            `| ${index + 1} | ${plan.markdownText(entry.id || room.dataset?.id || "—")} | ${plan.markdownText(entry.label || room.dataset?.label || "Cômodo")} | ${plan.formatMeters(room.x0())} | ${plan.formatMeters(room.y0())} | ${plan.formatMeters(room.w())} | ${plan.formatMeters(room.l())} | ${plan.formatMeters(grossArea)} | ${plan.formatMeters(netArea)} | ${heightRange} | ${usableHeight === undefined ? "—" : plan.formatMeters(usableHeight)} | ${walls} |`,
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
      lines.push("", plan.warnings.some(warning => warning.code === "stair-path-risers") ? "## Avisos" : "## Avisos de depreciação", "");
      plan.warnings.forEach((warning) => {
        const source = warning.location ? FloorPlanParser.formatLocation(warning.location) : warning.path;
        lines.push(`- ${plan.markdownText(warning.message)}${source ? ` (${plan.markdownText(source)})` : ""}`);
      });
    }

    if (plan.errors.length > 0) {
      lines.push(
        "",
        "## Elementos com erro",
        "",
        ...plan.errors.map((error) => {
          const { opening, id, category = "opening", message } = FloorPlanOpenings.errorForDisplay(error);
          const labels = {
            window: "Janela",
            item: "Item",
            room: "Cômodo",
            presentation: "Apresentação",
            opening: "Vão",
            door: "Porta",
            wall: "Parede",
            collision: "Colisão",
            overlap: "Sobreposição",
            zone: "Zona",
            object: "Objeto",
            guide: "Guia",
            floor: "Piso",
          };
          const label = `${labels[category] || "Erro"}${id ? ` ${id}` : ""}`;
          const source =
            opening === undefined
              ? ""
              : ` \`${plan.markdownText(JSON.stringify(opening))}\``;
          return `- **${label}:**${source} ${plan.markdownText(message)}`;
        }),
      );
    }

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
