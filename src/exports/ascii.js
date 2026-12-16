const FloorPlanAsciiExport = {
  layout(plan, { floorIds = null } = {}) {
    const selectedFloors =
      floorIds && new Set(floorIds.map((id) => id ?? null));
    const rooms = FloorPlanModel.roomEntries(plan)
      .filter(
        (entry) => !selectedFloors || selectedFloors.has(entry.floorId ?? null),
      )
      .map((entry) => ({
        room: entry.reference || entry,
        showLabel: entry.unused !== true && entry.reference?.unused !== true,
      }));
    const roomGeometries = rooms.map(({ room }) => room);
    const bounds = roomGeometries.length
      ? {
          x0: Math.min(...roomGeometries.map((room) => room.x0())),
          x1: Math.max(...roomGeometries.map((room) => room.x1())),
          y0: Math.min(...roomGeometries.map((room) => room.y0())),
          width:
            Math.max(...roomGeometries.map((room) => room.x1())) -
            Math.min(...roomGeometries.map((room) => room.x0())),
          height:
            Math.max(...roomGeometries.map((room) => room.y1())) -
            Math.min(...roomGeometries.map((room) => room.y0())),
        }
      : null;
    if (!bounds) return "(nenhum cômodo carregado)";

    const step = 0.25;
    const columns = Math.ceil(bounds.width / step) + 1;
    const rows = Math.ceil(bounds.height / step) + 1;
    const grid = Array.from({ length: rows }, () =>
      Array.from({ length: columns }, () => ({ mask: 0, character: " " })),
    );
    const directions = { north: 1, east: 2, south: 4, west: 8 };
    const column = (value) =>
      Math.max(
        0,
        Math.min(columns - 1, Math.round((bounds.x1 - value) / step)),
      );
    const row = (value) =>
      Math.max(0, Math.min(rows - 1, Math.round((value - bounds.y0) / step)));
    const connect = (x, y, direction) => {
      if (x < 0 || x >= columns || y < 0 || y >= rows) return;
      grid[y][x].mask |= direction;
    };
    const remove = (x, y, direction) => {
      if (x < 0 || x >= columns || y < 0 || y >= rows) return;
      grid[y][x].mask &= ~direction;
    };
    const setVirtual = (x, y, character) => {
      if (x < 0 || x >= columns || y < 0 || y >= rows) return;
      if (grid[y][x].mask === 0) grid[y][x].character = character;
    };
    const addHorizontal = (x, y, state) => {
      if (state === "open") return;
      if (state === "virtual") return setVirtual(x, y, "┄");
      connect(x, y, directions.east | directions.west);
    };
    const addVertical = (x, y, state) => {
      if (state === "open") return;
      if (state === "virtual") return setVirtual(x, y, "┆");
      connect(x, y, directions.north | directions.south);
    };
    const glyphs = {
      0: "  ",
      1: "│ ",
      2: "──",
      3: "└─",
      4: "│ ",
      5: "│ ",
      6: "┌─",
      7: "├─",
      8: "─ ",
      9: "┘ ",
      10: "──",
      11: "┴ ",
      12: "┐ ",
      13: "┤ ",
      14: "┬ ",
      15: "┼ ",
    };

    rooms.forEach(({ room, showLabel }) => {
      const left = column(room.x1());
      const right = column(room.x0());
      const top = row(room.y0());
      const bottom = row(room.y1());
      const walls =
        room.walls ||
        Object.fromEntries(
          ["front", "right", "rear", "left"].map((side) => [
            side,
            room.wallState?.(side),
          ]),
        );
      const horizontal = (y, state) => {
        for (let x = left; x <= right; x += 1) addHorizontal(x, y, state);
      };
      const vertical = (x, state) => {
        for (let y = top; y <= bottom; y += 1) addVertical(x, y, state);
      };
      horizontal(top, walls.front);
      horizontal(bottom, walls.rear);
      vertical(left, walls.right);
      vertical(right, walls.left);

      if (!showLabel) return;
      const label = (room.label || room.id || "Cômodo").toUpperCase();
      const labelRow = Math.min(
        bottom - 1,
        Math.max(top + 1, Math.round((top + bottom) / 2)),
      );
      const available = Math.max(0, right - left - 1);
      if (available > 1) {
        const text = label.slice(0, available);
        const start =
          left + 1 + Math.max(0, Math.floor((available - text.length) / 2));
        [...text].forEach((character, index) => {
          if (start + index < right && grid[labelRow][start + index].mask === 0)
            grid[labelRow][start + index].character = character;
        });
      }
    });

    const floors = plan.currentConfig?.floors ?? [plan.currentConfig ?? {}];
    const activeFloorIndex = Math.max(
      0,
      floors.findIndex((floor) => floor.id === plan.currentFloorId),
    );
    (plan.independentWalls?.values?.() ?? []).forEach((wall) => {
      const wallFloorIndex = FloorPlanModel.independentWallFloorIndex(
        wall,
        floors,
      );
      if (
        selectedFloors
          ? wallFloorIndex === null ||
            !selectedFloors.has(floors[wallFloorIndex]?.id ?? null)
          : wallFloorIndex !== activeFloorIndex
      )
        return;
      (wall.path?.points ?? []).slice(0, -1).forEach((from, index) => {
        const to = wall.path.points[index + 1];
        const x0 = column(from[0]);
        const y0 = row(from[1]);
        const x1 = column(to[0]);
        const y1 = row(to[1]);
        if (Math.abs(to[1] - from[1]) <= 1e-7) {
          for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 1) {
            addHorizontal(x, row(from[1]), "solid");
          }
        } else if (Math.abs(to[0] - from[0]) <= 1e-7) {
          for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y += 1) {
            addVertical(column(from[0]), y, "solid");
          }
        } else {
          const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
          for (let stepIndex = 0; stepIndex <= steps; stepIndex += 1) {
            const progress = steps ? stepIndex / steps : 0;
            const x = Math.round(x0 + (x1 - x0) * progress);
            const y = Math.round(y0 + (y1 - y0) * progress);
            if (grid[y]?.[x]?.mask === 0) {
              grid[y][x].character = (x1 - x0) * (y1 - y0) >= 0 ? "\\\\" : "/";
            }
          }
        }
      });
    });

    const roomById = new Map(roomGeometries.map((room) => [room.id, room]));
    FloorPlanOpenings.rendered(plan, { active: !selectedFloors })
      .filter(
        (entry) =>
          entry.type !== "window" &&
          (!selectedFloors || selectedFloors.has(entry.floorId ?? null)),
      )
      .forEach((opening) => {
        const room = roomById.get(opening.roomId);
        if (!room) return;
        const sourceWall = opening.wall;
        const wall =
          sourceWall === "left"
            ? "right"
            : sourceWall === "right"
              ? "left"
              : sourceWall;
        const start = opening.position;
        const end = start + opening.w;
        const horizontal = wall === "front" || wall === "rear";
        const startPoint = horizontal ? room.x0() : room.y0();
        const horizontalColumns = horizontal
          ? [column(startPoint + start), column(startPoint + end)]
          : null;
        const from = horizontal
          ? Math.min(...horizontalColumns)
          : Math.round((startPoint + start - bounds.y0) / step);
        const to = horizontal
          ? Math.max(...horizontalColumns)
          : Math.round((startPoint + end - bounds.y0) / step);
        const fixed = horizontal
          ? row(wall === "front" ? room.y0() : room.y1())
          : column(sourceWall === "left" ? room.x0() : room.x1());
        for (let position = from; position <= to; position += 1) {
          if (horizontal) {
            grid[fixed][position].mask = 0;
            grid[fixed][position].character = " ";
          } else {
            grid[position][fixed].mask = 0;
            grid[position][fixed].character = " ";
          }
        }
        if (to > from) {
          if (horizontal) {
            remove(from - 1, fixed, directions.east);
            remove(to + 1, fixed, directions.west);
            const inward =
              wall === "front" ? directions.south : directions.north;
            grid[fixed][from].mask =
              wall === "front"
                ? directions.south | directions.west
                : directions.north | directions.west;
            grid[fixed][to].mask =
              wall === "front"
                ? directions.south | directions.east
                : directions.north | directions.east;
            grid[fixed][from].mask |= inward;
            grid[fixed][to].mask |= inward;
          } else {
            remove(fixed, from - 1, directions.south);
            remove(fixed, to + 1, directions.north);
            const inward = wall === "left" ? directions.east : directions.west;
            grid[from][fixed].mask =
              wall === "left"
                ? directions.north | directions.east
                : directions.north | directions.west;
            grid[to][fixed].mask =
              wall === "left"
                ? directions.south | directions.east
                : directions.south | directions.west;
            grid[from][fixed].mask |= inward;
            grid[to][fixed].mask |= inward;
          }
        }
      });

    return grid
      .map((line) =>
        line
          .map((cell) =>
            cell.mask
              ? glyphs[cell.mask]
              : cell.character === "┄"
                ? "┄┄"
                : cell.character === "┆"
                  ? "┆ "
                  : `${cell.character} `,
          )
          .join("")
          .replace(/ +$/u, ""),
      )
      .join("\n");
  },
};

window.FloorPlanAsciiExport = FloorPlanAsciiExport;
