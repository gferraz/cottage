const FloorPlanExportControls = {
  bind(plan) {
    if (plan.downloadButton)
      plan.downloadButton.addEventListener("click", () => plan.downloadHtml());
    if (plan.markdownButton)
      plan.markdownButton.addEventListener("click", () =>
        plan.downloadMarkdown(),
      );
    if (plan.dxfButton)
      plan.dxfButton.addEventListener("click", () =>
        FloorPlanExport.downloadDxf(plan),
      );
    if (plan.svgButton)
      plan.svgButton.addEventListener("click", () =>
        FloorPlanTextExport.downloadPlanSvg(plan),
      );
    this.setVisible(plan, false);
  },

  setVisible(plan, visible) {
    [
      plan.downloadButton,
      plan.markdownButton,
      plan.svgButton,
      plan.dxfButton,
    ].forEach((button) => {
      if (button) button.hidden = !visible;
    });
  },
};

window.FloorPlanExportControls = FloorPlanExportControls;
