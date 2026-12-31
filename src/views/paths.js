const FloorPlanPathView = {
  color(plan, path) {
    return plan.themeColor(
      path.color ?? (path.type === "sidewalk" ? "#d8d2c6" : "#c8c3b5"),
    );
  },

  render(plan) {
    if (!plan.terrainLayer) return;
    const previous = plan.terrainLayer.querySelector(".terrain-paths");
    const layer = FloorPlanSvg.create("g");
    layer.classList.add("terrain-paths");
    const style = FloorPlanViewStyle.read(plan);
    const x0 = style.number("--building-offset-x");
    const y0 = style.number("--building-offset-y");
    const create = (name) => FloorPlanSvg.create(name);
    for (const path of plan.allPaths ?? []) {
      const polygon = create("polygon");
      polygon.dataset.path = path.id;
      if (path.type) polygon.dataset.pathType = path.type;
      polygon.classList.toggle(
        "path-hidden",
        !FloorPlanVisibilityControls.pathVisible(plan, path),
      );
      polygon.setAttribute(
        "points",
        path.points.map(([x, y]) => `${x + x0},${y + y0}`).join(" "),
      );
      polygon.setAttribute("fill", this.color(plan, path));
      polygon.setAttribute("stroke", "#746e62");
      polygon.setAttribute("stroke-width", "0.04");
      const title = create("title");
      title.textContent = path.label ?? path.id;
      polygon.append(title);
      layer.append(polygon);
    }
    if (previous) previous.replaceWith(layer);
    else plan.terrainLayer.append(layer);
  },

  updateVisibility(plan) {
    plan.terrainLayer
      ?.querySelectorAll(".terrain-paths [data-path]")
      .forEach((element) => {
        element.classList.toggle(
          "path-hidden",
          !FloorPlanVisibilityControls.pathVisible(plan, {
            id: element.dataset.path,
            type: element.dataset.pathType,
          }),
        );
      });
  },

  render3D(
    plan,
    {
      THREE,
      scene,
      terrainProfile,
      buildingOffsetX = 0,
      buildingOffsetY = 0,
      colorTools,
    },
    surface,
  ) {
    colorTools ??= FloorPlanColors.create(plan);
    for (const path of plan.allPaths ?? []) {
      if (!FloorPlanVisibilityControls.pathVisible(plan, path)) continue;
      if (
        path.type === "fence" &&
        path.centerline?.length === 2 &&
        path.height > 0
      ) {
        const [start, end] = path.centerline;
        const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
        if (length <= 1e-8) continue;
        const terrainZ = (point) =>
          FloorPlanTerrainGeometry.elevationAt(
            terrainProfile,
            point[0] + buildingOffsetX,
            point[1] + buildingOffsetY,
          ) ?? 0;
        const zStart = path.followsTerrain ? terrainZ(start) : (start[2] ?? 0);
        const zEnd = path.followsTerrain ? terrainZ(end) : (end[2] ?? 0);
        const angle = Math.atan2(end[1] - start[1], end[0] - start[0]);
        const baseAt = (along) => {
          const fraction = along / length;
          if (!path.followsTerrain) return zStart + (zEnd - zStart) * fraction;
          const point = [
            start[0] + (end[0] - start[0]) * fraction,
            start[1] + (end[1] - start[1]) * fraction,
          ];
          return terrainZ(point);
        };
        const fence = new THREE.Group();
        fence.name = path.label ?? path.id;
        fence.userData.domainId = path.id;
        const material = colorTools.createMaterial(
          THREE.MeshStandardMaterial,
          path.color ?? (path.type === "sidewalk" ? "#d8d2c6" : "#c8c3b5"),
          {},
          { purpose: "line" },
        );
        const depth = Math.max(path.thickness, 0.035);
        const railHeight = Math.min(0.08, path.height * 0.09);
        const postReveal = Math.min(0.16, path.height * 0.14);
        const boardDepth = Math.min(depth * 0.72, 0.055);
        const boardWidth = 0.045;
        const addBoard = (along, z, alongSize, verticalSize, across = 0) => {
          const board = new THREE.Mesh(
            new THREE.BoxGeometry(boardDepth, alongSize, verticalSize),
            material,
          );
          board.position.set(
            start[0] + Math.cos(angle) * along - Math.sin(angle) * across,
            start[1] + Math.sin(angle) * along + Math.cos(angle) * across,
            z,
          );
          board.rotation.z = angle;
          board.castShadow = true;
          board.receiveShadow = true;
          board.userData.domainId = path.id;
          fence.add(board);
        };
        // Sample densely enough that rails and posts follow terrain grade changes,
        // including intermediate grid rows and diagonals, not just endpoint heights.
        const stations = Math.max(1, Math.ceil(length / 0.18));
        for (let index = 0; index < stations; index++) {
          const along0 = (index * length) / stations;
          const along1 = ((index + 1) * length) / stations;
          const bottom0 = baseAt(along0);
          const bottom1 = baseAt(along1);
          const sectionLength = along1 - along0;
          const sectionAngle = Math.atan2(
            (end[1] - start[1]) / stations,
            (end[0] - start[0]) / stations,
          );
          for (const elevation of [
            railHeight / 2,
            path.height - postReveal - railHeight / 2,
          ]) {
            const rail = new THREE.Mesh(
              new THREE.BoxGeometry(depth, sectionLength, railHeight),
              material,
            );
            rail.position.set(
              start[0] + (Math.cos(angle) * (along0 + along1)) / 2,
              start[1] + (Math.sin(angle) * (along0 + along1)) / 2,
              (bottom0 + bottom1) / 2 + elevation,
            );
            rail.rotation.z = sectionAngle - Math.PI / 2;
            rail.castShadow = true;
            rail.receiveShadow = true;
            rail.userData.domainId = path.id;
            fence.add(rail);
          }
          const along = (along0 + along1) / 2;
          addBoard(
            along,
            baseAt(along) + path.height / 2,
            boardWidth,
            path.height,
          );
        }
        scene.add(fence);
        continue;
      }
      const faces = FloorPlanPaths.terrainFaces(path, surface);
      const positions = [];
      for (const face of FloorPlanPaths.solid(path, faces)) {
        for (let i = 1; i < face.length - 1; i++)
          positions.push(...face[0], ...face[i], ...face[i + 1]);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3),
      );
      geometry.computeVertexNormals();
      const material = colorTools.createMaterial(
        THREE.MeshStandardMaterial,
        path.color ?? (path.type === "sidewalk" ? "#d8d2c6" : "#c8c3b5"),
        {
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        },
        { purpose: "line" },
      );
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = path.label ?? path.id;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  },
};

window.FloorPlanPathView = FloorPlanPathView;
