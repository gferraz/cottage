const FloorPlanStairHeadroomView = {
  render(plan) {
    const candidates = (plan.stairHeadroomResults ?? []).filter((result) => {
      if (
        plan.selectedFloorIds
          ? !plan.selectedFloorIds.has(String(result.floorId))
          : !plan.showAllFloors &&
            result.floorId !== (plan.currentFloorId ?? null)
      )
        return false;
      const layers = (plan.stairConnectivity?.nodes ?? [])
        .filter((node) => node.ownerId === result.ownerId)
        .map(
          (node) =>
            plan.stairSourceLayers?.get(
              FloorPlanOverlapAnalysis.partKey(node.ownerId, node.partId),
            ) ?? 0,
        );
      return this.isVisible(0, layers);
    });
    plan.stairHeadroomRegions = FloorPlanStairHeadroom.presentationRegions(
      candidates,
      window.FloorPlanStairProjectionView?.floors(plan) ?? [],
    );
    for (const [index, result] of plan.stairHeadroomRegions.entries()) {
      const sourceLayers = (plan.stairConnectivity?.nodes ?? [])
        .filter((node) => node.ownerId === result.ownerId)
        .map(
          (node) =>
            plan.stairSourceLayers?.get(
              FloorPlanOverlapAnalysis.partKey(node.ownerId, node.partId),
            ) ?? 0,
        );
      if (!plan.hiddenStairs?.has(result.ownerId))
        plan.maxLayer = Math.max(plan.maxLayer, ...sourceLayers);
      const parts = result.parts;
      const x = Math.min(...parts.map((p) => p.x)),
        y = Math.min(...parts.map((p) => p.y));
      const w = Math.max(...parts.map((p) => p.x + p.w)) - x;
      const l = Math.max(...parts.map((p) => p.y + p.l)) - y;
      const element = plan.add({
        pos: [x, y, result.floorZ],
        size: [w, l, 0],
        classes: "stair-headroom-zone",
        showLabel: false,
      });
      element.dataset.stairHeadroomOwner = result.ownerId;
      element.dataset.stairHeadroomIndex = String(index);
      element.dataset.floorId = result.floorId ?? "";
      element.setAttribute("aria-label", "Altura livre sob a escada");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", `${x} ${y} ${w} ${l}`);
      svg.setAttribute("preserveAspectRatio", "none");
      FloorPlanHeadroomView.appendBands(plan, svg, result, {
        colors: FloorPlanHeadroomView.colors,
        label: "Sob a escada",
        allLabels: true,
      });
      element.append(svg);
    }
  },

  renderOutlines(plan) {
    plan.root
      .querySelectorAll(".stair-step-outline-overlay")
      .forEach((element) => element.remove());
    const floors = window.FloorPlanStairProjectionView?.floors(plan) ?? [];
    const stairParts = (plan.visibleStairs?.() ?? []).flatMap(
      (entry) => plan.getRoomGeometry(entry.id).normalizedParts,
    );
    let overlayIndex = 0;
    for (const stairElement of plan.stairElements ?? []) {
      if (stairElement.dataset.kind !== "stair") continue;
      const parts = plan.getRoomGeometry(
        stairElement.dataset.id,
      ).normalizedParts;
      for (const [partIndex, part] of parts.entries()) {
        if (
          part.type !== "solid-flared" &&
          !["left", "right", "both"].includes(part.handrails)
        )
          continue;
        const visiblePolygons = FloorPlanStairProjection.visiblePolygons(
          part,
          floors,
          stairParts,
        );
        if (!visiblePolygons.length) continue;
        const overlay = plan.add({
          pos: [part.x, part.y, part.z0],
          size: [part.w, part.l, 0],
          classes: "stair-step-outline-overlay",
          showLabel: false,
          visible: !plan.hiddenStairs?.has(stairElement.dataset.id),
        });
        overlay.stairProjectionTarget =
          stairElement.geometryParts.find((entry) => entry.id === part.id)
            ?.element ?? stairElement;
        const layer = Number(stairElement.dataset.layer ?? 0);
        overlay.dataset.layer = String(layer);
        overlay.style.setProperty("--layer", layer);
        overlay.classList.toggle(
          "layer-hidden",
          !FloorPlanLayers.isLayerVisible(layer, plan.layerCutoff),
        );
        overlay.style.clipPath = overlay.stairProjectionTarget.style.clipPath;
        overlay.dataset.stairOutlineOwner = stairElement.dataset.id;
        overlay.dataset.floorId = stairElement.dataset.floorId ?? "";
        const svg = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "svg",
        );
        svg.setAttribute("viewBox", `${part.x} ${part.y} ${part.w} ${part.l}`);
        svg.setAttribute("preserveAspectRatio", "none");
        const defs = document.createElementNS(svg.namespaceURI, "defs");
        const clip = document.createElementNS(svg.namespaceURI, "clipPath");
        clip.id = `stair-overlay-clip-${overlayIndex++}-${partIndex}`;
        clip.setAttribute("clipPathUnits", "userSpaceOnUse");
        const clipPath = document.createElementNS(svg.namespaceURI, "path");
        clipPath.setAttribute(
          "d",
          visiblePolygons
            .map(
              (polygon) =>
                `M${polygon.map(([x, y]) => `${x},${y}`).join("L")}Z`,
            )
            .join(" "),
        );
        clip.append(clipPath);
        defs.append(clip);
        svg.append(defs);
        const outlines = document.createElementNS(svg.namespaceURI, "g");
        outlines.setAttribute("fill", "none");
        outlines.setAttribute("clip-path", `url(#${clip.id})`);
        if (part.type === "solid-flared") {
          outlines.setAttribute("stroke", "#28323c");
          outlines.setAttribute("stroke-opacity", ".42");
          outlines.setAttribute("stroke-width", "0.018");
          const horizontal = part.stairAxis === "horizontal";
          const increasing =
            (part.stairDirection !== "reverse") === (part.stairRise !== "down");
          const omittedEdge = horizontal
            ? increasing
              ? 1
              : 3
            : increasing
              ? 2
              : 0;
          for (const box of FloorPlanGeometry.stairBoxes(part).slice(1)) {
            const corners = [
              [box.x, box.y],
              [box.x + box.w, box.y],
              [box.x + box.w, box.y + box.l],
              [box.x, box.y + box.l],
            ];
            for (let edge = 0; edge < corners.length; edge += 1) {
              if (edge === omittedEdge) continue;
              const from = corners[edge],
                to = corners[(edge + 1) % corners.length];
              const line = document.createElementNS(svg.namespaceURI, "path");
              line.setAttribute(
                "d",
                `M${from[0]},${from[1]}L${to[0]},${to[1]}`,
              );
              outlines.append(line);
            }
          }
        }
        if (["left", "right", "both"].includes(part.handrails)) {
          const horizontal = part.stairAxis === "horizontal";
          const run = horizontal ? part.w : part.l;
          const cross = horizontal ? part.l : part.w;
          const direction =
            (part.stairDirection !== "reverse") === (part.stairRise !== "down")
              ? 1
              : -1;
          const inset = Math.min(0.08, cross * 0.1);
          const sides = horizontal
            ? [part.y + inset, part.y + part.l - inset]
            : [part.x + inset, part.x + part.w - inset];
          const leftIndex = horizontal
            ? direction > 0
              ? 1
              : 0
            : direction > 0
              ? 0
              : 1;
          const sideIndexes =
            part.handrails === "both"
              ? [0, 1]
              : [part.handrails === "left" ? leftIndex : 1 - leftIndex];
          const railColor = plan.themeColor(
            part.colors?.handrail ?? part.colors?.railing ?? "#f5f2e9",
          );
          for (const sideIndex of sideIndexes) {
            const side = sides[sideIndex];
            const from = horizontal
              ? [part.x + (direction > 0 ? 0 : run), side]
              : [side, part.y + (direction > 0 ? 0 : run)];
            const to = horizontal
              ? [part.x + (direction > 0 ? run : 0), side]
              : [side, part.y + (direction > 0 ? run : 0)];
            for (const [color, width] of [
              ["#777", "0.07"],
              [railColor, "0.04"],
            ]) {
              const line = document.createElementNS(svg.namespaceURI, "path");
              line.setAttribute(
                "d",
                `M${from[0]},${from[1]}L${to[0]},${to[1]}`,
              );
              line.setAttribute("stroke", color);
              line.setAttribute("stroke-width", width);
              line.setAttribute("stroke-linecap", "round");
              outlines.append(line);
            }
          }
        }
        svg.append(outlines);
        overlay.append(svg);
      }
    }
  },

  isVisible(cutoff, sourceLayers) {
    return (
      cutoff === 0 &&
      sourceLayers.length > 0 &&
      sourceLayers.every((layer) => layer > 0)
    );
  },

  updateVisibility(plan) {
    const nodes = plan.stairConnectivity?.nodes ?? [];
    let anyVisible = false;
    const activeRegions = [];
    plan.root.querySelectorAll(".stair-headroom-zone").forEach((element) => {
      const ownerId = element.dataset.stairHeadroomOwner;
      const sourceNodes = nodes.filter((node) => node.ownerId === ownerId);
      const rooms = [
        ...plan.roomElements,
        ...(plan.stairElements ?? []),
      ].filter((room) => room.dataset.id === ownerId);
      const layers = sourceNodes.map((node) => {
        const renderedParts = rooms.flatMap((room) =>
          room.geometryParts
            .filter((part) => part.id === node.partId)
            .map((part) => part.element ?? room),
        );
        // A source on another floor still uses its prepared layer policy.
        return renderedParts.length
          ? Math.min(
              ...renderedParts.map((part) => Number(part.dataset.layer ?? 0)),
            )
          : (plan.stairSourceLayers?.get(
              FloorPlanOverlapAnalysis.partKey(ownerId, node.partId),
            ) ?? 0);
      });
      const visible =
        !plan.hiddenStairs?.has(ownerId) &&
        this.isVisible(plan.layerCutoff, layers);
      const result =
        plan.stairHeadroomRegions?.[Number(element.dataset.stairHeadroomIndex)];
      if (visible && result) activeRegions.push(result);
      anyVisible ||= visible;
      element.classList.toggle("layer-hidden", !visible);
    });
    plan.activeStairHeadroomRegions = activeRegions;
    window.FloorPlanHeadroomView?.updateStairRegions(plan);
    const legend = plan.root.ownerDocument?.querySelector("#comfort-legend");
    if (legend)
      legend.hidden = !anyVisible && !plan.root.querySelector(".headroom-zone");
  },
};
window.FloorPlanStairHeadroomView = FloorPlanStairHeadroomView;
