const FloorPlanPathView = {
  color(plan, path) {
    return plan.themeColor(path.color ?? (path.type === "sidewalk" ? "#d8d2c6" : "#c8c3b5"));
  },

  render(plan) {
    if (!plan.terrainLayer) return;
    const style = getComputedStyle(plan.root);
    const offset = axis => parseFloat(style.getPropertyValue(`--building-offset-${axis}`)) || 0;
    const x0 = offset("x"), y0 = offset("y");
    const create = name => document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const path of plan.allPaths ?? []) {
      if (path.visible === false) continue;
      const polygon = create("polygon");
      polygon.dataset.path = path.id;
      polygon.setAttribute("points", path.points.map(([x, y]) => `${x + x0},${y + y0}`).join(" "));
      polygon.setAttribute("fill", this.color(plan, path));
      polygon.setAttribute("stroke", "#746e62");
      polygon.setAttribute("stroke-width", "0.04");
      const title = create("title");
      title.textContent = path.label ?? path.id;
      polygon.append(title);
      plan.terrainLayer.append(polygon);
    }
  },

  render3D(plan, { THREE, scene }, surface) {
    for (const path of plan.allPaths ?? []) {
      if (path.visible === false) continue;
      const faces = FloorPlanPaths.terrainFaces(path, surface);
      const positions = [];
      for (const face of FloorPlanPaths.solid(path, faces)) {
        for (let i = 1; i < face.length - 1; i++) positions.push(...face[0], ...face[i], ...face[i + 1]);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      const material = new THREE.MeshStandardMaterial({
        color: this.color(plan, path),
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = path.label ?? path.id;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  },
};
