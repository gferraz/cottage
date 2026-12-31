// Pure scene composition for the 2D plan. Renderers provide surfaces and
// explicit occlusion policies, while this module decides which surfaces may
// physically hide another element.
const FloorPlanPlanCompositor = {
  surfaceFromVertices(vertices, owner) {
    if (!Array.isArray(vertices) || vertices.length < 3) return null;
    const first = vertices[0];
    for (let secondIndex = 1; secondIndex < vertices.length - 1; secondIndex++) {
      const second = vertices[secondIndex];
      for (let thirdIndex = secondIndex + 1; thirdIndex < vertices.length; thirdIndex++) {
        const third = vertices[thirdIndex];
        const dx1 = second[0] - first[0];
        const dy1 = second[1] - first[1];
        const dx2 = third[0] - first[0];
        const dy2 = third[1] - first[1];
        const determinant = dx1 * dy2 - dx2 * dy1;
        if (Math.abs(determinant) < 1e-10) continue;
        const dz1 = second[2] - first[2];
        const dz2 = third[2] - first[2];
        const a = (dz1 * dy2 - dz2 * dy1) / determinant;
        const b = (dx1 * dz2 - dx2 * dz1) / determinant;
        const c = first[2] - a * first[0] - b * first[1];
        return {
          owner,
          plane: [a, b, c],
          polygon: vertices.map(([x, y]) => [x, y, 0]),
        };
      }
    }
    return null;
  },

  occludingSurfaces(entries, floorSurfaces = [], modelSurfaces = []) {
    return [
      ...floorSurfaces,
      ...modelSurfaces,
      ...entries
        .filter(
          (entry) => entry.role !== "annotation" && entry.occludes === true,
        )
        .flatMap((entry) => entry.footprints ?? []),
    ];
  },

  exposedSurfaces(surfaces, scene) {
    const geometry = FloorPlanGeometryOperations;
    const bounds = (polygon) => {
      const xs = polygon.map(([x]) => x);
      const ys = polygon.map(([, y]) => y);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    };
    const candidates = scene.map((surface) => ({
      surface,
      bounds: surface.bounds ?? bounds(surface.polygon),
    }));
    return surfaces.flatMap((surface) => {
      const [left, front, right, rear] = surface.bounds ?? bounds(surface.polygon);
      let polygons = [surface.polygon];
      for (const { surface: other, bounds: box } of candidates) {
        if (
          surface.owner === other.owner ||
          box[2] <= left || box[0] >= right ||
          box[3] <= front || box[1] >= rear
        ) continue;
        const difference = other.plane.map((value, index) => value - surface.plane[index]);
        const [a, b, c] = difference;
        const tolerance = 1e-8;
        if (other.polygon.every(([x, y]) => a * x + b * y + c <= tolerance))
          continue;
        const cutter = geometry.clipPolygon(other.polygon, [-a, -b, 0, tolerance - c]);
        polygons = polygons.flatMap((polygon) => geometry.subtract(polygon, cutter));
        if (!polygons.length) break;
      }
      return polygons;
    });
  },
};

window.FloorPlanPlanCompositor = FloorPlanPlanCompositor;
