const FloorPlanVisibilityControlsV2View = {
  labels: {
    all: "All",
    storeys: "Storeys",
    storey: "Storey",
    floors: "Floors",
    floor: "Floor",
    rooms: "Rooms",
    room: "Room",
    item: "Item",
    slabs: "Slabs",
    slab: "Slab",
    items: "Items",
    terrain: "Terrain",
    surface: "Surface",
    "terrain-items": "Items",
    paths: "Paths",
    path: "Path",
    walls: "Walls",
    wall: "Wall",
    stairs: "Stairs",
    stair: "Stair",
    roofs: "Roofs",
    roof: "Roof",
  },
  leafTypes: {
    floor: "floor",
    room: "room",
    item: "item",
    slab: "slab",
    items: "items",
    surface: "surface",
    path: "path",
    wall: "wall",
    stair: "stair",
    roof: "roof",
  },

  createTree(plan) {
    const model = plan.model ?? {};
    const floors = (model.floors ?? []).map((floor, index) => ({
      ...floor,
      id: floor.id ?? `floor-${index + 1}`,
    }));
    const terrain = model.config?.terrain;
    return FloorPlanVisibilityControlsV2.create({
      floors,
      slabs: (plan.allSlabs ?? []).map((slab, index) => ({
        ...slab,
        key: slab.key ?? slab.id ?? `slab-${index + 1}`,
      })),
      rooms: plan.allRooms ?? [],
      items: (plan.allItems ?? []).filter(
        (item) =>
          !item.isSubordinateItem &&
          (item.sourceFloorId ?? item.floorId) === item.floorId,
      ),
      terrain: Boolean(terrain),
      paths: (terrain?.paths ?? []).map((path, index) => ({
        ...path,
        id: path.id ?? `path-${index + 1}`,
      })),
      walls: (terrain?.walls ?? []).map((wall, index) => ({
        ...wall,
        id: wall.id ?? `wall-${index + 1}`,
      })),
      stairs: (plan.allStairs ?? []).map((entry, index) => ({
        ...entry,
        id: entry.id ?? `stair-${index + 1}`,
      })),
      roofs: (plan.allRoofs ?? []).map((roof, index) => ({
        ...roof,
        id: roof.id ?? `roof-${index + 1}`,
      })),
    });
  },

  nodeLabel(node, includeType = false) {
    const label = this.labels[node.kind] ?? node.kind;
    let name;
    if (node.kind === "storey") name = node.storeyName;
    else if (node.kind === "floor") name = node.label ?? node.floorId;
    else if (node.kind === "room" || node.kind === "item")
      name = node.label ?? node.id.slice(`${node.kind}:`.length);
    else if (node.kind === "slab") name = node.id.slice("slab:".length);
    else if (node.kind === "items" && node.type === "element") name = node.floorId;
    else if (["path", "wall", "stair", "roof"].includes(node.kind))
      name = node.id.slice(`${node.kind}:`.length);
    else name = label;
    name ||= label;
    const type = this.leafTypes[node.kind];
    return includeType && node.type === "element" && type
      ? `${name} ${type}`
      : name;
  },

  input(node, tree, onChange, includeType = false) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = FloorPlanVisibilityControlsV2.status(node).checked;
    input.indeterminate = FloorPlanVisibilityControlsV2.status(node).indeterminate;
    input.setAttribute("aria-label", this.nodeLabel(node, includeType));
    input.addEventListener("click", (event) => event.stopPropagation());
    input.addEventListener("change", () => onChange(node.id, input.checked));
    return input;
  },

  singleLeafPath(node) {
    if (node.type === "element") return node;
    if (
      node.kind === "items" &&
      FloorPlanVisibilityControlsV2.descendants(node).some(
        (element) => element.kind === "slab",
      )
    )
      return null;
    if (node.children.length !== 1) return null;
    return this.singleLeafPath(node.children[0]);
  },

  renderNode(node, tree, onChange, collapsed, includeType = false) {
    if (node.type === "group") {
      const leaf = this.singleLeafPath(node);
      if (leaf) return this.renderNode(leaf, tree, onChange, collapsed, true);
    }
    const item = document.createElement("li");
    item.className = `visibility-v2-node visibility-v2-${node.type}`;
    const label = document.createElement("label");
    label.append(this.input(node, tree, onChange, includeType));
    const text = document.createElement("span");
    text.textContent = this.nodeLabel(node, includeType);
    label.append(text);
    if (node.type === "group" && node.children.length) {
      const details = document.createElement("details");
      details.className = "visibility-v2-disclosure";
      details.dataset.visibilityNodeId = node.id;
      details.open = !collapsed.has(node.id);
      const summary = document.createElement("summary");
      summary.append(label);
      const children = document.createElement("ul");
      node.children.forEach((child) =>
        children.append(this.renderNode(child, tree, onChange, collapsed)),
      );
      details.append(summary, children);
      item.append(details);
    } else item.append(label);
    return item;
  },

  render(plan) {
    if (typeof document === "undefined") return;
    const panel = document.querySelector("#visibility-v2-panel");
    const container = document.querySelector("#visibility-v2-tree");
    if (!panel || !container || !plan.preparedProject) return;
    let tree = this.createTree(plan);
    const collapsed = new Set();
    const renderTree = () => {
      container
        .querySelectorAll("details[data-visibility-node-id]")
        .forEach((details) => {
          if (details.open) collapsed.delete(details.dataset.visibilityNodeId);
          else collapsed.add(details.dataset.visibilityNodeId);
        });
      container.replaceChildren();
      const list = document.createElement("ul");
      list.className = "visibility-v2-list";
      list.append(
        this.renderNode(tree, tree, (id, checked) => {
          tree = FloorPlanVisibilityControlsV2.setChecked(tree, id, checked);
          renderTree();
        }, collapsed),
      );
      container.append(list);
    };
    renderTree();
    panel.hidden = false;
  },
};

window.FloorPlanVisibilityControlsV2View = FloorPlanVisibilityControlsV2View;
