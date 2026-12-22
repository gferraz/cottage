const FloorPlanSlabGeometry = {
  collect(plan) {
    const floors = plan.currentConfig?.floors ?? [plan.currentConfig];
    return floors.flatMap((floor, index) => {
      if (!floor) return [];
      const rectangles = (floor.rooms ?? [])
        .flatMap((room) => {
          if (plan.invalidRoomIds?.has(room.id)) return [];
          const isStair = (entry) =>
            /\bstair-(flight|landing)\b/.test(entry.classes ?? "");
          if (
            isStair(room) ||
            (room.parts?.length && room.parts.every(isStair))
          )
            return [];
          return plan.getRoomGeometry(room.id)?.geometryParts ?? [];
        })
        .filter(
          ({ x, y, w, l }) =>
            [x, y, w, l].every(Number.isFinite) && w > 0 && l > 0,
        );
      // Partition the union so adjacent/overlapping rooms never stack concrete.
      let parts = rectangles.some((part) => part.polygon)
        ? FloorPlanGeometryOperations.unionPolygons(rectangles).map(
            (polygon) => {
              const x = Math.min(...polygon.map((p) => p[0])),
                y = Math.min(...polygon.map((p) => p[1]));
              return {
                x,
                y,
                w: Math.max(...polygon.map((p) => p[0])) - x,
                l: Math.max(...polygon.map((p) => p[1])) - y,
                polygon,
              };
            },
          )
        : FloorPlanGeometryOperations.partitionRectangles(rectangles);
      // A vertical passage cuts the destination slab and any intermediate floors.
      const openings = floors.flatMap(
        (source) =>
          window.FloorPlanOpenings?.verticalForFloor(plan, source) ?? [],
      );
      const cutParts = (initial, entries) => {
        let parts = initial;
        for (const opening of entries) {
          const references =
            JSON.stringify(opening).match(/[A-Za-z_][\w-]*(?=\.)/g) ?? [];
          const invalid = references.find((id) =>
            plan.invalidRoomIds?.has(plan.partOwners?.get(id) ?? id),
          );
          if (invalid) {
            plan.errors.push({
              category: "opening",
              id: opening.id,
              opening,
              message: `Abertura da laje depende de objeto inválido: ${invalid}`,
            });
            continue;
          }
          if (!FloorPlanOpenings.isVerticalOpening(plan, opening)) continue;
          const from = floors.find((entry) => entry.id === opening.from);
          const to = floors.find((entry) => entry.id === opening.to);
          const bottom = Math.min(Number(from.z0), Number(to.z0));
          const top = Math.max(Number(from.z0), Number(to.z0));
          if (
            !opening.slabOpening &&
            (Number(floor.z0) <= bottom + 1e-8 || Number(floor.z0) > top + 1e-8)
          )
            continue;
          // Floor IDs describe which slabs a vertical opening crosses. A copied
          // footprint already owns its complete geometry, so keep those IDs out
          // of the geometry definition passed to the copy resolver.
          const geometryDefinition = opening.copy
            ? (({ from: _from, to: _to, ...definition }) => definition)(opening)
            : opening;
          const geometry = plan.normalizeGeometryAtFloor(
            geometryDefinition,
            from,
          );
          if (
            ![geometry.x, geometry.y, geometry.w, geometry.l].every(
              Number.isFinite,
            ) ||
            geometry.w <= 0 ||
            geometry.l <= 0
          ) {
            throw new Error(
              `Abertura ${opening.id ?? ""}: dimensões precisam ser positivas e finitas.`,
            );
          }
          const cutter = FloorPlanGeometryOperations.rectangle(geometry);
          parts = parts.flatMap((part) =>
            FloorPlanGeometryOperations.subtract(
              FloorPlanGeometryOperations.footprint(part),
              cutter,
            ).map((polygon) => {
              const xs = polygon.map((point) => point[0]),
                ys = polygon.map((point) => point[1]);
              const x = Math.min(...xs),
                y = Math.min(...ys);
              return {
                x,
                y,
                w: Math.max(...xs) - x,
                l: Math.max(...ys) - y,
                ...(part.polygon ? { polygon } : {}),
              };
            }),
          );
        }
        return parts;
      };
      parts = cutParts(
        parts,
        openings.filter((opening) => !opening.slabOpening),
      );
      return (
        FloorPlanOpenings.slabDefinitions(floor) ?? [
          { id: `slab-${floor.id ?? index}`, thickness: 0.15 },
        ]
      ).map((definition, slabIndex) => {
        const thickness = Number(definition.thickness ?? 0.15);
        if (!Number.isFinite(thickness) || thickness <= 0)
          throw new Error("A espessura da laje deve ser positiva.");
        return {
          ...definition,
          key: `${floor.id ?? index}:${definition.id ?? `slab-${slabIndex}`}`,
          floorId: floor.id,
          label: definition.label || floor.label || floor.id || "Laje",
          thickness,
          z: Number(floor.z0 ?? 0),
          parts: cutParts(
            parts,
            openings.filter(
              (opening) =>
                opening.slabOpening &&
                opening.from === floor.id &&
                opening.slabIndex === slabIndex,
            ),
          ),
        };
      });
    });
  },
};

window.FloorPlanSlabGeometry = FloorPlanSlabGeometry;
