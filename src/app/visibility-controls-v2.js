// Experimental control-state tree for plant elements. It does not render.
const FloorPlanVisibilityControlsV2 = {
  leaf(id, kind, checked, view = "plan", label = null) {
    return {
      id: String(id),
      kind,
      type: "element",
      checked,
      view,
      ...(label ? { label } : {}),
    };
  },

  group(id, kind, children, aggregate = "children") {
    return { id, kind, type: "group", aggregate, children };
  },

  freezeTree(node) {
    if (node.itemIds && !Object.isFrozen(node.itemIds))
      Object.freeze(node.itemIds);
    if (node.type === "group") {
      node.children.forEach((child) => this.freezeTree(child));
      Object.freeze(node.children);
    }
    return Object.freeze(node);
  },

  create({
    floors = [],
    slabs = [],
    rooms = [],
    items = [],
    terrain = false,
    paths = [],
    walls = [],
    stairs = [],
    roofs = [],
  } = {}) {
    const storeyMaxElevations = new Map();
    floors.forEach((floor) => {
      const key = floor.storey
        ? `storey:${floor.storey}`
        : `floor:${floor.id}`;
      const elevation = Number(floor.z0 ?? 0);
      if (!Number.isFinite(elevation)) return;
      storeyMaxElevations.set(
        key,
        Math.max(storeyMaxElevations.get(key) ?? -Infinity, elevation),
      );
    });
    const floorEntries = floors.map((floor) => {
      const floorId = String(floor.id);
      const storeyKey = floor.storey
        ? `storey:${floor.storey}`
        : `floor:${floor.id}`;
      const floorVisible = floor.visible !== false;
      const floorItemDefinitions = items
        .filter((item) => String(item.floorId) === floorId)
        .map((item, index) => ({
          item,
          id: FloorPlanVisibilityState.itemVisibilityId(item, index),
        }));
      const roomNodes = rooms
        .filter((room) => String(room.floorId) === floorId)
        .map((room) => {
          const node = this.leaf(
            `room:${room.id}`,
            "room",
            floorVisible && room.visible !== false,
            "plan",
            room.label || room.id,
          );
          node.roomId = String(room.id);
          node.itemIds = floorItemDefinitions
            .filter(({ item }) => String(item.sourceRoomId) === String(room.id))
            .map(({ id }) => id);
          return node;
        });
      const itemTypeCounts = new Map();
      const floorItemNodes = [
        ...floorItemDefinitions.map(({ item, id }) => {
          const type = item.type || "Item";
          const typeIndex = (itemTypeCounts.get(type) ?? 0) + 1;
          itemTypeCounts.set(type, typeIndex);
          const node = this.leaf(
            id,
            "item",
            floorVisible && item.visible !== false,
            "plan",
            item.label || item.id || `${type}-${typeIndex}`,
          );
          node.floorId = floorId;
          node.domainId = item.id;
          return node;
        }),
      ];
      floorItemNodes.push(
        ...slabs
          .filter((slab) => String(slab.floorId) === floorId)
          .map((slab) =>
            this.leaf(
              `slab:${slab.key}`,
              "slab",
              floorVisible && slab.visible !== false,
              "3d",
              slab.label || slab.key,
            ),
          ),
      );
      const floorLabel = floor.label || floorId;
      const floorSortLabel = floor.storey
        ? `${floor.storey} - ${floorLabel}`
        : floorLabel;
      const floorItems = floorItemNodes.length
        ? {
            ...this.group(
              `items:${floorId}`,
              "floor-items",
              floorItemNodes,
            ),
            floorId,
            label: floorLabel,
          }
        : null;
      const floorNode = {
        ...this.group(`floor-group:${floorId}`, "floor", roomNodes),
        floorId,
        label: floorLabel,
        sortLabel: floorSortLabel,
        storeyMaxElevation: storeyMaxElevations.get(storeyKey) ?? 0,
      };
      return { floorNode, floorItems };
    });
    const floorNodes = floorEntries.map(({ floorNode }) => floorNode);
    const floorItemGroups = floorEntries
      .map(({ floorItems }) => floorItems)
      .filter(Boolean);
    const itemsNode = floorItemGroups.length
      ? this.group("items-root", "items", floorItemGroups)
      : null;
    const roomsNode = floorNodes.length
      ? this.group("rooms-root", "rooms", floorNodes)
      : null;

    const terrainNode = this.group("terrain", "terrain", [
      this.leaf("terrain:surface", "surface", Boolean(terrain)),
      this.group("terrain:items", "terrain-items", [
        this.group(
          "terrain:paths",
          "paths",
          paths.map((path) =>
            this.leaf(`path:${path.id}`, "path", path.visible !== false),
          ),
        ),
        this.group(
          "terrain:walls",
          "walls",
          walls.map((wall) =>
            this.leaf(`wall:${wall.id}`, "wall", wall.visible !== false),
          ),
        ),
      ]),
    ]);
    const stairsNode = this.group(
      "stairs",
      "stairs",
      stairs.map((entry) => {
        const stair = entry.stair ?? entry;
        return this.leaf(`stair:${entry.id}`, "stair", stair.visible !== false);
      }),
    );
    const roofsNode = this.group(
      "roofs",
      "roofs",
      roofs.map((roof) =>
        this.leaf(`roof:${roof.id}`, "roof", roof.visible !== false),
      ),
    );

    return this.freezeTree(this.group("all", "all", [
      ...(roomsNode ? [roomsNode] : []),
      ...(itemsNode ? [itemsNode] : []),
      terrainNode,
      stairsNode,
      roofsNode,
    ]));
  },

  descendants(node) {
    return node.type === "element"
      ? [node]
      : node.children.flatMap((child) => this.descendants(child));
  },

  aggregateElements(node) {
    const elements = this.descendants(node);
    if (node.aggregate === "floors")
      return elements.filter((element) => element.kind === "floor");
    if (node.aggregate === "plan")
      return elements.filter((element) => element.view === "plan");
    return elements;
  },

  status(node) {
    const elements =
      node.type === "element" ? [node] : this.aggregateElements(node);
    const visible = elements.filter((element) => element.checked).length;
    return {
      checked: elements.length > 0 && visible === elements.length,
      indeterminate: visible > 0 && visible < elements.length,
    };
  },

  roomItemsStatus(tree, roomId) {
    const room = this.find(tree, `room:${roomId}`);
    const items = (room?.itemIds ?? [])
      .map((id) => this.find(tree, id))
      .filter(Boolean);
    const visible = items.filter((item) => item.checked).length;
    return {
      checked: items.length > 0 && visible === items.length,
      indeterminate: visible > 0 && visible < items.length,
      disabled: items.length === 0,
    };
  },

  roomGroupItemIds(tree, groupId) {
    const group = this.find(tree, groupId);
    if (!group) return [];
    return [...new Set(
      this.descendants(group)
        .filter((node) => node.kind === "room")
        .flatMap((room) => room.itemIds ?? []),
    )];
  },

  roomGroupItemsStatus(tree, groupId) {
    const items = this.roomGroupItemIds(tree, groupId)
      .map((id) => this.find(tree, id))
      .filter(Boolean);
    const visible = items.filter((item) => item.checked).length;
    return {
      checked: items.length > 0 && visible === items.length,
      indeterminate: visible > 0 && visible < items.length,
      disabled: items.length === 0,
    };
  },

  setRoomGroupItemsChecked(tree, groupId, checked) {
    const itemIds = this.roomGroupItemIds(tree, groupId);
    if (!itemIds.length) return tree;
    return this.freezeTree(
      this.updateTargets(tree, new Set(itemIds), Boolean(checked)),
    );
  },

  setRoomItemsChecked(tree, roomId, checked) {
    const room = this.find(tree, `room:${roomId}`);
    if (!room?.itemIds?.length) return tree;
    return this.freezeTree(
      this.updateTargets(tree, new Set(room.itemIds), Boolean(checked)),
    );
  },

  updateNode(node, id, checked) {
    if (node.id === id) {
      if (node.type === "element") return { ...node, checked };
      const targets = new Set(
        (node.kind === "storeys" || node.kind === "storey"
          ? this.descendants(node)
          : this.aggregateElements(node)
        ).map((entry) => entry.id),
      );
      return {
        ...node,
        children: node.children.map((child) => this.updateTargets(child, targets, checked)),
      };
    }
    if (node.type === "element") return node;
    const children = node.children.map((child) => this.updateNode(child, id, checked));
    return children.some((child, index) => child !== node.children[index])
      ? { ...node, children }
      : node;
  },

  updateTargets(node, targets, checked) {
    if (node.type === "element")
      return targets.has(node.id) ? { ...node, checked } : node;
    const children = node.children.map((child) => this.updateTargets(child, targets, checked));
    return children.some((child, index) => child !== node.children[index])
      ? { ...node, children }
      : node;
  },

  setChecked(tree, id, checked) {
    return this.freezeTree(this.updateNode(tree, id, Boolean(checked)));
  },

  find(node, id) {
    if (node.id === id) return node;
    if (node.type === "element") return null;
    for (const child of node.children) {
      const found = this.find(child, id);
      if (found) return found;
    }
    return null;
  },
};

window.FloorPlanVisibilityControlsV2 = FloorPlanVisibilityControlsV2;
