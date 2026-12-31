const FloorPlanViewRendering = {
  addRooms(rooms, options) {
    let pending = [...rooms];
    while (pending.length > 0) {
      const next = [];
      let added = 0;
      pending.forEach((room) => {
        try {
          this.addRoom(room, options);
          added += 1;
        } catch (error) {
          if (
            error.message.startsWith("Unknown room reference:") ||
            error.message.startsWith("Unknown room reference")
          ) {
            next.push(room);
          } else {
            this.errors.push({
              category: "room",
              id: room.id,
              opening: room,
              message: error.message,
            });
          }
        }
      });
      if (added === 0) {
        next.forEach((room) => {
          this.errors.push({
            category: "room",
            id: room.id,
            opening: room,
            message:
              "Não foi possível resolver as referências geométricas do cômodo",
          });
        });
        break;
      }
      pending = next;
    }
  },

  renderPlanFloors(config, selectedFloor) {
    const floors = this.selectedFloorIds
      ? this.visibleFloors(config)
      : this.showAllFloors
        ? (config.floors ?? [config])
        : [selectedFloor];
    // Keep stair geometry in the DOM while hidden so a toggle can preserve
    // the rest of the floor presentation.
    const stairs = this.allStairs ?? this.visibleStairs();
    const renderFloors = [...floors];
    for (const entry of stairs) {
      const floor =
        entry.floor ??
        (config.floors ?? [config]).find(
          (floor) => (floor.id ?? null) === (entry.floorId ?? null),
        );
      if (floor && !renderFloors.includes(floor)) renderFloors.push(floor);
    }
    const keys = [
      "roomElements",
      "stairElements",
      "itemElements",
      "openings",
      "windows",
    ];
    const combined = Object.fromEntries(keys.map((key) => [key, []]));
    const collisionErrors = [];
    const originalFloorId = this.currentFloorId;
    const originalHeight = this.currentFloorHeight;
    const originalX = this.currentFloorX;
    const originalY = this.currentFloorY;
    this.projectedStairIds = new Set();
    this.visibleStairOwnerIds = new Set(
      (this.allStairs ?? []).map((entry) => entry.id),
    );
    try {
      for (const floorConfig of renderFloors) {
        const floorVisible = floors.includes(floorConfig);
        this.currentFloorId = floorConfig.id || null;
        this.currentFloorHeight = Number(floorConfig.z0 ?? 0);
        this.currentFloorX = this.resolve(floorConfig.x0 ?? 0);
        this.currentFloorY = this.resolve(floorConfig.y0 ?? 0);
        keys.forEach((key) => {
          this[key] = [];
        });
        const invalidRoomIds = this.invalidRoomIds ?? new Set();
        const validRooms = (
          floorVisible ? (floorConfig.rooms ?? []) : []
        ).filter(
          (room) =>
            room.id &&
            this.roomDefinitions.get(room.id) === room &&
            !invalidRoomIds.has(room.id),
        );
        FloorPlanViewRendering.addRooms.call(this, validRooms, {
          updateLayers: false,
          updateSummary: false,
        });
        stairs
          .filter(
            (entry) => (entry.floorId ?? null) === (floorConfig.id ?? null),
          )
          .filter((entry) => !invalidRoomIds.has(entry.id))
          .forEach((entry) => {
            this.addRoom({
              ...entry.stair,
              firstClassStair: true,
              derived: !floorVisible,
              visible: !this.hiddenStairs?.has(entry.id),
            }, { updateLayers: false, updateSummary: false });
          });
        if (floorVisible && !this.showAllFloors)
          this.addSpanningStairs(config, floorConfig);
        // Walls read the room layers before the item overlay graph is applied.
        // The session applies visibility once after merging all visible floors.
        this.updateOverlaps({ updateVisibility: false });
        this.renderWallsForFloor(floorConfig, { stairsOnly: !floorVisible });
        if (!floorVisible) {
          this.stairElements.forEach((entry) => {
            if (entry.dataset) entry.dataset.floorId = floorConfig.id || "";
          });
          combined.stairElements.push(...this.stairElements);
          collisionErrors.push(
            ...this.errors.filter((error) =>
              ["collision", "overlap"].includes(error.category),
            ),
          );
          continue;
        }
        this.addVisibleVerticalOpenings(config, floorConfig);
        const validZoneIds = this.validZoneIds ?? new Set();
        this.addZones(
          this.visibleZones(
            this.showAllFloors ? { ...config, zones: [] } : config,
            floorConfig,
          ).filter((zone) => validZoneIds.has(zone.id)),
        );
        FloorPlanItems.items(this, floorConfig).forEach((item, index) => {
          try {
            this.addItem(item);
          } catch (error) {
            this.errors.push({
              index,
              opening: item,
              category: "item",
              message: error.message,
            });
          }
        });
        this.updateOverlaps({ updateVisibility: false });
        FloorPlanOpenings.forFloor(this, floorConfig).forEach(
          (opening, index) => {
            if (this.isVerticalOpening(opening)) return;
            try {
              this.addOpening(opening);
            } catch (error) {
              this.errors.push({
                index,
                opening,
                category:
                  opening.type === "door"
                    ? "door"
                    : opening.type === "window"
                      ? "window"
                      : "opening",
                message: error.message,
              });
            }
          },
        );
        keys.forEach((key) => {
          this[key].forEach((entry) => {
            if (entry.dataset) entry.dataset.floorId = floorConfig.id || "";
          });
          combined[key].push(...this[key]);
        });
        collisionErrors.push(
          ...this.errors.filter((error) =>
            ["collision", "overlap"].includes(error.category),
          ),
        );
      }
      keys.forEach((key) => {
        this[key] = combined[key];
      });
      FloorPlanVisibilityControls.updateItemVisibility(this);
      this.errors = [
        ...this.errors.filter(
          (error) => !["collision", "overlap"].includes(error.category),
        ),
        ...collisionErrors,
      ];
      if (this.showAllFloors && config.floors) {
        this.addZones(
          (config.zones ?? []).filter((zone) =>
            this.validZoneIds?.has(zone.id),
          ),
        );
      }
      // Per-floor passes happen before their elements are merged. Reconcile
      // roof and annotation layers with the final set of projected stairs.
      this.syncOverlayLayers();
    } finally {
      this.currentFloorId = originalFloorId;
      this.currentFloorHeight = originalHeight;
      this.currentFloorX = originalX;
      this.currentFloorY = originalY;
      delete this.projectedStairIds;
      delete this.visibleStairOwnerIds;
    }
    FloorPlanWallView.renderIndependentWalls(this);
  },

  renderWallsForFloor(floorConfig, { stairsOnly = false, wallIds = null } = {}) {
    const visibleStairs = this.visibleStairs();
    const visibleStairIds = new Set(visibleStairs.map((stair) => stair.id));
    const visibleStairPartIds = new Set(
      visibleStairs.flatMap((stair) =>
        this.getRoomGeometry(stair.id).normalizedParts.map((part) => part.id),
      ),
    );
    const roomIds = new Set([
      ...(stairsOnly ? [] : (floorConfig.rooms ?? [])).map((room) => room.id),
      ...this.visibleStairs()
        .filter((stair) => (stair.floorId ?? null) === (floorConfig.id ?? null))
        .map((stair) => stair.id),
    ]);
    const roofs = FloorPlanWalls.roofLimits(this, this.currentConfig);
    this.walls.forEach((wall) => {
      if (wallIds && !wallIds.has(wall.id)) return;
      if (wall.sourceRoomIds.every((id) => this.hiddenStairs?.has(id))) return;
      const belongsToFloor = wall.sourceRoomIds.some((roomId) =>
        roomIds.has(roomId),
      );
      const ownFloor =
        belongsToFloor && wall.pos[2] >= Number(floorConfig.z0 ?? 0) - 1e-9;
      if (stairsOnly && !ownFloor) return;
      const stairWall = wall.sourceRoomIds.some((id) =>
        visibleStairIds.has(id),
      );
      if (stairWall && !ownFloor) return;
      const sourceFloors = wall.sourceRoomIds
        .map((id) => this.roomFloorConfigs?.get(id)?.id)
        .filter(Boolean);
      if (
        !ownFloor &&
        !stairWall &&
        sourceFloors.length &&
        (!sourceFloors.includes(floorConfig.id) ||
          !sourceFloors.some((id) =>
            FloorPlanMetrics.floorsOverlap(this, id, floorConfig.id),
          ))
      )
        return;
      if (
        !stairWall &&
        !this.showAllFloors &&
        !FloorPlanMetrics.wallOverlapsFloor(this, wall, floorConfig.id)
      )
        return;
      const parts = ownFloor
        ? [wall]
        : this.showAllFloors
          ? []
          : FloorPlanWalls.spanningPlanParts(
              wall,
              Number(floorConfig.z0 ?? 0),
              roofs,
            );
      if (wall.bayFace && wall.axis === "path" && ownFloor) {
        const length = Math.hypot(
          wall.to[0] - wall.from[0],
          wall.to[1] - wall.from[1],
        );
        const element = this.add({
          pos: [wall.from[0], wall.from[1] - wall.thickness / 2],
          size: [length, wall.thickness],
          classes: "plan-wall",
          color: wall.color,
        });
        element.dataset.id = wall.id;
        element.sourceRoomIds = wall.sourceRoomIds;
        FloorPlanStairProjectionView.register(element, {
          role: "wall",
          roomFloor: true,
          occludes: true,
          elevation: Number(floorConfig.z0 ?? 0),
        });
        element.style.transformOrigin = `0 calc(${wall.thickness / 2} * var(--m))`;
        element.style.transform = `rotate(${Math.atan2(wall.to[1] - wall.from[1], wall.to[0] - wall.from[0])}rad)`;
        return;
      }
      parts
        .flatMap((part) =>
          FloorPlanWalls.planPartsOutsideStairs(
            part,
            wall,
            visibleStairPartIds,
          ),
        )
        .forEach((part) => {
          const element = this.add({
            id: wall.id,
            title: `Parede: ${wall.id}`,
            color: wall.color,
            pos: part.pos,
            size: part.size,
            classes: `plan-wall${wall.state === "virtual" ? " plan-wall-virtual" : ""}`,
          });
          if (element) {
            element.dataset.id = wall.id;
            element.sourceRoomIds = wall.sourceRoomIds;
            if (wall.state !== "virtual")
              FloorPlanStairProjectionView.register(element, {
                role: "wall",
                roomFloor: true,
                occludes: true,
                elevation: Number(floorConfig.z0 ?? 0),
              });
            const sourceLayers = [
              ...this.roomElements,
              ...(this.stairElements ?? []),
            ]
              .filter(
                (room) =>
                  !room.classList?.contains?.("plan-hidden") &&
                  wall.sourceRoomIds.includes(room.dataset.id),
              )
              .map((room) => Number(room.dataset.layer ?? 0));
            const layer = sourceLayers.length ? Math.min(...sourceLayers) : 0;
            element.dataset.layer = String(layer);
            element.style.setProperty("--layer", layer);
          }
        });
    });
  },
};

window.FloorPlanViewRendering = FloorPlanViewRendering;
