// biome-ignore lint/correctness/noUnusedVariables: consumed by the later classic 3D renderer script
const FloorPlan3DWalls = {
  render(context) {
    const { plan, openingsByWall } = context;
    const renderedOpenings = FloorPlanOpenings.rendered(plan);
    (plan.wallRenderParts || []).forEach((wall) => {
      try {
        const sourceWallId = wall.sourceWallId || wall.id;
        const wallOpenings = openingsByWall.get(sourceWallId) || [];
        const ownedOpenings =
          wall.pathSegment === undefined
            ? wallOpenings
            : wallOpenings.filter(
                (opening) => opening.wallSegment === wall.pathSegment,
              );
        const openings = [
          ...ownedOpenings,
          ...FloorPlanWallGeometry.coincidentOpeningCuts(
            wall,
            renderedOpenings,
          ),
        ].filter((opening) => {
          const part = opening.void || opening;
          const z0 = Number(part.z0);
          const z1 = z0 + Number(part.h);
          // Floor views clip shared walls vertically. Their openings may still
          // be present in the model, though, and must not be applied outside
          // the clipped wall segment.
          return (
            Number.isFinite(z0) &&
            Number.isFinite(z1) &&
            z1 > wall.z0 + 1e-9 &&
            z0 < wall.z1 - 1e-9
          );
        });
        const material = wall.color
          ? new context.THREE.MeshLambertMaterial({
              color: plan.themeFillColor(wall.color),
              side: context.THREE.DoubleSide,
            })
          : context.wallMaterial;
        this.renderRoomWall({
          ...context,
          wall,
          openings,
          material,
        });
      } catch (error) {
        context.reportInvalid("parede", wall.id, error);
      }
    });
  },

  renderDoorHandles({ THREE, scene, opening, wall, alongX }) {
    const handle = FloorPlanOpenings.doorHandle(opening);
    const material = new THREE.MeshLambertMaterial({ color: "#655d54" });
    const add = (along, across, elevation, length, depth, height) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(
          alongX ? length : depth,
          alongX ? depth : length,
          height,
        ),
        material,
      );
      mesh.position.set(
        alongX ? along : wall.from[0] + across,
        alongX ? wall.from[1] + across : along,
        elevation,
      );
      mesh.userData.domainId = opening.id;
      mesh.userData.doorHandle = true;
      mesh.castShadow = true;
      scene.add(mesh);
    };
    for (const face of [-1, 1]) {
      // A short spindle lifts the lever clear of the 4 cm door sash.
      add(handle.start, face * 0.035, handle.z, 0.025, 0.03, 0.025);
      add(
        (handle.start + handle.end) / 2,
        face * 0.055,
        handle.z,
        Math.abs(handle.end - handle.start),
        0.018,
        0.018,
      );
    }
  },

  renderWindowGrid({ THREE, scene, opening, part, wall, alongX }) {
    const {
      glazing: { columns, rows },
      framing,
    } = FloorPlanOpeningDefinitions.windowAppearance(opening);
    if (columns === 1 && rows === 1) return;
    const material = new THREE.MeshLambertMaterial({ color: framing.color });
    const thickness = Math.min(
      framing.mullion,
      part.w / columns / 5,
      part.h / rows / 5,
    );
    const frameWidth = Math.min(framing.frame, part.w / 5, part.h / 5);
    const bars = [
      [0, part.h / 2, frameWidth, part.h],
      [part.w, part.h / 2, frameWidth, part.h],
      [part.w / 2, 0, part.w, frameWidth],
      [part.w / 2, part.h, part.w, frameWidth],
    ];
    const add = (offset, elevation, width, height) => {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(
          alongX ? width : 0.06,
          alongX ? 0.06 : width,
          height,
        ),
        material,
      );
      bar.position.set(
        alongX ? part.x + offset : wall.from[0],
        alongX ? wall.from[1] : part.y + offset,
        part.z0 + elevation,
      );
      bar.userData.domainId = opening.id;
      bar.userData.windowGrid = true;
      bar.castShadow = true;
      scene.add(bar);
    };
    bars.forEach(([offset, elevation, width, height]) => {
      add(offset, elevation, width, height);
    });
    for (let column = 1; column < columns; column += 1) {
      add((part.w * column) / columns, part.h / 2, thickness, part.h);
    }
    for (let row = 1; row < rows; row += 1) {
      add(part.w / 2, (part.h * row) / rows, part.w, thickness);
    }
  },

  renderRoomWall({
    plan,
    THREE,
    scene,
    wall,
    openings,
    material,
    wallLineMaterial,
    terrainProfile,
    buildingOffsetX,
    buildingOffsetY,
    windowMaterial,
    doorMaterial,
    finite,
    reportInvalid,
  }) {
    const diagonal = wall.axis === "path";
    const angle = diagonal
      ? Math.atan2(wall.to[1] - wall.from[1], wall.to[0] - wall.from[0])
      : 0;
    const [x0, y0, z0] = diagonal
      ? [0, -wall.thickness / 2, wall.z0]
      : wall.pos;
    const [width, depth, height] = diagonal
      ? [
          Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]),
          wall.thickness,
          wall.h,
        ]
      : wall.size;
    const alongX = diagonal || wall.axis === "x";
    const length = alongX ? width : depth;
    if (
      !finite(x0, y0, z0, width, depth, height, length) ||
      length <= 0 ||
      height <= 0
    ) {
      reportInvalid("parede", wall.id);
      return;
    }

    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(length, 0);
    shape.lineTo(length, height);
    shape.lineTo(0, height);
    shape.closePath();
    openings.forEach((opening) => {
      const part = opening.void || opening;
      const holeStart = alongX ? part.x : part.y;
      const wallStart = alongX ? wall.from[0] : wall.from[1];
      const rawHoleX = diagonal ? opening.position : holeStart - wallStart;
      const rawHoleZ = part.z0 - z0;
      const rawHoleWidth = part.w;
      const rawHoleHeight = part.h;
      if (
        !finite(rawHoleX, rawHoleZ, rawHoleWidth, rawHoleHeight) ||
        rawHoleWidth <= 0 ||
        rawHoleHeight <= 0
      ) {
        reportInvalid("recorte de parede", opening.id);
        return;
      }
      const holeX = Math.max(0, rawHoleX);
      const holeZ = Math.max(0, rawHoleZ);
      const holeEndX = Math.min(length, rawHoleX + rawHoleWidth);
      const holeEndZ = Math.min(height, rawHoleZ + rawHoleHeight);
      if (holeEndX <= holeX || holeEndZ <= holeZ) return;
      const hole = new THREE.Path();
      hole.moveTo(holeX, holeZ);
      hole.lineTo(holeEndX, holeZ);
      hole.lineTo(holeEndX, holeEndZ);
      hole.lineTo(holeX, holeEndZ);
      hole.closePath();
      shape.holes.push(hole);
    });

    // Divide around opening edges before clipping; every piece remains a closed
    // convex solid, including openings that reach the sloping roof.
    const holes = shape.holes
      .map((hole) => hole.getPoints())
      .map((points) => ({
        x0: Math.min(...points.map((point) => point.x)),
        x1: Math.max(...points.map((point) => point.x)),
        z0: Math.min(...points.map((point) => point.y)),
        z1: Math.max(...points.map((point) => point.y)),
      }));
    const cuts = [
      ...new Set([0, length, ...holes.flatMap((hole) => [hole.x0, hole.x1])]),
    ].sort((a, b) => a - b);
    const solidHeight = Math.max(
      height,
      ...(wall.solids ?? []).flat(2).map((point) => point[2] - z0),
    );
    const vertices = [];
    const wallSolids = [];
    const slabVertices = new Map();
    for (let i = 0; i < cuts.length - 1; i += 1) {
      const start = cuts[i],
        end = cuts[i + 1];
      const active = holes
        .filter((hole) => hole.x0 < end && hole.x1 > start)
        .sort((a, b) => a.z0 - b.z0);
      let bottom = 0;
      const bands = [];
      active.forEach((hole) => {
        if (hole.z0 > bottom) bands.push([bottom, hole.z0]);
        bottom = Math.max(bottom, hole.z1);
      });
      if (bottom < solidHeight) bands.push([bottom, solidHeight]);
      bands.forEach(([low, high]) => {
        const ux = diagonal ? Math.cos(angle) : Number(alongX);
        const uy = diagonal ? Math.sin(angle) : Number(!alongX);
        const origin = diagonal
          ? wall.from[0] * ux + wall.from[1] * uy
          : alongX
            ? x0
            : y0;
        const planes = [
          [-ux, -uy, 0, origin + start],
          [ux, uy, 0, -origin - end],
          [0, 0, -1, z0 + low],
          [0, 0, 1, -z0 - high],
        ];
        const solids = (wall.solids ?? [])
          .map((solid) =>
            planes.reduce(
              (piece, plane) =>
                piece.length
                  ? FloorPlanWallGeometry.clipSolid(piece, plane)
                  : piece,
              solid,
            ),
          )
          .filter((solid) => solid.length);
        const visibleSolids =
          wall.base === "terrain"
            ? solids.flatMap((solid) =>
                FloorPlanWallGeometry.terrainSolids(solid, terrainProfile, {
                  x: buildingOffsetX,
                  y: buildingOffsetY,
                }),
              )
            : solids;
        // Visibility toggles hide concrete without restoring intersecting walls.
        const junction = FloorPlanWallGeometry.slabWallJunction(
          visibleSolids,
          plan.allSlabs,
          wall.thickness,
        );
        for (const { slab, solids: extensions } of junction.extensions) {
          if (
            plan.hiddenSlabs?.has(slab.key) ||
            (plan.selectedFloorIds &&
              !plan.selectedFloorIds.has(String(slab.floorId))) ||
            (plan.visibleFloorConfigs &&
              !plan.visibleFloorConfigs.some(
                (floor) => floor.id === slab.floorId,
              ))
          )
            continue;
          if (!slabVertices.has(slab.key)) slabVertices.set(slab.key, []);
          const positions = slabVertices.get(slab.key);
          extensions.forEach((solid) => {
            solid.forEach((face) => {
              for (let j = 1; j < face.length - 1; j += 1)
                positions.push(...face[0], ...face[j], ...face[j + 1]);
            });
          });
        }
        junction.walls.forEach((solid) => {
          wallSolids.push(solid);
          solid.forEach((face) => {
            for (let j = 1; j < face.length - 1; j += 1)
              vertices.push(...face[0], ...face[j], ...face[j + 1]);
          });
        });
      });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(vertices, 3),
    );
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.domainId = wall.id;
    if (wall.pathSegment !== undefined)
      mesh.userData.pathSegment = wall.pathSegment;
    mesh.renderOrder = 1;
    scene.add(mesh);
    for (const [key, positions] of slabVertices) {
      const concreteGeometry = new THREE.BufferGeometry();
      concreteGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3),
      );
      concreteGeometry.computeVertexNormals();
      const concrete = new THREE.Mesh(
        concreteGeometry,
        new THREE.MeshLambertMaterial({
          color: "#c9c5ba",
          side: THREE.DoubleSide,
        }),
      );
      concrete.userData.domainId = key;
      concrete.castShadow = true;
      concrete.receiveShadow = true;
      scene.add(concrete);
    }
    const outlineGeometry = new THREE.BufferGeometry();
    outlineGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        FloorPlanWallGeometry.outlineSegments(wallSolids).flat(),
        3,
      ),
    );
    const outline = new THREE.LineSegments(outlineGeometry, wallLineMaterial);
    scene.add(outline);

    if (diagonal) {
      const worldScene = scene;
      const group = new THREE.Group();
      group.position.set(wall.from[0], wall.from[1], 0);
      group.rotation.z = angle;
      worldScene.add(group);
      scene = group;
      openings = openings.map((opening) => ({
        ...opening,
        element: opening.element
          ? { ...opening.element, x: opening.position, y: 0 }
          : null,
      }));
      wall = { ...wall, from: [0, 0, wall.z0] };
    }
    openings.forEach((opening) => {
      if (!opening.element) return;
      const parts = opening.components ?? [
        opening.element,
        ...(opening.type === "window" && opening.baySide
          ? this.bayWindowTrimParts(opening)
          : []),
      ];
      for (const part of parts) {
        const sillProjection =
          part.kind === "sill" ? (part.projection ?? 0) : 0;
        const wallDepth = diagonal
          ? wall.thickness
          : alongX
            ? (wall.size?.[1] ?? 0.04)
            : (wall.size?.[0] ?? 0.04);
        const sillDepth = wallDepth + 2 * sillProjection;
        const framingColor =
          part.type === "window"
            ? FloorPlanOpeningDefinitions.windowAppearance(opening).framing.color
            : "#78604b";
        const feature = new THREE.Mesh(
          new THREE.BoxGeometry(
            alongX ? part.w : sillProjection ? sillDepth : 0.04,
            alongX ? (sillProjection ? sillDepth : 0.04) : part.w,
            part.h,
          ),
          part.kind === "frame" ||
          part.kind === "sill" ||
          part.kind === "casing"
            ? new THREE.MeshLambertMaterial({ color: framingColor })
            : part.type === "window"
              ? windowMaterial
              : doorMaterial,
        );
        feature.position.set(
          alongX ? part.x + part.w / 2 : wall.from[0],
          alongX ? wall.from[1] : part.y + part.w / 2,
          part.z0 + part.h / 2,
        );
        feature.renderOrder = 9;
        scene.add(feature);
        if (
          part.type === "window" &&
          !opening.sashes &&
          part.kind !== "sill" &&
          part.kind !== "casing"
        )
          this.renderWindowGrid({ THREE, scene, opening, part, wall, alongX });
        if (
          part.type === "window" &&
          opening.sashes &&
          (part.kind === "glass" ||
            (!opening.components && !["sill", "casing"].includes(part.kind)))
        ) {
          this.renderWindowGrid({ THREE, scene, opening, part, wall, alongX });
          const frame = new THREE.Mesh(
            new THREE.BoxGeometry(
              alongX ? 0.025 : 0.04,
              alongX ? 0.04 : 0.025,
              part.h,
            ),
            new THREE.MeshLambertMaterial({
              color:
                FloorPlanOpeningDefinitions.windowAppearance(opening).framing
                  .color,
            }),
          );
          frame.position.set(
            alongX ? part.x : wall.from[0],
            alongX ? wall.from[1] : part.y,
            part.z0 + part.h / 2,
          );
          scene.add(frame);
        }
      }
      if (opening.type === "door")
        this.renderDoorHandles({ THREE, scene, opening, wall, alongX });
    });
  },

  bayWindowTrimParts(opening) {
    const { sill, casing, sillProjection } =
      FloorPlanOpeningDefinitions.windowAppearance(opening).framing;
    const along = opening.diagonal
      ? "x"
      : opening.horizontal
        ? "x"
        : "y";
    const x = opening.position;
    const width = opening.w;
    const parts = [];
    if (sill > 0)
      parts.push({
        ...opening.element,
        [along]: x - casing,
        w: width + 2 * casing,
        z0: opening.z0 - sill,
        h: sill,
        kind: "sill",
        projection: sillProjection,
      });
    if (casing > 0)
      parts.push(
        {
          ...opening.element,
          [along]: x - casing,
          w: casing,
          z0: opening.z0,
          h: opening.h + casing,
          kind: "casing",
        },
        {
          ...opening.element,
          [along]: x + width,
          w: casing,
          z0: opening.z0,
          h: opening.h + casing,
          kind: "casing",
        },
        {
          ...opening.element,
          [along]: x - casing,
          w: width + 2 * casing,
          z0: opening.z0 + opening.h,
          h: casing,
          kind: "casing",
        },
      );
    return parts;
  },
};
