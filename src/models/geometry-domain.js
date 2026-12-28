const stairAxisFor = (data, width, length) => {
  if (data.orientation === "longitudinal") return "vertical";
  if (data.orientation === "transverse") return "horizontal";
  return width >= length ? "horizontal" : "vertical";
};

const FloorPlanGeometryDomain = {
  normalizeRoomGeometry(plan, room) {
    const compound = Boolean(room.parts?.length);
    const parts = FloorPlanStairPath.isPath(room)
      ? FloorPlanStairPath.generate(plan, room)
      : compound
        ? plan.normalizeParts(room.parts)
        : [plan.normalizeGeometry(room)];
    const floor = plan.roomFloorConfigs?.get(room.id);
    if (window.FloorPlanBayWindow?.isBay(room))
      parts[0] = FloorPlanBayWindow.geometry(plan, room, parts[0]);
    const normalizedParts = parts.map((part) => ({
      ...part,
      id: part.id ?? room.id,
      ownerId: room.id,
      floorId: floor?.id ?? plan.currentFloorId ?? null,
    }));
    return {
      normalizedParts,
      nominalGeometry: compound
        ? FloorPlanGeometryBox.envelope(normalizedParts)
        : normalizedParts[0],
    };
  },

  normalizeGeometryAtFloor(plan, data, floorConfig) {
    const scoped = FloorPlanGeometry.inContext(plan, {
      floorZ: Number(floorConfig?.z0 ?? 0),
      floorX: plan.resolve(floorConfig?.x0 ?? 0),
      floorY: plan.resolve(floorConfig?.y0 ?? 0),
      floorId: floorConfig?.id ?? null,
    });
    return scoped.normalizeGeometry(data);
  },

  addSpanningStairs(plan, config, floorConfig) {
    const floors = config.floors ?? [config];
    // First-class compound stairs retain their source-floor context when projected.
    for (const entry of plan.allStairs ?? []) {
      if (entry.floor === floorConfig || plan.invalidRoomIds.has(entry.id))
        continue;
      if (
        plan.visibleStairOwnerIds?.has(entry.id) ||
        plan.projectedStairIds?.has(entry.id)
      )
        continue;
      const geometry = plan.getRoomGeometry(entry.id);
      if (
        geometry.z1() <= geometry.z0() ||
        plan.currentFloorHeight < geometry.z0() ||
        plan.currentFloorHeight > geometry.z1()
      )
        continue;
      const scoped = FloorPlanGeometry.inContext(plan, {
        floorZ: Number(entry.floor?.z0 ?? 0),
        floorX: plan.resolve(entry.floor?.x0 ?? 0),
        floorY: plan.resolve(entry.floor?.y0 ?? 0),
        floorId: entry.floorId ?? null,
      });
      scoped.addRoom({ ...entry.stair, derived: true, firstClassStair: true });
      plan.projectedStairIds?.add(entry.id);
    }
    const existingStairs = (floorConfig.rooms ?? [])
      .filter((room) =>
        FloorPlanGeometry.hasClass(room.classes, "stair-flight"),
      )
      .map((room) => plan.normalizeGeometry(room));
    const currentHeight = plan.currentFloorHeight;
    const floorBounds = (floorConfig.rooms ?? []).map((room) =>
      plan.getRoomGeometry(room.id),
    );

    floors.forEach((sourceFloor) => {
      (sourceFloor.rooms ?? [])
        .filter((room) =>
          FloorPlanGeometry.hasClass(room.classes, "stair-flight"),
        )
        .forEach((stair) => {
          const geometry = plan.normalizeGeometryAtFloor(stair, sourceFloor);
          if (
            geometry.h <= 0 ||
            currentHeight < geometry.z0 ||
            currentHeight > geometry.z1
          )
            return;
          const touchesFloor = floorBounds.some(
            (bounds) =>
              bounds &&
              geometry.x <= bounds.x1() + 1e-9 &&
              geometry.x + geometry.w >= bounds.x0() - 1e-9 &&
              geometry.y <= bounds.y1() + 1e-9 &&
              geometry.y + geometry.l >= bounds.y0() - 1e-9,
          );
          if (!touchesFloor) return;
          const alreadyVisible = existingStairs.some((existing) => {
            const overlapWidth = Math.max(
              0,
              Math.min(existing.x + existing.w, geometry.x + geometry.w) -
                Math.max(existing.x, geometry.x),
            );
            const overlapLength = Math.max(
              0,
              Math.min(existing.y + existing.l, geometry.y + geometry.l) -
                Math.max(existing.y, geometry.y),
            );
            const overlapArea = overlapWidth * overlapLength;
            const smallerArea = Math.min(
              existing.w * existing.l,
              geometry.w * geometry.l,
            );
            return smallerArea > 0 && overlapArea / smallerArea >= 0.95;
          });
          if (alreadyVisible) return;

          plan.addRoom({
            ...stair,
            derived: true,
            pos: [geometry.x, geometry.y, geometry.z0],
            size: [geometry.w, geometry.l, geometry.h],
          });
        });
    });
  },

  normalizeGeometry(plan, data) {
    const scoped = FloorPlanGeometry.inContext(plan, {
      itemReferences: Boolean(data?.[FloorPlanGeometry.itemDefinition]),
      roomBoundsCache: plan.itemRoomBoundsCache ?? new Map(),
    });
    const geometry = this.normalizeGeometryDefinition(scoped, data);
    // Renderers rotate the nominal rectangle around its center. Move that
    // rectangle so pos anchors the minimum corner of the rotated footprint.
    if (
      data.pos &&
      !data[FloorPlanGeometry.nominalPosition] &&
      geometry.rotation
    ) {
      const angle = (geometry.rotation * Math.PI) / 180;
      const snap = (value) => (Math.abs(value) < 1e-12 ? 0 : value);
      const c = snap(Math.abs(Math.cos(angle))),
        s = snap(Math.abs(Math.sin(angle)));
      const width = geometry.w * c + geometry.l * s;
      const length = geometry.w * s + geometry.l * c;
      const anchorX =
        data[window.FloorPlanCoordinates?.positionAnchorX] ?? "min";
      geometry.x += ((anchorX === "max" ? -1 : 1) * (width - geometry.w)) / 2;
      geometry.y += (length - geometry.l) / 2;
    }
    return geometry;
  },

  resolvePositionSizeDefinition(plan, data, isStair) {
    const [xValue, yValue, zValue] = data.pos ?? [data.x, data.y, data.z0];
    const [wValue, lValue, hValue] = data.size ?? [data.w, data.l, data.h];
    if ([xValue, yValue, wValue, lValue].some((value) => value === undefined)) {
      throw new Error("A figure needs pos/size or x/y/w/l values");
    }
    const authoredZ0 = plan.resolve(zValue ?? plan.currentFloorHeight);
    const authoredZ1 =
      data.z1 === undefined
        ? authoredZ0 + plan.resolve(hValue ?? 0)
        : plan.resolve(data.z1, { z0: authoredZ0 });
    const z0 = Math.min(authoredZ0, authoredZ1);
    const z1 = Math.max(authoredZ0, authoredZ1);
    const resolvedHeight =
      hValue === undefined ? undefined : plan.resolve(hValue);
    const h = resolvedHeight === undefined ? z1 - z0 : Math.abs(resolvedHeight);
    if (
      ![authoredZ0, authoredZ1].every(Number.isFinite) ||
      (data.z1 !== undefined &&
        resolvedHeight !== undefined &&
        Math.abs(Math.abs(resolvedHeight) - Math.abs(authoredZ1 - authoredZ0)) >
          1e-9)
    ) {
      throw new Error("Com z1, h deve corresponder à diferença entre z0 e z1");
    }
    const x = plan.resolve(xValue);
    const y = plan.resolve(yValue);
    const w = plan.resolve(wValue);
    const l = plan.resolve(lValue);
    const stairAxis = stairAxisFor(data, w, l);
    return {
      ...data,
      x,
      y,
      w,
      l,
      z0,
      z1,
      h,
      ...(isStair ? { stairAxis } : {}),
    };
  },

  resolveCopyDefinition(plan, data) {
    if (typeof data.copy !== "string" || !data.copy.trim()) {
      throw new Error(
        "Copy precisa informar o ID de uma referência geométrica",
      );
    }
    if (
      [
        "from",
        "to",
        "pos",
        "size",
        "rectangle",
        "inset",
        "outset",
        "x",
        "y",
        "w",
        "l",
        "h",
        "x0",
        "y0",
        "x1",
        "y1",
        "z0",
        "z1",
        "parts",
      ].some((key) => data[key] !== undefined)
    ) {
      throw new Error(
        "Copy não pode ser combinado com outra definição geométrica",
      );
    }
    const id = data.copy.trim();
    const reference = FloorPlanGeometry.referenceFor(
      plan,
      id,
      plan.partReferenceStack?.at(-1)?.get(id) ?? plan.references.get(id),
    );
    if (!reference) throw new Error(`Unknown geometric reference: ${id}`);
    const x = reference.x0(),
      y = reference.y0(),
      w = reference.w(),
      l = reference.l();
    const z0 = reference.z0 ? reference.z0() : plan.currentFloorHeight;
    const h = reference.h ? reference.h() : 0;
    if (
      ![x, y, w, l, z0, h].every(Number.isFinite) ||
      w <= 0 ||
      l <= 0 ||
      h < 0
    ) {
      throw new Error(`Copy precisa de uma geometria retangular válida: ${id}`);
    }
    return { ...data, x, y, w, l, z0, z1: z0 + h, h };
  },

  resolveRectangleDefinition(plan, data) {
    if (!Array.isArray(data.rectangle) || data.rectangle.length !== 4) {
      throw new Error("Rectangle precisa ter [x0, y0, x1, y1]");
    }
    if (
      data.inset !== undefined ||
      data.outset !== undefined ||
      data.pos !== undefined ||
      data.size !== undefined ||
      data.x !== undefined ||
      data.y !== undefined ||
      data.w !== undefined ||
      data.l !== undefined
    ) {
      throw new Error(
        "Rectangle não pode ser combinado com outra definição geométrica",
      );
    }
    const x0Value = plan.resolve(data.rectangle[0]);
    const y0Value = plan.resolve(data.rectangle[1]);
    const rectangleOrigin = {
      x0: x0Value,
      y0: y0Value,
      z0: plan.resolve(data.z0 ?? plan.currentFloorHeight),
    };
    const x1Value = plan.resolve(data.rectangle[2], rectangleOrigin);
    const y1Value = plan.resolve(data.rectangle[3], rectangleOrigin);
    if (![x0Value, y0Value, x1Value, y1Value].every(Number.isFinite)) {
      throw new Error("Rectangle precisa usar valores numéricos");
    }
    if (x1Value === x0Value || y1Value === y0Value) {
      throw new Error(
        "Rectangle precisa ter largura e altura diferentes de zero",
      );
    }
    const z0 = rectangleOrigin.z0;
    const authoredZ1 =
      data.z1 === undefined
        ? z0 + plan.resolve(data.h ?? 0)
        : plan.resolve(data.z1, { ...rectangleOrigin });
    const bottom = Math.min(z0, authoredZ1);
    const top = Math.max(z0, authoredZ1);
    const height = top - bottom;
    if (
      ![z0, authoredZ1].every(Number.isFinite) ||
      (data.z1 !== undefined &&
        data.h !== undefined &&
        plan.resolve(data.h) !== Math.abs(authoredZ1 - z0))
    ) {
      throw new Error("Com z1, h deve corresponder à diferença entre z0 e z1");
    }
    return {
      ...data,
      x: Math.min(x0Value, x1Value),
      y: Math.min(y0Value, y1Value),
      w: Math.abs(x1Value - x0Value),
      l: Math.abs(y1Value - y0Value),
      z0: bottom,
      z1: top,
      h: height,
    };
  },

  resolveFromToDefinition(plan, data) {
    if (data.inset !== undefined || data.outset !== undefined) {
      throw new Error("Inset/outset não pode ser combinado com from/to");
    }
    if (
      !Array.isArray(data.from) ||
      !Array.isArray(data.to) ||
      (data.from.length !== 2 && data.from.length !== 3) ||
      (data.to.length !== 2 && data.to.length !== 3)
    ) {
      throw new Error(
        "A geometria precisa ter from e to como [x, y] ou [x, y, z]",
      );
    }
    const fromValues = data.from.map((value) => plan.resolve(value));
    const localOrigin = {
      x0: fromValues[0],
      y0: fromValues[1],
      z0: fromValues[2] ?? plan.currentFloorHeight,
    };
    const toValues = data.to.map((value) => plan.resolve(value, localOrigin));
    const [fromX, fromY] = fromValues;
    const [toX, toY] = toValues;
    const fromZ = plan.resolve(fromValues[2] ?? plan.currentFloorHeight);
    const toZ = plan.resolve(toValues[2] ?? fromZ);
    const width = Math.abs(toX - fromX);
    const length = Math.abs(toY - fromY);
    if (
      ![fromX, fromY, toX, toY, fromZ, toZ].every(Number.isFinite) ||
      (width === 0 && length === 0)
    ) {
      throw new Error(
        "A geometria precisa usar coordenadas numéricas diferentes",
      );
    }
    const isStair = FloorPlanGeometry.hasClass(data.classes, "stair-flight");
    const stairAxis = stairAxisFor(data, width, length);
    const horizontal = stairAxis === "horizontal";
    return {
      ...data,
      x: Math.min(fromX, toX),
      y: Math.min(fromY, toY),
      w: width,
      l: length,
      z0: Math.min(fromZ, toZ),
      z1: Math.max(fromZ, toZ),
      h: Math.abs(toZ - fromZ),
      ...(isStair
        ? {
            stairAxis,
            stairDirection: (horizontal ? toX < fromX : toY < fromY)
              ? "reverse"
              : "forward",
            stairRise: toZ > fromZ ? "up" : toZ < fromZ ? "down" : "flat",
          }
        : {}),
    };
  },

  resolveInsetDefinition(plan, data) {
    if (!Array.isArray(data.inset) || ![3, 5].includes(data.inset.length)) {
      throw new Error(
        "Inset precisa ter [id, dx, dy] ou [id, left, front, right, rear]",
      );
    }
    const [
      referenceId,
      leftValue,
      frontValue,
      rightValue = leftValue,
      rearValue = frontValue,
    ] = data.inset;
    const reference = FloorPlanGeometry.referenceFor(
      plan,
      String(referenceId),
      plan.references.get(String(referenceId)),
    );
    if (!reference)
      throw new Error(`Unknown geometric reference: ${referenceId}`);
    const left = plan.resolve(leftValue);
    const front = plan.resolve(frontValue);
    const right = plan.resolve(rightValue);
    const rear = plan.resolve(rearValue);
    const baseWidth = reference.w();
    const baseLength = reference.l();
    if (
      ![left, front, right, rear, baseWidth, baseLength].every(Number.isFinite)
    ) {
      throw new Error(`Inset precisa usar valores numéricos: ${referenceId}`);
    }
    if (
      !(
        left >= 0 &&
        front >= 0 &&
        right >= 0 &&
        rear >= 0 &&
        left + right < baseWidth &&
        front + rear < baseLength
      )
    ) {
      throw new Error(
        `Inset deve ser não negativo e preservar largura e comprimento de ${referenceId}`,
      );
    }
    const z0 = reference.z0 ? reference.z0() : plan.currentFloorHeight;
    const h = reference.h ? reference.h() : 0;
    return {
      ...data,
      x: reference.x0() + left,
      y: reference.y0() + front,
      w: baseWidth - left - right,
      l: baseLength - front - rear,
      z0,
      z1: z0 + h,
      h,
    };
  },

  resolveOutsetDefinition(plan, data) {
    if (!Array.isArray(data.outset) || ![3, 5].includes(data.outset.length)) {
      throw new Error(
        "Outset precisa ter [id, dx, dy] ou [id, left, front, right, rear]",
      );
    }
    const [
      referenceId,
      leftValue,
      frontValue,
      rightValue = leftValue,
      rearValue = frontValue,
    ] = data.outset;
    const reference = FloorPlanGeometry.referenceFor(
      plan,
      String(referenceId),
      plan.references.get(String(referenceId)),
    );
    if (!reference)
      throw new Error(`Unknown geometric reference: ${referenceId}`);
    const left = plan.resolve(leftValue);
    const front = plan.resolve(frontValue);
    const right = plan.resolve(rightValue);
    const rear = plan.resolve(rearValue);
    const baseWidth = reference.w();
    const baseLength = reference.l();
    if (
      ![left, front, right, rear, baseWidth, baseLength].every(Number.isFinite)
    ) {
      throw new Error(`Outset precisa usar valores numéricos: ${referenceId}`);
    }
    if ([left, front, right, rear].some((value) => value < 0)) {
      throw new Error("Outset deve ser não negativo");
    }
    const z0 = reference.z0 ? reference.z0() : plan.currentFloorHeight;
    const h = reference.h ? reference.h() : 0;
    return {
      ...data,
      x: reference.x0() - left,
      y: reference.y0() - front,
      w: baseWidth + left + right,
      l: baseLength + front + rear,
      z0,
      z1: z0 + h,
      h,
    };
  },

  resolvePlanarLimitsDefinition(plan, data, isStair) {
    const planarLimitKeys = ["x0", "y0", "x1", "y1", "xc", "yc"];
    if (planarLimitKeys.some((key) => data[key] !== undefined)) {
      const conflictingKeys = [
        "from",
        "to",
        "pos",
        "size",
        "rectangle",
        "inset",
        "outset",
        "x",
        "y",
        "parts",
      ];
      if (conflictingKeys.some((key) => data[key] !== undefined)) {
        throw new Error(
          "Limites x0/y0/x1/y1 não podem ser combinados com outra definição geométrica",
        );
      }
      let authoredZ0 = plan.resolve(data.z0 ?? plan.currentFloorHeight);
      const origin = { z0: authoredZ0 };
      const lower = Object.fromEntries(
        ["x0", "y0"].filter((key) => data[key] !== undefined)
          .map((key) => [key, plan.resolve(data[key], origin)]),
      );
      const bounds = (lowKey, highKey, centerKey, sizeKey) => {
        const low = lower[lowKey];
        const high =
          data[highKey] === undefined
            ? undefined
            : plan.resolve(data[highKey], { ...origin, ...lower });
        const center =
          data[centerKey] === undefined
            ? undefined
            : plan.resolve(data[centerKey], origin);
        const size =
          data[sizeKey] === undefined
            ? undefined
            : plan.resolve(data[sizeKey], origin);
        const enoughValues =
          (low !== undefined && high !== undefined) ||
          (center !== undefined && size !== undefined) ||
          (center !== undefined && (low !== undefined || high !== undefined)) ||
          (size !== undefined && (low !== undefined || high !== undefined));
        if (
          [low, high, center, size].some(
            (value) => value !== undefined && !Number.isFinite(value),
          ) ||
          (size !== undefined && size <= 0) ||
          !enoughValues ||
          (low !== undefined &&
            high !== undefined &&
            center !== undefined &&
            Math.abs((low + high) / 2 - center) > 1e-9) ||
          (low !== undefined &&
            high !== undefined &&
            size !== undefined &&
            Math.abs(Math.abs(high - low) - size) > 1e-9) ||
          (center !== undefined &&
            size !== undefined &&
            low !== undefined &&
            Math.abs((low + (low + size)) / 2 - center) > 1e-9) ||
          (center !== undefined &&
            size !== undefined &&
            high !== undefined &&
            Math.abs((high - size + high) / 2 - center) > 1e-9)
        ) {
          throw new Error(
            `Informe ${lowKey}/${highKey}, ou ${centerKey} com ${sizeKey} ou um limite`,
          );
        }
        let a = low,
          b = high;
        if (a === undefined && b === undefined) {
          a = center - size / 2;
          b = center + size / 2;
        } else if (a === undefined)
          a = center === undefined ? b - size : 2 * center - b;
        else if (b === undefined)
          b = center === undefined ? a + size : 2 * center - a;
        if (
          center !== undefined &&
          size !== undefined &&
          Math.abs(Math.abs(b - a) - size) > 1e-9
        )
          throw new Error(
            `${centerKey} e ${sizeKey} não correspondem aos limites`,
          );
        return [Math.min(a, b), Math.max(a, b)];
      };
      const [x0, x1] = bounds("x0", "x1", "xc", "w");
      const [y0, y1] = bounds("y0", "y1", "yc", "l");
      const zCenter =
        data.zc === undefined
          ? undefined
          : plan.resolve(data.zc, { x0, y0, z0: authoredZ0 });
      const resolvedHeight =
        data.h === undefined ? undefined : plan.resolve(data.h);
      if (zCenter !== undefined && !Number.isFinite(zCenter))
        throw new Error("zc precisa ser numérico");
      if (
        zCenter !== undefined &&
        data.z0 === undefined &&
        data.z1 === undefined &&
        resolvedHeight !== undefined
      ) {
        authoredZ0 = zCenter - resolvedHeight / 2;
      }
      const authoredZ1 =
        data.z1 === undefined
          ? authoredZ0 + (resolvedHeight ?? 0)
          : plan.resolve(data.z1, { x0, y0, z0: authoredZ0 });
      if (zCenter !== undefined) {
        if (data.z1 === undefined && data.h === undefined)
          throw new Error("zc precisa ser combinado com z0 e z1 ou h");
        const derivedBottom =
          data.z1 === undefined ? authoredZ0 : Math.min(authoredZ0, authoredZ1);
        const derivedTop =
          data.z1 === undefined ? authoredZ1 : Math.max(authoredZ0, authoredZ1);
        if (Math.abs((derivedBottom + derivedTop) / 2 - zCenter) > 1e-9)
          throw new Error("zc não corresponde a z0/z1 ou z0/h");
      }
      const z0 = Math.min(authoredZ0, authoredZ1);
      const z1 = Math.max(authoredZ0, authoredZ1);
      const h =
        resolvedHeight === undefined ? z1 - z0 : Math.abs(resolvedHeight);
      if (
        data.h !== undefined &&
        Math.abs(Math.abs(resolvedHeight) - (z1 - z0)) > 1e-9
      ) {
        throw new Error(
          "Com z1, h deve corresponder à diferença entre z0 e z1",
        );
      }
      const stairAxis = stairAxisFor(data, x1 - x0, y1 - y0);
      return {
        ...data,
        x: x0,
        y: y0,
        x0,
        y0,
        x1,
        y1,
        w: x1 - x0,
        l: y1 - y0,
        z0: Math.min(z0, z1),
        z1: Math.max(z0, z1),
        h,
        ...(isStair
          ? {
              stairAxis,
              stairDirection: (stairAxis === "horizontal" ? x1 < x0 : y1 < y0)
                ? "reverse"
                : "forward",
              stairRise:
                authoredZ1 > authoredZ0
                  ? "up"
                  : authoredZ1 < authoredZ0
                    ? "down"
                    : "flat",
            }
          : {}),
      };
    }
    return null;
  },

  normalizeGeometryDefinition(plan, data) {
    const owner = plan.partOwners?.get(data.id);
    const parent = owner && plan.roomDefinitions?.get(owner);
    if (parent && FloorPlanStairPath.isPath(parent)) {
      return plan
        .getRoomGeometry(owner)
        .normalizedParts.find((part) => part.id === data.id);
    }
    if (data?.type && data.size === undefined && plan.itemTypes?.[data.type]) {
      const itemType = plan.itemTypes[data.type];
      data = {
        ...itemType,
        ...data,
        size:
          data.size ??
          (data.copy === undefined && data.x0 === undefined &&
            data.xc === undefined && data.yc === undefined && itemType.size
            ? [
                data.w ?? itemType.size[0],
                data.l ?? itemType.size[1],
                data.h ?? itemType.size[2],
              ]
            : undefined),
        classes: data.classes ?? itemType.classes,
        label: data.label ?? itemType.label,
        title: data.title ?? itemType.title ?? itemType.label,
      };
    }
    const rotation = plan.resolve(data.rotation ?? 0);
    if (!Number.isFinite(rotation)) {
      throw new Error("Rotation precisa ser um ângulo numérico em graus");
    }
    data = { ...data, rotation: ((rotation % 360) + 360) % 360 };
    if (data.copy !== undefined) return this.resolveCopyDefinition(plan, data);
    const isStair = FloorPlanGeometry.hasClass(data.classes, "stair-flight");
    if (data.inset !== undefined && data.outset !== undefined) {
      throw new Error("Uma geometria não pode combinar inset e outset");
    }
    const planarDefinition = this.resolvePlanarLimitsDefinition(
      plan,
      data,
      isStair,
    );
    if (planarDefinition) return planarDefinition;

    if (Array.isArray(data.from) || Array.isArray(data.to))
      return this.resolveFromToDefinition(plan, data);

    if (data.rectangle !== undefined)
      return this.resolveRectangleDefinition(plan, data);

    if (data.inset !== undefined)
      return this.resolveInsetDefinition(plan, data);

    if (data.outset !== undefined)
      return this.resolveOutsetDefinition(plan, data);

    return this.resolvePositionSizeDefinition(plan, data, isStair);
  },

  normalizeWalls(walls) {
    const sides = ["front", "right", "rear", "left"];
    const normalized = Object.fromEntries(sides.map((side) => [side, "open"]));

    if (walls === undefined) return normalized;
    if (Array.isArray(walls)) {
      sides.forEach((side) => {
        normalized[side] = "open";
      });
      walls.forEach((side) => {
        if (!sides.includes(side))
          throw new Error(`Invalid wall side: ${side}`);
        normalized[side] = "solid";
      });
      return normalized;
    }

    if (typeof walls === "string") {
      if (!["solid", "open", "virtual"].includes(walls)) {
        throw new Error(
          `Invalid wall state "${walls}". Use "solid", "open" or "virtual".`,
        );
      }
      sides.forEach((side) => {
        normalized[side] = walls;
      });
      return normalized;
    }

    if (typeof walls !== "object" || walls === null) {
      throw new Error("Walls must be an array or an object");
    }

    Object.entries(walls).forEach(([side, state]) => {
      if (!sides.includes(side)) throw new Error(`Invalid wall side: ${side}`);
      if (!["solid", "open", "virtual"].includes(state)) {
        throw new Error(
          `Invalid wall state "${state}". Use "solid", "open" or "virtual".`,
        );
      }
      normalized[side] = state;
    });
    return normalized;
  },
};

window.FloorPlanGeometryDomain = FloorPlanGeometryDomain;
