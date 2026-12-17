const FloorPlanValidation = {
  validateBayRoofClearance(config) {
    const errors = [];
    const report = (roof, room) => {
      if (roof?.type === "bay-hipped" && Object.hasOwn(roof, "clearance")) {
        errors.push({
          category: "roof",
          id: roof.id,
          opening: roof,
          message: "Remova clearance da cobertura; use z0 para definir a cota.",
        });
      }
      if (
        room?.type === "bay-window" &&
        roof &&
        typeof roof === "object" &&
        Object.hasOwn(roof, "clearance")
      ) {
        errors.push({
          category: "roof",
          id: room.id,
          opening: room,
          message: "Remova clearance da cobertura; use z0 para definir a cota.",
        });
      }
    };
    if (config.floors) {
      for (const roof of config.roofs ?? []) report(roof);
    }
    for (const floor of config.floors ?? [config]) {
      for (const roof of floor.roofs ?? []) report(roof);
      for (const room of floor.rooms ?? []) report(room.roof, room);
    }
    return errors;
  },

  validateBayHippedRoofs(config) {
    const floors = config.floors ?? [config];
    const rooms = new Map(
      floors.flatMap((floor) =>
        (floor.rooms ?? []).map((room) => [room.id, room]),
      ),
    );
    const roofs = floors.flatMap((floor) =>
      (floor.roofs ?? []).map((roof) => ({ roof, floor })),
    );
    if (config.floors) {
      (config.roofs ?? []).forEach((roof) => {
        roofs.push({ roof, floor: null });
      });
    }
    return roofs.flatMap(({ roof }) => {
      if (roof.type !== "bay-hipped") return [];
      const baseId = typeof roof.base === "string" ? roof.base : roof.base?.id;
      const base = rooms.get(baseId);
      if (base?.type === "bay-window") return [];
      return [
        {
          category: "roof",
          id: roof.id,
          opening: roof,
          message: `O telhado bay-hipped precisa de base vinculada a um cômodo type: "bay-window". Base informada: ${baseId ?? "ausente"}.`,
        },
      ];
    });
  },

  isReservedId(id) {
    return ["x0", "y0", "z0"].includes(
      String(id ?? "")
        .trim()
        .toLowerCase(),
    );
  },

  roofOpeningSurfaceError(roof, from) {
    const reference = String(from ?? "").trim();
    const prefix = `${roof.id}.`;
    const surface =
      roof.id && reference.startsWith(prefix)
        ? reference.slice(prefix.length)
        : reference;
    const surfaces =
      roof.type === "shed"
        ? [
            roof.slope ??
              (roof.orientation === "longitudinal" ? "right" : "rear"),
          ]
        : roof.type === "gable"
          ? roof.orientation === "longitudinal"
            ? ["left", "right"]
            : roof.orientation === "transverse"
              ? ["front", "rear"]
              : []
          : [];
    if (surfaces.includes(surface)) return null;
    return `Não é possível colocar a abertura na superfície "${reference || "não informada"}" do telhado "${roof.label || roof.id || "sem id"}": essa superfície não existe. Os fechamentos verticais dos telhados não são criados automaticamente; defina uma parede no projeto e vincule a abertura a ela.`;
  },

  validateRoofOpenings(config) {
    const roofs = config.floors
      ? [
          ...(config.roofs ?? []),
          ...config.floors.flatMap((floor) => floor.roofs ?? []),
        ]
      : (config.roofs ?? []);
    return roofs.flatMap((roof) =>
      window.FloorPlanOpenings.collect(roof).flatMap((opening, index) => {
        const message = this.roofOpeningSurfaceError(roof, opening.from);
        return message
          ? [
              {
                category:
                  opening.type === "door"
                    ? "door"
                    : opening.type === "window"
                      ? "window"
                      : "opening",
                id:
                  opening.id || `${roof.id || "telhado"}-opening-${index + 1}`,
                opening,
                message,
              },
            ]
          : [];
      }),
    );
  },

  validateFloors(config) {
    const floors = config.floors ?? [config];
    const errors = [];
    floors.forEach((floor, index) => {
      const label = floor.id || `piso ${index + 1}`;
      const z0 = Number(floor.z0);
      for (const axis of ["x0", "y0"]) {
        const value = floor[axis];
        if (
          value !== undefined &&
          !(typeof value === "string" && value.trim()) &&
          !Number.isFinite(Number(value))
        ) {
          errors.push({
            category: "floor",
            id: floor.id,
            opening: floor,
            message: `${label}: ${axis} precisa ser numérico`,
          });
        }
      }
      const height = Number(floor.h);
      if (!Number.isFinite(z0)) {
        errors.push({
          category: "floor",
          id: floor.id,
          opening: floor,
          message: `${label}: z0 precisa ser numérico`,
        });
      }
      if (!Number.isFinite(height) || height <= 0) {
        errors.push({
          category: "floor",
          id: floor.id,
          opening: floor,
          message: `${label}: h precisa ser positivo`,
        });
      }
      if (
        Number.isFinite(height) &&
        height > 0 &&
        (!Number.isFinite(Number(floor.z1)) || Number(floor.z1) <= z0)
      ) {
        errors.push({
          category: "floor",
          id: floor.id,
          opening: floor,
          message: `${label}: z1 precisa ser numérico e superior a z0`,
        });
      }
    });
    return errors;
  },

  collectRoomDefinitions(model) {
    const definitions = new Map();
    const errors = [];
    model.rooms.forEach(({ room }) => {
      const reservedPart = (room.parts ?? []).find(
        (part) => part.id && FloorPlanValidation.isReservedId(part.id),
      );
      if (!room.id) {
        errors.push({
          category: "room",
          opening: room,
          message: "Cômodo sem id global",
        });
      } else if (FloorPlanValidation.isReservedId(room.id)) {
        errors.push({
          category: "room",
          id: room.id,
          opening: room,
          message: `ID reservado: ${room.id}`,
        });
      } else if (reservedPart) {
        errors.push({
          category: "room",
          id: room.id,
          opening: room,
          message: `Parte com ID reservado: ${reservedPart.id}`,
        });
      } else if (definitions.has(room.id)) {
        errors.push({
          category: "room",
          id: room.id,
          opening: room,
          message: `ID de cômodo duplicado: ${room.id}`,
        });
      } else {
        definitions.set(room.id, room);
      }
      (room.parts ?? []).forEach((part) => {
        if (part.id && FloorPlanValidation.isReservedId(part.id)) {
          errors.push({
            category: "room",
            id: `${room.id || "cômodo"}.${part.id}`,
            opening: room,
            message: `ID reservado: ${part.id}`,
          });
        }
      });
    });
    return { definitions, errors };
  },
};

window.FloorPlanValidation = FloorPlanValidation;
