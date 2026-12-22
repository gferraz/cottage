const FloorPlanSlabs = {
  updateList(plan) {
    const target = document.querySelector("#slab-list");
    if (!target) return;
    target.replaceChildren();
    const order = new Map(
      FloorPlanModel.presentationFloors(plan).map((floor, index) => [
        floor.id,
        index,
      ]),
    );
    const slabs = [...(plan.allSlabs ?? [])].sort(
      (a, b) =>
        (order.get(a.floorId) ?? Infinity) - (order.get(b.floorId) ?? Infinity),
    );
    for (const slab of slabs) {
      if (plan.selectedFloorIds && !plan.selectedFloorIds.has(slab.floorId))
        continue;
      const label = document.createElement("label");
      label.className = "slab-option";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = !plan.hiddenSlabs.has(slab.key);
      input.addEventListener("change", () => {
        if (input.checked) plan.hiddenSlabs.delete(slab.key);
        else plan.hiddenSlabs.add(slab.key);
        FloorPlanSession.saveVisibility(plan);
        plan.updateFacadeObjectVisibility();
      });
      const text = document.createElement("span");
      text.textContent = slab.label;
      const details = document.createElement("small");
      details.textContent = `Cota ${plan.formatMeters(slab.z)} m · espessura ${plan.formatMeters(slab.thickness)} m`;
      text.append(details);
      label.append(input, text);
      target.append(label);
    }
  },

  render({ plan, THREE, scene, colorTools = null }) {
    colorTools ??= FloorPlanColors.create(plan);
    const material = colorTools.createMaterial(
      THREE.MeshLambertMaterial,
      "#c9c5ba",
      {},
    );
    for (const slab of plan.allSlabs ?? []) {
      if (
        plan.selectedFloorIds &&
        !plan.selectedFloorIds.has(String(slab.floorId))
      )
        continue;
      if (
        plan.visibleFloorConfigs
          ? !plan.visibleFloorConfigs.some((floor) => floor.id === slab.floorId)
          : plan.visibleFloor && slab.floorId !== plan.visibleFloor.id
      )
        continue;
      const group = new THREE.Group();
      group.name = slab.label;
      group.userData.domainId = slab.key;
      group.userData.slabKey = slab.key;
      group.visible = !plan.hiddenSlabs?.has(slab.key);
      for (const part of slab.parts) {
        let geometry;
        if (part.polygon) {
          const shape = new THREE.Shape();
          part.polygon.forEach(([x, y], i) => {
            if (i) shape.lineTo(x, y);
            else shape.moveTo(x, y);
          });
          shape.closePath();
          geometry = new THREE.ExtrudeGeometry(shape, {
            depth: slab.thickness,
            bevelEnabled: false,
          });
        } else geometry = new THREE.BoxGeometry(part.w, part.l, slab.thickness);
        const mesh = new THREE.Mesh(geometry, material);
        if (part.polygon) mesh.position.set(0, 0, slab.z - slab.thickness);
        else
          mesh.position.set(
            part.x + part.w / 2,
            part.y + part.l / 2,
            slab.z - slab.thickness / 2,
          );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      scene.add(group);
    }
  },
};
window.FloorPlanSlabs = FloorPlanSlabs;
