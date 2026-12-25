const FloorPlanOpeningDefinitions = {
  types: {
    fixed: "Fixa",
    casement: "De abrir",
    sliding: "De correr",
    awning: "Maxim-ar",
    tilt: "Basculante",
  },

  windowSashes(sashes) {
    if (
      !Array.isArray(sashes) ||
      sashes.length < 1 ||
      sashes.length > 32 ||
      !sashes.every((sash) =>
        ["fixed", "sliding", "casement", "awning", "tilt"].includes(sash),
      )
    ) {
      throw new Error(
        "sashes deve ser uma lista de 1 a 32 folhas fixed, sliding, casement, awning ou tilt",
      );
    }
    return [...sashes];
  },

  windowAppearance(opening) {
    const type =
      opening.sashes?.length === 1
        ? opening.sashes[0]
        : (opening.windowType ??
          (opening.type === undefined || opening.type === "window"
            ? "fixed"
            : opening.type));
    if (!Object.hasOwn(this.types, type))
      throw new Error(`Tipo de abertura de janela inválido: ${type}`);
    const direction = opening.direction ?? "right";
    if (
      !Object.hasOwn(
        { left: true, right: true, up: true, down: true },
        direction,
      )
    ) {
      throw new Error(`Direção de janela deslizante inválida: ${direction}`);
    }
    const arrangement = opening.arrangement ?? "side-by-side";
    if (!Object.hasOwn({ "side-by-side": true, stacked: true }, arrangement)) {
      throw new Error(`Disposição de folhas inválida: ${arrangement}`);
    }
    const framing = opening.framing ?? {};
    if (!framing || typeof framing !== "object" || Array.isArray(framing))
      throw new Error("framing precisa ser um objeto");
    const frameWidth = framing.frame ?? 0.04;
    const mullionWidth = framing.mullion ?? frameWidth * 0.6;
    const sillWidth = framing.sill ?? 0.06;
    const sillProjection = framing.sillProjection ?? 0.05;
    const casingWidth = framing.casing ?? 0.05;
    if (
      ![frameWidth, mullionWidth, sillWidth, sillProjection, casingWidth].every(
        (value) => Number.isFinite(value) && value >= 0 && value <= 0.2,
      )
    )
      throw new Error(
        "As larguras da moldura, dos montantes, do peitoril e da guarnição devem estar entre 0 e 0,2 m",
      );
    const frameColor = framing.color ?? "#454545";
    if (typeof frameColor !== "string" || !frameColor.trim())
      throw new Error("A cor da moldura precisa ser um texto válido");
    const glazing = opening.glazing ?? { columns: 4, rows: 4 };
    if (!glazing || typeof glazing !== "object" || Array.isArray(glazing))
      throw new Error("A grade de vidros precisa de columns e rows");
    const columns = glazing.columns ?? 1;
    const rows = glazing.rows ?? 1;
    if (
      ![columns, rows].every(
        (value) => Number.isInteger(value) && value >= 1 && value <= 32,
      )
    ) {
      throw new Error("A grade de vidros precisa de 1 a 32 colunas e linhas");
    }
    return {
      windowType: type,
      direction,
      arrangement,
      glazing: { columns, rows },
      framing: {
        frame: frameWidth,
        mullion: mullionWidth,
        sill: sillWidth,
        sillProjection,
        casing: casingWidth,
        color: frameColor,
      },
    };
  },

  positionField(opening, centerField) {
    const fields = ["xc", "yc", "offset", "dx", "dy"].filter((key) =>
      Object.hasOwn(opening, key),
    );
    if (fields.length > 1)
      throw new Error(`Use apenas um campo de posição: ${fields.join(", ")}.`);
    const [field] = fields;
    if ((field === "xc" || field === "yc") && field !== centerField)
      throw new Error(`${field} não é válido para a parede desta abertura.`);
    return field;
  },

  wallOffset(plan, opening, horizontal, wallStart, width) {
    const centerField = horizontal ? "xc" : "yc";
    const field = this.positionField(opening, centerField);
    if (field === centerField)
      return plan.resolve(opening[field]) - wallStart - width / 2;
    const offset =
      opening.offset ??
      opening.dx ??
      (horizontal
        ? (opening.position ?? opening.x)
        : (opening.dy ?? opening.position ?? opening.y));
    return offset === undefined ? undefined : plan.resolve(offset);
  },

  localModel(config, type, id) {
    if (id === undefined) return undefined;
    const models = config?.models ?? {};
    if (!Object.hasOwn(models, id)) {
      if (type === "window") return undefined; // Biblioteca de janelas.
      throw new Error(`Modelo de porta desconhecido: ${id}`);
    }
    const model = models[id];
    if (model?.type !== type || !["door", "window"].includes(type))
      throw new Error(`O modelo "${id}" precisa ter type: "${type}".`);
    return model;
  },

  withLocalModel(plan, opening) {
    const model = this.localModel(plan.currentConfig, opening.type, opening.model);
    if (!model) return opening;
    const merged = {
      ...(opening.type === "window"
        ? plan.currentConfig?.config?.windows ?? {}
        : {}),
      ...model,
      ...opening,
    };
    if (opening.w === undefined && opening.length !== undefined)
      merged.w = opening.length;
    if (opening.z0 !== undefined && opening.dz === undefined)
      delete merged.dz;
    return window.FloorPlanParser?.copyLocation(opening, merged) ?? merged;
  },

  windowDefaults(plan, opening = {}) {
    const configDefaults = plan.currentConfig?.config?.windows ?? {};
    const local = this.localModel(plan.currentConfig, "window", opening.model);
    const modelId = (local ? undefined : opening.model) ?? configDefaults.model;
    const model =
      local ?? (modelId ? window.FloorPlanWindowLibrary?.[modelId] : {});
    if (modelId && !model)
      throw new Error(`Modelo de janela desconhecido: ${modelId}`);
    const modelLegacyType = ["window", "door"].includes(model?.type)
      ? undefined
      : model?.type;
    const legacyType =
      opening.type && opening.type !== "window"
        ? opening.type
        : (opening.windowType ?? configDefaults.type ?? modelLegacyType);
    return {
      ...configDefaults,
      ...model,
      ...opening,
      sashes: opening.sashes ??
        (opening.type && opening.type !== "window"
          ? [opening.type]
          : undefined) ??
        (opening.windowType ? [opening.windowType] : undefined) ??
        model?.sashes ??
        configDefaults.sashes ?? [legacyType ?? "fixed"],
    };
  },

  windowZ0(plan, opening, floorZ0, fallbackZ0 = 0.9) {
    if (opening.dz !== undefined)
      return floorZ0 + plan.resolve(opening.dz);
    if (opening.z0 !== undefined) return plan.resolve(opening.z0);

    const configDefaults = plan.currentConfig?.config?.windows ?? {};
    const modelId = opening.model ?? configDefaults.model;
    const local = this.localModel(plan.currentConfig, "window", modelId);
    const model =
      local ??
      (modelId ? window.FloorPlanWindowLibrary?.[modelId] : undefined) ??
      {};
    const offset =
      model.z0 ?? model.dz ?? configDefaults.z0 ?? configDefaults.dz ?? fallbackZ0;
    return floorZ0 + plan.resolve(offset);
  },

  doorAppearance(opening) {
    const horizontal = ["front", "rear"].includes(opening.wall);
    const axisValues = horizontal ? ["x0", "x1"] : ["y0", "y1"];
    const authoredHinge = opening.hinge ?? axisValues[0];
    let hinge;
    if (axisValues.includes(authoredHinge)) {
      hinge = authoredHinge === axisValues[0] ? "start" : "end";
    } else if (["start", "end"].includes(authoredHinge)) {
      hinge = authoredHinge;
    } else {
      throw new Error(
        `hinge inválido para parede ${opening.wall}: use ${axisValues.join(" ou ")}`,
      );
    }
    const opens = opening.opens ?? "inside";
    const angle = opening.angle ?? 90;
    if (!["start", "end"].includes(hinge))
      throw new Error("hinge deve indicar uma extremidade da abertura");
    if (!["inside", "outside"].includes(opens))
      throw new Error("opens deve ser inside ou outside");
    if (!Number.isFinite(angle) || angle <= 0 || angle > 180)
      throw new Error("angle deve ser maior que 0 e no máximo 180 graus");
    return { hinge, opens, angle };
  },

  doorComponents(door) {
    const frame = 0.04;
    const along = door.horizontal ? "x" : "y";
    const part = (kind, offset, w, z0, h) => ({
      ...door.element,
      kind,
      [along]: door[along] + offset,
      w,
      z0,
      h,
      z1: z0 + h,
    });
    return [
      part("frame", -frame, frame, door.z0, door.h + frame),
      part("frame", door.w, frame, door.z0, door.h + frame),
      part("frame", 0, door.w, door.z1, frame),
      part("sash", 0, door.w, door.z0, door.h),
    ];
  },

  verticalDefaults(plan) {
    const defaults = {
      door: { w: 0.8, z0: 0, h: 2.1 },
      opening: { w: 1.0, z0: 0, h: 2.1 },
      window: { w: 0.9, z0: 0.9, h: 1.5 },
      ...(plan.catalog.openings || {}),
    };
    for (const type of Object.keys(defaults)) {
      const config = plan.currentConfig?.config ?? {};
      const key = { door: "doors", window: "windows", opening: "openings" }[
        type
      ];
      const windowModel =
        type === "window" && config.windows?.model
          ? (window.FloorPlanWindowLibrary?.[config.windows.model] ?? {})
          : {};
      const configured = {
        ...(config.openings?.[type] ?? {}),
        ...(config[key] ?? {}),
        ...windowModel,
      };
      defaults[type] = { ...defaults[type] };
      for (const key of ["w", "h", "z0"]) {
        if (configured[key] !== undefined)
          defaults[type][key] = configured[key];
      }
    }
    return defaults;
  },
};

window.FloorPlanOpeningDefinitions = FloorPlanOpeningDefinitions;
