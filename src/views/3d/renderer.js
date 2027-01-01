/* Experimental architectural facade renderer.
 * It consumes normalized FloorPlan geometry and delegates each architectural
 * element group to a focused renderer in this directory.
 */
const FloorPlanFacades3D = {
  // The historical model's X axis is reflected at the scene boundary.
  // Geometry and Z remain untouched; the mirror is centered on the bounds.
  orientScene(scene, centerX, frame = "legacy") {
    scene.scale.x = frame === "cartesian" ? 1 : -1;
    scene.position.x = frame === "cartesian" ? 0 : centerX * 2;
  },

  nextFloorAbove(plan, floor) {
    const floors = plan.currentConfig?.floors ?? [];
    const candidates = floors.slice(floors.indexOf(floor) + 1);
    return candidates.find(
      (candidate) =>
        Number(candidate.z0) > Number(floor.z0) &&
        FloorPlanMetrics.floorsOverlap(plan, floor.id, candidate.id),
    );
  },

  floorLookup(plan, floors) {
    const byFloor = new Map();
    const byRoom = new Map();
    floors.forEach((floor, index) => {
      const nextFloor = floors
        .slice(index + 1)
        .find(
          (candidate) =>
            Number(candidate.z0) > Number(floor.z0) &&
            FloorPlanMetrics.floorsOverlap(plan, floor.id, candidate.id),
        );
      byFloor.set(floor, {
        index,
        z0: Number(floor.z0 ?? 0),
        nextZ0: Number(nextFloor?.z0),
      });
      (floor?.rooms ?? []).forEach((definition) => {
        if (!byRoom.has(definition)) byRoom.set(definition, floor);
      });
    });
    return { byFloor, byRoom };
  },

  floorView(plan) {
    const floors = plan.currentConfig?.floors;
    if (!floors?.length) return plan;
    if (
      plan.selectedFloorIds &&
      plan.selectedFloorIds.size !== 1 &&
      plan.selectedFloorIds.size < floors.length
    ) {
      const selected = floors.filter((floor) =>
        plan.selectedFloorIds.has(String(floor.id)),
      );
      const views = selected.map((floor) =>
        this.floorView(
          Object.assign(Object.create(plan), {
            selectedFloorIds: null,
            showAllFloors: false,
            currentFloorId: floor.id,
          }),
        ),
      );
      const view = Object.create(plan);
      for (const key of [
        "allRooms",
        "allItems",
        "allOpenings",
        "allWindows",
        "wallRenderParts",
      ])
        view[key] = views.flatMap((entry) => entry[key]);
      view.independentWalls = new Map(
        views.flatMap((entry, index) =>
          [...entry.independentWalls].map(([id, wall]) => [
            `${id}-floor-${index}`,
            wall,
          ]),
        ),
      );
      view.visibleFloorConfigs = selected;
      view.visibleFloorRanges = views.map((entry) => entry.visibleFloorRange);
      return view;
    }
    if (plan.showAllFloors && plan.selectedFloorIds?.size !== 1) return plan;
    // Initial visibility may select a different floor from the active one.
    // Match the floor checkboxes, as the 2D view already does.
    const floorId =
      plan.selectedFloorIds?.size === 1
        ? [...plan.selectedFloorIds][0]
        : plan.currentFloorId;
    const index = Math.max(
      0,
      floors.findIndex((floor) => String(floor.id) === String(floorId)),
    );
    const floor = floors[index];
    const z0 = Number(floor.z0);
    const nextFloor = this.nextFloorAbove(plan, floor);
    const z1 = nextFloor ? Number(nextFloor.z0) : Infinity;
    const inFloor = (entry) =>
      entry.floorId === floor.id ||
      (Number(entry.z0) <= z1 && Number(entry.z1) > z0);
    const clipWall = (wall) => {
      if (wall.scopeFloorId && wall.scopeFloorId !== floor.id) return [];
      if (
        wall.sourceRoomIds?.some(
          (id) =>
            plan.roomFloorConfigs?.has(id) ||
            plan.allRooms?.some((room) => room.id === id),
        ) &&
        !FloorPlanMetrics.wallOverlapsFloor(plan, wall, floor.id)
      )
        return [];
      const ownerFloors = (wall.sourceRoomIds ?? [])
        .map(
          (id) =>
            plan.roomFloorConfigs?.get(id)?.id ??
            plan.allRooms?.find((room) => room.id === id)?.floorId,
        )
        .filter(Boolean);
      if (ownerFloors.length && !ownerFloors.includes(floor.id)) {
        if (
          ownerFloors.some(
            (id) => !FloorPlanMetrics.floorsOverlap(plan, id, floor.id),
          )
        )
          return [];
      }
      if (
        !ownerFloors.length &&
        !FloorPlanMetrics.wallOverlapsFloor(plan, wall, floor.id)
      )
        return [];
      const reachesTerrain =
        wall.base === "terrain" &&
        (index === 0 ||
          wall.scopeFloorId === floor.id ||
          (!wall.scopeFloorId && Number(wall.z1) > z0));
      const bottom = reachesTerrain
        ? Number(wall.z0)
        : Math.max(Number(wall.z0), z0);
      const top = Math.min(Number(wall.z1), z1);
      if (top - bottom <= 1e-9) return [];
      return [
        {
          ...wall,
          z0: bottom,
          z1: top,
          h: top - bottom,
          from: [wall.from[0], wall.from[1], bottom],
          to: [wall.to[0], wall.to[1], bottom],
          ...(wall.pos
            ? {
                pos: [wall.pos[0], wall.pos[1], bottom],
                size: [wall.size[0], wall.size[1], top - bottom],
              }
            : {}),
        },
      ];
    };
    const view = Object.create(plan);
    view.allRooms = (plan.allRooms ?? []).filter(inFloor);
    view.allItems = (plan.allItems ?? []).filter(inFloor);
    view.allOpenings = (plan.allOpenings ?? []).filter(inFloor);
    view.allWindows = (plan.allWindows ?? []).filter(inFloor);
    view.wallRenderParts = (plan.wallRenderParts ?? []).flatMap(clipWall);
    view.independentWalls = new Map(
      [...(plan.independentWalls ?? [])].flatMap(([id, wall]) => {
        if (wall.scopeFloorId && wall.scopeFloorId !== floor.id) return [];
        const reachesTerrain =
          wall.base === "terrain" &&
          (index === 0 ||
            wall.scopeFloorId === floor.id ||
            (!wall.scopeFloorId && Number(wall.topZ) > z0));
        const bottom = reachesTerrain ? wall.z0 : Math.max(wall.z0, z0);
        const top = Math.min(wall.topZ, z1);
        return top - bottom > 1e-9
          ? [[id, { ...wall, z0: bottom, topZ: top }]]
          : [];
      }),
    );
    view.visibleFloor = floor;
    view.visibleFloorRange = [z0, z1];
    return view;
  },

  visibilityView(source) {
    const plan = Object.create(this.floorView(source));
    const stairIds = new Set((source.allStairs ?? []).map((entry) => entry.id));
    const hiddenRoom = (id) => source.hiddenRoomIds?.has(id);
    const stairWall = (wall) =>
      wall.sourceRoomIds?.length &&
      wall.sourceRoomIds.every((id) => stairIds.has(id));
    plan.wallRenderParts = [
      ...(plan.wallRenderParts ?? []).filter(
        (wall) => !stairWall(wall) &&
          !(wall.sourceRoomIds?.length && wall.sourceRoomIds.every(hiddenRoom)),
      ),
      ...(source.wallRenderParts ?? []).filter(
        (wall) =>
          stairWall(wall) &&
          wall.sourceRoomIds.some((id) => !source.hiddenStairs?.has(id)),
      ),
    ];
    plan.allRooms = (plan.allRooms ?? []).filter((room) => !hiddenRoom(room.id));
    plan.allItems = (plan.allItems ?? []).filter(
      (item) => !hiddenRoom(item.sourceRoomId),
    );
    plan.allOpenings = (plan.allOpenings ?? []).filter(
      (opening) => !hiddenRoom(opening.roomId ?? opening.sourceRoomId),
    );
    plan.allWindows = (plan.allWindows ?? []).filter(
      (opening) => !hiddenRoom(opening.roomId ?? opening.sourceRoomId),
    );
    return plan;
  },

  roomBounds(plan, floors, isStairFlight, floorLookup) {
    return (plan.allRooms || [])
      .filter((entry) => !isStairFlight(plan.roomDefinitions?.get(entry.id)))
      .map((entry) => {
        const reference = plan.getRoomGeometry(entry.id);
        if (!reference) return null;
        const definition = plan.roomDefinitions?.get(entry.id);
        const floor = floorLookup.byRoom.get(definition) || floors[0] || {};
        const floorZ0 = Number(floor.z0 ?? 0);
        const nextZ0 =
          floorLookup.byFloor.get(floor)?.nextZ0 ??
          Number(this.nextFloorAbove(plan, floor)?.z0);
        const wallMaxHeight = Number(floor.h ?? 0);
        const defaultHeight = Number.isFinite(nextZ0)
          ? Math.min(Math.max(0, nextZ0 - floorZ0), wallMaxHeight)
          : wallMaxHeight;
        const nominal = reference.nominalGeometry;
        const x0 = nominal.x,
          x1 = nominal.x + nominal.w;
        const y0 = nominal.y,
          y1 = nominal.y + nominal.l;
        const z0 = definition?.parts?.length ? nominal.z0 : floorZ0;
        const z1 = definition?.parts?.length ? nominal.z1 : z0;
        const facadeZ1 = z1 > z0 ? z1 : z0 + defaultHeight;
        return {
          ...reference,
          dataset: { id: entry.id, label: entry.label || entry.id },
          x0: () => x0,
          x1: () => x1,
          y0: () => y0,
          y1: () => y1,
          z0: () => z0,
          z1: () => facadeZ1,
        };
      })
      .filter(Boolean);
  },

  stairParts(plan, floors, isStairFlight, floorLookup) {
    const flights = [];
    const landings = [];
    const isLanding = (part) =>
      FloorPlanGeometry.hasClass(part.classes, "stair-landing");
    floors
      .filter((floor) =>
        plan.visibleFloorConfigs
          ? plan.visibleFloorConfigs.includes(floor)
          : !plan.visibleFloor || floor === plan.visibleFloor,
      )
      .forEach((floor) => {
        (floor?.rooms ?? []).forEach((definition) => {
          const parts = plan.getRoomGeometry(definition.id).normalizedParts;
          const relevant = parts.filter(
            (part) => isStairFlight(part) || isLanding(part),
          );
          const range = FloorPlanGeometry.stairGradientRange(
            floorLookup.byFloor.get(floor)?.z0 ?? Number(floor.z0 ?? 0),
            relevant,
          );
          flights.push(
            ...relevant
              .filter(isStairFlight)
              .map((part) => ({ ...part, stairGradient: range })),
          );
          landings.push(
            ...relevant
              .filter(isLanding)
              .map((part) => ({ ...part, stairGradient: range })),
          );
        });
      });
    for (const entry of plan.visibleStairs?.() ?? plan.allStairs ?? []) {
      if (
        plan.hiddenStairs?.has(entry.id) ||
        plan.invalidRoomIds?.has(entry.id)
      )
        continue;
      const parts = plan.getRoomGeometry(entry.id).normalizedParts;
      const range = FloorPlanGeometry.stairGradientRange(
        floorLookup.byFloor.get(entry.floor)?.z0 ??
          Number(entry.floor?.z0 ?? 0),
        parts,
      );
      const projected = parts.map((part) => ({
        ...part,
        stairGradient: range,
        projectedStair: true,
      }));
      flights.push(...projected.filter(isStairFlight));
      landings.push(...projected.filter(isLanding));
    }
    if (plan.visibleFloorRange || plan.visibleFloorRanges) {
      const ranges = plan.visibleFloorRanges ?? [plan.visibleFloorRange];
      for (const parts of [flights, landings]) {
        for (let index = parts.length - 1; index >= 0; index -= 1) {
          const part = parts[index];
          if (
            !part.projectedStair &&
            !ranges.some(([bottom, top]) => part.z0 < top && part.z1 >= bottom)
          )
            parts.splice(index, 1);
        }
      }
    }
    return { flights, landings };
  },

  clear(container) {
    if (!container) return;
    container._disposeFacadeScene?.();
    container._disposeFacadeScene = null;
    container._threeRenderer = null;
    container._updateFacadeCamera = null;
    container._updateFacadeSun = null;
    container._updateFacadeObjects = null;
    container._captureFacadeImage = null;
    container.replaceChildren();
  },

  render(source, { direction = "front" } = {}) {
    const container = source.facade3dLayer;
    if (!container) return;
    this.clear(container);
    const plan = this.visibilityView(source);

    if (!window.THREE) {
      container.textContent =
        "A vista 3D alternativa não está disponível neste momento.";
      if (!container.dataset.threeWaiting) {
        container.dataset.threeWaiting = "true";
        window.addEventListener("three-ready", () => source.activateFacade3D(), {
          once: true,
        });
      }
      return;
    }
    delete container.dataset.threeWaiting;

    const THREE = window.THREE;
    const style = FloorPlanViewStyle.read(plan);
    const colorTools = FloorPlan3DElements.createColorTools(plan, style);
    const finite = (...values) => values.every(Number.isFinite);
    const invalidGeometry = (kind, id, error) => {
      const detail = error ? `: ${error.message || String(error)}` : ".";
      return {
        category: "presentation",
        id,
        message: `Fachada 3D: geometria ignorada em ${kind}${detail}`,
        source: "facade-3d",
      };
    };
    const reportInvalid = (kind, id, error) =>
      source.errors.push(invalidGeometry(kind, id, error));
    const width = Math.max(container.clientWidth || 900, 480);
    const height = 840;
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig];
    const floorLookup = this.floorLookup(plan, floors);
    const terrainProfile = plan.terrainReference;
    const buildingOffsetX = style.number("--building-offset-x");
    const buildingOffsetY = style.number("--building-offset-y");
    const hasTerrainProfile =
      terrainProfile &&
      FloorPlanTerrainGeometry.elevationAt(
        terrainProfile,
        buildingOffsetX,
        buildingOffsetY,
      ) !== null;
    const isStairFlight = (definition) =>
      FloorPlanGeometry.hasClass(definition?.classes, "stair-flight");
    const rooms = this.roomBounds(plan, floors, isStairFlight, floorLookup);
    const { flights: stairFlights, landings: stairLandings } = this.stairParts(
      plan,
      floors,
      isStairFlight,
      floorLookup,
    );

    const boundsSources = [
      ...rooms,
      ...[...stairFlights, ...stairLandings].map((part) => ({
        x0: () => part.x,
        x1: () => part.x + part.w,
        y0: () => part.y,
        y1: () => part.y + part.l,
        z0: () => part.z0,
        z1: () => part.z1,
      })),
    ];
    for (const path of plan.allPaths ?? []) {
      if (!FloorPlanVisibilityControls.pathVisible(plan, path)) continue;
      const zs = path.points.map(([x, y, z]) =>
        path.followsTerrain
          ? (FloorPlanTerrainGeometry.elevationAt(
              terrainProfile,
              x + buildingOffsetX,
              y + buildingOffsetY,
            ) ?? 0)
          : z,
      );
      boundsSources.push({
        x0: () => Math.min(...path.points.map((p) => p[0])),
        x1: () => Math.max(...path.points.map((p) => p[0])),
        y0: () => Math.min(...path.points.map((p) => p[1])),
        y1: () => Math.max(...path.points.map((p) => p[1])),
        z0: () => Math.min(...zs) - path.thickness,
        z1: () => Math.max(...zs) + path.height,
      });
    }
    if (!boundsSources.length && plan.showRoofs) {
      for (const { polygons } of FloorPlanRoofGeometry.intersectingSurfaces(
        plan,
      )) {
        const points = polygons.flat();
        if (!points.length) continue;
        boundsSources.push({
          x0: () => Math.min(...points.map((point) => point[0])),
          x1: () => Math.max(...points.map((point) => point[0])),
          y0: () => Math.min(...points.map((point) => point[1])),
          y1: () => Math.max(...points.map((point) => point[1])),
          z0: () => Math.min(...points.map((point) => point[2])),
          z1: () => Math.max(...points.map((point) => point[2])),
        });
      }
    }
    if (!boundsSources.length) {
      container.textContent = "Nenhum elemento disponível para este piso.";
      return;
    }

    const roomBounds = boundsSources.reduce(
      (bounds, room) => ({
        x0: Math.min(bounds.x0, room.x0()),
        x1: Math.max(bounds.x1, room.x1()),
        y0: Math.min(bounds.y0, room.y0()),
        y1: Math.max(bounds.y1, room.y1()),
        z0: Math.min(bounds.z0, room.z0()),
        z1: Math.max(bounds.z1, room.z1()),
      }),
      {
        x0: Infinity,
        x1: -Infinity,
        y0: Infinity,
        y1: -Infinity,
        z0: Infinity,
        z1: -Infinity,
      },
    );
    const drawingBounds = { ...roomBounds };
    (plan.independentWalls || new Map()).forEach((wall) => {
      drawingBounds.x0 = Math.min(drawingBounds.x0, wall.x0());
      drawingBounds.x1 = Math.max(drawingBounds.x1, wall.x1());
      let baseZ = wall.z0;
      if (wall.base === "terrain" && hasTerrainProfile) {
        const surface = FloorPlanTerrainGeometry.surface(
          terrainProfile,
          { x0: wall.x0(), x1: wall.x1(), y0: wall.y0(), y1: wall.y1() },
          { x: buildingOffsetX, y: buildingOffsetY },
        );
        baseZ = Math.max(
          baseZ,
          Math.min(...surface.vertices.filter((_, index) => index % 3 === 2)),
        );
      }
      drawingBounds.z0 = Math.min(drawingBounds.z0, baseZ);
      drawingBounds.z1 = Math.max(drawingBounds.z1, wall.topZ);
      drawingBounds.y0 = Math.min(drawingBounds.y0, wall.y0());
      drawingBounds.y1 = Math.max(drawingBounds.y1, wall.y1());
    });
    [...stairFlights, ...stairLandings].forEach((stair) => {
      drawingBounds.x0 = Math.min(drawingBounds.x0, Number(stair.x));
      drawingBounds.x1 = Math.max(
        drawingBounds.x1,
        Number(stair.x) + Number(stair.w),
      );
      drawingBounds.z0 = Math.min(drawingBounds.z0, Number(stair.z0));
      drawingBounds.z1 = Math.max(drawingBounds.z1, Number(stair.z1));
      drawingBounds.y0 = Math.min(drawingBounds.y0, Number(stair.y));
      drawingBounds.y1 = Math.max(
        drawingBounds.y1,
        Number(stair.y) + Number(stair.l),
      );
    });
    (plan.showRoofs ? plan.allRoofs || [] : []).forEach((roof) => {
      if (roof.type === "shed") {
        try {
          const geometry = FloorPlanRoofs.shedGeometry(plan, roof);
          drawingBounds.x0 = Math.min(drawingBounds.x0, geometry.x0);
          drawingBounds.x1 = Math.max(drawingBounds.x1, geometry.x1);
          drawingBounds.y0 = Math.min(drawingBounds.y0, geometry.y0);
          drawingBounds.y1 = Math.max(drawingBounds.y1, geometry.y1);
          drawingBounds.z0 = Math.min(drawingBounds.z0, geometry.minZ);
          drawingBounds.z1 = Math.max(drawingBounds.z1, geometry.peakZ);
        } catch {
          /* A validação do telhado apresenta o erro. */
        }
        return;
      }
      if (roof.type !== "gable") return;
      try {
        const { x0, x1, y0, y1, z0, rise, pitchTangent, minZ, peakZ } =
          FloorPlanRoofGeometry.gableGeometry(plan, roof);
        if (finite(x0, x1, y0, y1, z0, rise, pitchTangent)) {
          drawingBounds.x0 = Math.min(drawingBounds.x0, x0);
          drawingBounds.x1 = Math.max(drawingBounds.x1, x1);
          drawingBounds.y0 = Math.min(drawingBounds.y0, y0);
          drawingBounds.y1 = Math.max(drawingBounds.y1, y1);
          drawingBounds.z0 = Math.min(drawingBounds.z0, minZ);
          drawingBounds.z1 = Math.max(drawingBounds.z1, peakZ);
        }
      } catch {
        // Invalid roof geometry is reported by the regular roof validator.
      }
    });

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#faf9f4");
    const aspect = width / height;
    const halfX = (drawingBounds.x1 - drawingBounds.x0) / 2;
    const halfY = (drawingBounds.y1 - drawingBounds.y0) / 2;
    const halfZ = (drawingBounds.z1 - drawingBounds.z0) / 2;
    const centerX = (drawingBounds.x0 + drawingBounds.x1) / 2;
    const centerY = (drawingBounds.y0 + drawingBounds.y1) / 2;
    const centerZ = (drawingBounds.z0 + drawingBounds.z1) / 2;
    this.orientScene(scene, centerX, plan.model?.coordinateFrame);
    const camera = new THREE.OrthographicCamera(
      -1,
      1,
      1 / aspect,
      -1 / aspect,
      0.1,
      Math.max(200, Math.hypot(halfX, halfY, halfZ) * 8),
    );
    const cameraState = plan.facade3dCamera ?? {
      azimuthStep: 0,
      elevation: 30,
      zoom: 1,
    };
    const orbitRadius = Math.max(12, Math.hypot(halfX, halfY, halfZ) * 3);
    const positionCamera = () => {
      const azimuth = (cameraState.azimuthStep * Math.PI) / 12;
      const elevationDegrees = cameraState.elevation;
      const elevation = elevationDegrees * (Math.PI / 180);
      const sinAzimuth = Math.sin(azimuth);
      const cosAzimuth = Math.cos(azimuth);
      const sinElevation = Math.sin(elevation);
      const cosElevation = Math.cos(elevation);
      if (elevationDegrees === 90) {
        camera.up.set(-sinAzimuth, cosAzimuth, 0);
      } else {
        camera.up.set(0, 0, 1);
      }
      const horizontalRadius = orbitRadius * cosElevation;
      camera.position.set(
        centerX + horizontalRadius * sinAzimuth,
        centerY - horizontalRadius * cosAzimuth,
        centerZ + orbitRadius * sinElevation,
      );
      camera.zoom = cameraState.zoom;
      camera.lookAt(centerX, centerY, centerZ);
      const rightX = cosAzimuth;
      const rightY = sinAzimuth;
      const upX = -sinAzimuth * sinElevation;
      const upY = cosAzimuth * sinElevation;
      const projectedHalfWidth =
        Math.abs(rightX) * halfX + Math.abs(rightY) * halfY;
      const projectedHalfHeight =
        Math.abs(upX) * halfX +
        Math.abs(upY) * halfY +
        Math.abs(cosElevation) * halfZ;
      const viewHeight = Math.max(
        projectedHalfHeight * 2.2,
        (projectedHalfWidth * 2.2) / aspect,
        0.1,
      );
      const viewWidth = viewHeight * aspect;
      camera.left = -viewWidth / 2;
      camera.right = viewWidth / 2;
      camera.top = viewHeight / 2;
      camera.bottom = -viewHeight / 2;
      camera.updateProjectionMatrix();
    };
    positionCamera();

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    container._threeRenderer = renderer;
    let solarAnimationFrame = null;
    const cancelSolarAnimation = () => {
      if (solarAnimationFrame === null) return;
      window.cancelAnimationFrame?.(solarAnimationFrame);
      solarAnimationFrame = null;
    };
    container._disposeFacadeScene = () => {
      cancelSolarAnimation();
      const resources = new Set();
      scene.traverse(({ geometry, material, shadow }) => {
        if (geometry) resources.add(geometry);
        for (const entry of Array.isArray(material) ? material : [material]) {
          if (entry) resources.add(entry);
        }
        if (shadow) resources.add(shadow);
      });
      resources.forEach((resource) => resource.dispose());
      renderer.dispose();
    };
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.domElement.className = "facade-3d-canvas";
    renderer.domElement.setAttribute(
      "aria-label",
      "Modelo arquitetônico 3D; use as setas e os controles de zoom",
    );
    renderer.domElement.tabIndex = 0;
    container.append(renderer.domElement);

    const wallMaterial = colorTools.createMaterial(
      THREE.MeshLambertMaterial,
      style.value("--theme-wall-fill", "#e8dfd1"),
      { side: THREE.DoubleSide },
      { themed: false },
    );
    const wallLineMaterial = colorTools.createMaterial(
      THREE.LineBasicMaterial,
      style.value("--theme-wall", "#30302d"),
      {},
      { themed: false },
    );
    const roofMaterial = colorTools.createMaterial(
      THREE.MeshLambertMaterial,
      style.value("--theme-roof-surface", "#b45c3d"),
      { transparent: true, opacity: 0.55, side: THREE.DoubleSide },
      { themed: false },
    );
    const roofEdgeMaterial = colorTools.createMaterial(
      THREE.MeshLambertMaterial,
      "casca-de-pinus",
      { side: THREE.DoubleSide },
    );
    const roofLineMaterial = colorTools.createMaterial(
      THREE.LineBasicMaterial,
      style.value("--theme-roof-line", "#8c432d"),
      {},
      { themed: false },
    );
    const windowMaterial = colorTools.createMaterial(
      THREE.MeshLambertMaterial,
      style.value("--theme-window", "#b9d5e5"),
      {
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        side: THREE.DoubleSide,
      },
      { themed: false },
    );
    const doorMaterial = colorTools.createMaterial(
      THREE.MeshLambertMaterial,
      style.value("--theme-opening", "#d6b58d"),
      { side: THREE.DoubleSide },
      { themed: false },
    );
    const terrainMaterial = colorTools.createMaterial(
      THREE.MeshLambertMaterial,
      "#9dbb8b",
      { side: THREE.DoubleSide },
      { themed: false },
    );
    const solarPosition = () =>
      FloorPlan3DSun.position(
        {
          ...plan.currentConfig,
          solar: {
            ...plan.currentConfig.solar,
            season: plan.solarSeason ?? plan.currentConfig.solar?.season,
            time: plan.solarTime ?? plan.currentConfig.solar?.time,
          },
        },
        plan.terrainReference,
      );
    const initialSolarPosition = solarPosition();
    const updateSun = FloorPlan3DSun.addToScene({
      THREE,
      scene,
      position: initialSolarPosition,
      enabled: plan.sunlightEnabled !== false,
      bounds: {
        x0: roomBounds.x0,
        x1: roomBounds.x1,
        y0: Math.min(...boundsSources.map((room) => room.y0())),
        y1: Math.max(...boundsSources.map((room) => room.y1())),
        z0: drawingBounds.z0,
        z1: drawingBounds.z1,
      },
    });
    let displayedSolar = initialSolarPosition;
    let solarAnimationEnabled = plan.sunlightEnabled !== false;
    const reducedSolarMotion =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    const outdoorIds = new Set(
      [...(plan.roomDefinitions?.entries() ?? [])]
        .filter(([, room]) => room.type === "outdoor")
        .map(([id]) => String(id)),
    );
    const renderedOpenings = FloorPlanOpenings.rendered(plan);
    const externalOpenings = renderedOpenings.filter((opening) => {
      const target = String(opening.to || "exterior").split(".")[0];
      return target === "exterior" || outdoorIds.has(target);
    });
    const openingsByWall = new Map();
    renderedOpenings.forEach((opening) => {
      if (!opening.wallId) return;
      const features = openingsByWall.get(opening.wallId) || [];
      features.push(opening);
      openingsByWall.set(opening.wallId, features);
    });

    const context = {
      plan,
      direction,
      THREE,
      colorTools,
      scene,
      rooms: boundsSources,
      stairFlights,
      stairLandings,
      terrainProfile: hasTerrainProfile ? terrainProfile : null,
      buildingOffsetX,
      buildingOffsetY,
      externalOpenings,
      openingsByWall,
      wallMaterial,
      wallLineMaterial,
      roofMaterial,
      roofEdgeMaterial,
      roofLineMaterial,
      windowMaterial,
      doorMaterial,
      terrainMaterial,
      finite,
      reportInvalid,
    };
    const hasPaths = plan.allPaths?.some((path) =>
      FloorPlanVisibilityControls.pathVisible(plan, path),
    );
    const showTerrain =
      plan.showTerrain ?? plan.selectedFloorIds?.size !== 0;
    if (showTerrain || hasPaths) {
      const surface = FloorPlan3DSite.render(context, showTerrain);
      if (hasPaths) FloorPlanPathView.render3D(plan, context, surface);
    }
    FloorPlanSlabs.render(context);
    FloorPlan3DWalls.render(context);
    FloorPlan3DElements.render(context);
    const itemDiagnostics = [];
    FloorPlan3DElements.renderItems({
      ...context,
      reportInvalid: (kind, id, item) => {
        itemDiagnostics.push({
          floorId: item.floorId,
          error: invalidGeometry(kind, id),
        });
      },
    });
    if (plan.showRoofs) FloorPlan3DRoofs.render(context);

    const visibilityObjects = scene.children.filter(
      ({ userData }) =>
        userData.slabKey !== undefined || userData.itemFloorId !== undefined,
    );
    let visibleItemErrors = [];
    const applyObjectVisibility = () => {
      for (const object of visibilityObjects) {
        const { slabKey, itemFloorId, itemVisibilityId } = object.userData;
        object.visible =
          slabKey !== undefined
            ? !source.hiddenSlabs?.has(slabKey)
            : FloorPlanVisibilityState.itemVisible(
                source,
                itemVisibilityId,
                itemFloorId,
              );
      }
      const errors = itemDiagnostics
        .filter(({ floorId }) =>
          FloorPlanVisibilityControls.itemFloorVisible(source, floorId),
        )
        .map(({ error }) => error);
      const changed =
        errors.length !== visibleItemErrors.length ||
        errors.some((error, index) => error !== visibleItemErrors[index]);
      if (changed) {
        source.errors = source.errors.filter(
          (error) => !visibleItemErrors.includes(error),
        );
        source.errors.push(...errors);
        visibleItemErrors = errors;
      }
      return changed;
    };
    applyObjectVisibility();

    const updateCamera = () => {
      positionCamera();
      renderer.render(scene, camera);
      plan.facade3dCameraControls
        ?.querySelectorAll("button[data-camera-action]")
        .forEach((button) => {
          button.disabled =
            (button.dataset.cameraAction === "elevation-up" &&
              cameraState.elevation === 90) ||
            (button.dataset.cameraAction === "elevation-down" &&
              cameraState.elevation === 0) ||
            (button.dataset.cameraAction === "zoom-in" &&
              cameraState.zoom >= 2.5) ||
            (button.dataset.cameraAction === "zoom-out" &&
              cameraState.zoom <= 0.65);
        });
    };
    container._updateFacadeCamera = updateCamera;
    container._updateFacadeSun = () => {
      const target = solarPosition();
      const enabled = source.sunlightEnabled !== false;
      const previous = displayedSolar;
      const changed =
        previous &&
        target &&
        (Math.abs(previous.elevation - target.elevation) > 1e-4 ||
          previous.direction.some(
            (value, index) =>
              Math.abs(value - target.direction[index]) > 1e-4,
          ));
      cancelSolarAnimation();
      const shouldAnimate =
        enabled &&
        solarAnimationEnabled &&
        changed &&
        !reducedSolarMotion &&
        typeof window.requestAnimationFrame === "function";
      solarAnimationEnabled = enabled;
      const renderSun = (position) => {
        displayedSolar = position;
        updateSun(position, enabled);
        renderer.render(scene, camera);
      };
      if (!shouldAnimate) {
        renderSun(target);
        return;
      }
      let startedAt = null;
      const step = (now) => {
        startedAt ??= now;
        const amount = Math.min(1, (now - startedAt) / 450);
        const eased = amount * amount * (3 - 2 * amount);
        renderSun(
          amount >= 1
            ? target
            : FloorPlan3DSun.interpolatePosition(previous, target, eased),
        );
        solarAnimationFrame =
          amount < 1 ? window.requestAnimationFrame(step) : null;
      };
      solarAnimationFrame = window.requestAnimationFrame(step);
    };
    container._updateFacadeObjects = () => {
      const diagnosticsChanged = applyObjectVisibility();
      if (source.facade3dSection?.open) renderer.render(scene, camera);
      return diagnosticsChanged;
    };
    container._captureFacadeImage = () => {
      updateCamera();
      return renderer.domElement.toDataURL("image/png");
    };
    renderer.domElement.addEventListener("keydown", (event) => {
      const keyboardActions = {
        ArrowLeft: "azimuth-left",
        ArrowRight: "azimuth-right",
        ArrowUp: "elevation-up",
        ArrowDown: "elevation-down",
        "+": "zoom-in",
        "=": "zoom-in",
        "-": "zoom-out",
        _: "zoom-out",
      };
      const action = keyboardActions[event.key];
      if (!action) return;
      event.preventDefault();
      plan.adjustFacade3DCamera(action);
    });
    updateCamera();
  },
};

window.FloorPlanFacades3D = FloorPlanFacades3D;
