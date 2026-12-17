const FloorPlanExport = {
  roofMetrics(plan, roof) {
    if (roof.type === "bay-hipped") {
      try {
        return FloorPlanBayWindow.roofGeometry(plan, roof);
      } catch {
        return null;
      }
    }
    if (roof.type === "shed") {
      try {
        return FloorPlanRoofGeometry.shedGeometry(plan, roof);
      } catch {
        return null;
      }
    }
    let base;
    try {
      base = FloorPlanRoofGeometry.resolveBase(plan, roof.base ?? roof);
    } catch {
      return null;
    }
    const pitch = Number(roof.pitch);
    const [eave0, eave1] = FloorPlanRoofGeometry.eavePair(roof);
    const [rake0, rake1] = FloorPlanRoofGeometry.overhangPair(roof.rake);
    if (
      !base ||
      !Number.isFinite(pitch) ||
      !(pitch > 0 && pitch < 90) ||
      ![eave0, eave1, rake0, rake1].every(Number.isFinite) ||
      [eave0, eave1, rake0, rake1].some((value) => value < 0)
    )
      return null;
    // Historical export policy: use the declared base top, not the ceiling
    // inferred by renderers. Area without eaves.pitch also retains its formula.
    const baseElevation =
      roof.z0 !== undefined ? plan.resolve(roof.z0) : base.z1 ? base.z1() : 0;
    const geometry = FloorPlanRoofGeometry.gableGeometry(plan, roof, {
      base,
      z0: baseElevation,
    });
    const {
      longitudinal,
      roofWidth,
      roofLength,
      x0,
      x1,
      y0,
      y1,
      baseSpan,
      rise,
      ridgeLength,
      ridgeX0,
      ridgeY0,
      ridgeX1,
      ridgeY1,
    } = geometry;
    const slopeA = longitudinal ? eave0 : rake0;
    const slopeB = longitudinal ? eave1 : rake1;
    const surfaceArea =
      roof.eaves?.pitch !== undefined
        ? FloorPlanRoofGeometry.surfaceArea(roof, baseSpan, ridgeLength)
        : (Math.hypot(baseSpan / 2 + slopeA, rise) +
            Math.hypot(baseSpan / 2 + slopeB, rise)) *
          ridgeLength;
    return {
      base,
      pitch,
      eave: [eave0, eave1],
      rake: [rake0, rake1],
      longitudinal,
      roofWidth,
      roofLength,
      x0,
      x1,
      y0,
      y1,
      baseElevation,
      rise,
      ridgeLength,
      surfaceArea,
      ridgeX0,
      ridgeY0,
      ridgeX1,
      ridgeY1,
    };
  },

  downloadText(text, filename, type = "text/plain;charset=utf-8") {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  },

  downloadDxf(plan, filename = "planta.dxf") {
    const dxf = FloorPlanExport.toDxf(plan);
    FloorPlanExport.downloadText(
      dxf,
      filename,
      "application/dxf;charset=utf-8",
    );
  },

  appendFloorEntities({ plan, floors, line, text, addWall, features }) {
    floors.forEach((floor) => {
      plan.currentFloorHeight = Number(floor.z0 ?? 0);
      (floor.rooms ?? []).forEach((room) => {
        if (!room.id || !plan.roomDefinitions?.has(room.id)) return;
        const geometry = plan.getRoomGeometry(room.id);
        if (window.FloorPlanBayWindow?.isBay(room)) {
          const faces = FloorPlanBayWindow.faces(geometry.normalizedParts[0]);
          for (const face of faces.filter((face) => face.side !== "back")) {
            const openings = FloorPlanOpenings.forFloor(plan, floor)
              .filter(
                (opening) =>
                  opening.bayRoomId === room.id &&
                  opening.baySide === face.side,
              )
              .map((opening) => plan.normalizeOpening(opening));
            const ux = (face.to[0] - face.from[0]) / face.length,
              uy = (face.to[1] - face.from[1]) / face.length;
            const segment = (start, end) =>
              line(
                "WALLS",
                face.from[0] + ux * start,
                face.from[1] + uy * start,
                face.from[0] + ux * end,
                face.from[1] + uy * end,
              );
            let cursor = 0;
            for (const opening of openings.sort(
              (a, b) => a.position - b.position,
            )) {
              if (opening.position > cursor) segment(cursor, opening.position);
              cursor = Math.max(cursor, opening.position + opening.w);
            }
            if (cursor < face.length) segment(cursor, face.length);
          }
          return;
        }
        const parts = room.parts?.length
          ? plan.normalizeParts(room.parts)
          : [{ ...geometry.geometryParts[0], walls: room.walls }];
        parts.forEach((part) => {
          const walls = plan.normalizeWalls(part.walls ?? room.walls);
          const sides = {
            front: [true, part.y, part.x, part.x + part.w],
            rear: [true, part.y + part.l, part.x, part.x + part.w],
            left: [false, part.x, part.y, part.y + part.l],
            right: [false, part.x + part.w, part.y, part.y + part.l],
          };
          Object.entries(sides).forEach(
            ([side, [horizontal, coordinate, start, end]]) => {
              const state = walls[side];
              if (state === "solid")
                addWall(horizontal, coordinate, start, end, "WALLS");
              if (state === "virtual")
                addWall(horizontal, coordinate, start, end, "WALLS_VIRTUAL");
            },
          );
        });
        const label = room.label || room.id;
        if (label && geometry.w() >= 1 && geometry.l() >= 1) {
          text(
            "ROOM_LABELS",
            label,
            geometry.x0() + geometry.w() / 2,
            geometry.y0() + geometry.l() / 2,
          );
        }
      });
      (plan.allStairs ?? [])
        .filter((entry) => (entry.floorId ?? null) === (floor.id ?? null))
        .forEach((entry) => {
          try {
            plan.getRoomGeometry(entry.id).normalizedParts.forEach((part) => {
              const flight = String(part.classes ?? "")
                .split(/\s+/)
                .includes("stair-flight");
              const boxes = flight
                ? FloorPlanGeometry.stairBoxes(part)
                : [part];
              boxes.forEach((box) => {
                line("STAIRS", box.x, box.y, box.x + box.w, box.y);
                line(
                  "STAIRS",
                  box.x + box.w,
                  box.y,
                  box.x + box.w,
                  box.y + box.l,
                );
                line(
                  "STAIRS",
                  box.x + box.w,
                  box.y + box.l,
                  box.x,
                  box.y + box.l,
                );
                line("STAIRS", box.x, box.y + box.l, box.x, box.y);
              });
            });
          } catch {
            /* Invalid stair geometry is reported by project validation. */
          }
        });
      FloorPlanOpenings.forFloor(plan, floor).forEach((opening) => {
        if (plan.isVerticalOpening(opening)) return;
        try {
          const feature = plan.normalizeOpening(opening);
          features.push(feature);
        } catch {
          // The application already reports invalid features; valid geometry is exported.
        }
      });
      const addRectangle = (layer, geometry, label = "") => {
        const centerX = geometry.x + geometry.w / 2;
        const centerY = geometry.y + geometry.l / 2;
        const angle = (Number(geometry.rotation ?? 0) * Math.PI) / 180;
        const cosine = Math.cos(angle);
        const sine = Math.sin(angle);
        const points = [
          [geometry.x, geometry.y],
          [geometry.x + geometry.w, geometry.y],
          [geometry.x + geometry.w, geometry.y + geometry.l],
          [geometry.x, geometry.y + geometry.l],
        ].map(([x, y]) => {
          const dx = x - centerX;
          const dy = y - centerY;
          return [
            centerX + dx * cosine - dy * sine,
            centerY + dx * sine + dy * cosine,
          ];
        });
        points.forEach((point, index) => {
          const next = points[(index + 1) % points.length];
          line(layer, point[0], point[1], next[0], next[1], geometry.z0);
        });
        if (label && geometry.w >= 1 && geometry.l >= 1) {
          text(
            `${layer}_LABELS`,
            label,
            geometry.x + geometry.w / 2,
            geometry.y + geometry.l / 2,
            0.2,
          );
        }
      };
      FloorPlanItems.items(plan, floor).forEach((item) => {
        try {
          const definition = plan.resolveItemType(item);
          const geometry = plan.normalizeGeometryAtFloor(definition, floor);
          addRectangle(
            "ITEMS",
            geometry,
            definition.label || definition.title || "",
          );
        } catch {
          // The application already reports invalid items; valid geometry is exported.
        }
      });
      (floor.zones ?? []).forEach((zone) => {
        if (zone.visible === false) return;
        try {
          const geometry = plan.normalizeGeometryAtFloor(zone, floor);
          addRectangle("ZONES", geometry, zone.label || "");
        } catch {
          // The application already reports invalid zones; valid geometry is exported.
        }
      });
    });
  },

  appendRoofEntities({ plan, config, floors, line, text }) {
    const roofs = config.floors
      ? [
          ...(config.roofs ?? []),
          ...floors.flatMap((floor) => floor.roofs ?? []),
        ]
      : (config.roofs ?? []);
    roofs.forEach((roof) => {
      try {
        const metrics = FloorPlanExport.roofMetrics(plan, roof);
        if (!metrics) return;
        const { x0, x1, y0, y1, ridgeX0, ridgeY0, ridgeX1, ridgeY1 } = metrics;
        if (roof.type === "bay-hipped" || roof.eaves?.pitch !== undefined) {
          const surfaces = FloorPlanRoofGeometry.intersectingSurfaces(plan, [
            roof,
          ]);
          const edges = FloorPlanRoofGeometry.surfaceEdges(
            surfaces.flatMap((entry) => entry.polygons),
          );
          for (let i = 0; i < edges.length; i += 2) {
            const a = edges[i],
              b = edges[i + 1];
            line("ROOFS", a[0], a[1], b[0], b[1], a[2], b[2]);
          }
          if (roof.label)
            text("ROOF_LABELS", roof.label, (x0 + x1) / 2, (y0 + y1) / 2);
          return;
        }
        if (roof.type === "shed") {
          metrics.polygon.forEach((point, index) => {
            const next = metrics.polygon[(index + 1) % metrics.polygon.length];
            line(
              "ROOFS",
              point[0],
              point[1],
              next[0],
              next[1],
              point[2],
              next[2],
            );
          });
          if (roof.label)
            text("ROOF_LABELS", roof.label, (x0 + x1) / 2, (y0 + y1) / 2);
          return;
        }
        line("ROOFS", x0, y0, x1, y0, metrics.baseElevation);
        line("ROOFS", x1, y0, x1, y1, metrics.baseElevation);
        line("ROOFS", x1, y1, x0, y1, metrics.baseElevation);
        line("ROOFS", x0, y1, x0, y0, metrics.baseElevation);
        line(
          "ROOF_RIDGES",
          ridgeX0,
          ridgeY0,
          ridgeX1,
          ridgeY1,
          metrics.baseElevation + metrics.rise,
        );
        if (roof.label)
          text(
            "ROOF_LABELS",
            roof.label,
            (ridgeX0 + ridgeX1) / 2,
            (ridgeY0 + ridgeY1) / 2,
          );
      } catch {
        // Invalid roofs are already reported by the application.
      }
    });
  },

  appendWallEntities({ wallSegments, features, line }) {
    const intervals = new Map();
    features.forEach((feature) => {
      if (feature.diagonal) return;
      const horizontal = feature.horizontal;
      const coordinate = horizontal ? feature.y : feature.x;
      const start = feature.horizontal ? feature.x : feature.y;
      const key = `${horizontal ? "h" : "v"}:${coordinate.toFixed(6)}`;
      const values = intervals.get(key) ?? [];
      values.push([start, start + feature.w]);
      intervals.set(key, values);
    });
    wallSegments.forEach(({ horizontal, coordinate, start, end, layer }) => {
      const cuts =
        intervals.get(`${horizontal ? "h" : "v"}:${coordinate.toFixed(6)}`) ??
        [];
      const relevant = cuts
        .filter(([cutStart, cutEnd]) => cutEnd > start && cutStart < end)
        .sort((a, b) => a[0] - b[0]);
      let cursor = start;
      relevant.forEach(([cutStart, cutEnd]) => {
        const clippedStart = Math.max(start, cutStart);
        const clippedEnd = Math.min(end, cutEnd);
        if (clippedStart > cursor) {
          if (horizontal)
            line(layer, cursor, coordinate, clippedStart, coordinate);
          else line(layer, coordinate, cursor, coordinate, clippedStart);
        }
        cursor = Math.max(cursor, clippedEnd);
      });
      if (cursor < end) {
        if (horizontal) line(layer, cursor, coordinate, end, coordinate);
        else line(layer, coordinate, cursor, coordinate, end);
      }
    });
  },

  appendOpeningEntities({ features, line, arc }) {
    features.forEach((feature) => {
      const { x, y, w, horizontal, type } = feature;
      const layer =
        type === "window"
          ? "WINDOWS"
          : type === "opening"
            ? "OPENINGS"
            : "DOORS";
      if (type === "window" && feature.diagonal) {
        for (const sign of [-1, 1]) {
          const ox = -feature.uy * 0.07 * sign,
            oy = feature.ux * 0.07 * sign;
          line(
            layer,
            x + ox,
            y + oy,
            x + feature.ux * w + ox,
            y + feature.uy * w + oy,
          );
        }
        return;
      }
      if (type === "window") {
        const offset = 0.07;
        if (horizontal) {
          line(layer, x, y - offset, x + w, y - offset);
          line(layer, x, y + offset, x + w, y + offset);
        } else {
          line(layer, x - offset, y, x - offset, y + w);
          line(layer, x + offset, y, x + offset, y + w);
        }
        return;
      }
      if (type === "opening") return;
      const { origin, start, finish, sweep } =
        FloorPlanOpenings.doorSymbol(feature);
      const cx = x + origin[0],
        cy = y + origin[1];
      line(layer, cx, cy, x + finish[0], y + finish[1]);
      const degrees = (point) =>
        ((Math.atan2(point[1] - origin[1], point[0] - origin[0]) * 180) /
          Math.PI +
          360) %
        360;
      const a = degrees(start),
        b = degrees(finish);
      arc(layer, cx, cy, w, sweep ? a : b, sweep ? b : a);
    });
  },

  toDxf(plan) {
    const config = plan.currentConfig ?? plan.config;
    if (!config)
      throw new Error("Carregue uma planta antes de exportar o DXF.");
    const lines = [];
    const add = (...values) => {
      values.forEach((value) => {
        lines.push(String(value));
      });
    };
    const line = (layer, x1, y1, x2, y2, z1 = 0, z2 = z1) => {
      if (Math.hypot(x2 - x1, y2 - y1, z2 - z1) < 1e-9) return;
      add(0, "LINE", 8, layer, 10, x1, 20, y1, 30, z1, 11, x2, 21, y2, 31, z2);
    };
    const text = (layer, value, x, y, height = 0.25) => {
      add(0, "TEXT", 8, layer, 10, x, 20, y, 30, 0, 40, height, 1, value);
    };
    const arc = (layer, x, y, radius, start, end) => {
      add(
        0,
        "ARC",
        8,
        layer,
        10,
        x,
        20,
        y,
        30,
        0,
        40,
        radius,
        50,
        start,
        51,
        end,
      );
    };

    add(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 0, "ENDSEC");
    add(0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LAYER", 70, 15);
    [
      ["WALLS", 7],
      ["WALLS_VIRTUAL", 8],
      ["DOORS", 1],
      ["WINDOWS", 4],
      ["OPENINGS", 3],
      ["ROOM_LABELS", 2],
      ["STAIRS", 6],
      ["DIMENSIONS", 6],
      ["ITEMS", 5],
      ["ZONES", 8],
      ["ROOFS", 30],
      ["ROOF_RIDGES", 1],
      ["ROOF_LABELS", 2],
      ["ITEMS_LABELS", 5],
      ["ZONES_LABELS", 8],
    ].forEach(([name, color]) => {
      add(0, "LAYER", 2, name, 70, 0, 62, color);
    });
    add(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");

    const floors = config.floors ?? [config];
    const wallSegments = new Map();
    const features = [];
    const keyFor = (horizontal, coordinate, start, end) =>
      `${horizontal ? "h" : "v"}:${coordinate.toFixed(6)}:${start.toFixed(6)}:${end.toFixed(6)}`;
    const addWall = (horizontal, coordinate, start, end, layer) => {
      if (end <= start) return;
      wallSegments.set(keyFor(horizontal, coordinate, start, end), {
        horizontal,
        coordinate,
        start,
        end,
        layer,
      });
    };

    const exportContext = {
      plan,
      config,
      floors,
      line,
      text,
      arc,
      addWall,
      features,
      wallSegments,
    };
    FloorPlanExport.appendFloorEntities(exportContext);

    FloorPlanExport.appendRoofEntities(exportContext);

    FloorPlanExport.appendWallEntities(exportContext);
    FloorPlanExport.appendOpeningEntities(exportContext);

    add(0, "ENDSEC", 0, "EOF");
    return `${lines.join("\n")}\n`;
  },
};

window.FloorPlanExport = FloorPlanExport;
