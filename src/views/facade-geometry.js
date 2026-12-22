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

  viewportFrame({
    coordinates,
    direction,
    configuredWidth: configuredWidthValue,
    padding,
    viewportOriginX,
    buildingOffsetX,
  }) {
    const rawMin = Math.min(...coordinates);
    const max = Math.max(...coordinates);
    const width = Math.max(max - rawMin, 1);
    const configuredWidth = Number(configuredWidthValue ?? width + padding * 2);
    const viewportWidth = this.viewportWidth(
      direction,
      configuredWidth,
      width,
      padding,
    );
    const frontAligned = direction === "front";
    const terrainFrontAligned = frontAligned || direction === "rear";
    const horizontalOrigin = terrainFrontAligned
      ? viewportOriginX - buildingOffsetX
      : rawMin - (viewportWidth - width) / 2;
    return {
      rawMin,
      max,
      configuredWidth,
      viewportWidth,
      frontAligned,
      min: horizontalOrigin + padding,
    };
  },

  facadeDatumEdge(rooms, facadeAxis, facadeEdge, definitionForRoom) {
    const datumRooms = rooms.filter(
      (room) =>
        !FloorPlanGeometry.hasClass(
          definitionForRoom(String(room.dataset.id || ""))?.classes,
          "stair-flight",
        ),
    );
    const edgeValues = (datumRooms.length ? datumRooms : rooms).map((room) => {
      const start = facadeAxis === "x" ? room.x0() : room.y0();
      const end = facadeAxis === "x" ? room.x1() : room.y1();
      return facadeEdge === "min" ? start : end;
    });
    return facadeEdge === "min"
      ? Math.min(...edgeValues)
      : Math.max(...edgeValues);
  },

  projectionCoordinates(projectedRooms, stairs, side) {
    return [
      ...projectedRooms.flatMap((room) =>
        side ? [room.y0(), room.y1()] : [room.x0(), room.x1()],
      ),
      ...stairs.flatMap((part) =>
        side ? [part.y, part.y + part.l] : [part.x, part.x + part.w],
      ),
    ];
  },

  roomDepthCoordinate(room, side, facadeEdge) {
    return side
      ? facadeEdge === "min"
        ? room.x0()
        : room.x1()
      : facadeEdge === "min"
        ? room.y0()
        : room.y1();
  },

  roomSpanCoordinates(room, side) {
    return side ? [room.y0(), room.y1()] : [room.x0(), room.x1()];
  },

  roofBaseDepthCoordinate(geometry, side, facadeEdge) {
    return side
      ? facadeEdge === "min"
        ? geometry.baseX0
        : geometry.baseX1
      : facadeEdge === "min"
        ? geometry.baseY0
        : geometry.baseY1;
  },

  roofBaseSpanCoordinates(geometry, side) {
    return side
      ? [geometry.baseY0, geometry.baseY1]
      : [geometry.baseX0, geometry.baseX1];
  },

  terrainProfile({
    side,
    edge,
    start,
    end,
    buildingOffsetX,
    buildingOffsetY,
    facadeMin,
    facadeMax,
    sectionBreaks,
    elevationAt,
  }) {
    const axis = side ? "y" : "x";
    const terrainOffset = side ? buildingOffsetY : buildingOffsetX;
    const fixed = edge + (side ? buildingOffsetX : buildingOffsetY);
    const coordinates = [
      start,
      ...sectionBreaks(axis, fixed)
        .map((value) => value - terrainOffset)
        .filter((value) => value > start && value < end),
      end,
    ];
    const points = coordinates.map((coordinate) => [
      coordinate,
      side ? elevationAt(edge, coordinate) : elevationAt(coordinate, edge),
    ]);
    // Keep the elevation frame fixed even when the terrain extends beyond it.
    const frameCoordinates = [
      facadeMin,
      facadeMax,
      ...coordinates.filter((value) => value > facadeMin && value < facadeMax),
    ];
    const drop = Math.max(
      0,
      ...frameCoordinates.map((coordinate) => {
        const elevation = side
          ? elevationAt(edge, coordinate)
          : elevationAt(coordinate, edge);
        return Number.isFinite(elevation) ? -elevation : 0;
      }),
    );
    return { coordinates, points, drop };
  },

  verticalFrame({
    floorHeight,
    roofTop,
    roofDrop,
    terrainDrop,
    slabs,
    rooms,
    stairs,
    padding,
    dimensionGap,
    scale,
  }) {
    // floorHeight is absolute, so only roof height above it extends the view.
    const roofRise = Math.max(0, roofTop - floorHeight);
    const facadeDrop = Math.max(
      roofDrop,
      terrainDrop,
      0,
      ...slabs.map((slab) => slab.thickness - slab.z),
      ...rooms.map((room) => -room.z0()),
      ...stairs.map((part) => -part.z0),
    );
    return {
      roofRise,
      facadeDrop,
      viewY: -roofRise * scale,
      viewHeight:
        (floorHeight + padding * 2 + roofRise + facadeDrop + dimensionGap) *
        scale,
    };
  },

  orderRoofsByDepth(roofs, geometryForRoof, side, facadeEdge) {
    const depthDirection = facadeEdge === "min" ? 1 : -1;
    return [...roofs].sort((first, second) => {
      const firstGeometry = geometryForRoof(first);
      const secondGeometry = geometryForRoof(second);
      const firstDepth = firstGeometry
        ? side
          ? facadeEdge === "min"
            ? firstGeometry.x0
            : firstGeometry.x1
          : facadeEdge === "min"
            ? firstGeometry.y0
            : firstGeometry.y1
        : 0;
      const secondDepth = secondGeometry
        ? side
          ? facadeEdge === "min"
            ? secondGeometry.x0
            : secondGeometry.x1
          : facadeEdge === "min"
            ? secondGeometry.y0
            : secondGeometry.y1
        : 0;
      return depthDirection * (firstDepth - secondDepth);
    });
  },

  highestVisibleRoofElevation(
    roofs,
    geometryForRoof,
    roofReachesFacade,
    resolveThickness,
  ) {
    return roofs.reduce((highest, roof) => {
      if (!FloorPlanRoofGeometry.isSupported(roof)) return highest;
      const geometry = geometryForRoof(roof);
      if (!roofReachesFacade(geometry)) return highest;
      const peak =
        geometry?.peakZ ?? (geometry?.z0 ?? 0) + (geometry?.rise ?? 0);
      return Math.max(highest, peak + resolveThickness(roof.thickness ?? 0.12));
    }, 0);
  },

  visibleRoofElevationDrop(roofs, side, geometryForRoof, roofReachesFacade) {
    return roofs.reduce((lowest, roof) => {
      if (!FloorPlanRoofGeometry.isSupported(roof)) return lowest;
      const isVisible = roof.orientation === "longitudinal" ? !side : side;
      const geometry = geometryForRoof(roof);
      if (!isVisible || !roofReachesFacade(geometry)) return lowest;
      return Math.max(
        lowest,
        Math.max(geometry.eave0, geometry.eave1) *
          Math.tan((geometry.pitch * Math.PI) / 180),
      );
    }, 0);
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

  isAtOrInFront(candidateDepth, referenceDepth, facadeEdge) {
    return facadeEdge === "min"
      ? candidateDepth <= referenceDepth + 0.01
      : candidateDepth >= referenceDepth - 0.01;
  },

  isStrictlyInFront(candidateDepth, referenceDepth, facadeEdge) {
    return facadeEdge === "min"
      ? candidateDepth < referenceDepth - 0.01
      : candidateDepth > referenceDepth + 0.01;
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

  coveredRoomIds(surfaceRooms, roomFacadeSpan, roomFacadeDepth, facadeEdge) {
    const coveredRoomIds = new Set();
    surfaceRooms.forEach(({ room }) => {
      const roomId = String(room.dataset.id || "");
      const [roomStart, roomEnd] = roomFacadeSpan(room);
      const roomDepth = roomFacadeDepth(room);
      const roomZ0 = room.z0();
      const roomZ1 = room.z1();
      const isCovered = surfaceRooms.some(({ room: other }) => {
        if (other === room) return false;
        const [otherStart, otherEnd] = roomFacadeSpan(other);
        const overlapsHeight =
          Math.min(roomZ1, other.z1()) - Math.max(roomZ0, other.z0()) > 0.001;
        const coversAxis =
          otherStart <= roomStart + 0.01 && otherEnd >= roomEnd - 0.01;
        return (
          overlapsHeight &&
          coversAxis &&
          this.isStrictlyInFront(roomFacadeDepth(other), roomDepth, facadeEdge)
        );
      });
      if (isCovered) coveredRoomIds.add(roomId);
    });
    return coveredRoomIds;
  },

  surfaceRooms(projectedRooms, facadeWall, definitionForRoom, normalizeWalls) {
    return projectedRooms.flatMap((room) => {
      const roomId = String(room.dataset.id || "");
      const definition = definitionForRoom(roomId);
      if (definition?.parts?.length) {
        return room.geometryParts
          .filter((part, partIndex) => {
            const partDefinition = definition.parts[partIndex];
            const walls = normalizeWalls(
              part.sourceWalls ?? partDefinition.walls ?? definition.walls,
            );
            const state = walls[facadeWall];
            return state === "solid" || state === "virtual";
          })
          .map((part) => ({ room, geometry: part, compoundPart: true }));
      }
      const state = room.wallState?.(facadeWall) ?? "solid";
      return state === "solid" || state === "virtual"
        ? [{ room, geometry: room, compoundPart: false }]
        : [];
    });
  },

  roomsWithinFacade(
    rooms,
    {
      side,
      facadeEdge,
      edge,
      depth,
      explicitDepth,
      facadeWall,
      definitionForRoom,
      isBay,
    },
  ) {
    return rooms.filter((room) => {
      const near = side ? room.x0() : room.y0();
      const far = side ? room.x1() : room.y1();
      const withinDepth =
        facadeEdge === "min" ? near <= edge + depth : far >= edge - depth;
      const wallState = room.wallState?.(facadeWall);
      return (
        withinDepth ||
        wallState === "solid" ||
        wallState === "virtual" ||
        (!explicitDepth && isBay(definitionForRoom(room.dataset.id)))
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

  roofReachesFacade(
    geometry,
    { side, facadeEdge, edge, depth, explicitDepth, surfaceRooms, rooms },
  ) {
    if (!geometry) return false;
    const roofNear = side ? geometry.x0 : geometry.y0;
    const roofFar = side ? geometry.x1 : geometry.y1;
    const coversProjectedWall = surfaceRooms.some(
      ({ geometry: roomGeometry, compoundPart }) => {
        const x0 = compoundPart ? roomGeometry.x : roomGeometry.x0();
        const x1 = compoundPart
          ? roomGeometry.x + roomGeometry.w
          : roomGeometry.x1();
        const y0 = compoundPart ? roomGeometry.y : roomGeometry.y0();
        const y1 = compoundPart
          ? roomGeometry.y + roomGeometry.l
          : roomGeometry.y1();
        const coordinate = side
          ? facadeEdge === "min"
            ? x0
            : x1
          : facadeEdge === "min"
            ? y0
            : y1;
        const roofStart = side ? geometry.baseY0 : geometry.baseX0;
        const roofEnd = side ? geometry.baseY1 : geometry.baseX1;
        const start = side ? y0 : x0;
        const end = side ? y1 : x1;
        return (
          coordinate >= roofNear - 0.01 &&
          coordinate <= roofFar + 0.01 &&
          Math.min(end, roofEnd) - Math.max(start, roofStart) > 0.001
        );
      },
    );
    if (
      !this.roofWithinDepth(geometry, {
        side,
        facadeEdge,
        edge,
        depth,
        explicitDepth,
        coversProjectedWall,
      })
    )
      return false;
    return rooms.some((room) => {
      const roomNear = side ? room.x0() : room.y0();
      const roomFar = side ? room.x1() : room.y1();
      return Math.min(roofFar, roomFar) - Math.max(roofNear, roomNear) > 0.001;
    });
  },

  roofIsInFrontAtBase(
    geometry,
    rooms,
    {
      facadeWall,
      facadeEdge,
      roomFacadeSpan,
      roomFacadeDepth,
      roofFacadeSpan,
      roofFacadeDepth,
    },
  ) {
    if (!geometry) return false;
    const [roofStart, roofEnd] = roofFacadeSpan(geometry);
    const roofDepth = roofFacadeDepth(geometry);
    return rooms.some((room) => {
      const wallState = room.wallState?.(facadeWall) ?? "solid";
      if (wallState !== "solid" && wallState !== "virtual") return false;
      const [roomStart, roomEnd] = roomFacadeSpan(room);
      const overlapsAxis =
        Math.min(roofEnd, roomEnd) - Math.max(roofStart, roomStart) > 0.001;
      return (
        overlapsAxis &&
        this.isAtOrInFront(roofDepth, roomFacadeDepth(room), facadeEdge)
      );
    });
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

  projectOpening(opening, { side, walls, independentWalls }) {
    // Side elevations run along Y, while front and rear elevations run along X.
    const envelope = opening.components ? opening.void : opening;
    let start;
    let width;
    if (opening.diagonal) {
      const origin = side ? opening.y : opening.x;
      const span = (side ? opening.uy : opening.ux) * opening.w;
      start = Math.min(origin, origin + span);
      width = Math.abs(span);
      if (width < 1e-8) return null;
    } else {
      start = side ? envelope.y : envelope.x;
      width = Number(envelope.w ?? 0.8);
    }
    const z0 = Number(envelope?.z0 ?? 0);
    const height = Number(envelope?.h ?? envelope?.z1 - z0);
    if (![start, z0, height, width].every(Number.isFinite)) return null;

    const wall = walls?.get(opening.wallId);
    const depth = this.openingDepth(opening, wall, side);
    const clippingWall =
      wall ??
      independentWalls
        ?.get(opening.wallId)
        ?.geometryParts?.find(
          (part) => part.pathSegment === opening.wallSegment,
        );
    const clipPolygons = clippingWall?.solids
      ? FloorPlanWallGeometry.projectWallSolids(clippingWall.solids, side)
      : [
          [
            [start, z0],
            [start + width, z0],
            [start + width, z0 + height],
            [start, z0 + height],
          ],
        ];
    return { start, z0, height, width, depth, clipPolygons };
  },

  projectOpeningComponent(opening, component, side) {
    const coordinate = side ? component.y : component.x;
    if (!opening.diagonal) return { start: coordinate, width: component.w };
    const tangent = side ? opening.uy : opening.ux;
    const end = coordinate + tangent * component.w;
    return {
      start: Math.min(coordinate, end),
      width: Math.abs(end - coordinate),
    };
  },
};

window.FloorPlanFacadeGeometry = FloorPlanFacadeGeometry;
