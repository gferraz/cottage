const FloorPlanFacadeGeometry = {
  reflectsFront(direction, frame = "legacy") {
    return (
      direction === "rear" || (direction === "front" && frame !== "cartesian")
    );
  },
  // SVG uses a rightward X axis; this boundary keeps the current front view
  // projection and its text readable without changing model coordinates.
  frontProjection(width) {
    return `translate(${width} 0) scale(-1 1)`;
  },

  frontLabelProjection(x, transform = "", anchor = "start") {
    return {
      transform: `${transform} translate(${2 * x} 0) scale(-1 1)`.trim(),
      anchor:
        anchor === "middle" ? anchor : anchor === "start" ? "end" : "start",
    };
  },

  viewportWidth(direction, configuredWidth, span, padding) {
    return direction === "left" || direction === "right"
      ? Math.max(configuredWidth, span + 2 * padding)
      : configuredWidth;
  },

  windowSymbolPoints(points, kind, direction, frame) {
    if (kind !== "opening" || direction !== "front" || frame !== "cartesian")
      return points;
    const [x1, y1, x2, y2] = points;
    return [1 - x1, y1, 1 - x2, y2];
  },

  depthOrderedFaces(faces, facadeEdge) {
    const direction = facadeEdge === "min" ? 1 : -1;
    // Stable ties preserve the order: surface, outline, then openings.
    return [...faces].sort(
      (first, second) => direction * (second.depth - first.depth),
    );
  },

  occludingFaces(face, faces, facadeEdge) {
    const direction = facadeEdge === "min" ? 1 : -1;
    return faces.filter((other) => {
      if (!other.occluder || other === face) return false;
      const sameSlabLevel =
        face.slabZ !== undefined &&
        other.foundationTop !== undefined &&
        Math.abs(face.slabZ - other.foundationTop) < 1e-7;
      if (sameSlabLevel) return false;
      const foundationUnderSlab =
        face.foundationTop !== undefined &&
        other.slabZ !== undefined &&
        Math.abs(face.foundationTop - other.slabZ) < 1e-7;
      return (
        foundationUnderSlab || direction * (face.depth - other.depth) > 0.01
      );
    });
  },

  roofWithinDepth(
    geometry,
    { side, facadeEdge, edge, depth, explicitDepth, coversProjectedWall },
  ) {
    const near = side ? geometry.x0 : geometry.y0;
    const far = side ? geometry.x1 : geometry.y1;
    const reaches =
      facadeEdge === "min" ? near <= edge + depth : far >= edge - depth;
    // Recessed lateral bays still project beyond the building silhouette.
    return (
      reaches ||
      coversProjectedWall ||
      Boolean(geometry.bayRoomId && !explicitDepth)
    );
  },

  includesWall(wall, facadeWall) {
    return (
      Boolean(wall.bayFace) ||
      wall.sourceSides?.every((source) => source.side !== facadeWall)
    );
  },

  slabProjection(parts, side, facadeEdge) {
    const strips = [];
    for (const part of parts) {
      const polygon = part.polygon ?? [
        [part.x, part.y],
        [part.x + part.w, part.y],
        [part.x + part.w, part.y + part.l],
        [part.x, part.y + part.l],
      ];
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i],
          b = polygon[(i + 1) % polygon.length];
        const start = side ? a[1] : a[0],
          end = side ? b[1] : b[0];
        if (Math.abs(end - start) < 1e-8) continue;
        const depthA = side ? a[0] : a[1],
          depthB = side ? b[0] : b[1];
        strips.push({
          start: Math.min(start, end),
          end: Math.max(start, end),
          depth:
            facadeEdge === "min"
              ? Math.min(depthA, depthB)
              : Math.max(depthA, depthB),
        });
      }
    }
    return strips;
  },

  clipProjectionToSpan(polygons, start, end) {
    const low = Math.min(start, end);
    const high = Math.max(start, end);
    const clip = (polygon, boundary, keepGreater) => {
      if (!polygon.length) return [];
      const result = [];
      for (let index = 0; index < polygon.length; index++) {
        const current = polygon[index];
        const previous = polygon[(index + polygon.length - 1) % polygon.length];
        const currentInside = keepGreater
          ? current[0] >= boundary - 1e-9
          : current[0] <= boundary + 1e-9;
        const previousInside = keepGreater
          ? previous[0] >= boundary - 1e-9
          : previous[0] <= boundary + 1e-9;
        if (currentInside !== previousInside) {
          const ratio = (boundary - previous[0]) / (current[0] - previous[0]);
          result.push([
            boundary,
            previous[1] + ratio * (current[1] - previous[1]),
          ]);
        }
        if (currentInside) result.push(current);
      }
      return result;
    };
    return polygons
      .map((polygon) => clip(clip(polygon, low, true), high, false))
      .filter((polygon) => polygon.length >= 3);
  },

  boundedWallSilhouettes(
    wall,
    segmentIndex,
    side,
    { terrainReference = null, terrainOffset = null } = {},
  ) {
    const solids = wall.geometryParts
      ? wall.geometryParts.find((part) => part.pathSegment === segmentIndex)
          ?.solids
      : wall.solids;
    const polygons = FloorPlanWallGeometry.projectWallSolids(
      solids ?? [],
      side,
      terrainReference,
      terrainOffset,
    );
    const pathStart = wall.path?.points?.[segmentIndex];
    const pathEnd = wall.path?.points?.[segmentIndex + 1];
    const spanStart = side ? pathStart?.[1] : pathStart?.[0];
    const spanEnd = side ? pathEnd?.[1] : pathEnd?.[0];
    return Number.isFinite(spanStart) && Number.isFinite(spanEnd)
      ? this.clipProjectionToSpan(polygons, spanStart, spanEnd)
      : polygons;
  },

  openingDepth(opening, wall, side) {
    if (opening.bayRoomId && wall) {
      const axis = side ? 0 : 1;
      return (wall.from[axis] + wall.to[axis]) / 2;
    }
    return opening.diagonal
      ? side
        ? opening.x + (opening.ux * opening.w) / 2
        : opening.y + (opening.uy * opening.w) / 2
      : side
        ? opening.x
        : opening.y;
  },
};

window.FloorPlanFacadeGeometry = FloorPlanFacadeGeometry;
