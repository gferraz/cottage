const FloorPlanVisibilityControlsV2View = {
  labels: {
    all: "All",
    rooms: "Rooms",
    storeys: "Storeys",
    storey: "Storey",
    floors: "Floors",
    "floor-items": "Items",
    floor: "Floor",
    rooms: "Rooms",
    room: "Room",
    item: "Item",
    slabs: "Slabs",
    slab: "Slab",
    items: "Items",
    terrain: "Terrain",
    surface: "Surface",
    paths: "Paths & Driveways",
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
    const floors = (model.floors ?? []).map((floor, index) => {
      const id = String(floor.id ?? `floor-${index + 1}`);
      return {
        ...floor,
        id,
        visible:
          plan.selectedFloorIds?.has(id) ?? (floor.visible !== false),
      };
    });
    const visibleFloors = new Set(
      floors.filter((floor) => floor.visible).map((floor) => String(floor.id)),
    );
    const terrain = model.config?.terrain;
    const tree = FloorPlanVisibilityControlsV2.create({
      floors,
      slabs: (plan.allSlabs ?? []).map((slab, index) => ({
        ...slab,
        key: slab.key ?? slab.id ?? `slab-${index + 1}`,
        visible:
          slab.visible !== false && !plan.hiddenSlabs?.has(slab.key),
      })),
      rooms: (plan.allRooms ?? []).map((room) => ({
        ...room,
        visible:
          room.visible !== false && visibleFloors.has(String(room.floorId)),
      })),
      items: (plan.allItems ?? []).filter(
        (item) =>
          !item.isSubordinateItem &&
          (item.sourceFloorId ?? item.floorId) === item.floorId,
      ).map((item) => ({
        ...item,
        visible:
          item.visible !== false &&
          visibleFloors.has(String(item.floorId)) &&
          !plan.hiddenItemFloorIds?.has(String(item.floorId)),
      })),
      terrain: plan.showTerrain ?? Boolean(terrain),
      paths: (plan.allPaths ?? terrain?.paths ?? [])
        .filter((path) => path.type !== "fence")
        .map((path, index) => ({
          ...path,
          id: path.id ?? `path-${index + 1}`,
          visible: path.visible !== false && !plan.hiddenPaths?.has(path.id),
        })),
      walls: this.terrainWallEntries(plan).map((wall, index) => ({
        ...wall,
        id: wall.id ?? `wall-${index + 1}`,
        visible:
          wall.visible !== false &&
          !plan.hiddenTerrainWallIds?.has(wall.id) &&
          !(wall.type === "fence" && plan.hiddenPaths?.has(wall.id)),
      })),
      stairs: (plan.allStairs ?? []).map((entry, index) => ({
        ...entry,
        id: entry.id ?? `stair-${index + 1}`,
        stair: {
          ...(entry.stair ?? entry),
          visible:
            (entry.stair ?? entry).visible !== false &&
            !plan.hiddenStairs?.has(entry.id),
        },
      })),
      roofs: (plan.allRoofs ?? []).map((roof, index) => ({
        ...roof,
        id: roof.id ?? `roof-${index + 1}`,
        visible:
          roof.visible !== false &&
          !plan.hiddenRoofs?.has(roof.id) &&
          plan.showRoofs !== false,
      })),
    });
    return FloorPlanVisibilityControlsV2.freezeTree(this.sortTree(tree));
  },

  terrainWallEntries(plan) {
    const definitions = plan.model?.config?.terrain?.walls ?? [];
    const normalized =
      window.FloorPlanVisibilityControls?.terrainWalls(plan) ?? [];
    const walls = new Map();
    [...definitions, ...normalized].forEach((wall, index) => {
      const id = String(wall.id ?? `wall-${index + 1}`);
      walls.set(id, { ...(walls.get(id) ?? {}), ...wall, id });
    });
    return [...walls.values()];
  },

  applyTerrainVisibility(plan, tree) {
    const leaves = FloorPlanVisibilityControlsV2.descendants(tree);
    const surface = leaves.find((node) => node.kind === "surface");
    if (surface) plan.showTerrain = surface.checked;
    const paths = new Map(
      leaves
        .filter((node) => node.kind === "path")
        .map((node) => [node.id.slice("path:".length), node.checked]),
    );
    const walls = new Map(
      leaves
        .filter((node) => node.kind === "wall")
        .map((node) => [node.id.slice("wall:".length), node.checked]),
    );
    const terrainWalls = this.terrainWallEntries(plan);
    plan.hiddenPaths = new Set(
      (plan.allPaths ?? [])
        .filter(
          (path) =>
            path.type !== "fence" && paths.get(path.id) === false,
        )
        .map((path) => path.id),
    );
    plan.hiddenTerrainWallIds = new Set(
      terrainWalls
        .filter((wall) => walls.get(wall.id) === false)
        .map((wall) => wall.id),
    );
    window.FloorPlanVisibilityControls?.updateTerrainVisibility(plan);
    window.FloorPlanVisibilityControls?.updateTerrainWallVisibility(plan);
    window.FloorPlanPathView?.updateVisibility(plan);
    plan.observeFacade3D?.();
  },

  applyRoofVisibility(plan, tree) {
    const visibility = new Map(
      FloorPlanVisibilityControlsV2.descendants(tree)
        .filter((node) => node.kind === "roof")
        .map((node) => [node.id.slice("roof:".length), node.checked]),
    );
    plan.hiddenRoofs = new Set(
      (plan.allRoofs ?? [])
        .filter((roof) => visibility.get(roof.id) === false)
        .map((roof) => roof.id),
    );
    plan.showRoofs = (plan.allRoofs ?? []).some(
      (roof) => !plan.hiddenRoofs.has(roof.id),
    );
    plan.updateRoofVisibility?.();
    plan.observeFacade3D?.();
  },

  containsTerrainNodes(node) {
    if (!node) return false;
    return ["terrain", "surface", "paths", "path", "walls", "wall"].includes(node.kind) ||
      (node.type === "group" &&
        FloorPlanVisibilityControlsV2.descendants(node).some((entry) =>
          ["surface", "path", "wall"].includes(entry.kind),
        ));
  },

  containsRoofNodes(node) {
    if (!node) return false;
    return node.kind === "roof" ||
      (node.type === "group" &&
        FloorPlanVisibilityControlsV2.descendants(node).some(
          (entry) => entry.kind === "roof",
        ));
  },

  applyVisibilityChange(plan, tree, changedNode) {
    this.applyRoomVisibility(plan, tree);
    if (this.containsTerrainNodes(changedNode))
      this.applyTerrainVisibility(plan, tree);
    if (this.containsRoofNodes(changedNode))
      this.applyRoofVisibility(plan, tree);
    // Roof and terrain visibility feed the projection occlusion pass.
    // Recompute it only after the changed visibility has been applied.
    plan.updateLayerVisibility();
  },

  containsItemNodes(node) {
    if (!node) return false;
    return node.kind === "item" ||
      (node.type === "group" &&
        FloorPlanVisibilityControlsV2.descendants(node).some(
          (entry) => entry.kind === "item",
        ));
  },

  restoreTreeState(tree, plan) {
    const saved = plan.visibilityTreeState;
    if (!saved || typeof saved !== "object") return tree;
    const update = (node) => {
      if (node.type === "element") {
        let savedValue = saved[node.id];
        if (typeof savedValue !== "boolean" && node.kind === "item") {
          const legacySuffix = `:${node.domainId}`;
          const legacyId = Object.keys(saved).find(
            (id) => id.startsWith("item:") && id.endsWith(legacySuffix),
          );
          savedValue = legacyId ? saved[legacyId] : undefined;
        }
        return typeof savedValue === "boolean"
          ? { ...node, checked: savedValue }
          : node;
      }
      return { ...node, children: node.children.map(update) };
    };
    return FloorPlanVisibilityControlsV2.freezeTree(update(tree));
  },

  captureTreeChanges(previous, next, saved) {
    const before = new Map(
      FloorPlanVisibilityControlsV2.descendants(previous).map((node) => [node.id, node]),
    );
    const changes = FloorPlanVisibilityControlsV2.descendants(next)
      .filter((node) => node !== before.get(node.id))
      .map((node) => [node.id, node.checked]);
    return { ...saved, ...Object.fromEntries(changes) };
  },

  applyRoomVisibility(plan, tree = this.restoreTreeState(this.createTree(plan), plan)) {
    const rooms = new Map(
      FloorPlanVisibilityControlsV2.descendants(tree)
        .filter((node) => node.kind === "room")
        .map((node) => [node.roomId, node.checked]),
    );
    const stairs = new Map(
      FloorPlanVisibilityControlsV2.descendants(tree)
        .filter((node) => node.kind === "stair")
        .map((node) => [node.id.slice("stair:".length), node.checked]),
    );
    const ownerHidden = (id) => rooms.get(id) === false || stairs.get(id) === false;
    plan.hiddenRoomIds = new Set(
      [...rooms].filter(([, visible]) => !visible).map(([id]) => id),
    );
    plan.hiddenStairs = new Set(
      [...stairs].filter(([, visible]) => !visible).map(([id]) => id),
    );
    const applyOwners = (element, owners) => {
      const hidden = owners.length > 0 &&
        owners.every(ownerHidden);
      element.classList.toggle("room-visibility-hidden", hidden);
    };
    for (const room of plan.roomElements ?? [])
      applyOwners(room, [room.dataset.id]);
    for (const stair of plan.stairElements ?? [])
      applyOwners(stair, [stair.dataset.id]);
    for (const annotation of plan.root?.querySelectorAll(
      ".room-annotation[data-room-id]",
    ) ?? [])
      applyOwners(annotation, [annotation.dataset.roomId]);
    for (const zone of plan.root?.querySelectorAll(
      ".stair-access-zone[data-stair-access-owner]",
    ) ?? [])
      applyOwners(zone, [zone.dataset.stairAccessOwner]);
    this.applyItemVisibility(plan, tree, { rooms, stairs });
    for (const opening of plan.root?.querySelectorAll("[data-opening-room-id]") ?? [])
      applyOwners(opening, [opening.dataset.openingRoomId]);
    for (const wall of plan.root?.querySelectorAll(".plan-wall[data-id]") ?? [])
      applyOwners(wall, wall.sourceRoomIds ?? []);
    const roomsByFloor = new Map(
      (tree.children.find((node) => node.kind === "rooms")?.children ?? [])
        .map((node) => [String(node.floorId), node.children.map((room) => room.roomId)]),
    );
    for (const opening of plan.root?.querySelectorAll(".vertical-opening[data-from]") ?? [])
      applyOwners(opening, roomsByFloor.get(opening.dataset.from) ?? []);
  },

  applyItemVisibility(
    plan,
    tree = this.restoreTreeState(this.createTree(plan), plan),
    { rooms, stairs } = {},
  ) {
    rooms ??= new Map(
      FloorPlanVisibilityControlsV2.descendants(tree)
        .filter((node) => node.kind === "room")
        .map((node) => [node.roomId, node.checked]),
    );
    stairs ??= new Map(
      FloorPlanVisibilityControlsV2.descendants(tree)
        .filter((node) => node.kind === "stair")
        .map((node) => [node.id.slice("stair:".length), node.checked]),
    );
    const ownerHidden = (id) => rooms.get(id) === false || stairs.get(id) === false;
    const items = new Map(
      FloorPlanVisibilityControlsV2.descendants(tree)
        .filter((node) => node.kind === "item")
        .map((node) => [node.id, node.checked]),
    );
    for (const item of plan.itemElements ?? []) {
      const visibilityOwnerId = item.dataset.visibilityParentId ?? item.dataset.id;
      const itemId = visibilityOwnerId != null
        ? FloorPlanVisibilityState.itemVisibilityId({
            id: item.dataset.id,
            visibilityParentId: item.dataset.visibilityParentId,
            floorId: item.dataset.sourceFloorId ?? item.dataset.floorId,
          })
        : null;
      const hiddenByRoom = item.dataset.sourceRoomId != null &&
        ownerHidden(item.dataset.sourceRoomId);
      item.classList?.toggle("room-visibility-hidden", hiddenByRoom);
      if (!itemId && item.dataset.floorId == null) continue;
      const selected = itemId ? items.get(itemId) : undefined;
      const floorVisible = window.FloorPlanVisibilityControls?.itemFloorVisible(
        plan,
        item.dataset.floorId,
      ) ?? true;
      item.classList?.toggle(
        "item-hidden",
        !floorVisible || selected === false || hiddenByRoom,
      );
    }
  },

  treeSections(tree) {
    const roomGroup = tree.children.find((node) => node.kind === "rooms");
    const floors = [...(roomGroup?.children ?? [])];
    floors.sort((left, right) => {
      const elevationDifference =
        (left.storeyMaxElevation ?? 0) - (right.storeyMaxElevation ?? 0);
      if (elevationDifference !== 0) return elevationDifference;
      return (left.label ?? left.floorId ?? "").localeCompare(
        right.label ?? right.floorId ?? "",
        "pt-BR",
        { sensitivity: "base" },
      );
    });
    return {
      rooms: roomGroup ? [{ ...roomGroup, children: floors }] : [],
      itemsRoofsStairs: ["roofs", "stairs", "items"]
        .map((kind) => tree.children.find((node) => node.kind === kind))
        .filter(Boolean),
      terrain: tree.children.filter((node) => node.kind === "terrain"),
    };
  },

  sortTree(node) {
    if (node.type === "element") return node;
    const children = node.children
      .map((child) => this.sortTree(child))
      .sort((left, right) =>
        (left.sortLabel ?? this.nodeLabel(left)).localeCompare(
          right.sortLabel ?? this.nodeLabel(right),
          "en",
          {
          sensitivity: "base",
          },
        ),
      );
    return { ...node, children };
  },

  nodeLabel(node, includeType = false) {
    const label = this.labels[node.kind] ?? node.kind;
    let name;
    if (node.kind === "storey") name = node.storeyName;
    else if (node.kind === "floor") name = node.label ?? node.floorId;
    else if (node.kind === "floor-items") name = node.label ?? node.floorId;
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
    input.disabled = node.type === "element" && node.view === "3d";
    input.setAttribute("aria-label", this.nodeLabel(node, includeType));
    input.addEventListener("click", (event) => event.stopPropagation());
    input.addEventListener("change", () => onChange(node.id, input.checked));
    return input;
  },

  renderRoomRow(node, tree, onChange, onRoomItemsChange) {
    const row = document.createElement("li");
    row.className = "visibility-v2-room-row";

    const roomLabel = document.createElement("span");
    roomLabel.className = "visibility-v2-room-name";
    const name = document.createElement("span");
    name.textContent = this.nodeLabel(node);
    roomLabel.append(name);

    const roomControl = document.createElement("span");
    roomControl.className = "visibility-v2-room-control";
    roomControl.append(this.input(node, tree, onChange));

    const itemsControl = document.createElement("input");
    const status = FloorPlanVisibilityControlsV2.roomItemsStatus(tree, node.roomId);
    itemsControl.type = "checkbox";
    itemsControl.checked = status.checked;
    itemsControl.indeterminate = status.indeterminate;
    itemsControl.disabled = status.disabled;
    itemsControl.setAttribute(
      "aria-label",
      `${this.nodeLabel(node)} items visibility`,
    );
    itemsControl.addEventListener("change", () =>
      onRoomItemsChange(node.roomId, itemsControl.checked),
    );

    const itemsControlCell = document.createElement("span");
    itemsControlCell.className = "visibility-v2-room-control";
    itemsControlCell.append(itemsControl);
    row.append(roomLabel, roomControl, itemsControlCell);
    return row;
  },

  renderRoomHeader() {
    const header = document.createElement("li");
    header.className = "visibility-v2-room-header";
    const room = document.createElement("span");
    room.textContent = "Room";
    const eye = document.createElement("span");
    eye.textContent = "◉";
    eye.setAttribute("aria-label", "Room visibility");
    const items = document.createElement("span");
    items.textContent = "Items";
    header.append(room, eye, items);
    return header;
  },

  renderRoomGroupHeader(node, tree, onChange, onRoomItemsChange) {
    const row = document.createElement("li");
    row.className = "visibility-v2-room-header visibility-v2-room-group-header";
    const name = document.createElement("span");
    name.textContent = "All floors";
    const roomsControl = document.createElement("span");
    roomsControl.className = "visibility-v2-room-control";
    const roomsInput = this.input(node, tree, onChange);
    roomsInput.setAttribute("aria-label", "All rooms visibility");
    roomsControl.append(roomsInput);

    const itemsControl = document.createElement("span");
    itemsControl.className = "visibility-v2-room-control";
    const itemsInput = document.createElement("input");
    const status = FloorPlanVisibilityControlsV2.roomGroupItemsStatus(
      tree,
      node.id,
    );
    itemsInput.type = "checkbox";
    itemsInput.checked = status.checked;
    itemsInput.indeterminate = status.indeterminate;
    itemsInput.disabled = status.disabled;
    itemsInput.setAttribute("aria-label", "All dependent items visibility");
    itemsInput.addEventListener("click", (event) => event.stopPropagation());
    itemsInput.addEventListener("change", () =>
      onRoomItemsChange(node.id, itemsInput.checked),
    );
    itemsControl.append(itemsInput);
    row.append(name, roomsControl, itemsControl);
    return row;
  },

  renderSection(title, nodes, tree, onChange, onRoomItemsChange, collapsed, plan) {
    if (!nodes.length) return null;
    const section = document.createElement("section");
    section.className = "visibility-v2-tree-section";
    const heading = title ? document.createElement("h3") : null;
    if (heading) heading.textContent = title;
    const list = document.createElement("ul");
    list.className = "visibility-v2-list";
    nodes.forEach((node) =>
      list.append(
        this.renderNode(
          node,
          tree,
          onChange,
          onRoomItemsChange,
          collapsed,
          false,
          plan,
        ),
      ),
    );
    section.append(...(heading ? [heading] : []), list);
    return section;
  },

  collapsedByDefault(tree, saved = {}) {
    const collapsed = new Set();
    const visit = (node) => {
      if (node.type !== "group") return;
      if (node.kind === "items") collapsed.add(node.id);
      node.children.forEach(visit);
    };
    visit(tree);
    Object.entries(saved).forEach(([id, open]) => {
      if (open) collapsed.delete(id);
      else collapsed.add(id);
    });
    return collapsed;
  },

  setAllDisclosures(container, plan, collapsed, open) {
    this.setDisclosureCollection(
      container.querySelectorAll("details[data-visibility-node-id]"),
      plan,
      collapsed,
      open,
    );
  },

  setGroupDisclosures(details, plan, collapsed, open) {
    this.setDisclosureCollection(
      [
        details,
        ...details.querySelectorAll("details[data-visibility-node-id]"),
      ],
      plan,
      collapsed,
      open,
    );
  },

  setDisclosureCollection(detailsList, plan, collapsed, open) {
    plan.visibilityTreeDisclosureState ??= {};
    detailsList.forEach((details) => {
      const id = details.dataset.visibilityNodeId;
      details.open = open;
      plan.visibilityTreeDisclosureState[id] = open;
      if (open) collapsed.delete(id);
      else collapsed.add(id);
    });
    window.FloorPlanSession?.saveVisibility(plan);
  },

  renderDisclosureActions(onSet, expandLabel, collapseLabel) {
    const actions = document.createElement("span");
    actions.className = "visibility-v2-disclosure-actions";
    [
      { icon: "+", open: true, label: expandLabel },
      { icon: "−", open: false, label: collapseLabel },
    ].forEach(({ icon, open, label }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "visibility-v2-disclosure-action";
      button.textContent = icon;
      button.setAttribute("aria-label", label);
      button.title = label;
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        onSet(open);
      });
      actions.append(button);
    });
    return actions;
  },

  singleLeafPath(node) {
    if (node.type === "element") return node;
    if (node.kind === "floor-items") return null;
    if (
      node.kind === "floor" &&
      node.children.some((child) => child.kind === "room")
    )
      return null;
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

  renderNode(
    node,
    tree,
    onChange,
    onRoomItemsChange,
    collapsed,
    includeType = false,
    plan,
  ) {
    if (node.kind === "room" && node.type === "element")
      return this.renderRoomRow(node, tree, onChange, onRoomItemsChange);
    if (node.type === "group") {
      const leaf = this.singleLeafPath(node);
      if (leaf)
        return this.renderNode(
          leaf,
          tree,
          onChange,
          onRoomItemsChange,
          collapsed,
          true,
          plan,
        );
    }
    const item = document.createElement("li");
    item.className = `visibility-v2-node visibility-v2-${node.type}`;
    const label = document.createElement("label");
    const nodeInput = this.input(node, tree, onChange, includeType);
    label.append(nodeInput);
    const text = document.createElement("span");
    text.textContent = this.nodeLabel(node, includeType);
    label.append(text);
    if (node.type === "group" && node.children.length) {
      const details = document.createElement("details");
      details.className = "visibility-v2-disclosure";
      details.dataset.visibilityNodeId = node.id;
      details.open = !collapsed.has(node.id);
      const summary = document.createElement("summary");
      if (node.kind === "rooms") {
        item.classList.add("visibility-v2-rooms-group");
        label.className = "visibility-v2-rooms-master";
        nodeInput.setAttribute("aria-label", "Visibilidade de Rooms");
        summary.setAttribute("aria-label", "Expandir ou recolher Rooms");
        const summaryName = document.createElement("span");
        summaryName.className = "visibility-v2-visually-hidden";
        summaryName.textContent = "Expandir ou recolher Rooms";
        summary.append(summaryName);
        item.append(
          details,
          label,
          this.renderDisclosureActions(
            (open) => this.setGroupDisclosures(details, plan, collapsed, open),
            "Expandir Rooms",
            "Recolher Rooms",
          ),
        );
      } else {
        summary.append(label);
        item.append(details);
      }
      const children = document.createElement("ul");
      if (node.kind === "rooms")
        children.append(
          this.renderRoomGroupHeader(
            node,
            tree,
            onChange,
            onRoomItemsChange,
          ),
        );
      let roomHeaderAdded = false;
      node.children.forEach((child) => {
        if (
          node.kind === "floor" &&
          child.kind === "room" &&
          !roomHeaderAdded
        ) {
          children.append(this.renderRoomHeader());
          roomHeaderAdded = true;
        }
        children.append(
          this.renderNode(
            child,
            tree,
            onChange,
            onRoomItemsChange,
            collapsed,
            false,
            plan,
          ),
        );
      });
      details.append(summary, children);
    } else item.append(label);
    return item;
  },

  render(plan) {
    if (typeof document === "undefined") return;
    const panel = document.querySelector("#visibility-v2-panel");
    const container = document.querySelector("#visibility-v2-tree");
    if (!panel || !container || !plan.preparedProject) return;
    let tree = this.restoreTreeState(this.createTree(plan), plan);
    this.applyTerrainVisibility(plan, tree);
    this.applyRoofVisibility(plan, tree);
    const collapsed = this.collapsedByDefault(
      tree,
      plan.visibilityTreeDisclosureState,
    );
    const renderTree = () => {
      container
        .querySelectorAll("details[data-visibility-node-id]")
        .forEach((details) => {
          if (details.open) collapsed.delete(details.dataset.visibilityNodeId);
          else collapsed.add(details.dataset.visibilityNodeId);
        });
      container.replaceChildren();
      const onChange = (id, checked) => {
        const previous = tree;
        tree = FloorPlanVisibilityControlsV2.setChecked(tree, id, checked);
        plan.visibilityTreeState = this.captureTreeChanges(
          previous, tree, plan.visibilityTreeState,
        );
        const changedNode = FloorPlanVisibilityControlsV2.find(tree, id);
        this.applyVisibilityChange(plan, tree, changedNode);
        // Rebuild the 3D geometry so its occluders match the tree state.
        // The incremental callback only updates items and slabs.
        plan.updateFacadeObjectVisibility?.({ rebuild: true });
        window.FloorPlanSession?.saveVisibility(plan);
        renderTree();
      };
      const onRoomItemsChange = (roomId, checked) => {
        const previous = tree;
        tree = roomId === "rooms-root"
          ? FloorPlanVisibilityControlsV2.setRoomGroupItemsChecked(
              tree,
              roomId,
              checked,
            )
          : FloorPlanVisibilityControlsV2.setRoomItemsChecked(
              tree,
              roomId,
              checked,
            );
        plan.visibilityTreeState = this.captureTreeChanges(
          previous, tree, plan.visibilityTreeState,
        );
        this.applyItemVisibility(plan, tree);
        const items = new Set(plan.itemElements ?? []);
        window.FloorPlanStairProjectionView?.update(plan, {
          targetFilter: (element) => items.has(element),
        });
        plan.updateFacadeObjectVisibility?.({ rebuild: true });
        window.FloorPlanSession?.saveVisibility(plan);
        renderTree();
      };
      const masterRow = document.createElement("div");
      masterRow.className = "visibility-v2-master-row";
      const master = document.createElement("label");
      master.className = "visibility-v2-master";
      master.append(this.input(tree, tree, onChange));
      const masterText = document.createElement("span");
      masterText.textContent = this.nodeLabel(tree);
      master.append(masterText);
      const disclosureActions = this.renderDisclosureActions(
        (open) => this.setAllDisclosures(container, plan, collapsed, open),
        "Expandir tudo",
        "Recolher tudo",
      );
      masterRow.append(master, disclosureActions);
      container.append(masterRow);

      const sections = this.treeSections(tree);
      [
        this.renderSection(
          "",
          sections.rooms,
          tree,
          onChange,
          onRoomItemsChange,
          collapsed,
          plan,
        ),
        this.renderSection(
          "",
          sections.terrain,
          tree,
          onChange,
          onRoomItemsChange,
          collapsed,
          plan,
        ),
        ...sections.itemsRoofsStairs.map((node) =>
          this.renderSection(
            "",
            [node],
            tree,
            onChange,
            onRoomItemsChange,
            collapsed,
            plan,
          ),
        ),
      ]
        .filter(Boolean)
        .forEach((section) => container.append(section));
      container
        .querySelectorAll("details[data-visibility-node-id]")
        .forEach((details) => {
          details.addEventListener("toggle", () => {
            plan.visibilityTreeDisclosureState ??= {};
            plan.visibilityTreeDisclosureState[
              details.dataset.visibilityNodeId
            ] = details.open;
            window.FloorPlanSession?.saveVisibility(plan);
          });
        });
    };
    renderTree();
    panel.hidden = false;
  },
};

window.FloorPlanVisibilityControlsV2View = FloorPlanVisibilityControlsV2View;
