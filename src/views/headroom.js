// Render precomputed regions; visibility affects presentation only.
const FloorPlanHeadroomView = {
  colors: [
    "rgba(240, 140, 35, 0.14)",
    "rgba(245, 220, 70, 0.28)",
    "rgba(185, 195, 75, 0.24)",
    "rgba(255, 255, 255, 0.35)",
    "rgba(45, 125, 220, 0.22)",
    "rgba(115, 75, 190, 0.28)",
  ],
  rangeLabel(range) {
    if (!range) return null;
    const format = (value) =>
      (Math.round(value * 100) / 100).toLocaleString("pt-BR");
    const min = format(range.min),
      max = format(range.max);
    return min === max ? `${min} m` : `${min}–${max} m`;
  },
  presentationResult(plan, result) {
    const cutters = (plan.activeStairHeadroomRegions ?? []).flatMap(
      (region) => region.covered.polygons,
    );
    return cutters.length
      ? FloorPlanHeadroomAnalysis.subtractRegions(result, cutters)
      : result;
  },

  updateStairRegions(plan) {
    for (const room of plan.roomElements ?? []) {
      const result = plan.headroomResults?.get(room.dataset.id);
      if (!result) continue;
      for (const svg of room.querySelectorAll?.(":scope > .headroom-zone") ??
        []) {
        svg.replaceChildren();
        this.appendBands(plan, svg, this.presentationResult(plan, result), {
          colors: this.colors,
          label: room.dataset.label,
        });
      }
    }
  },

  appendBands(plan, svg, result, { colors, label, allLabels = false }) {
    const annotations = [];
    result.bands.forEach(
      (
        { height, polygons: band, area: bandArea, labelPosition, heightRange },
        index,
      ) => {
        const area = index === 0 ? bandArea : result.areas[index - 1].area;
        const path = document.createElementNS(svg.namespaceURI, "path");
        path.setAttribute(
          "d",
          band
            .map(
              (polygon) =>
                `M${polygon.map((p) => `${p[0]},${p[1]}`).join("L")}Z`,
            )
            .join(" "),
        );
        path.setAttribute(
          "fill",
          index === 0 ? "rgba(210, 110, 25, 0.24)" : colors[index - 1],
        );
        const title = document.createElementNS(svg.namespaceURI, "title");
        const rangeText = this.rangeLabel(heightRange);
        title.textContent = rangeText
          ? `${label}: altura ${rangeText} — ${plan.formatMeters(bandArea)} m²`
          : index === 0
            ? `${label}: altura < 1,30 m — ${plan.formatMeters(bandArea)} m²`
            : `${label}: altura ≥ ${plan.formatMeters(height)} m — ${plan.formatMeters(area)} m²`;
        path.append(title);
        svg.append(path);
        if (
          labelPosition &&
          bandArea > 1e-6 &&
          (rangeText || allLabels || height < 3.1)
        ) {
          const text =
            rangeText ??
            (allLabels && height === 0
              ? "1,3−"
              : `${height.toLocaleString("pt-BR")}+`);
          const width = text.length * 0.09;
          // Labels use a 0.14 m font. Narrow adjacent bands still keep their
          // colors and descriptions, but must not print text over another label.
          if (
            annotations.some(
              (other) =>
                Math.abs(labelPosition[0] - other.x) <
                  (width + other.width) / 2 + 0.04 &&
                Math.abs(labelPosition[1] - other.y) < 0.18,
            )
          )
            return;
          annotations.push({ x: labelPosition[0], y: labelPosition[1], width });
          const annotation = document.createElementNS(svg.namespaceURI, "text");
          annotation.setAttribute("class", "headroom-height-label");
          annotation.setAttribute("x", labelPosition[0]);
          annotation.setAttribute("y", labelPosition[1]);
          annotation.textContent = text;
          svg.append(annotation);
        }
      },
    );
  },

  render(
    plan,
    {
      results = plan.headroomResults,
      enabled = (id) => FloorPlanHeadroom.enabled(plan, id),
      colors = this.colors,
    } = {},
  ) {
    const legend = document.querySelector("#comfort-legend");
    if (legend)
      legend.hidden =
        !plan.roomElements.some((room) => enabled(room.dataset.id)) &&
        !plan.root.querySelector(".stair-headroom-zone:not(.layer-hidden)");
    for (const room of plan.roomElements) {
      room.querySelectorAll(":scope > .headroom-zone").forEach((element) => {
        element.remove();
      });
      const result = results?.get(room.dataset.id);
      if (!result) continue;
      room.comfortAreas = result.areas;
      if (!enabled(room.dataset.id)) continue;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "headroom-zone");
      svg.setAttribute("aria-label", `Altura livre — ${room.dataset.label}`);
      svg.setAttribute(
        "viewBox",
        `${room.x0()} ${room.y0()} ${room.w()} ${room.l()}`,
      );
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("overflow", "hidden");
      this.appendBands(plan, svg, this.presentationResult(plan, result), {
        colors,
        label: room.dataset.label,
      });
      room.append(svg);
    }
  },
};

window.FloorPlanHeadroomView = FloorPlanHeadroomView;
