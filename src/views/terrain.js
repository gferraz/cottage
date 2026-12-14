const FloorPlanTerrain = {
  compassPosition(site, viewport, building) {
    const radius = 1.6;
    const limit = (low, high) =>
      low + radius <= high - radius
        ? [low + radius, high - radius]
        : [(low + high) / 2];
    const bounds = viewport
      ? {
          x0: Math.max(site.x0, viewport.origin[0]),
          x1: Math.min(site.x1, viewport.origin[0] + viewport.size[0]),
          y0: Math.max(site.y0, viewport.origin[1]),
          y1: Math.min(site.y1, viewport.origin[1] + viewport.size[1]),
        }
      : site;
    if (bounds.x0 > bounds.x1 || bounds.y0 > bounds.y1) return null;
    const candidates = limit(bounds.x0, bounds.x1).flatMap((x) =>
      limit(bounds.y0, bounds.y1).map((y) => ({ x, y })),
    );
    if (!building) return candidates[0];
    const distance = ({ x, y }) =>
      Math.hypot(
        Math.max(building.x0 - x, x - building.x1, 0),
        Math.max(building.y0 - y, y - building.y1, 0),
      );
    return candidates.reduce((best, candidate) =>
      distance(candidate) > distance(best) ? candidate : best,
    );
  },

  clear(plan) {
    plan.terrainLayer?.replaceChildren();
    plan.guidesLayer?.replaceChildren();
    plan.root.style.removeProperty("--plan-offset-x");
    plan.root.style.removeProperty("--plan-offset-y");
    plan.root.style.removeProperty("--building-offset-x");
    plan.root.style.removeProperty("--building-offset-y");
    plan.terrainArea = 0;
    plan.terrainDimensions = null;
    plan.terrainReference = null;
  },

  applyBuildingPlacement(plan, building = null) {
    const position = building?.position;
    if (!position) return;
    const anchor = building.anchor || "terrain.front-start";
    if (!["terrain.front-start", "bounds.top-left"].includes(anchor)) {
      throw new Error(`Unsupported building anchor: ${building.anchor}`);
    }

    const localX = Number(position.x);
    const localY = Number(position.y);
    if (![localX, localY].every(Number.isFinite)) {
      throw new Error("Building position needs numeric x and y values");
    }

    const planOffsetX =
      Number.parseFloat(
        getComputedStyle(plan.root).getPropertyValue("--plan-offset-x"),
      ) || 0;
    const planOffsetY =
      Number.parseFloat(
        getComputedStyle(plan.root).getPropertyValue("--plan-offset-y"),
      ) || 0;
    const anchorPoint =
      anchor === "terrain.front-start"
        ? plan.terrainReference?.frontStart || {
            x: planOffsetX,
            y: planOffsetY,
          }
        : { x: planOffsetX, y: planOffsetY };
    const bounds = plan.buildingReferenceBounds();
    if (!bounds) return;
    const translation = FloorPlanTerrainGeometry.buildingTranslation(
      anchorPoint,
      { x: localX, y: localY },
      bounds,
    );
    plan.root.style.setProperty("--building-offset-x", translation.x);
    plan.root.style.setProperty("--building-offset-y", translation.y);
    if (plan.terrainReference) {
      plan.terrainReference.flatAreas = (
        plan.model?.config?.terrain?.grading?.flatAreas ?? []
      ).map((area) => {
        const ref = plan.references.get(area.reference);
        if (!ref)
          throw new Error(
            `Unknown terrain flat area reference: ${area.reference}`,
          );
        const margin = area.margin ?? 0;
        const transition = area.transition ?? 0.5;
        if (![margin, transition].every((v) => Number.isFinite(v) && v >= 0)) {
          throw new Error(
            "As margens da área plana precisam ser numéricas e não negativas",
          );
        }
        return FloorPlanTerrainGeometry.translatedFlatArea(
          ref,
          translation,
          margin,
          transition,
        );
      });
    }
  },

  render(plan, terrain) {
    this.clear(plan);
    if (
      !plan.terrainLayer ||
      !terrain?.corners ||
      !terrain.boundary_order?.length
    ) {
      plan.centerTerrainFrontOnNextRender = false;
      window.FloorPlanViewport?.setTerrainOffset?.(plan);
      return;
    }

    const order = terrain.boundary_order;
    const corners = order.map((id) => {
      const point = terrain.corners[id];
      if (!point) throw new Error(`Unknown terrain corner: ${id}`);
      return {
        id,
        easting: Number(point.easting),
        northing: Number(point.northing),
        z: Number(point.z ?? 0),
      };
    });
    const first = corners[0];
    const second = corners[1];
    const frontEasting = second.easting - first.easting;
    const frontNorthing = second.northing - first.northing;
    const frame = FloorPlanTerrainGeometry.cadastralFrame(corners, {
      cartesian: plan.model?.coordinateFrame === "cartesian",
    });
    const { length: frontLength, ux, uy, vx, vy } = frame;
    const normalizeAzimuth = (degrees) => (degrees + 360) % 360;
    const gridBearing = (easting, northing) =>
      normalizeAzimuth((Math.atan2(easting, northing) * 180) / Math.PI);
    const frontGridAzimuth = gridBearing(frontEasting, frontNorthing);
    const frontSegment = terrain.segments?.find(
      (segment) =>
        (segment.from === first.id && segment.to === second.id) ||
        (segment.from === second.id && segment.to === first.id),
    );
    const frontTrueAzimuth = frontSegment
      ? normalizeAzimuth(
          Number(frontSegment.azimuth_deg) +
            (frontSegment.from === first.id ? 0 : 180),
        )
      : frontGridAzimuth;
    const convergence = frontTrueAzimuth - frontGridAzimuth;

    const localCorners = corners.map((point) =>
      FloorPlanTerrainGeometry.cadastralPoint(frame, point),
    );
    const minX = Math.min(...localCorners.map((point) => point.x));
    const minY = Math.min(...localCorners.map((point) => point.y));
    const maxX = Math.max(...localCorners.map((point) => point.x));
    const maxY = Math.max(...localCorners.map((point) => point.y));
    const terrainPadding = 2;
    const offsetX = -minX + terrainPadding;
    const offsetY = -minY + terrainPadding;
    window.FloorPlanViewport?.setTerrainOffset?.(plan, offsetX, offsetY);
    localCorners.forEach((point) => {
      point.x += offsetX;
      point.y += offsetY;
    });
    const width = maxX - minX;
    const height = maxY - minY;
    plan.terrainDimensions = { width, height };
    plan.root.style.setProperty("--plan-offset-x", offsetX);
    plan.root.style.setProperty("--plan-offset-y", offsetY);
    plan.root.style.setProperty("--building-offset-x", offsetX);
    plan.root.style.setProperty("--building-offset-y", offsetY);
    const edgeMean = (edge, coordinate) => {
      const points = (edge ?? [])
        .map((id) => localCorners.find((point) => point.id === id))
        .filter(Boolean);
      return points.length
        ? points.reduce((sum, point) => sum + point[coordinate], 0) /
            points.length
        : null;
    };
    const frontEdge = terrain.front?.edge ?? order.slice(0, 2);
    const rearEdge = terrain.rear?.edge ?? order.slice(-2);
    if (plan.centerTerrainFrontOnNextRender) {
      const frontPoints = frontEdge
        .map((id) => localCorners.find((point) => point.id === id))
        .filter(Boolean);
      if (frontPoints.length) {
        const midpoint =
          frontPoints.reduce((sum, point) => sum + point.x, 0) /
          frontPoints.length;
        window.FloorPlanViewport?.centerOnX?.(plan, midpoint);
      }
      plan.centerTerrainFrontOnNextRender = false;
    }
    plan.terrainReference = {
      frontStart: { x: offsetX, y: offsetY },
      bounds: {
        x0: minX + offsetX,
        x1: maxX + offsetX,
        y0: minY + offsetY,
        y1: maxY + offsetY,
      },
      grading: FloorPlanTerrainGeometry.orientGrid(
        FloorPlanTerrainGeometry.profile(terrain.grading),
        frontLength,
        FloorPlanCoordinates.axesDiffer(
          FloorPlanCoordinates.readState(
            plan.model?.config ?? plan.currentConfig ?? {},
          ).system,
          plan.model?.coordinateFrame,
        ),
      ),
      frontY: edgeMean(frontEdge, "y"),
      rearY: edgeMean(rearEdge, "y"),
      frontZ: edgeMean(frontEdge, "z"),
      rearZ: edgeMean(rearEdge, "z"),
      localXAxisAzimuth: normalizeAzimuth(gridBearing(ux, uy) + convergence),
      localYAxisAzimuth: normalizeAzimuth(gridBearing(vx, vy) + convergence),
    };
    plan.updateTerrainViewport();
    plan.terrainLayer.setAttribute("preserveAspectRatio", "xMidYMid meet");

    const svg = "http://www.w3.org/2000/svg";
    const create = (name, attributes = {}) => {
      const element = document.createElementNS(svg, name);
      Object.entries(attributes).forEach(([key, value]) => {
        element.setAttribute(key, value);
      });
      return element;
    };
    const pointString = localCorners
      .map((point) => `${point.x},${point.y}`)
      .join(" ");
    plan.terrainLayer.append(
      create("polygon", { points: pointString, class: "terrain-boundary" }),
    );

    const shoelace = localCorners.reduce((sum, point, index) => {
      const next = localCorners[(index + 1) % localCorners.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0);
    plan.terrainArea = Math.abs(shoelace) / 2;

    localCorners.forEach((point) => {
      plan.terrainLayer.append(
        create("circle", {
          cx: point.x,
          cy: point.y,
          r: 0.12,
          class: "terrain-point",
        }),
      );
      const labelOnRight =
        plan.model?.coordinateFrame === "cartesian" &&
        point.x > (minX + maxX) / 2 + offsetX;
      const label = create("text", {
        x: point.x + (labelOnRight ? -0.18 : 0.18),
        y: point.y - 0.18,
        class: "terrain-label",
        ...(labelOnRight ? { "text-anchor": "end" } : {}),
      });
      label.textContent = point.id;
      plan.terrainLayer.append(label);
    });

    const segmentByPair = new Map(
      (terrain.segments ?? []).map((segment) => [
        `${segment.from}-${segment.to}`,
        segment,
      ]),
    );
    localCorners.forEach((point, index) => {
      const next = localCorners[(index + 1) % localCorners.length];
      plan.terrainLayer.append(
        create("line", {
          x1: point.x,
          y1: point.y,
          x2: next.x,
          y2: next.y,
          class: "terrain-segment",
        }),
      );
      const segment = segmentByPair.get(`${point.id}-${next.id}`);
      if (segment) {
        const label = create("text", {
          x: (point.x + next.x) / 2,
          y: (point.y + next.y) / 2 - 0.12,
          class: "terrain-side-label",
        });
        label.textContent = `${Number(segment.distance).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} m`;
        plan.terrainLayer.append(label);
      }
    });

    const addSideLabel = (side) => {
      const fallback = side === "front" ? order.slice(0, 2) : order.slice(-2);
      const [fromId, toId] = terrain[side]?.edge ?? fallback;
      const from = localCorners.find((point) => point.id === fromId);
      const to = localCorners.find((point) => point.id === toId);
      const sideData = terrain[side];
      if (!from || !to || !sideData?.label) return;
      const label = create("text", {
        x: (from.x + to.x) / 2,
        y: (from.y + to.y) / 2 + (side === "front" ? -0.35 : 0.45),
        class: "terrain-side-label",
      });
      label.textContent = sideData.label;
      plan.terrainLayer.append(label);
    };
    addSideLabel("front");
    addSideLabel("rear");

    const northLength = Math.hypot(uy, vy);
    const northX = uy / northLength;
    const northY = vy / northLength;
    const site = {
      x0: minX + offsetX,
      x1: maxX + offsetX,
      y0: minY + offsetY,
      y1: maxY + offsetY,
    };
    let building;
    try {
      const reference = plan.buildingReferenceBounds?.();
      const position = plan.model?.config?.building?.position;
      if (
        reference &&
        position &&
        [position.x, position.y].every(Number.isFinite)
      ) {
        const translation = FloorPlanTerrainGeometry.buildingTranslation(
          { x: offsetX, y: offsetY },
          position,
          reference,
        );
        building = {
          x0: reference.x0 + translation.x,
          x1: reference.x1 + translation.x,
          y0: reference.y0 + translation.y,
          y1: reference.y1 + translation.y,
        };
      } else if (reference && !position) {
        building = {
          x0: reference.x0 + offsetX,
          x1: reference.x1 + offsetX,
          y0: reference.y0 + offsetY,
          y1: reference.y1 + offsetY,
        };
      }
    } catch {
      /* Placement errors are reported separately. */
    }
    const center = this.compassPosition(site, plan.viewport, building) ?? {
      x: width - 2.4,
      y: 4.5,
    };
    const northBaseX = center.x;
    const northBaseY = center.y;
    const compassRose = create("image", {
      class: "terrain-compass-rose",
      href: document
        .querySelector("#terrain-compass-rose-data")
        ?.content.textContent.trim(),
      x: northBaseX - 1,
      y: northBaseY - 1.2,
      width: 2,
      height: 2.4,
      preserveAspectRatio: "xMidYMid meet",
      transform: `rotate(${(Math.atan2(northX, -northY) * 180) / Math.PI} ${northBaseX} ${northBaseY})`,
    });
    plan.terrainLayer.append(compassRose);
  },
};

window.FloorPlanTerrain = FloorPlanTerrain;
