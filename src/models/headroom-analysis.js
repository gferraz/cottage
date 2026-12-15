// Pure height-band analysis. All regions use the supplied physical roof underside.
const FloorPlanHeadroomAnalysis = {
  thresholds: [1.3, 1.8, 2.1, 2.3, 3.1, 4],

  stairSurfaces(rooms = []) {
    return rooms.flatMap((room) =>
      room.parts.flatMap((part) => {
        const flight = /\bstair-flight\b/.test(part.classes ?? "");
        if (!flight && !/\bstair-landing\b/.test(part.classes ?? "")) return [];
        if (
          (part.rotation ?? 0) !== 0 ||
          !(part.w > 0 && part.l > 0) ||
          ![part.x, part.y, part.z0, part.z1].every(Number.isFinite) ||
          (flight &&
            (!(part.h > 0) ||
              !["horizontal", "vertical"].includes(part.stairAxis)))
        )
          return [];
        let plane;
        try {
          plane = flight
            ? FloorPlanWalls.stairUndersidePlane(part)
            : [0, 0, 1, -part.z0];
        } catch {
          return [];
        }
        return [
          {
            ownerId: room.id,
            polygons: [
              this.rectangle(part).map(([x, y]) => [
                x,
                y,
                -(plane[0] * x + plane[1] * y + plane[3]) / plane[2],
              ]),
            ],
          },
        ];
      }),
    );
  },

  slabSurfaces(slabs = []) {
    return slabs.map((slab) => ({
      polygons: slab.parts.map((part) =>
        (part.polygon ?? this.rectangle(part)).map(([x, y]) => [
          x,
          y,
          slab.z - slab.thickness,
        ]),
      ),
    }));
  },

  area(polygon) {
    return FloorPlanGeometryOperations.area(polygon);
  },

  rectangle({ x, y, w, l }) {
    return FloorPlanGeometryOperations.rectangle({ x, y, w, l });
  },

  subtract(polygon, cutter) {
    return FloorPlanGeometryOperations.subtract(polygon, cutter);
  },

  union(polygons) {
    return FloorPlanGeometryOperations.union(polygons);
  },

  prepareCalculation(parts, surfaces, floorZ) {
    const footprintPolygons = parts.map(
      (part) => part.polygon ?? this.rectangle(part),
    );
    const bounds = (polygon) =>
      polygon.reduce(
        (box, point) => ({
          x0: Math.min(box.x0, point[0]),
          x1: Math.max(box.x1, point[0]),
          y0: Math.min(box.y0, point[1]),
          y1: Math.max(box.y1, point[1]),
        }),
        { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity },
      );
    const roomBounds = bounds(footprintPolygons.flat());
    const overhead = surfaces
      .flatMap((entry) => entry.polygons)
      .filter((polygon) => {
        const box = bounds(polygon);
        return (
          box.x1 >= roomBounds.x0 - 1e-8 &&
          box.x0 <= roomBounds.x1 + 1e-8 &&
          box.y1 >= roomBounds.y0 - 1e-8 &&
          box.y0 <= roomBounds.y1 + 1e-8
        );
      })
      .map((polygon) =>
        FloorPlanGeometryOperations.clipPolygon(polygon, [
          0,
          0,
          -1,
          floorZ + 1e-8,
        ]),
      )
      .filter((polygon) => this.area(polygon) > 1e-10);
    const ceiling = Math.max(
      0,
      ...overhead.flat().map((point) => point[2] - floorZ),
    );
    return {
      overhead,
      ceiling,
      footprintPolygons,
      footprints: this.union(footprintPolygons),
    };
  },

  withParts(prepared, parts) {
    const footprintPolygons = parts.map(
      (part) => part.polygon ?? this.rectangle(part),
    );
    return { ...prepared, footprints: this.union(footprintPolygons) };
  },

  regionHeightRange(
    polygons,
    surfaces,
    floorZ,
    prepared = null,
    onProfile = null,
  ) {
    const area = polygons.reduce((sum, polygon) => sum + this.area(polygon), 0);
    const parts = polygons.map((polygon) => ({ polygon }));
    const context = prepared ? this.withParts(prepared, parts) : null;
    return this.heightRange(
      { parts, z0: floorZ },
      surfaces,
      [],
      { area },
      context,
      onProfile,
    );
  },

  subtractRegions(result, cutters) {
    const subtract = (region) => {
      let polygons = region.polygons;
      for (const cutter of cutters)
        polygons = polygons.flatMap((polygon) =>
          this.subtract(polygon, cutter),
        );
      const area = polygons.reduce(
        (sum, polygon) => sum + this.area(polygon),
        0,
      );
      const largest = polygons.reduce(
        (best, polygon) =>
          this.area(polygon) > this.area(best) ? polygon : best,
        [],
      );
      return {
        ...region,
        polygons,
        area,
        ...(Object.hasOwn(region, "heightRange") && result.rangeContext
          ? {
              heightRange: this.regionHeightRange(
                polygons,
                result.rangeContext.surfaces,
                result.rangeContext.floorZ,
              ),
            }
          : {}),
        ...(Object.hasOwn(region, "labelPosition")
          ? {
              labelPosition:
                largest.length && area > 1e-8
                  ? [0, 1].map(
                      (axis) =>
                        largest.reduce((sum, point) => sum + point[axis], 0) /
                        largest.length,
                    )
                  : null,
            }
          : {}),
      };
    };
    return {
      ...result,
      covered: subtract(result.covered),
      areas: result.areas.map(subtract),
      bands: result.bands.map(subtract),
    };
  },

  calculate(
    parts,
    surfaces,
    floorZ,
    deductions = [],
    thresholds = this.thresholds,
    prepared = null,
  ) {
    // Use the same intersected underside polygons as the 3D roof. Thickness
    // grows above this reference surface, as in solidSurface(). Retained lower
    // roofs (clip_intersections: false / rake extensions) also limit clearance.
    const context =
      prepared ?? this.prepareCalculation(parts, surfaces, floorZ);
    return this.calculatePrepared(
      context.overhead,
      floorZ,
      deductions,
      thresholds,
      context.footprints,
    );
  },

  calculatePrepared(overhead, floorZ, deductions, thresholds, footprints) {
    return thresholds.map((height) => {
      const high = overhead.map((polygon) =>
        FloorPlanGeometryOperations.clipPolygon(polygon, [
          0,
          0,
          -1,
          floorZ + height,
        ]),
      );
      const low = overhead
        .map((polygon) =>
          FloorPlanGeometryOperations.clipPolygon(polygon, [
            0,
            0,
            1,
            -floorZ - height,
          ]),
        )
        .filter((polygon) =>
          polygon.some((point) => point[2] < floorZ + height - 1e-8),
        );
      const candidates = high.flatMap((polygon) =>
        footprints.flatMap((footprint) => {
          let pieces = [polygon];
          for (let i = 0; i < footprint.length; i += 1) {
            const p = footprint[i],
              q = footprint[(i + 1) % footprint.length];
            const a = q[1] - p[1],
              b = p[0] - q[0];
            pieces = pieces.map((piece) =>
              FloorPlanGeometryOperations.clipPolygon(piece, [
                a,
                b,
                0,
                -a * p[0] - b * p[1],
              ]),
            );
          }
          return pieces.filter((piece) => this.area(piece) > 1e-10);
        }),
      );
      let polygons = this.union(candidates);
      for (const cutter of [
        ...low,
        ...deductions.map((part) => part.polygon ?? this.rectangle(part)),
      ])
        polygons = polygons.flatMap((polygon) =>
          this.subtract(polygon, cutter),
        );
      return {
        height,
        polygons,
        area: polygons.reduce((sum, polygon) => sum + this.area(polygon), 0),
      };
    });
  },

  heightRange(
    room,
    surfaces,
    deductions,
    covered,
    prepared = null,
    onProfile = null,
  ) {
    if (covered.area <= 1e-8) return null;
    const context =
      prepared ?? this.prepareCalculation(room.parts, surfaces, room.z0);
    const { ceiling } = context;
    const areaByHeight = new Map();
    const profile = {
      requests: 0,
      calculations: 0,
      cacheHits: 0,
      calculationMs: 0,
    };
    const areaAt = (height) => {
      profile.requests += 1;
      if (areaByHeight.has(height)) {
        profile.cacheHits += 1;
        return areaByHeight.get(height);
      }
      const start = performance.now();
      const area = this.calculate(
        room.parts,
        surfaces,
        room.z0,
        deductions,
        [height],
        context,
      )[0].area;
      profile.calculationMs += performance.now() - start;
      profile.calculations += 1;
      areaByHeight.set(height, area);
      return area;
    };
    const boundary = (predicate) => {
      let low = 0,
        high = ceiling;
      while (high - low > 0.0001) {
        const middle = (low + high) / 2;
        const area = areaAt(middle);
        if (predicate(area)) low = middle;
        else high = middle;
      }
      return (low + high) / 2;
    };
    try {
      return {
        min: boundary((area) => area >= covered.area - 1e-8),
        max: boundary((area) => area > 1e-8),
      };
    } finally {
      onProfile?.(profile);
    }
  },

  analyzeRoom(
    room,
    surfaces,
    deductions,
    thresholds = this.thresholds,
    onMeasure = null,
  ) {
    const measure = (name, callback) => {
      const start = performance.now();
      try {
        return callback();
      } finally {
        onMeasure?.(name, performance.now() - start);
      }
    };
    const prepared = this.prepareCalculation(room.parts, surfaces, room.z0);
    const rangeProfile = {
      requests: 0,
      calculations: 0,
      cacheHits: 0,
      calculationMs: 0,
    };
    const recordRangeProfile = (profile) => {
      for (const key of Object.keys(rangeProfile))
        rangeProfile[key] += profile[key];
    };
    const areas = measure("faixas de altura", () =>
      this.calculate(
        room.parts,
        surfaces,
        room.z0,
        deductions,
        thresholds,
        prepared,
      ),
    );
    const covered = measure(
      "área coberta",
      () =>
        this.calculate(
          room.parts,
          surfaces,
          room.z0,
          deductions,
          [0],
          prepared,
        )[0],
    );
    const cumulative = [covered, ...areas];
    const bands = cumulative.map(({ height, polygons }, index) => {
      const region = measure("subtração geométrica das faixas", () => {
        let result = polygons;
        for (const cutter of cumulative[index + 1]?.polygons ?? [])
          result = result.flatMap((polygon) => this.subtract(polygon, cutter));
        return result;
      });
      const area = measure("área das faixas", () =>
        region.reduce((sum, polygon) => sum + this.area(polygon), 0),
      );
      const heightRange = measure("intervalo vertical de cada faixa", () =>
        this.regionHeightRange(
          region,
          surfaces,
          room.z0,
          prepared,
          recordRangeProfile,
        ),
      );
      const labelPosition = measure("posição dos rótulos das faixas", () => {
        const largest = region.reduce(
          (best, polygon) =>
            this.area(polygon) > this.area(best) ? polygon : best,
          [],
        );
        return largest.length
          ? [0, 1].map(
              (axis) =>
                largest.reduce((sum, point) => sum + point[axis], 0) /
                largest.length,
            )
          : null;
      });
      return { height, polygons: region, area, heightRange, labelPosition };
    });
    const heightRange = measure("intervalo vertical por busca binária", () =>
      this.heightRange(
        room,
        surfaces,
        deductions,
        covered,
        prepared,
        recordRangeProfile,
      ),
    );
    onMeasure?.("consultas de intervalo vertical", 0, rangeProfile);
    return {
      areas,
      covered,
      bands,
      heightRange,
      rangeContext: { surfaces, floorZ: room.z0 },
    };
  },
};

window.FloorPlanHeadroomAnalysis = FloorPlanHeadroomAnalysis;
