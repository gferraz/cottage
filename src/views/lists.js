const FloorPlanLists = {
  matchesFloor(entry, floor) {
    return !floor || (floor.floorIds ?? [floor.id ?? null]).includes(entry.floorId ?? null);
  },

  updateSummary(plan) {
    plan.roomElements.forEach((room) => {
      room.netArea = plan.calculateNetRoomArea(room.dataset.id);
    });
    plan.roomArea = plan.roomElements.reduce(
      (total, room) => total + room.netArea,
      0,
    );
    if (plan.roomCountSummary) {
      plan.roomCountSummary.textContent = `Total de cômodos: ${plan.roomCount}`;
    }
    if (plan.summary) {
      plan.summary.textContent = `Área usada: ${plan.formatMeters(plan.roomArea)}m²`;
    }
    if (plan.boundsSummary) {
      const bounds = plan.bounds();
      plan.boundsSummary.textContent = bounds
        ? `Dimensões máximas: ${plan.formatMeters(bounds.width)}m × ${plan.formatMeters(bounds.height)}m`
        : "Dimensões máximas: —";
    }
    if (plan.terrainSummary) {
      plan.terrainSummary.textContent =
        plan.terrainArea > 0
          ? `Área calculada do terreno: ${plan.formatMeters(plan.terrainArea)}m²`
          : "Área calculada do terreno: —";
    }
    this.updateProjectOverview(plan);
    this.updateTechnicalSections(plan);
  },

  updateTechnicalSections(plan) {
    const root = document.querySelector("#technical-floor-sections");
    if (!root) return;
    root.replaceChildren();
    const floors = FloorPlanModel.presentationStoreys(plan);
    const floorRows = FloorPlanModel.floorRows(
      floors,
      plan.roomDefinitions,
      plan.roomReferences,
    );
    const groups = [
      ["rooms", "Cômodos"],
      ["roofs", "Telhados"],
      ["doors", "Portas"],
      ["stairs", "Escadas"],
      ["openings", "Vãos"],
      ["windows", "Janelas"],
      ["natural", "Comunicações naturais"],
    ];
    const renderers = {
      rooms: (target, floor) => this.updateRoomList(plan, target, floor),
      stairs: (target, floor) => this.updateStairList(plan, target, floor),
      roofs: (target, floor) => this.updateRoofList(plan, target, floor),
      doors: (target, floor) => this.updateOpeningList(plan, target, floor, "door"),
      openings: (target, floor) => this.updateOpeningList(plan, target, floor, "opening"),
      windows: (target, floor) => this.updateWindowList(plan, target, floor),
      natural: (target, floor) => this.updateNaturalList(plan, target, floor),
    };

    floors.forEach((floor, index) => {
      const section = document.createElement("section");
      section.className = "technical-floor-section";
      section.setAttribute("aria-labelledby", `technical-floor-${index + 1}-title`);
      const heading = document.createElement("h3");
      heading.id = `technical-floor-${index + 1}-title`;
      heading.textContent = `05.${index + 1} — ${floor.label || floor.id || "Piso"}`;
      section.append(heading);

      const row = floorRows[index];
      const floorRooms = plan.allRooms.filter((room) => this.matchesFloor(room, floor));
      const grossAreaTotal = floorRooms.reduce(
        (total, room) => total + room.reference.area(),
        0,
      );
      const summary = document.createElement("p");
      summary.className = "technical-floor-summary";
      summary.textContent = `${row?.count ?? 0} cômodos · área bruta somada: ${plan.formatFixed(grossAreaTotal)} m² · envelope: ${plan.formatFixed(row?.width ?? 0)} × ${plan.formatFixed(row?.height ?? 0)} m`;
      summary.textContent += ` · níveis: ${floor.floors.map(level => `${level.label || level.id || "Piso"} (${plan.formatMeters(Number(level.z0 ?? 0))} m)`).join(" · ")}`;
      section.append(summary);

      const categories = document.createElement("div");
      categories.className = "technical-floor-categories";
      groups.forEach(([key, label]) => {
        const card = document.createElement("section");
        card.className = `technical-category technical-category-${key}`;
        const title = document.createElement("h4");
        title.textContent = label;
        const list = document.createElement("div");
        list.className = "technical-category-list";
        card.append(title, list);
        categories.append(card);
        renderers[key](list, floor);
      });
      section.append(categories);
      root.append(section);
    });

    if (plan.warnings?.length) {
      const section = document.createElement("section");
      section.className = "technical-global-errors technical-global-warnings";
      const heading = document.createElement("h3");
      heading.textContent = FloorPlanDiagnostics.warningsTitle(plan.warnings);
      section.append(heading);
      plan.warnings.forEach((warning) => {
        const presented = FloorPlanDiagnostics.presentWarning(warning);
        const item = document.createElement("div");
        item.className = "deprecation-list-item";
        const message = document.createElement("p");
        message.textContent = presented.message;
        const source = document.createElement("div");
        source.className = "error-source-location";
        source.textContent = presented.source;
        item.append(message, source);
        section.append(item);
      });
      root.append(section);
    }

    if (plan.errors.length) {
      const errors = document.createElement("section");
      errors.className = "technical-global-errors";
      const heading = document.createElement("h3");
      heading.textContent = "Itens com erro";
      const list = document.createElement("div");
      errors.append(heading, list);
      this.updateErrorList(plan, list);
      root.append(errors);
    }
  },

  updateProjectOverview(plan) {
    const config = plan.currentConfig ?? {};
    const floors = FloorPlanModel.presentationFloors(plan);
    const floorRows = FloorPlanModel.floorRows(
      floors,
      plan.roomDefinitions,
      plan.roomReferences,
    );
    const area = floorRows.reduce((total, row) => total + row.area, 0);
    const style =
      config.style ??
      config.architectural_style ??
      config.metadata?.style ??
      config.project?.style;
    document.querySelector(".project-facts")?.classList.toggle("has-style", Boolean(style));
    const styleFact = document.querySelector("#project-style-fact");
    if (styleFact) {
      styleFact.hidden = !style;
      document.querySelector("#project-style").textContent = style || "";
    }
    const description =
      config.summary ??
      config.description ??
      config.metadata?.summary ??
      config.metadata?.description ??
      config.project?.summary ??
      config.project?.description;
    const descriptionElement = document.querySelector("#project-description");
    if (descriptionElement) {
      descriptionElement.textContent = description || "";
      descriptionElement.hidden = !description;
    }
    const terrainFact = document.querySelector("#project-terrain-fact");
    const hasTerrainArea = plan.terrainArea > 0;
    if (terrainFact) terrainFact.hidden = !hasTerrainArea;
    const terrainAreaElement = document.querySelector("#project-terrain-area");
    if (terrainAreaElement) {
      terrainAreaElement.textContent = hasTerrainArea
        ? `${plan.formatMeters(plan.terrainArea)} m²`
        : "—";
    }
    const terrainSideBox = document.querySelector("#project-terrain-sides");
    const terrainSideList = document.querySelector("#project-terrain-side-list");
    if (terrainSideBox && terrainSideList) {
      const terrain = config.terrain;
      const order = terrain?.boundary_order ?? [];
      const corners = terrain?.corners ?? {};
      const segmentByPair = new Map((terrain?.segments ?? []).map(segment => [
        [segment.from, segment.to].sort().join("|"), Number(segment.distance),
      ]));
      const namedSides = [
        ["Frente", terrain?.front?.edge],
        ["Direita", terrain?.right?.edge],
        ["Fundos", terrain?.rear?.edge],
        ["Esquerda", terrain?.left?.edge],
      ];
      const sideEntries = order.map((from, index) => {
        const to = order[(index + 1) % order.length];
        const named = namedSides.find(([, edge]) => edge?.length === 2 &&
          [from, to].every(id => edge.includes(id)))?.[0];
        const explicit = segmentByPair.get([from, to].sort().join("|"));
        const first = corners[from], second = corners[to];
        const distance = Number.isFinite(explicit) ? explicit : first && second
          ? Math.hypot(Number(second.easting) - Number(first.easting), Number(second.northing) - Number(first.northing))
          : NaN;
        return Number.isFinite(distance) && distance > 0 ? { from, to, name: named, distance } : null;
      }).filter(Boolean);
      const unnamed = sideEntries.filter(side => !side.name);
      if (unnamed.length === 2) {
        unnamed[0].name = "Direita";
        unnamed[1].name = "Esquerda";
      }
      const sides = sideEntries.map((side, index) => ({
        ...side,
        name: side.name ?? `Lado ${index + 1}`,
      }));
      terrainSideList.replaceChildren(...sides.map(({ name, distance }) => {
        const item = document.createElement("li");
        const label = document.createElement("span");
        const value = document.createElement("strong");
        label.textContent = name;
        value.textContent = `${plan.formatMeters(distance)} m`;
        item.append(label, value);
        return item;
      }));
      terrainSideBox.hidden = !hasTerrainArea || !sides.length;
    }
    const coordinates = Array.isArray(config.coordinates)
      ? config.coordinates.filter(Boolean).join(" · ")
      : typeof config.coordinates === "string"
        ? config.coordinates
        : [config.coordinates?.latitude ?? config.coordinates?.lat, config.coordinates?.longitude ?? config.coordinates?.lon]
          .filter(Boolean)
          .join(" · ");
    const coordinatesFact = document.querySelector("#project-coordinates-fact");
    if (coordinatesFact) coordinatesFact.hidden = !coordinates;
    const coordinatesElement = document.querySelector("#project-coordinates");
    if (coordinatesElement) {
      coordinatesElement.textContent = coordinates || "—";
      if (coordinates) {
        coordinatesElement.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coordinates)}`;
      } else {
        coordinatesElement.removeAttribute("href");
      }
    }
    document.querySelector("#project-area").textContent =
      `${plan.formatMeters(area)} m²`;
    const usedArea = (plan.allRooms ?? []).reduce((total, entry) =>
      total + FloorPlanMetrics.netRoomArea(plan, entry.id), 0);
    document.querySelector("#project-used-area").textContent =
      `${plan.formatMeters(usedArea)} m²`;
    const envelope = FloorPlanMetrics.buildingEnvelope(plan);
    document.querySelector("#project-envelope").textContent = envelope
      ? `${plan.formatMeters(envelope.width)} × ${plan.formatMeters(envelope.length)} × ${plan.formatMeters(envelope.height)} m`
      : "—";

    const typeLabels = {
      bedroom: "Dormitório",
      bathroom: "Banheiro",
      "bay-window": "Bay window",
      social: "Social",
      intimate: "Íntimo",
      service: "Serviço",
      circulation: "Circulação",
      outdoor: "Externo",
      work: "Trabalho",
      other: "Outros",
    };
    const typeLabel = (type) => typeLabels[type] ?? (type || "Sem tipo");
    const counts = new Map();
    floors.forEach((floor) => {
      (floor.rooms ?? []).forEach((room) => {
        if (!room.id || room.unused === true || room.type === "bay-window" || plan.roomDefinitions.get(room.id) !== room) return;
        if (String(room.classes ?? "").split(/\s+/).includes("stair-flight")) return;
        const type = String(room.type ?? "").trim().toLowerCase();
        counts.set(type, (counts.get(type) ?? 0) + 1);
      });
    });
    const roomTypes = document.querySelector("#project-room-types");
    roomTypes?.replaceChildren();
    [...counts.entries()]
      .sort((first, second) =>
        typeLabel(first[0]).localeCompare(typeLabel(second[0]), "pt-BR"),
      )
      .forEach(([type, count]) => {
        const item = document.createElement("li");
        const label = document.createElement("span");
        label.textContent = typeLabel(type);
        const value = document.createElement("strong");
        value.textContent = String(count).padStart(2, "0");
        item.append(label, value);
        roomTypes?.append(item);
      });
  },

  updateStairList(plan, target, floor = null) {
    const entries = (plan.allStairs ?? []).filter((entry) => this.matchesFloor(entry, floor));
    if (!entries.length) {
      target.textContent = "Nenhuma escada definida.";
      return;
    }
    for (const entry of entries) {
      const row = document.createElement("div");
      try {
        const parts = plan.getRoomGeometry(entry.id).normalizedParts;
        const flights = parts.filter(part => String(part.classes ?? "").split(/\s+/).includes("stair-flight"));
        const risers = flights.reduce((total, part) => total + FloorPlanGeometry.stairSteps(part).risers, 0);
        const landings = parts.length - flights.length;
        row.textContent = `${entry.label || entry.id} — ${flights.length} lance(s) · ${risers} espelhos · ${landings} patamar(es)`;
      } catch {
        row.textContent = `${entry.label || entry.id} — geometria inválida`;
      }
      target.append(row);
    }
  },

  updateRoomList(plan, target = plan.roomList, floor = null) {
    if (!target) return;

    target.replaceChildren();
    const header = document.createElement("div");
    header.className = "room-list-header";
    [
      "Cômodo",
      "Largura (m)",
      "Comprimento (m)",
      "Bruta (m²)",
      "Usada (m²)",
      "Altura mín. → máx. (m)",
      "Área ≥ 2,10 m (m²)",
    ].forEach((text) => {
      const cell = document.createElement("span");
      cell.textContent = text;
      header.append(cell);
    });
    target.append(header);
    const rooms = (plan.allRooms.length
      ? plan.allRooms
      : plan.roomElements.map((element) => {
          const reference = plan.roomReferences?.get(element.dataset.id);
          return reference ? {
            id: reference.id, label: reference.label, floorId: reference.floorId, reference,
          } : null;
        }).filter(Boolean)).filter((entry) => this.matchesFloor(entry, floor));
    let grossTotal = 0;
    let netTotal = 0;
    let usableHeightTotal = 0;
    rooms.forEach((roomEntry, index) => {
      const room = roomEntry.reference || roomEntry;
      const item = document.createElement("div");
      item.className = "room-list-item";

      const label = document.createElement("span");
      label.textContent = `${index + 1}. ${roomEntry.label || room.label || "Cômodo"}`;

      const grossArea = document.createElement("span");
      const netArea = document.createElement("span");
      const roomGrossArea = room.area();
      const roomNetArea = FloorPlanMetrics.netRoomArea(plan, roomEntry.id);
      grossTotal += roomGrossArea;
      netTotal += roomNetArea;
      grossArea.textContent = plan.formatFixed(roomGrossArea);
      netArea.textContent = plan.formatFixed(roomNetArea);

      const width = document.createElement("span");
      width.textContent = plan.formatFixed(room.w());

      const height = document.createElement("span");
      height.textContent = plan.formatFixed(room.l());

      const analysis = plan.headroomResults?.get(roomEntry.id);
      const range = document.createElement("span");
      range.textContent = analysis?.heightRange
        ? `${plan.formatFixed(analysis.heightRange.min)} → ${plan.formatFixed(analysis.heightRange.max)}` : "—";
      const usableHeight = document.createElement("span");
      const areaAbove = analysis?.areas.find(entry => Math.abs(entry.height - 2.1) < 1e-9)?.area;
      usableHeight.textContent = areaAbove === undefined ? "—" : plan.formatFixed(areaAbove);
      usableHeightTotal += areaAbove ?? 0;
      item.append(label, width, height, grossArea, netArea, range, usableHeight);
      target.append(item);
    });
    if (floor && rooms.length) {
      const total = document.createElement("div");
      total.className = "room-list-item room-list-total";
      [floor.floorIds ? "Total do pavimento" : "Total do piso", "—", "—", plan.formatFixed(grossTotal), plan.formatFixed(netTotal), "—", plan.formatFixed(usableHeightTotal)].forEach((value) => {
        const cell = document.createElement("span");
        cell.textContent = value;
        total.append(cell);
      });
      target.append(total);
    }
  },

  updateFloorSummary(plan) {
    if (!plan.floorSummary) return;
    const floors = FloorPlanModel.presentationFloors(plan);
    const rows = FloorPlanModel.floorRows(
      floors,
      plan.roomDefinitions,
      plan.roomReferences,
    );
    const total = {
      label: "Total geral",
      count: rows.reduce((sum, row) => sum + row.count, 0),
      width: rows.length ? Math.max(...rows.map((row) => row.width)) : 0,
      height: rows.length ? Math.max(...rows.map((row) => row.height)) : 0,
      area: rows.reduce((sum, row) => sum + row.area, 0),
    };
    const terrain = plan.terrainDimensions
      ? {
          label: "Terreno",
          count: "—",
          width: plan.terrainDimensions.width,
          height: plan.terrainDimensions.height,
          area: plan.terrainArea,
        }
      : null;
    const table = document.createElement("table");
    table.className = "floor-summary-table";
    table.innerHTML =
      "<thead><tr><th>Local</th><th>Cômodos</th><th>Largura máx.</th><th>Comprimento máx.</th><th>Área</th></tr></thead>";
    const body = document.createElement("tbody");
    [...rows, total, ...(terrain ? [terrain] : [])].forEach((row) => {
      const tr = document.createElement("tr");
      if (row === total) tr.className = "floor-summary-total";
      [
        row.label,
        row.count,
        plan.formatFixed(row.width),
        plan.formatFixed(row.height),
        plan.formatFixed(row.area),
      ].forEach((value, index) => {
        const cell = document.createElement(index === 0 ? "th" : "td");
        cell.textContent =
          index > 1 ? `${value} ${index === 4 ? "m²" : "m"}` : value;
        tr.append(cell);
      });
      body.append(tr);
    });
    table.append(body);
    plan.floorSummary.replaceChildren(table);
  },

  updateItemList(plan, target = plan.itemList, floor = null) {
    if (!target) return;

    target.replaceChildren();
    const items = plan.allItems.filter((item) => this.matchesFloor(item, floor));
    if (items.length === 0) {
      target.textContent = "Nenhum item carregado.";
      return;
    }
    items.forEach((item, index) => {
      const entry = document.createElement("div");
      entry.className = "opening-list-item";
      const title = document.createElement("strong");
      title.textContent = `${index + 1}. ${item.label || item.title || "Item"}`;
      const details = document.createElement("span");
      const rotation = Number(item.rotation ?? 0);
      details.textContent = `${plan.formatMeters(item.w)}m × ${plan.formatMeters(item.l)}m${rotation ? ` · Rotação: ${plan.formatMeters(rotation)}°` : ""}`;
      entry.append(title, details);
      target.append(entry);
    });
  },

  updateRoofList(plan, target = plan.roofList, floor = null) {
    if (!target) return;

    target.replaceChildren();
    const roofs = plan.allRoofs.filter((roof) => this.matchesFloor(roof, floor));
    if (roofs.length === 0) {
      target.textContent = "Nenhum telhado carregado.";
      return;
    }

    const scroll = document.createElement("div");
    scroll.className = "roof-schedule-scroll";
    const table = document.createElement("table");
    table.className = "roof-schedule-table";
    const headings = [
      "Telhado",
      "Tipo",
      "Cumeeira / borda alta",
      "Dimensões (m)",
      "Cota base (m)",
      "Altura (m)",
      "Superfície (m²)",
      "Inclinação",
      "Beiral (m)",
      "Empena (m)",
    ];
    const head = document.createElement("thead");
    const headingRow = document.createElement("tr");
    headings.forEach((label) => {
      const cell = document.createElement("th");
      cell.scope = "col";
      cell.textContent = label;
      headingRow.append(cell);
    });
    head.append(headingRow);
    table.append(head);
    const body = document.createElement("tbody");

    roofs.forEach((roof, index) => {
      const row = document.createElement("tr");
      const title = document.createElement("th");
      title.scope = "row";
      title.textContent = `${index + 1}. ${roof.label || roof.id || "Telhado"}`;
      let base;
      let roofFloor = floor;
      try {
        roofFloor ??= FloorPlanRoofs.floorForRoof(plan, roof, roof.base ?? roof);
        base = FloorPlanRoofs.resolveBase(plan, roof.base ?? roof, roofFloor);
      } catch {
        base = null;
      }
      const pitch = Number(roof.pitch);
      const [eave0, eave1] = FloorPlanRoofs.eavePair(roof);
      const [rake0, rake1] = FloorPlanRoofs.overhangPair(roof.rake);
      let values = [
        plan.roofTypeLabel(roof.type),
        plan.roofOrientationLabel(roof.orientation),
        "—",
        "—",
        "—",
        "—",
        Number.isFinite(pitch) ? `${plan.formatMeters(pitch)}°` : "—",
        FloorPlanRoofs.formatOverhang(plan, FloorPlanRoofs.eavePair(roof)),
        FloorPlanRoofs.formatOverhang(plan, roof.rake),
      ];
      if (base && Number.isFinite(pitch) && roof.type !== "bay-hip") {
        const longitudinal = roof.orientation === "longitudinal";
        const baseWidth = base.w();
        const baseLength = base.l();
        const roofWidth =
          baseWidth + (longitudinal ? eave0 + eave1 : rake0 + rake1);
        const roofLength =
          baseLength + (longitudinal ? rake0 + rake1 : eave0 + eave1);
        const ridgeLength = longitudinal ? roofLength : roofWidth;
        const rise =
          ((longitudinal ? baseWidth : baseLength) / (roof.type === "shed" ? 1 : 2)) *
          Math.tan((pitch * Math.PI) / 180);
        const baseSpan = longitudinal ? baseWidth : baseLength;
        const slopeA = longitudinal ? eave0 : rake0;
        const slopeB = longitudinal ? eave1 : rake1;
        const roofSurfaceArea = roof.eaves?.pitch !== undefined
          ? FloorPlanRoofs.surfaceArea(roof, baseSpan, ridgeLength)
          : roof.type === "shed"
          ? roofWidth * roofLength / Math.cos(pitch * Math.PI / 180)
          : (Math.hypot(baseSpan / 2 + slopeA, rise) +
            Math.hypot(baseSpan / 2 + slopeB, rise)) *
          ridgeLength;
        const baseElevation =
          roof.z0 !== undefined
            ? plan.resolve(roof.z0)
            : base.z1
              ? base.z1()
              : 0;
        values = [
          plan.roofTypeLabel(roof.type),
          FloorPlanRoofs.axisLabel(plan, roof, ridgeLength),
          `${plan.formatMeters(roofWidth)} × ${plan.formatMeters(roofLength)}`,
          plan.formatMeters(baseElevation),
          plan.formatMeters(rise),
          plan.formatMeters(roofSurfaceArea),
          `${plan.formatMeters(pitch)}°${roof.eaves?.pitch !== undefined ? ` / beiral ${plan.formatMeters(FloorPlanRoofs.eavePitch(roof))}°` : ""}`,
          FloorPlanRoofs.formatOverhang(plan, FloorPlanRoofs.eavePair(roof)),
          FloorPlanRoofs.formatOverhang(plan, roof.rake),
        ];
      }
      if (roof.type === "bay-hip") {
        try {
          const g = FloorPlanBayWindow.roofGeometry(plan, roof);
          values = [plan.roofTypeLabel(roof.type), FloorPlanRoofs.axisLabel(plan, roof, g.ridgeLength),
            `${plan.formatMeters(g.roofWidth)} × ${plan.formatMeters(g.roofLength)}`,
            plan.formatMeters(g.baseElevation), plan.formatMeters(g.rise), plan.formatMeters(g.surfaceArea),
            `${plan.formatMeters(g.pitch)}°`, plan.formatMeters(g.eave0), "—"];
        } catch { /* Geometry validation reports the source error. */ }
      }
      row.append(title);
      values.forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      });
      body.append(row);
    });
    table.append(body);
    scroll.append(table);
    target.append(scroll);
  },

  updateOpeningList(plan, target = plan.openingList, floor = null, type = "opening") {
    if (!target) return;

    target.replaceChildren();
    const openings = FloorPlanOpenings.rendered(plan, { type }).filter(entry => this.matchesFloor(entry, floor));
    if (openings.length === 0) {
      target.textContent = type === "door" ? "Nenhuma porta carregada." : "Nenhum vão carregado.";
      return;
    }

    openings.forEach((opening) => {
      const item = document.createElement("div");
      item.className = "opening-list-item";

      const title = document.createElement("strong");
      title.textContent = opening.id;

      const details = document.createElement("span");
      const from =
        plan.roomDefinitions.get(opening.roomId)?.label || opening.roomId;
      const to =
        opening.to === "exterior"
          ? "EXTERIOR"
          : plan.roomDefinitions.get(opening.to)?.label || opening.to;
      details.textContent = `${from} → ${to} (${plan.formatMeters(opening.w)}m)`;

      item.append(title, details);
      target.append(item);
    });
  },

  updateWindowList(plan, target = plan.windowList, floor = null) {
    if (!target) return;

    target.replaceChildren();
    const windows = FloorPlanOpenings.rendered(plan, { type: "window" }).filter(entry => this.matchesFloor(entry, floor));
    if (windows.length === 0) {
      target.textContent = "Nenhuma janela carregada.";
      return;
    }

    windows.forEach((window) => {
      const item = document.createElement("div");
      item.className = "opening-list-item";
      const title = document.createElement("strong");
      title.textContent = window.id;
      const details = document.createElement("span");
      const from =
        plan.roomDefinitions.get(window.roomId)?.label || window.roomId;
      const to =
        window.to === "exterior"
          ? "EXTERIOR"
          : plan.roomDefinitions.get(window.to)?.label || window.to;
      const appearance = FloorPlanOpenings.windowAppearance(window);
      const movements = (window.leaves ?? [appearance.windowType])
        .map((leaf) => FloorPlanOpenings.types[leaf] ?? leaf)
        .join(", ");
      const arrangement = window.arrangement === "stacked" ? "Empilhadas" : "Lado a lado";
      details.textContent = `${from} → ${to} (${plan.formatMeters(window.w)}m) · ${arrangement}: ${movements} · Vidros: ${appearance.glazing.columns} × ${appearance.glazing.rows}`;
      item.append(title, details);
      target.append(item);
    });
  },

  findNaturalCommunications(plan, rooms = plan.roomElements) {
    const references = rooms.map((room) => room.id
      ? room
      : plan.roomReferences?.get(room.dataset?.id)).filter(Boolean);
    return FloorPlanCommunications.fromReferences(plan, references);
  },

  updateNaturalList(plan, target = plan.naturalList, floor = null) {
    if (!target) return;

    const communications = plan.communicationResults
      ? plan.communicationResults.filter((entry) => this.matchesFloor(entry, floor))
      : this.findNaturalCommunications(plan, floor
          ? plan.allRooms.filter((room) => this.matchesFloor(room, floor)).map((room) => room.reference)
          : plan.roomElements.map((element) => plan.roomReferences?.get(element.dataset.id)).filter(Boolean));
    if (!floor) plan.naturalCommunications = communications;
    target.replaceChildren();
    if (communications.length === 0) {
      target.textContent = "Nenhuma comunicação natural detectada.";
      return;
    }

    communications.forEach((communication) => {
      const item = document.createElement("div");
      item.className = "natural-list-item";

      const title = document.createElement("strong");
      title.textContent = communication.id;

      const details = document.createElement("span");
      details.textContent = `${communication.firstLabel} → ${communication.secondLabel} (${plan.formatMeters(communication.length)}m)`;

      item.append(title, details);
      target.append(item);
    });
  },

  updateErrorList(plan, target = plan.errorList) {
    if (!target) return;

    target.replaceChildren();
    if (plan.errors.length === 0) {
      target.textContent = "Nenhum erro.";
      return;
    }

    plan.errors.forEach(
      (originalError) => {
        const { label, message, location, source } = FloorPlanDiagnostics.present(originalError, plan.currentConfig);
        const item = document.createElement("div");
        item.className = "error-list-item";
        item.textContent = `${label}: ${message} `;
        if (location) {
          const sourceLocation = document.createElement("div");
          sourceLocation.className = "error-source-location";
          sourceLocation.textContent = location;
          item.append(sourceLocation);
        }
        if (source) {
          const code = document.createElement("code");
          code.textContent = source;
          item.append(code);
        }
        target.append(item);
      },
    );
  },
};

window.FloorPlanLists = FloorPlanLists;
