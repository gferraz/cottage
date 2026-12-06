const FloorPlanWallGeometry = {
  coincidentOpeningCuts(wall, openings) {
    const epsilon = 1e-8;
    const horizontal = Math.abs(wall.to[1] - wall.from[1]) < epsilon;
    const vertical = Math.abs(wall.to[0] - wall.from[0]) < epsilon;
    if (!horizontal && !vertical) return [];
    const axis = horizontal ? 0 : 1;
    const start = Math.min(wall.from[axis], wall.to[axis]);
    const end = Math.max(wall.from[axis], wall.to[axis]);
    const sourceId = wall.sourceWallId || wall.id;
    return openings.flatMap(opening => {
      if (opening.wallId === sourceId) return [];
      const part = opening.void || opening;
      if (part.diagonal || part.horizontal !== horizontal) return [];
      if (Math.abs((horizontal ? part.y : part.x) - wall.from[1 - axis]) > epsilon) return [];
      const from = Math.max(start, horizontal ? part.x : part.y);
      const to = Math.min(end, (horizontal ? part.x : part.y) + part.w);
      const z0 = Math.max(wall.z0, part.z0);
      const z1 = Math.min(wall.z1, part.z1 ?? part.z0 + part.h);
      if (to - from <= epsilon || z1 - z0 <= epsilon) return [];
      // Borrow only the void; the door/window panel is drawn by its owner.
      return [{ ...opening, element: null, void: { ...part,
        x: horizontal ? from : part.x, y: horizontal ? part.y : from,
        w: to - from, z0, z1, h: z1 - z0 } }];
    });
  },

  wallSolids(faces, roofs, roofOnly = false, undersideLimits = [], thickness = 0, basePlane) {
    // Roof footprints meet room wall axes. Include the outer half of the
    // wall without moving the roof slopes or changing the visible roof.
    const limits = roofOnly && thickness > 0 ? roofs.map((roof) => ({
      ...roof,
      bounds: roof.bounds.map(([a, b, c, d]) =>
        [a, b, c, d - Math.hypot(a, b) * thickness / 2]),
    })) : roofs;
    let solids = this.roofSolids(faces, limits, roofOnly);
    // Apply each object separately: the nearest underside wins in overlaps,
    // while wall portions outside its footprint keep their original height.
    undersideLimits.forEach((limit) => {
      let contact = limit;
      if ((limit.stairWallContact || limit.slabWallContact) && thickness > 0) {
        const vertices = faces.flat();
        const ranges = [0, 1].map(axis => [
          Math.min(...vertices.map(point => point[axis])),
          Math.max(...vertices.map(point => point[axis])),
        ]);
        contact = { ...limit, bounds: limit.bounds.map(plane => {
          const [a, b, c, d] = plane;
          const axis = a !== 0 && b === 0 ? 0 : b !== 0 && a === 0 ? 1 : -1;
          if (axis < 0 || c !== 0) return plane;
          const [low, high] = ranges[axis];
          if (high - low > thickness + 1e-8) return plane;
          const normal = axis === 0 ? a : b;
          const edge = -d / normal;
          // An overhead surface touching the side caps the whole thickness.
          // Keep the footprint unchanged along the length of the wall.
          if (edge <= low + 1e-8 || edge >= high - 1e-8) return plane;
          return [a, b, c, -normal * (normal > 0 ? high : low)];
        }) };
      }
      solids = solids.flatMap((solid) => this.roofSolids(solid, [contact]));
    });
    if (basePlane) solids = solids.map((solid) => this.clipSolid(solid, basePlane.map(value => -value))).filter(solid => solid.length);
    return solids;
  },

  slabPlanes(slab, part, padding = 0) {
    const { x, y, w, l } = part;
    return [
      [-1, 0, 0, x - padding], [1, 0, 0, -x - w - padding],
      [0, -1, 0, y - padding], [0, 1, 0, -y - l - padding],
      [0, 0, -1, slab.z - slab.thickness], [0, 0, 1, -slab.z],
    ];
  },

  subtractSlabs(solids, slabs = [], padding = 0) {
    let remaining = solids;
    for (const slab of slabs) {
      for (const part of slab.parts) {
        const planes = this.slabPlanes(slab, part, padding);
        remaining = remaining.flatMap((solid) => {
          // Avoid partitioning walls that merely touch a slab face.
          if (!planes.reduce((inside, plane) => this.clipSolid(inside, plane), solid).length) return [solid];
          let inside = solid;
          const outside = [];
          for (const plane of planes) {
            const next = this.clipSolid(inside, plane);
            const remainder = this.clipSolid(inside, plane.map((value) => -value));
            if (remainder.length) outside.push(remainder);
            inside = next;
            if (!inside.length) break;
          }
          return outside;
        });
      }
    }
    return remaining;
  },

  slabWallJunction(solids, slabs = [], thickness = 0) {
    const padding = thickness / 2;
    const extensions = [];
    // Slab footprints follow room axes. Complete their bearing through the
    // outer half of the wall, including walls that continue to a roof.
    for (const slab of slabs) {
      const candidates = [];
      const previous = [];
      for (const part of slab.parts) {
        const pieces = solids.map((solid) => this.slabPlanes(slab, part, padding)
          .reduce((inside, plane) => this.clipSolid(inside, plane), solid)).filter((inside) => inside.length);
        candidates.push(...this.subtractSlabs(pieces, [{ ...slab, parts: previous }], padding));
        previous.push(part);
      }
      const extra = this.subtractSlabs(candidates, slabs);
      if (extra.length) extensions.push({ slab, solids: extra });
    }
    return { walls: this.subtractSlabs(solids, slabs, padding), extensions };
  },

  terrainSolids(faces, reference, offset = { x: 0, y: 0 }) {
    if (!reference) return [faces];
    const axis = reference.grading?.axis ?? "y";
    const index = axis === "x" ? 0 : 1;
    const coordinates = faces.flat().map((point) => point[index]);
    const low = Math.min(...coordinates), high = Math.max(...coordinates);
    const breaks = [low, ...FloorPlanTerrainGeometry.breaks(reference, axis)
      .map((value) => value - offset[axis]).filter((value) => value > low && value < high), high];
    const elevation = (coordinate) => FloorPlanTerrainGeometry.elevationAt(reference,
      offset.x + (axis === "x" ? coordinate : 0),
      offset.y + (axis === "y" ? coordinate : 0));
    return breaks.slice(0, -1).flatMap((start, i) => {
      const end = breaks[i + 1];
      if (end - start <= 1e-9) return [];
      const z0 = elevation(start), z1 = elevation(end);
      if (z0 === null || z1 === null) return [faces];
      const gradient = (z1 - z0) / (end - start);
      const before = [0, 0, 0, start], after = [0, 0, 0, -end];
      before[index] = -1;
      after[index] = 1;
      const ground = [0, 0, -1, z0 - gradient * start];
      ground[index] = gradient;
      let part = faces;
      for (const plane of [before, after, ground]) {
        part = this.clipSolid(part, plane);
        if (!part.length) return [];
      }
      return [part];
    });
  },

  clipSolid(faces, plane) {
    return FloorPlanGeometryOperations.clipSolid(faces, plane);
  },

  roofParts(part, roofs, clip, roofOnly) {
    const split = (piece, planes) => {
      let inside = piece;
      const outside = [];
      for (const plane of planes) {
        const next = clip(inside, plane);
        const remainder = clip(inside, plane.map((value) => -value));
        if (remainder.length && !(next === inside && remainder === inside)) outside.push(remainder);
        inside = next;
        if (!inside.length) break;
      }
      return { inside, outside };
    };
    const result = [];
    const previous = [];
    let uncovered = [part];
    roofs.forEach((roof) => {
      const planes = [...roof.bounds, ...roof.slopes];
      const candidate = split(part, planes).inside;
      // Union the volumes below each roof. Subtract earlier volumes to avoid
      // duplicate faces and count overlapping coverage only once.
      let additions = candidate.length ? [candidate] : [];
      previous.forEach((earlier) => {
        additions = additions.flatMap((piece) => split(piece, earlier).outside);
      });
      result.push(...additions);
      previous.push(planes);
      uncovered = uncovered.flatMap((piece) => split(piece, roof.bounds).outside);
    });
    return roofOnly ? result : [...result, ...uncovered];
  },

  roofSolids(faces, roofs, roofOnly = false) {
    return this.roofParts(faces, roofs, (part, plane) => this.clipSolid(part, plane), roofOnly);
  },

  boxFaces(x0, y0, z0, x1, y1, z1) {
    return FloorPlanGeometryOperations.boxFaces(x0, y0, z0, x1, y1, z1);
  },
};

window.FloorPlanWallGeometry = FloorPlanWallGeometry;
