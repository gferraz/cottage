const FloorPlanVisibilityControls = {
  hideControl(control, selector, { hideInput = false } = {}) {
    if (hideInput) control.hidden = true;
    control.closest(selector)?.toggleAttribute("hidden", true);
  },

  bind(plan) {
    if (plan.multiFloorSwitch) {
      this.hideControl(plan.multiFloorSwitch, ".visibility-switch", {
        hideInput: true,
      });
      plan.multiFloorSwitch.checked = false;
      plan.multiFloorSwitch.addEventListener("change", () => {
        plan.multiFloorMode = plan.multiFloorSwitch.checked;
        plan.renderMultiFloorUnderlay();
      });
    }
    if (plan.headroomSwitch) {
      plan.headroomSwitch.checked = false;
      plan.root.classList.add("hide-headroom");
      plan.headroomSwitch.addEventListener("change", () => {
        if (!plan.headroomSwitch.checked) {
          plan.headroomRequest = (plan.headroomRequest ?? 0) + 1;
          plan.root.classList.add("hide-headroom");
          return;
        }
        if (plan.heightAnalysisReady) {
          plan.root.classList.remove("hide-headroom");
          return;
        }
        const label = plan.headroomSwitch.closest(".visibility-switch");
        const status = label?.querySelector("[data-headroom-status]");
        plan.headroomSwitch.disabled = true;
        plan.headroomSwitch.setAttribute("aria-busy", "true");
        if (status) status.textContent = "calculando…";
        const request = (plan.headroomRequest ?? 0) + 1;
        plan.headroomRequest = request;
        window.setTimeout(() => {
          if (plan.headroomRequest !== request || !plan.headroomSwitch.checked)
            return;
          try {
            plan.ensureHeightAnalysis();
            const startedAt = performance.now();
            FloorPlanHeadroomView.render(plan);
            FloorPlanStairHeadroomView.render(plan);
            FloorPlanStairHeadroomView.renderOutlines(plan);
            plan.updateLayerVisibility();
            plan.updateSummary();
            const duration = performance.now() - startedAt;
            window.FloorPlanSession?.record?.(
              "renderização das faixas de alturas",
              duration,
            );
            console.info(
              `[floor-plan timing] renderização das faixas de alturas: ${duration.toFixed(2)} ms`,
            );
            plan.root.classList.remove("hide-headroom");
          } catch (error) {
            plan.headroomSwitch.checked = false;
            plan.root.classList.add("hide-headroom");
            if (status) status.textContent = "erro ao calcular";
            window.FloorPlanBootstrap?.report?.(error, {
              title: "Falha ao calcular as faixas de alturas",
              message: error.message,
            });
          } finally {
            if (plan.headroomRequest === request) {
              plan.headroomSwitch.disabled = false;
              plan.headroomSwitch.removeAttribute("aria-busy");
            }
            if (status && status.textContent === "calculando…")
              status.textContent = "";
          }
        }, 0);
      });
    }
    if (plan.layerOptions) {
      this.hideControl(plan.layerOptions, ".layer-selector");
      plan.layerOptions.addEventListener("change", (event) => {
        plan.layerCutoff =
          event.target.value === "all"
            ? null
            : event.target.value === "above-zero"
              ? "above-zero"
              : Number(event.target.value);
        this.updateLayerVisibility(plan);
      });
    }
    if (plan.floorOptions) {
      this.hideControl(plan.floorOptions, ".floor-selector");
      plan.floorOptions.addEventListener("change", (event) => {
        const input = event.target;
        if (input.name === "floor-selection")
          this.toggleFloor(plan, input.value, input.checked);
      });
    }
  },

  updateRoofVisibility(plan) {
    plan.root.querySelectorAll(".roof-plan").forEach((roof) => {
      roof.classList.toggle(
        "roof-hidden",
        !plan.showRoofs || plan.hiddenRoofs?.has(roof.dataset.id),
      );
    });
    FloorPlanFacades.updateRoofVisibility(plan);
    this.updateVisibilityHeading(plan);
    this.updateAllVisibilityOption(plan);
  },

  roofVisible(plan, id) {
    return plan.showRoofs && !plan.hiddenRoofs?.has(id);
  },

  toggleRoofs(plan, roofs, checked) {
    return FloorPlanSession.measure("alternância de telhados", () => {
      plan.hiddenRoofs ??= new Set();
      for (const roof of roofs) {
        if (checked) plan.hiddenRoofs.delete(roof.id);
        else plan.hiddenRoofs.add(roof.id);
      }
      const allRoofs = plan.allRoofs ?? [];
      const visibleCount = allRoofs.filter(
        (roof) => !plan.hiddenRoofs.has(roof.id),
      ).length;
      plan.showRoofs = visibleCount > 0;
      const group = plan.floorOptions?.querySelector('[data-group="roofs"]');
      if (group) {
        const all = group.querySelector("summary input");
        all.checked = visibleCount === allRoofs.length;
        all.indeterminate = visibleCount > 0 && !all.checked;
        group
          .querySelectorAll(".visibility-children input")
          .forEach((input, index) => {
            input.checked = this.roofVisible(plan, allRoofs[index].id);
          });
      }
      FloorPlanSession.saveVisibility(plan);
      this.updateRoofVisibility(plan);
      plan.renderFacades(plan.facadeDefinitions);
      plan.observeFacade3D();
      return plan;
    });
  },

  updateAllVisibilityOption(plan) {
    const all = plan.floorOptions
      ?.closest(".floor-selector")
      ?.querySelector("#floor-option-all");
    if (all) {
      const floors = plan.currentConfig?.floors ?? [plan.currentConfig];
      const selected = plan.selectedFloorIds?.size ?? 0;
      const hasRoofs = (plan.allRoofs?.length ?? 0) > 0;
      const allRoofsVisible = (plan.allRoofs ?? []).every(
        (roof) => !plan.hiddenRoofs?.has(roof.id),
      );
      const stairs = plan.allStairs ?? [];
      const visibleStairs = stairs.filter(
        (stair) => !plan.hiddenStairs?.has(stair.id),
      ).length;
      const paths = (plan.allPaths ?? []).filter((path) => path.type !== "fence");
      const terrainWalls = this.terrainWalls(plan);
      const terrainSurface = Boolean(plan.currentConfig?.terrain);
      const terrainCount =
        (terrainSurface && plan.showTerrain ? 1 : 0) +
        paths.filter((path) => this.pathVisible(plan, path)).length +
        terrainWalls.filter((wall) => this.terrainWallVisible(plan, wall)).length;
      const terrainTotal =
        (terrainSurface ? 1 : 0) + paths.length + terrainWalls.length;
      const itemFloorIds = this.itemFloorIds(plan);
      const visibleItemFloors = itemFloorIds.filter((id) =>
        this.itemFloorVisible(plan, id),
      ).length;
      all.checked =
        selected === floors.length &&
        terrainCount === terrainTotal &&
        visibleItemFloors === itemFloorIds.length &&
        (!hasRoofs || (plan.showRoofs && allRoofsVisible)) &&
        visibleStairs === stairs.length;
      all.indeterminate =
        !all.checked &&
        (selected > 0 ||
          terrainCount > 0 ||
          visibleItemFloors > 0 ||
          (hasRoofs && plan.showRoofs) ||
          visibleStairs > 0);
    }
  },

  updateVisibilityHeading(plan) {
    plan.headroomSwitch
      ?.closest(".visibility-switch")
      ?.toggleAttribute("hidden", !plan.currentConfig);
  },

  updateLayerVisibility(plan) {
    return FloorPlanLayerView.updateLayerVisibility(plan);
  },

  renderMultiFloorUnderlay(plan, floorConfig = null) {
    return FloorPlanLayerView.renderMultiFloorUnderlay(plan, floorConfig);
  },

  visibleFloors(plan, config = plan.currentConfig) {
    const floors = config?.floors ?? [config];
    return floors.filter((floor) =>
      plan.selectedFloorIds
        ? plan.selectedFloorIds.has(String(floor.id))
        : plan.showAllFloors || floor.id === plan.currentFloorId,
    );
  },

  visibleStairs(plan) {
    return (plan.allStairs ?? []).filter(
      (entry) =>
        !plan.hiddenStairs?.has(entry.id) &&
        !plan.invalidRoomIds?.has(entry.id),
    );
  },

  itemFloorIds(plan) {
    return [
      ...new Set(
        (plan.allItems ?? []).map((item) => String(item.floorId ?? "")),
      ),
    ];
  },

  itemFloorVisible(plan, floorId) {
    return !plan.hiddenItemFloorIds?.has(String(floorId ?? ""));
  },

  hideItemsOutsideFloorSelection(plan) {
    const selected = plan.selectedFloorIds ?? new Set();
    plan.hiddenItemFloorIds ??= new Set();
    this.itemFloorIds(plan).forEach((id) => {
      if (!selected.has(id)) plan.hiddenItemFloorIds.add(id);
    });
  },

  pathVisible(plan, path) {
    return !plan.hiddenPaths?.has(path.id);
  },

  terrainWalls(plan) {
    return [
      ...(plan.independentWalls?.values() ?? []),
      ...(plan.allPaths ?? []).filter((path) => path.type === "fence"),
    ].filter((wall) => wall.terrainOwned || wall.type === "fence");
  },

  terrainWallVisible(plan, wall) {
    return wall.type === "fence"
      ? this.pathVisible(plan, wall) && !plan.hiddenTerrainWallIds?.has(wall.id)
      : !plan.hiddenTerrainWallIds?.has(wall.id);
  },

  updateTerrainVisibility(plan) {
    plan.terrainLayer
      ?.querySelectorAll(
        ".terrain-boundary, .terrain-point, .terrain-label, .terrain-segment, .terrain-side-label, .terrain-compass-rose",
      )
      .forEach((element) =>
        element.toggleAttribute("hidden", !plan.showTerrain),
      );
  },

  updateTerrainWallVisibility(plan) {
    const walls = this.terrainWalls(plan);
    const ids = new Set(walls.map((wall) => wall.id));
    const hidden = new Set(
      walls
        .filter((wall) => !this.terrainWallVisible(plan, wall))
        .map((wall) => wall.id),
    );
    (plan.wallElements ?? []).forEach((element) => {
      const id = element.dataset?.wallId;
      if (ids.has(id)) element.toggleAttribute("hidden", hidden.has(id));
    });
  },

  toggleTerrain(plan, checked) {
    plan.showTerrain = checked;
    this.updateTerrainVisibility(plan);
    this.updateTerrainWallVisibility(plan);
    FloorPlanSession.saveVisibility(plan);
    plan.renderFacades(plan.facadeDefinitions);
    plan.observeFacade3D();
    this.renderVisibilityOptions(plan);
  },

  toggleTerrainWalls(plan, walls, checked) {
    plan.hiddenTerrainWallIds ??= new Set();
    walls.forEach((wall) => {
      if (checked) plan.hiddenTerrainWallIds.delete(wall.id);
      else plan.hiddenTerrainWallIds.add(wall.id);
      if (wall.type === "fence") {
        plan.hiddenPaths ??= new Set();
        if (checked) plan.hiddenPaths.delete(wall.id);
        else plan.hiddenPaths.add(wall.id);
      }
    });
    this.updateTerrainWallVisibility(plan);
    FloorPlanPathView.render(plan);
    FloorPlanSession.saveVisibility(plan);
    plan.renderFacades(plan.facadeDefinitions);
    plan.observeFacade3D();
    this.renderVisibilityOptions(plan);
  },

  terrainEntryVisible(plan, entry) {
    if (entry.kind === "surface") return plan.showTerrain;
    if (entry.kind === "path") return this.pathVisible(plan, entry.path);
    return this.terrainWallVisible(plan, entry.wall);
  },

  toggleTerrainGroup(plan, checked) {
    plan.showTerrain = checked;
    plan.hiddenPaths = new Set(
      checked ? [] : (plan.allPaths ?? []).map((path) => path.id),
    );
    plan.hiddenTerrainWallIds = new Set(
      checked ? [] : this.terrainWalls(plan).map((wall) => wall.id),
    );
    this.updateTerrainVisibility(plan);
    this.updateTerrainWallVisibility(plan);
    FloorPlanPathView.render(plan);
    FloorPlanSession.saveVisibility(plan);
    plan.renderFacades(plan.facadeDefinitions);
    plan.observeFacade3D();
    this.renderVisibilityOptions(plan);
  },

  togglePaths(plan, paths, checked) {
    return FloorPlanSession.measure("alternância de caminhos", () => {
      plan.hiddenPaths ??= new Set();
      const changed = paths.filter(
        (path) => this.pathVisible(plan, path) !== checked,
      );
      for (const path of changed) {
        if (checked) plan.hiddenPaths.delete(path.id);
        else plan.hiddenPaths.add(path.id);
        if (path.type === "fence") {
          plan.hiddenTerrainWallIds ??= new Set();
          if (checked) plan.hiddenTerrainWallIds.delete(path.id);
          else plan.hiddenTerrainWallIds.add(path.id);
        }
      }
      const all = plan.floorOptions?.querySelector("#path-option-all");
      if (all) {
        const entries = plan.allPaths ?? [];
        const visible = entries.filter((path) =>
          this.pathVisible(plan, path),
        ).length;
        all.checked = visible === entries.length;
        all.indeterminate = visible > 0 && visible < entries.length;
      }
      this.updateAllVisibilityOption(plan);
      if (changed.length) {
        FloorPlanSession.saveVisibility(plan);
        FloorPlanPathView.render(plan);
        if (changed.some((path) => path.type === "fence"))
          plan.renderFacades(plan.facadeDefinitions);
        plan.observeFacade3D();
      }
      return plan;
    });
  },

  updateItemVisibility(plan) {
    (plan.itemElements ?? []).forEach((item) => {
      item.classList?.toggle(
        "item-hidden",
        !this.itemFloorVisible(plan, item.dataset?.floorId),
      );
    });
  },

  toggleItems(plan, floorIds, checked) {
    plan.hiddenItemFloorIds ??= new Set();
    floorIds.forEach((id) => {
      if (checked) plan.hiddenItemFloorIds.delete(String(id));
      else plan.hiddenItemFloorIds.add(String(id));
    });
    this.updateItemVisibility(plan);
    window.FloorPlanStairProjectionView?.update(plan);
    if (plan.currentConfig) {
      plan.renderFacades(plan.facadeDefinitions);
      plan.updateFacadeObjectVisibility();
    }
    FloorPlanSession.saveVisibility(plan);
    this.renderVisibilityOptions(plan);
  },

  toggleStairs(plan, ids, checked) {
    plan.hiddenStairs ??= new Set();
    const changed = ids.filter((id) => plan.hiddenStairs.has(id) === checked);
    if (!changed.length) return plan;
    changed.forEach((id) => {
      if (checked) plan.hiddenStairs.delete(id);
      else plan.hiddenStairs.add(id);
    });
    FloorPlanSession.saveVisibility(plan);
    return plan.renderStairVisibility();
  },

  renderVisibilityOptions(plan) {
    if (!plan.floorOptions) return;
    const collapsed = new Set(
      [
        ...(plan.collapsedVisibilityGroups ?? []),
        [...plan.floorOptions.querySelectorAll("details")]
          .filter((group) => !group.open)
          .map((group) => group.dataset.group),
      ].flat(),
    );
    plan.floorOptions.replaceChildren();
    const floors = FloorPlanModel.presentationFloors(plan);
    const selected = plan.selectedFloorIds ?? new Set();
    const roofs = plan.allRoofs ?? [];
    const stairs = plan.allStairs ?? [];
    const paths = (plan.allPaths ?? []).filter((path) => path.type !== "fence");
    const option = (text, checked, change, partial = false) => {
      const label = document.createElement("label");
      label.className = "floor-option";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = checked;
      input.indeterminate = partial;
      input.addEventListener("change", (event) => {
        event.stopPropagation();
        change(input.checked);
      });
      const caption = document.createElement("span");
      caption.textContent = text;
      label.append(input, caption);
      return label;
    };
    const group = (
      key,
      title,
      entries,
      isSelected,
      change,
      renderEntry,
      afterChildren = null,
    ) => {
      const details = document.createElement("details");
      details.className = "visibility-group";
      details.dataset.group = key;
      details.open = !collapsed.has(key);
      details.addEventListener("toggle", () => {
        plan.collapsedVisibilityGroups ??= new Set();
        if (details.open) plan.collapsedVisibilityGroups.delete(key);
        else plan.collapsedVisibilityGroups.add(key);
        FloorPlanSession.saveVisibility(plan);
      });
      const summary = document.createElement("summary");
      const count = entries.filter(isSelected).length;
      const label = option(
        title,
        count === entries.length,
        change,
        count > 0 && count < entries.length,
      );
      label.addEventListener("click", (event) => event.stopPropagation());
      summary.append(label);
      details.append(summary);
      const children = document.createElement("div");
      children.className = "visibility-children";
      entries.forEach((entry) => {
        const rendered = renderEntry(entry);
        if (rendered) children.append(rendered);
      });
      afterChildren?.(children);
      details.append(children);
      plan.floorOptions.append(details);
    };
    const itemFloorIds = this.itemFloorIds(plan);
    const terrainWalls = this.terrainWalls(plan);
    const terrainSurface = Boolean(plan.currentConfig?.terrain);
    const terrainEntries = [
      ...(terrainSurface ? [{ kind: "surface" }] : []),
      ...paths.map((path) => ({ kind: "path", path })),
      ...terrainWalls.map((wall) => ({ kind: "wall", wall })),
    ];
    const visibleItemFloors = itemFloorIds.filter((id) =>
      this.itemFloorVisible(plan, id),
    ).length;
    const visibleTerrainEntries = terrainEntries.filter((entry) =>
      this.terrainEntryVisible(plan, entry),
    ).length;
    const visibleCount =
      floors.filter((floor) => selected.has(String(floor.id))).length +
      visibleTerrainEntries +
      visibleItemFloors +
      roofs.filter((roof) => this.roofVisible(plan, roof.id)).length +
      stairs.filter((stair) => !plan.hiddenStairs?.has(stair.id)).length;
    const total =
      floors.length +
      terrainEntries.length +
      itemFloorIds.length +
      roofs.length +
      stairs.length;
    const all = option(
      "Todos",
      total > 0 && visibleCount === total,
      (checked) => this.toggleFloor(plan, "__all_floors__", checked),
      visibleCount > 0 && visibleCount < total,
    );
    all.querySelector("input").id = "floor-option-all";
    plan.floorOptions.append(all);
    if (terrainEntries.length)
      group(
        "terrain",
        "Terreno",
        terrainEntries,
        (entry) => this.terrainEntryVisible(plan, entry),
        (checked) => this.toggleTerrainGroup(plan, checked),
        (entry) => {
          if (entry.kind === "surface")
            return option(
              "Limite do terreno",
              plan.showTerrain,
              (checked) => this.toggleTerrain(plan, checked),
            );
          return null;
        },
        (children) => {
          const terrainTypeGroup = (key, title, entries, isSelected, change, renderEntry) => {
            if (!entries.length) return;
            const details = document.createElement("details");
            details.className = "visibility-group terrain-type-group";
            details.dataset.group = key;
            plan.expandedVisibilityGroups ??= new Set();
            details.open = plan.expandedVisibilityGroups.has(key);
            details.addEventListener("toggle", () => {
              if (details.open) plan.expandedVisibilityGroups.add(key);
              else plan.expandedVisibilityGroups.delete(key);
              FloorPlanSession.saveVisibility(plan);
            });
            const summary = document.createElement("summary");
            const count = entries.filter(isSelected).length;
            const label = option(
              title,
              count === entries.length,
              change,
              count > 0 && count < entries.length,
            );
            label.addEventListener("click", (event) => event.stopPropagation());
            summary.append(label);
            details.append(summary);
            const nestedChildren = document.createElement("div");
            nestedChildren.className = "visibility-children";
            entries.forEach((entry) => nestedChildren.append(renderEntry(entry)));
            details.append(nestedChildren);
            children.append(details);
          };
          terrainTypeGroup(
            "terrain-paths",
            "Caminhos",
            paths,
            (path) => this.pathVisible(plan, path),
            (checked) => this.togglePaths(plan, paths, checked),
            (path) => option(
              path.label || path.id || "Caminho",
              this.pathVisible(plan, path),
              (checked) => this.togglePaths(plan, [path], checked),
            ),
          );
          terrainTypeGroup(
            "terrain-walls",
            "Muros, plintos e cercas",
            terrainWalls,
            (wall) => this.terrainWallVisible(plan, wall),
            (checked) => this.toggleTerrainWalls(plan, terrainWalls, checked),
            (wall) => option(
              wall.label || wall.id || "Muro do terreno",
              this.terrainWallVisible(plan, wall),
              (checked) => this.toggleTerrainWalls(plan, [wall], checked),
            ),
          );
        },
      );
    const storeys = new Map();
    floors.forEach((floor) => {
      const key = floor.storey ? `storey:${floor.storey}` : `floor:${floor.id}`;
      if (!storeys.has(key)) storeys.set(key, []);
      storeys.get(key).push(floor);
    });
    storeys.forEach((entries, key) => {
      const storey = entries[0].storey;
      const title =
        storey ||
        entries[0].label ||
        entries[0].id ||
        "Pavimento";
      group(
        key,
        title,
        entries,
        (floor) => selected.has(String(floor.id)),
        (checked) => this.toggleStorey(plan, entries, checked),
        (floor) =>
          option(
            floor.label || floor.id || "Piso",
            selected.has(String(floor.id)),
            (checked) => this.toggleFloor(plan, floor.id, checked),
          ),
        (children) => {
          const floorIds = entries
            .map((floor) => String(floor.id ?? ""))
            .filter((id) => itemFloorIds.includes(id));
          if (!floorIds.length) return;
          const visible = floorIds.filter((id) =>
            this.itemFloorVisible(plan, id),
          ).length;
          children.append(
            option(
              "Itens",
              visible === floorIds.length,
              (checked) => this.toggleItems(plan, floorIds, checked),
              visible > 0 && visible < floorIds.length,
            ),
          );
        },
      );
    });
    if (stairs.length)
      group(
        "stairs",
        "Escadas",
        stairs,
        (stair) => !plan.hiddenStairs?.has(stair.id),
        (checked) =>
          this.toggleStairs(
            plan,
            stairs.map((stair) => stair.id),
            checked,
          ),
        (stair) =>
          option(
            stair.stair.label || stair.id || "Escada",
            !plan.hiddenStairs?.has(stair.id),
            (checked) => this.toggleStairs(plan, [stair.id], checked),
          ),
      );
    if (roofs.length)
      group(
        "roofs",
        "Telhados",
        roofs,
        (roof) => this.roofVisible(plan, roof.id),
        (checked) => this.toggleRoofs(plan, roofs, checked),
        (roof) =>
          option(
            roof.label || roof.id || "Telhado",
            this.roofVisible(plan, roof.id),
            (checked) => this.toggleRoofs(plan, [roof], checked),
          ),
      );
    plan.floorOptions
      .closest(".floor-selector")
      ?.toggleAttribute("hidden", total === 0);
  },

  toggleFloor(plan, id, checked) {
    return FloorPlanSession.toggleFloor(plan, id, checked);
  },

  toggleStorey(plan, floors, checked) {
    const selected = new Set(
      plan.visibleFloors().map((floor) => String(floor.id)),
    );
    const itemFloorIds = floors
      .map((floor) => String(floor.id ?? ""))
      .filter((id) => this.itemFloorIds(plan).includes(id));
    plan.hiddenItemFloorIds ??= new Set();
    floors.forEach((floor) => {
      const id = String(floor.id);
      if (checked) selected.add(id);
      else selected.delete(id);
    });
    itemFloorIds.forEach((id) => {
      if (checked) plan.hiddenItemFloorIds.delete(id);
      else plan.hiddenItemFloorIds.add(id);
    });
    return FloorPlanSession.setFloorSelection(plan, selected);
  },

  resetVisibility(plan) {
    plan.collapsedVisibilityGroups = new Set();
    plan.expandedVisibilityGroups = new Set();
    plan.collapsedProjectionDetails = new Set();
    const floors = plan.currentConfig.floors ?? [plan.currentConfig];
    plan.selectedFloorIds = new Set(
      floors
        .filter((floor) => floor.visible !== false)
        .map((floor) => String(floor.id)),
    );
    plan.showAllFloors = plan.selectedFloorIds.size !== 1;
    plan.showTerrain = Boolean(plan.currentConfig.terrain);
    plan.hiddenRoofs = new Set(
      plan.allRoofs
        .filter((roof) => roof.visible === false)
        .map((roof) => roof.id),
    );
    plan.showRoofs = plan.allRoofs.some(
      (roof) => !plan.hiddenRoofs.has(roof.id),
    );
    plan.hiddenStairs = new Set(
      (plan.allStairs ?? [])
        .filter((entry) => entry.stair.visible === false)
        .map((entry) => entry.id),
    );
    plan.hiddenItemFloorIds = new Set();
    this.hideItemsOutsideFloorSelection(plan);
    plan.hiddenPaths = new Set(
      (plan.allPaths ?? [])
        .filter((path) => path.visible === false)
        .map((path) => path.id),
    );
    plan.hiddenTerrainWallIds = new Set(
      this.terrainWalls(plan)
        .filter((wall) => wall.visible === false)
        .map((wall) => wall.id),
    );
    plan.hiddenSlabs = new Set(
      plan.allSlabs
        .filter((slab) => slab.visible === false)
        .map((slab) => slab.key),
    );
  },
};

window.FloorPlanVisibilityControls = FloorPlanVisibilityControls;
