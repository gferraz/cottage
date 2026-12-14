const FloorPlanStairProjectionView = {
  floors(plan) {
    const selected = new Set(
      (plan.visibleFloors?.() ?? []).map((floor) => floor.id ?? null),
    );
    const rooms = (plan.allRooms ?? [])
      .filter(
        (room) =>
          selected.has(room.floorId ?? null) &&
          !plan.invalidRoomIds?.has(room.id),
      )
      .map((room) => ({
        id: room.id,
        floorId: room.floorId,
        parts: plan.getRoomGeometry(room.id).normalizedParts,
      }));
    return FloorPlanStairProjection.floorRegions(rooms, plan.allSlabs ?? []);
  },

  update(plan) {
    if (
      !plan.stairElements?.some((element) => element.dataset.kind === "stair")
    )
      return;
    const floors = this.floors(plan);
    const stairParts = (plan.visibleStairs?.() ?? []).flatMap(
      (entry) => plan.getRoomGeometry(entry.id).normalizedParts,
    );
    plan.stairElements
      .filter((element) => element.dataset.kind === "stair")
      .forEach((element, index) => {
        const parts = plan.getRoomGeometry(element.dataset.id).normalizedParts;
        let visible = false;
        parts.forEach((part, partIndex) => {
          const target =
            element.geometryParts.find((entry) => entry.id === part.id)
              ?.element ?? element;
          const polygons = FloorPlanStairProjection.visiblePolygons(
            part,
            floors,
            stairParts,
          );
          visible ||= polygons.length > 0;
          target.querySelector(":scope > .stair-projection-clip")?.remove();
          if (!polygons.length) {
            target.style.clipPath = "polygon(0 0, 0 0, 0 0)";
            return;
          }
          const svg = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg",
          );
          svg.classList.add("stair-projection-clip");
          svg.setAttribute("width", "0");
          svg.setAttribute("height", "0");
          svg.setAttribute("aria-hidden", "true");
          svg.style.position = "absolute";
          const defs = document.createElementNS(svg.namespaceURI, "defs");
          const clip = document.createElementNS(svg.namespaceURI, "clipPath");
          clip.id = `stair-projection-${index}-${partIndex}`;
          clip.setAttribute("clipPathUnits", "objectBoundingBox");
          const path = document.createElementNS(svg.namespaceURI, "path");
          path.setAttribute(
            "d",
            polygons
              .map(
                (polygon) =>
                  `M${polygon
                    .map(
                      ([x, y]) =>
                        `${(x - part.x) / part.w},${(y - part.y) / part.l}`,
                    )
                    .join("L")}Z`,
              )
              .join(" "),
          );
          clip.append(path);
          defs.append(clip);
          svg.append(defs);
          target.append(svg);
          target.style.clipPath = `url(#${clip.id})`;
        });
        element.classList.toggle("stair-occluded", !visible);
      });
  },
};

window.FloorPlanStairProjectionView = FloorPlanStairProjectionView;
