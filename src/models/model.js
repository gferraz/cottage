const FloorPlanModel = {
  // Symbol metadata survives internal object spreads but is omitted by JSON.stringify.
  deprecationWarningsKey: Symbol("deprecationWarnings"),
  floorHeightDerivedKey: Symbol("floor-height-derived"),
  roomTypeLabels: {
    bedroom: "Dormitório",
    bathroom: "Banheiro",
    "bay-window": "Bay window",
    social: "Social",
    intimate: "Íntimo",
    service: "Serviço",
    circulation: "Circulação",
    outdoor: "Externo",
    work: "Trabalho",
    other: "Outros",
  },

  roomTypeLabel(type) {
    return this.roomTypeLabels[type] ?? (type || "Sem tipo");
  },

  roomTypeCounts(floors, roomDefinitions) {
    const counts = new Map();
    floors.forEach((floor) => {
      (floor.rooms ?? []).forEach((room) => {
        if (
          !room.id ||
          room.unused === true ||
          room.type === "bay-window" ||
          roomDefinitions.get(room.id) !== room ||
          FloorPlanGeometry.hasClass(room.classes, "stair-flight")
        )
          return;
        const type = String(room.type ?? "")
          .trim()
          .toLowerCase();
        counts.set(type, (counts.get(type) ?? 0) + 1);
      });
    });
    return counts;
  },

  sortedRoomTypeCounts(floors, roomDefinitions) {
    return [...this.roomTypeCounts(floors, roomDefinitions).entries()].sort(
      (first, second) =>
        this.roomTypeLabel(first[0]).localeCompare(
          this.roomTypeLabel(second[0]),
          "pt-BR",
        ),
    );
  },

  collectOpeningDeprecations(config, value, path, context, emit) {
    const floorIds = new Set((config.floors ?? []).map((floor) => floor.id));
    if (["", "floors", "rooms", "roofs"].includes(context)) {
      for (const key of ["openings", "doors", "windows"]) {
        if (!Array.isArray(value[key])) continue;
        value[key].forEach((entry, index) => {
          if (["start", "end"].includes(entry.hinge)) {
            emit(
              entry,
              "hinge",
              `${path}.${key}[${index}]`,
              "door-hinge-start-end",
              'hinge: "start" ou "end" está depreciado. Use x0/x1 em paredes front/rear e y0/y1 em paredes left/right.',
            );
          }
          for (const position of ["x", "y"])
            if (Object.hasOwn(entry, position)) {
              emit(
                entry,
                position,
                `${path}.${key}[${index}]`,
                `opening-position-${position}`,
                `${position} para posicionar uma abertura está depreciado. Use wall com offset e dz.`,
              );
            }
          if (
            entry.type !== undefined &&
            (key !== "windows" || entry.type === "window")
          ) {
            const collection = {
              door: "doors",
              window: "windows",
              opening: "openings",
            }[entry.type];
            const destination = key === "openings" ? (collection ?? key) : key;
            emit(
              entry,
              "type",
              `${path}.${key}[${index}]`,
              "opening-type",
              `${key} com type: ${JSON.stringify(entry.type)} está depreciado. ${destination === key ? "Mantenha a entrada nesta coleção" : `Mova a entrada para ${destination}`} e remova type; a coleção determina a categoria.`,
            );
          }
          const vertical =
            key === "openings" &&
            floorIds.has(entry.from) &&
            floorIds.has(entry.to);
          if (Object.hasOwn(entry, "from") && !vertical) {
            emit(
              entry,
              "from",
              `${path}.${key}[${index}]`,
              "opening-from",
              "from para indicar a parede está depreciado. Use wall; from continua aceito durante a migração.",
            );
          }
        });
      }
    }
    if (["", "floors"].includes(context)) {
      (value.openings ?? []).forEach((opening, index) => {
        if (floorIds.has(opening.from) && floorIds.has(opening.to)) {
          emit(
            value.openings,
            String(index),
            `${path}.openings`,
            "floor-opening",
            "Aberturas entre pisos estão depreciadas. Mova a geometria para slab.openings, na laje a recortar, e remova from/to.",
          );
        }
      });
    }
  },

  collectDeprecations(config) {
    const warnings = [];
    const emit = (value, property, path, code, message) => {
      warnings.push({
        code,
        path: `${path}.${property}`,
        message,
        location:
          window.FloorPlanParser?.location(value, property) ??
          window.FloorPlanParser?.location(value),
      });
    };
    if (config.coordinate_system === "legacy") {
      emit(
        config,
        "coordinate_system",
        "$",
        "legacy-coordinate-system",
        "coordinate_system: legacy está depreciado. Converta a geometria para o sistema cartesiano e remova a propriedade ou use cartesian.",
      );
    }
    const visit = (
      value,
      path = "$",
      context = "",
      independentStair = false,
    ) => {
      if (!value || typeof value !== "object") return;
      if (Array.isArray(value)) {
        value.forEach((entry, index) => {
          visit(entry, `${path}[${index}]`, context, independentStair);
        });
        return;
      }
      if (context === "items" && value.chairs === 0) {
        emit(
          value,
          "chairs",
          path,
          "chairs-zero",
          "chairs: 0 está depreciado. Use chairs: [] para desativar as cadeiras em mesas retangulares.",
        );
      }
      if (path === "$.terrain" && value) {
        for (const side of ["front", "rear"]) {
          if (value[side]?.position === "botton")
            throw new Error(
              `Valor inválido em terrain.${side}.position: "botton". Use "frente" ou "rear".`,
            );
          if (!["top", "bottom"].includes(value[side]?.position)) continue;
          emit(
            value[side],
            "position",
            `${path}.${side}`,
            "terrain-position",
            'position: "top" ou "bottom" em terrain está depreciado. Use "frente" para a frente e "rear" para os fundos.',
          );
        }
      }
      if (
        [
          "",
          "floors",
          "rooms",
          "items",
          "roofs",
          "stairs",
          "parts",
          "zones",
          "guides",
        ].includes(context)
      ) {
        for (const key of ["x", "y"])
          if (Object.hasOwn(value, key)) {
            emit(
              value,
              key,
              path,
              `geometry-${key}`,
              `${key} está depreciado como coordenada de uma geometria retangular. Use x0/y0 e x1/y1 para declarar os limites, ou pos/size.`,
            );
          }
      }
      if (
        independentStair &&
        window.FloorPlanStairPath?.isPath(value) &&
        Object.hasOwn(value, "pos")
      ) {
        emit(
          value,
          "pos",
          path,
          "stair-path-pos",
          "pos em escadas por percurso está depreciado. Use anchor com um limite de X, Y e, opcionalmente, Z do primeiro lance. O pos antigo ancora o envelope completo; preserve a posição usando as coordenadas do primeiro lance.",
        );
      }
      if (independentStair) {
        for (const key of ["overlaps", "overlays"]) {
          if (!Object.hasOwn(value, key)) continue;
          const reason =
            key === "overlaps"
              ? "Escadas não exigem autorização de interseção com cômodos nem descontam sua área."
              : "A ordem visual é calculada automaticamente pelas cotas dos degraus, patamares e pisos.";
          emit(
            value,
            key,
            path,
            `stair-${key}`,
            `${key} em escadas independentes está depreciado e não tem efeito. Remova a propriedade. ${reason}`,
          );
        }
      }
      if (["", "floors"].includes(context)) {
        if (Object.hasOwn(value, "ceiling_height")) {
          emit(
            value,
            "ceiling_height",
            path,
            "floor-ceiling-height",
            "ceiling_height está depreciado. Use h; h define a altura a partir de z0 e z1 é calculado.",
          );
        }
        if (Object.hasOwn(value, "wall_max_height")) {
          emit(
            value,
            "wall_max_height",
            path,
            "floor-wall-max-height",
            "wall_max_height está depreciado. Use h; h define a altura a partir de z0 e z1 é calculado.",
          );
        }
      }
      if (
        context === "roofs" &&
        Object.hasOwn(value, "eave") &&
        value.type !== "bay-hipped"
      ) {
        emit(
          value,
          "eave",
          path,
          "roof-eave",
          "eave está depreciado. Use eaves: { left: valor, right: valor }; para arrays, use o primeiro e o segundo valores, respectivamente. eaves.left/right explícitos têm prioridade.",
        );
      }
      if (
        context === "walls" &&
        value.base &&
        typeof value.base === "object" &&
        !Array.isArray(value.base) &&
        Object.hasOwn(value.base, "level")
      ) {
        emit(
          value,
          "base",
          path,
          "base-level",
          "base: { level: ... } está depreciado. Use base diretamente com o número ou a expressão de cota.",
        );
      }
      if (
        ["rooms", "stairs", "parts", "walls"].includes(context) &&
        value.top &&
        typeof value.top === "object" &&
        !Array.isArray(value.top) &&
        Object.hasOwn(value.top, "level")
      ) {
        emit(
          value,
          "top",
          path,
          "top-level",
          "top: { level: ... } está depreciado. Use top diretamente com o número ou a expressão de cota.",
        );
      }
      if (
        ["rooms", "stairs", "parts", "walls"].includes(context) &&
        value.top === "roof"
      ) {
        emit(
          value,
          "top",
          path,
          "top-roof",
          'top: "roof" está depreciado. Use top: "roofs" para o conjunto de telhados.',
        );
      }
      if (
        ["rooms", "parts", "walls"].includes(context) &&
        value.top &&
        typeof value.top === "object" &&
        !Array.isArray(value.top) &&
        Object.hasOwn(value.top, "under") &&
        (value.top.offset === undefined || value.top.offset === 0)
      ) {
        emit(
          value,
          "top",
          path,
          "top-under",
          "top: { under: ... } sem deslocamento está depreciado. Use top diretamente com o ID ou a lista de IDs de under.",
        );
      }
      this.collectOpeningDeprecations(config, value, path, context, emit);
      if (["", "floors"].includes(context) && Object.hasOwn(value, "slabs")) {
        emit(
          value,
          "slabs",
          path,
          "floor-slabs",
          "slabs está depreciado. Use slab: { ... } para a laje do piso ou slab: false para omiti-la. Quando ambos existem, slab tem prioridade.",
        );
      }
      if (/^\$\.floors\[\d+\]$/.test(path) && Object.hasOwn(value, "stairs")) {
        emit(
          value,
          "stairs",
          path,
          "floor-stairs",
          "floors[].stairs está depreciado. Mova as escadas para stairs na raiz da planta. Preserve as cotas explícitas e use scope com o ID do piso de origem quando necessário.",
        );
      }
      if (context === "config" && value.openings) {
        for (const [type, collection] of [
          ["door", "doors"],
          ["window", "windows"],
          ["opening", "openings"],
        ]) {
          if (Object.hasOwn(value.openings, type)) {
            emit(
              value.openings,
              type,
              `${path}.openings`,
              "opening-defaults",
              `config.openings.${type} está depreciado. Use config.${collection} diretamente com w, h e z0; os novos padrões têm prioridade por propriedade.`,
            );
          }
        }
      }
      if (
        ["", "config"].includes(context) &&
        value.building?.anchor === "bounds.top-left"
      ) {
        emit(
          value.building,
          "anchor",
          `${path}.building`,
          "building-anchor-top-left",
          'building.anchor "bounds.top-left" está depreciado. Use "bounds.front-left" para indicar os eixos X e Y sem ambiguidade.',
        );
      }
      // Only inspect structural collections, never user-defined IDs or parameter names.
      for (const key of [
        "config",
        "floors",
        "rooms",
        "stairs",
        "parts",
        "walls",
        "terrain",
        "roofs",
        "items",
        "zones",
        "guides",
        "building",
      ]) {
        if (value[key] && typeof value[key] === "object") {
          visit(
            value[key],
            `${path}.${key}`,
            key,
            key === "stairs"
              ? ["", "floors", "config"].includes(context)
              : key === "parts" && independentStair,
          );
        }
      }
    };
    visit(config);
    return warnings;
  },

  normalizeWallSides(config) {
    const visit = (value, key) => {
      if (!value || typeof value !== "object") return value;
      let result;
      if (key === "walls") {
        result = Array.isArray(value)
          ? value
          : Object.fromEntries(
              Object.entries(value).map(([name, child]) => [
                name,
                visit(child),
              ]),
            );
      } else {
        result = Array.isArray(value)
          ? value.map((child) => visit(child))
          : Object.fromEntries(
              Object.entries(value).map(([name, child]) => {
                if (
                  ["openings", "doors", "windows"].includes(name) &&
                  Array.isArray(child)
                ) {
                  return [
                    name,
                    child.map((opening) => {
                      const normalized = visit(opening);
                      return normalized;
                    }),
                  ];
                }
                return [name, visit(child, name)];
              }),
            );
      }
      return FloorPlanParser.copyMetadata(value, result);
    };
    return visit(config);
  },

  resolveParameters(config) {
    if (!config.parameters) return config;
    const evaluate = FloorPlanExpressions.dependencies({
      label: (name) => `params.${name}`,
      location: (name) =>
        window.FloorPlanParser?.location(config.parameters, name),
      cycleMessage: (name) => `Referência circular no parâmetro ${name}`,
      invalidMessage: (name) => `O parâmetro ${name} precisa ser numérico`,
      read(name, resolve) {
        if (!Object.hasOwn(config.parameters, name))
          throw new Error(`Parâmetro desconhecido: params.${name}`);
        return FloorPlanExpressions.evaluate(
          config.parameters[name],
          (reference) => {
            if (!/^params\.[\w-]+$/.test(reference)) {
              throw new Error(
                `Valor de parâmetro inválido: ${reference}. Use números ou referências params.nome`,
              );
            }
            return resolve(reference.slice(7));
          },
        );
      },
    });
    for (const name of Object.keys(config.parameters)) evaluate(name);
    const visit = (value) => {
      if (typeof value === "string" && /\bparams\.[\w-]+/.test(value)) {
        if (/^params\.[\w-]+$/.test(value)) return evaluate(value.slice(7));
        return value.replace(
          /\bparams\.([\w-]+)/g,
          (_, name) => `(${evaluate(name)})`,
        );
      }
      if (!value || typeof value !== "object") return value;
      const childValue = (child, key) => {
        try {
          return key === "parameters" ? child : visit(child);
        } catch (error) {
          throw FloorPlanExpressions.withLocation(
            error,
            window.FloorPlanParser?.location(value, key) ??
              window.FloorPlanParser?.location(value),
          );
        }
      };
      const result = Array.isArray(value)
        ? value.map(childValue)
        : Object.fromEntries(
            Reflect.ownKeys(value).map((key) => [
              key,
              childValue(value[key], key),
            ]),
          );
      return window.FloorPlanParser?.copyLocation(value, result) ?? result;
    };
    return visit(config);
  },

  resolveFloorLevels(config) {
    const floors = config.floors ?? [config];
    const byId = new Map(
      floors.filter((floor) => floor.id).map((floor) => [floor.id, floor]),
    );
    const nodes = new Map(
      floors.map((floor) => [
        floor,
        {
          z0: { floor, axis: "z0" },
          z1: { floor, axis: "z1" },
        },
      ]),
    );
    const evaluate = FloorPlanExpressions.dependencies({
      label: ({ floor, axis }) => `${floor.id ?? "pavimento"}.${axis}`,
      location: ({ floor, axis }) =>
        window.FloorPlanParser?.location(floor, axis) ??
        window.FloorPlanParser?.location(floor),
      cycleMessage: (name) => `Referência circular na cota ${name}`,
      invalidMessage: (name) => `A cota ${name} precisa ser numérica e finita`,
      read({ floor, axis }, resolve) {
        const referenceValue = (reference) => {
          const match = reference.match(/^([A-Za-z_][\w-]*)\.(z0|z1)$/);
          const label = `${floor.id ?? "pavimento"}.${axis}`;
          if (!match)
            throw new Error(
              `Referência inválida na cota ${label}: ${reference}. Use ID-do-pavimento.z0 ou z1`,
            );
          const target = byId.get(match[1]);
          if (!target)
            throw new Error(
              `Pavimento desconhecido na cota ${label}: ${match[1]}`,
            );
          return resolve(nodes.get(target)[match[2]]);
        };
        if (axis === "z1" && floor.z1 === undefined) {
          return (
            resolve(nodes.get(floor).z0) +
            FloorPlanExpressions.evaluate(
              floor.h ?? floor.ceiling_height ?? floor.wall_max_height ?? 0,
              referenceValue,
            )
          );
        }
        return FloorPlanExpressions.evaluate(floor[axis] ?? 0, referenceValue);
      },
    });
    const resolved = floors.map((floor) => {
      const bottom = evaluate(nodes.get(floor).z0);
      const result = {
        ...floor,
        ...(floor.z0 !== undefined ? { z0: bottom } : {}),
      };
      result.z1 = evaluate(nodes.get(floor).z1);
      result.h = result.z1 - bottom;
      result[this.floorHeightDerivedKey] = true;
      return window.FloorPlanParser?.copyLocation(floor, result) ?? result;
    });
    const result = config.floors
      ? { ...config, floors: resolved }
      : resolved[0];
    return window.FloorPlanParser?.copyLocation(config, result) ?? result;
  },

  applyDefaults(config) {
    config = this.resolveParameters(this.normalizeWallSides(config));
    const defaults = config.config ?? {};
    const { room_wall_sides: roomWallSides, ...rawElementDefaults } = defaults;
    const {
      ceiling_height: _legacyCeilingHeight,
      wall_max_height: _legacyWallMaxHeight,
      ...floorDefaults
    } = defaults.floors ?? {};
    const elementDefaults = {
      ...rawElementDefaults,
      ...(defaults.floors
        ? {
            floors: {
              ...floorDefaults,
              h:
                floorDefaults.h ?? _legacyCeilingHeight ?? _legacyWallMaxHeight,
            },
          }
        : {}),
    };
    const useHouseSides = roomWallSides === "house";
    const planSide = (side) => side;
    const roomWithPlanWalls = (room) => {
      const result = { ...room };
      if (Array.isArray(room.walls)) {
        result.walls = room.walls.map(planSide);
      } else if (room.walls && typeof room.walls === "object") {
        result.walls = Object.fromEntries(
          Object.entries(room.walls).map(([side, state]) => [
            planSide(side),
            state,
          ]),
        );
      }
      if (room.parts) result.parts = room.parts.map(roomWithPlanWalls);
      return window.FloorPlanParser?.copyLocation(room, result) ?? result;
    };
    const roofDefaults = Object.fromEntries(
      ["type", "pitch", "eaves", "eave", "rake", "slope", "thickness"]
        .filter((key) => defaults.roofs?.[key] !== undefined)
        .map((key) => [key, defaults.roofs[key]]),
    );
    const roofWithDefaults = (roof) => {
      const result = { ...roofDefaults, ...roof };
      if (roofDefaults.eaves || roof.eaves) {
        const localLegacy =
          roof.eave === undefined
            ? {}
            : {
                left: Array.isArray(roof.eave) ? roof.eave[0] : roof.eave,
                right: Array.isArray(roof.eave) ? roof.eave[1] : roof.eave,
              };
        result.eaves = { ...roofDefaults.eaves, ...localLegacy, ...roof.eaves };
      }
      return result;
    };
    const { parts: _stairParts, ...stairDefaults } = defaults.stairs ?? {};
    const stairWithDefaults = (entry) => {
      const stair = {
        ...stairDefaults,
        ...entry,
        ...(stairDefaults.steps || entry.steps
          ? { steps: { ...stairDefaults.steps, ...entry.steps } }
          : {}),
        ...(stairDefaults.colors || entry.colors
          ? { colors: { ...stairDefaults.colors, ...entry.colors } }
          : {}),
      };
      const kind =
        stair.kind ??
        (FloorPlanGeometry.hasClass(stair.classes, "stair-landing")
          ? "landing"
          : "flight");
      const classes = new Set(
        String(stair.classes ?? "")
          .split(/\s+/)
          .filter(Boolean),
      );
      if (!stair.parts?.length)
        classes.add(kind === "landing" ? "stair-landing" : "stair-flight");
      const result = {
        ...stair,
        walls: stair.walls ?? [],
        classes: [...classes].join(" "),
      };
      if (stair.parts)
        result.parts = stair.parts.map((part, index) => {
          const inherited = FloorPlanStairPath.isPath(stair)
            ? Object.fromEntries(
                ["width", "riser", "tread", "type", "steps", "colors", "walls"]
                  .filter((key) => stair[key] !== undefined)
                  .map((key) => [key, stair[key]]),
              )
            : {};
          const normalized = stairWithDefaults({ ...inherited, ...part });
          // Generated paths need stable IDs even when the author omits them.
          if (FloorPlanStairPath.isPath(stair))
            normalized.id ??= `${stair.id}-part-${index + 1}`;
          return (
            window.FloorPlanParser?.copyLocation(part, normalized) ?? normalized
          );
        });
      return window.FloorPlanParser?.copyLocation(entry, result) ?? result;
    };
    const expand = (floor) => {
      const {
        ceiling_height: legacyCeilingHeight,
        wall_max_height: legacyWallMaxHeight,
        ...floorFields
      } = floor;
      if (
        floor.z1 !== undefined &&
        !floor[this.floorHeightDerivedKey] &&
        (floor.h !== undefined ||
          legacyCeilingHeight !== undefined ||
          legacyWallMaxHeight !== undefined)
      ) {
        throw FloorPlanExpressions.withLocation(
          new Error(
            "Não combine z1 com h, ceiling_height ou wall_max_height no mesmo piso",
          ),
          window.FloorPlanParser?.location(floor, "z1") ??
            window.FloorPlanParser?.location(floor),
        );
      }
      const result = {
        ...floorFields,
        ...(floor.h === undefined &&
        floor.z1 === undefined &&
        (legacyCeilingHeight ??
          legacyWallMaxHeight ??
          defaults.floors?.h ??
          defaults.floors?.ceiling_height ??
          defaults.floors?.wall_max_height) !== undefined
          ? {
              h:
                legacyCeilingHeight ??
                legacyWallMaxHeight ??
                defaults.floors?.h ??
                defaults.floors?.ceiling_height ??
                defaults.floors?.wall_max_height,
            }
          : {}),
        ...(useHouseSides && floor.rooms
          ? { rooms: floor.rooms.map(roomWithPlanWalls) }
          : {}),
        ...(floor.stairs
          ? {
              stairs: floor.stairs
                .map(stairWithDefaults)
                .map((stair) =>
                  useHouseSides ? roomWithPlanWalls(stair) : stair,
                ),
            }
          : {}),
        ...(floor.roofs ? { roofs: floor.roofs.map(roofWithDefaults) } : {}),
      };
      if (floor.roofs)
        result.roofs.forEach((roof, index) => {
          window.FloorPlanParser?.copyLocation(floor.roofs[index], roof);
        });
      return window.FloorPlanParser?.copyLocation(floor, result) ?? result;
    };
    const result = expand(config);
    if (config.floors) result.floors = config.floors.map(expand);
    if (result.terrain?.walls) {
      const walls = result.terrain.walls.map((wall) => {
        if (wall.base !== undefined && wall.base !== "terrain") {
          throw FloorPlanExpressions.withLocation(
            new Error('terrain.walls[].base deve ser "terrain"'),
            window.FloorPlanParser?.location(wall, "base") ??
              window.FloorPlanParser?.location(wall),
          );
        }
        return (
          window.FloorPlanParser?.copyLocation(wall, {
            ...wall,
            base: "terrain",
          }) ?? { ...wall, base: "terrain" }
        );
      });
      result.terrain = window.FloorPlanParser?.copyLocation(result.terrain, {
        ...result.terrain,
        walls,
      }) ?? {
        ...result.terrain,
        walls,
      };
    }
    // Internal definitions use plan coordinates, including when a floor is reloaded.
    if (useHouseSides) result.config = elementDefaults;
    return result;
  },

  fromText(sourceText) {
    return FloorPlanModel.fromConfig(FloorPlanParser.parse(sourceText));
  },

  normalizeRoomItems(config) {
    const locate = (source, result) =>
      window.FloorPlanParser?.copyLocation(source, result) ?? result;
    const expand = (floor) => {
      const items = [...(floor.items ?? [])];
      const rooms = floor.rooms?.map((room) => {
        if (!room.items) return room;
        const roomReference = (value) => {
          if (typeof value === "string") {
            return value.replace(
              /(^|[^\w.-])room(?=\.(?:[xyz](?:[01c])?|w|l|h|area)(?![\w.]))/g,
              (_, prefix) => `${prefix}${room.id}`,
            );
          }
          if (Array.isArray(value)) return value.map(roomReference);
          if (value && typeof value === "object" && "from" in value)
            return { ...value, from: roomReference(value.from), delta: roomReference(value.delta) };
          return value;
        };
        const absolute = (value, axis, endpoint = false) => {
          // Explicit geometric references and endpoint aliases remain absolute.
          // Numbers, parameters and arithmetic constants are local offsets.
          if (typeof value === "string") {
            const expression = value.replace(
              /(^|[^\w.])(x0|x1|xc|y0|y1|yc|z0|z1|zc)(?![\w.])/g,
              (match, prefix, name) =>
                endpoint && ["x0", "y0", "z0"].includes(name)
                  ? match
                  : `${prefix}${room.id}.${name}`,
            );
            if (
              /\b(?:x0|y0|z0)\b|\b[A-Za-z_][\w-]*\.[\w-]+/.test(
                expression.replace(/\bparams\.[\w-]+/g, "0"),
              )
            )
              return expression;
          }
          if (value && typeof value === "object") return value;
          return `${room.id}.${axis} + (${value ?? 0})`;
        };
        const point = (values, endpoint = false) =>
          values.map((value, index) =>
            absolute(value, ["x0", "y0", "z0"][index], endpoint),
          );
        room.items.forEach((source) => {
          const item = { ...source };
          for (const key of [
            "pos", "rectangle", "from", "to", "size", "x", "y", "z0", "z1", "zc",
            "x0", "x1", "xc", "y0", "y1", "yc", "w", "l", "h", "rotation",
            "inset", "outset",
          ]) {
            if (item[key] !== undefined) item[key] = roomReference(item[key]);
          }
          const result = { ...item };
          result.sourceRoomId = room.id;
          if (item.pos) result.pos = point(item.pos);
          if (item.rectangle)
            result.rectangle = item.rectangle.map((value, index) =>
              absolute(value, index % 2 ? "y0" : "x0", index >= 2),
            );
          for (const key of ["from", "to"])
            if (Array.isArray(item[key]))
              result[key] = point(item[key], key === "to");
          for (const [key, axis, endpoint] of [
            ["x", "x0", false],
            ["y", "y0", false],
            ["z0", "z0", false],
            ["x0", "x0", false],
            ["x1", "x0", true],
            ["y0", "y0", false],
            ["y1", "y0", true],
            ["z1", "z0", true],
          ]) {
            if (item[key] !== undefined)
              result[key] = absolute(item[key], axis, endpoint);
          }
          if (!result.pos && item.x !== undefined && item.y !== undefined) {
            result.pos = [result.x, result.y, result.z0 ?? `${room.id}.z0`];
            delete result.x;
            delete result.y;
            delete result.z0;
          }
          if (
            item.copy === undefined &&
            item.inset === undefined &&
            item.outset === undefined
          ) {
            if (result.pos) result.pos[2] ??= `${room.id}.z0`;
            else if (Array.isArray(result.from))
              result.from[2] ??= `${room.id}.z0`;
            else result.z0 ??= `${room.id}.z0`;
          }
          items.push(locate(source, result));
        });
        const { items: localItems, ...result } = room;
        return locate(room, result);
      });
      return locate(floor, {
        ...floor,
        ...(rooms ? { rooms } : {}),
        ...(items.length ? { items } : {}),
      });
    };
    const result = expand(config);
    if (config.floors) result.floors = config.floors.map(expand);
    return result;
  },

  assignMissingItemIds(config) {
    const usedIds = new Set();
    const collect = (value) => {
      if (!value || typeof value !== "object") return;
      if (Array.isArray(value)) {
        value.forEach(collect);
        return;
      }
      if (value.id != null) usedIds.add(String(value.id));
      Object.values(value).forEach(collect);
    };
    collect(config);
    for (const floor of config.floors ?? [config]) {
      (floor.items ?? []).forEach((item, index) => {
        if (item.id != null && String(item.id).trim()) return;
        const base = `generated-${floor.id ?? "floor"}-item-${index + 1}`;
        let id = base;
        let suffix = 2;
        while (usedIds.has(id)) id = `${base}-${suffix++}`;
        item.id = id;
        usedIds.add(id);
      });
    }
    return config;
  },

  fromConfig(config, coordinateAdapter) {
    const coordinateState = FloorPlanCoordinates.readState(config);
    const selectedAdapter =
      coordinateAdapter ?? FloorPlanCoordinates.adapterFor(coordinateState);
    const coordinateFrame = coordinateState.normalized
      ? (config[FloorPlanCoordinates.frameKey] ?? "legacy")
      : (selectedAdapter.coordinateFrame ?? "legacy");
    const warnings =
      config[this.deprecationWarningsKey] ?? this.collectDeprecations(config);
    config = this.normalizeWallSides(config);
    config = this.normalizeRoomItems(config);
    config = this.assignMissingItemIds(config);
    config = FloorPlanCoordinates.normalize(
      config,
      coordinateState,
      selectedAdapter,
    );
    config = this.resolveFloorLevels(this.applyDefaults(config));
    if (window.FloorPlanBayWindow)
      config = FloorPlanBayWindow.normalizeRoofs(config);
    FloorPlanCoordinates.markNormalized(
      config,
      coordinateState,
      coordinateFrame,
    );
    if (warnings.length) config[this.deprecationWarningsKey] = warnings;
    if (config.terrain?.grading !== undefined && !config.terrain.grading.grid)
      FloorPlanTerrainGeometry.profile(config.terrain.grading);
    const floors = config.floors ?? [config];
    const viewport = config.viewport ?? {
      size: [20, 20],
      origin: [-4.25, -4.25],
    };
    return {
      config,
      coordinateSystem: coordinateState.system,
      // The selected adapter identifies the model frame after normalization.
      coordinateFrame,
      warnings,
      floors,
      viewport,
      stairs: [
        ...(config.floors
          ? (config.stairs ?? []).map((stair) => {
              const floor = stair.scope
                ? floors.find((candidate) => candidate.id === stair.scope)
                : floors[0];
              return {
                stair,
                floor,
                floorId: floor?.id ?? null,
                floorLabel: floor?.label ?? null,
              };
            })
          : []),
        ...floors.flatMap((floor) =>
          (floor.stairs ?? []).map((stair) => ({
            stair,
            floor,
            floorId: floor.id ?? null,
            floorLabel: floor.label ?? null,
          })),
        ),
      ],
      rooms: floors.flatMap((floor) =>
        (floor.rooms ?? []).map((room) => ({
          room,
          floorId: floor.id ?? null,
          floorLabel: floor.label ?? null,
        })),
      ),
    };
  },

  calculateUnionArea(rectangles) {
    if (rectangles.some((part) => part.polygon))
      return FloorPlanGeometryOperations.unionPolygons(rectangles).reduce(
        (area, polygon) => area + FloorPlanGeometryOperations.area(polygon),
        0,
      );
    return FloorPlanGeometryOperations.partitionRectangles(rectangles).reduce(
      (area, part) => area + part.w * part.l,
      0,
    );
  },

  calculateNetRoomArea(room, rooms, items) {
    return FloorPlanRoomArea.netArea(
      room,
      FloorPlanRoomArea.deductionsFor(room, rooms, items),
    );
  },

  presentationFloors(plan) {
    const floors = plan.model?.floors ??
      plan.currentConfig?.floors ?? [plan.currentConfig];
    const storeyLevels = new Map();
    for (const floor of floors.filter(Boolean)) {
      if (floor.storey)
        storeyLevels.set(
          floor.storey,
          Math.min(
            storeyLevels.get(floor.storey) ?? Infinity,
            Number(floor.z0 ?? 0),
          ),
        );
    }
    const positions = floors.filter(Boolean).map((floor) => {
      const references = (floor.rooms ?? [])
        .map((room) => plan.roomReferences?.get(room.id))
        .filter(
          (reference) =>
            reference &&
            ["x0", "x1", "y0"].every(
              (key) => typeof reference[key] === "function",
            ),
        );
      return {
        floor,
        z: floor.storey
          ? storeyLevels.get(floor.storey)
          : Number(floor.z0 ?? 0),
        y: Math.min(...references.map((reference) => reference.y0())),
        x: Math.min(
          ...references.map((reference) =>
            plan.model?.coordinateFrame === "cartesian"
              ? reference.x0()
              : FloorPlanCoordinates.authoredX(
                  reference,
                  plan.model?.coordinateSystem,
                ),
          ),
        ),
      };
    });
    const compare = (a, b) => {
      for (const key of ["z", "y", "x"]) {
        if (a[key] === b[key]) continue;
        return a[key] < b[key] ? -1 : 1;
      }
      return 0;
    };
    return positions.sort(compare).map((entry) => entry.floor);
  },

  presentationStoreys(plan) {
    const groups = new Map();
    for (const floor of this.presentationFloors(plan)) {
      const key = floor.storey ? `storey:${floor.storey}` : floor;
      if (!groups.has(key))
        groups.set(key, {
          id: floor.storey ? `storey:${floor.storey}` : floor.id,
          storey: floor.storey,
          label:
            floor.label ||
            floor.storey ||
            floor.id ||
            "Pavimento",
          floors: [],
          floorIds: [],
          rooms: [],
        });
      const group = groups.get(key);
      group.floors.push(floor);
      group.floorIds.push(floor.id ?? null);
      group.rooms.push(...(floor.rooms ?? []));
    }
    return [...groups.values()];
  },

  independentWallFloorIndex(wall, floors) {
    if (wall.base === "level") {
      const basedFloor = floors.findIndex(
        (floor) => Math.abs(Number(floor.z0 ?? 0) - wall.baseZ) <= 1e-7,
      );
      if (basedFloor >= 0) return basedFloor;
    }

    const roomFloorIndexes = new Map();
    floors.forEach((floor, floorIndex) => {
      (floor.rooms ?? []).forEach((room) => {
        roomFloorIndexes.set(room.id, floorIndex);
      });
    });
    const touchedFloorIndexes = [
      ...new Set(
        (wall.touchedRoomIds ?? [])
          .map((roomId) => roomFloorIndexes.get(roomId))
          .filter((index) => index !== undefined),
      ),
    ];
    if (touchedFloorIndexes.length) return Math.min(...touchedFloorIndexes);

    const intersectingFloor = floors.findIndex((floor, index) => {
      const floorZ0 = Number(floor.z0 ?? 0);
      const nextZ0 = Number(floors[index + 1]?.z0);
      const floorTop = Number.isFinite(nextZ0)
        ? nextZ0
        : floorZ0 + Number(floor.h ?? 0);
      return wall.baseZ < floorTop && wall.topZ > floorZ0;
    });
    return intersectingFloor >= 0 ? intersectingFloor : null;
  },

  roomEntries(plan) {
    if (plan.allRooms?.length) return plan.allRooms;

    const stairs = plan.stairDefinitions ?? new Map();
    const invalidRooms = plan.invalidRoomIds ?? new Set();
    return [...(plan.roomReferences?.values() ?? [])]
      .filter(
        (reference) =>
          !stairs.has(reference.id) && !invalidRooms.has(reference.id),
      )
      .map((reference) => ({
        id: reference.id,
        label: reference.label,
        floorId: reference.floorId ?? null,
        floorLabel: reference.floorLabel ?? null,
        reference,
      }));
  },

  floorRows(floors, roomDefinitions, roomReferences) {
    const getReference = (room, floor) => {
      const reference = roomReferences?.get(room.id);
      if (
        reference &&
        typeof reference.x0 === "function" &&
        typeof reference.x1 === "function" &&
        typeof reference.y0 === "function" &&
        typeof reference.y1 === "function"
      ) {
        return reference;
      }

      const received =
        reference === undefined
          ? "undefined"
          : reference?.constructor?.name || typeof reference;
      throw new Error(
        `Invalid room reference for "${room.id}" on floor "${floor.id || floor.label || "unknown"}": expected x0(), x1(), y0(), y1(); received ${received}`,
      );
    };

    return floors.map((floor) => {
      const rooms = (floor.rooms ?? [])
        .filter((room) => roomDefinitions.get(room.id) === room)
        .map((room) => getReference(room, floor))
        .filter(Boolean);
      const baseRooms = (floor.rooms ?? [])
        .filter(
          (room) =>
            room.overlaps === undefined &&
            roomDefinitions.get(room.id) === room,
        )
        .map((room) => getReference(room, floor))
        .filter(Boolean);
      const dimensionRooms = baseRooms.length ? baseRooms : rooms;
      const areaRooms = baseRooms.length ? baseRooms : rooms;
      return {
        label: floor.label || floor.id || "Piso",
        count: rooms.length,
        width: dimensionRooms.length
          ? Math.max(...dimensionRooms.map((room) => room.x1())) -
            Math.min(...dimensionRooms.map((room) => room.x0()))
          : 0,
        height: dimensionRooms.length
          ? Math.max(...dimensionRooms.map((room) => room.y1())) -
            Math.min(...dimensionRooms.map((room) => room.y0()))
          : 0,
        area: FloorPlanModel.calculateUnionArea(
          areaRooms.flatMap((room) => room.geometryParts || []),
        ),
      };
    });
  },
};

window.FloorPlanModel = FloorPlanModel;
