const contextFieldDescriptor = (key) =>
  Object.freeze({
    get() {
      return this.resolutionContext[key];
    },
  });
const contextFieldDescriptors = Object.freeze({
  currentFloorHeight: contextFieldDescriptor("floorZ"),
  currentFloorX: contextFieldDescriptor("floorX"),
  currentFloorY: contextFieldDescriptor("floorY"),
  currentFloorId: contextFieldDescriptor("floorId"),
  itemReferenceContext: contextFieldDescriptor("itemReferences"),
  itemRoomBoundsCache: contextFieldDescriptor("roomBoundsCache"),
  partReferenceStack: contextFieldDescriptor("partScopes"),
});

const FloorPlanGeometry = {
  itemDefinition: Symbol("item-definition"),
  nominalPosition: Symbol("nominal-position"),

  hasClass(value, name) {
    if (Array.isArray(value)) return value.includes(name);
    return typeof value === "string" && value.split(/\s+/).includes(name);
  },

  stairSurface(part, { flatLanding = false, finitePlane = false } = {}) {
    const flight = this.hasClass(part.classes, "stair-flight");
    if (!flight && !this.hasClass(part.classes, "stair-landing")) return null;
    if (
      (part.rotation ?? 0) !== 0 ||
      !(part.w > 0 && part.l > 0) ||
      ![part.x, part.y, part.z0, part.z1].every(Number.isFinite) ||
      (flight &&
        (!(part.h > 0) ||
          !["horizontal", "vertical"].includes(part.stairAxis))) ||
      (flatLanding && !flight && Math.abs(part.z1 - part.z0) > 1e-7)
    )
      return null;
    let plane;
    try {
      plane = flight
        ? FloorPlanWalls.stairUndersidePlane(part)
        : [0, 0, 1, -part.z0];
    } catch {
      return null;
    }
    if (finitePlane && !plane.every(Number.isFinite)) return null;
    const polygon = FloorPlanGeometryOperations.rectangle(part).map(
      ([x, y]) => [x, y, -(plane[0] * x + plane[1] * y + plane[3]) / plane[2]],
    );
    return { flight, plane, polygon };
  },

  context(plan) {
    return (
      plan.resolutionContext ??
      Object.freeze({
        floorZ: plan.currentFloorHeight,
        floorX: plan.currentFloorX ?? 0,
        floorY: plan.currentFloorY ?? 0,
        floorId: plan.currentFloorId ?? null,
        itemReferences: Boolean(plan.itemReferenceContext),
        roomBoundsCache: plan.itemRoomBoundsCache,
        partScopes: plan.partReferenceStack ?? [],
      })
    );
  },

  // A synchronous resolution facade shares model maps, but never changes the
  // caller's floor, reference policy or local scopes. Legacy method names stay
  // readable while consumers migrate to the explicit context contract.
  inContext(plan, overrides) {
    const context = Object.freeze({ ...this.context(plan), ...overrides });
    return Object.create(plan.resolutionOwner ?? plan, {
      resolutionContext: { value: context },
      resolutionOwner: { value: plan.resolutionOwner ?? plan },
      ...contextFieldDescriptors,
    });
  },

  // Existing lazy references close over the original plan. Bridge that legacy
  // boundary with one context pointer, rather than mutating individual fields.
  // Do not use this synchronous bridge for presentation or asynchronous work.
  withReferenceContext(plan, context, calculate) {
    const owner = plan.resolutionOwner ?? plan;
    if (owner.resolutionContext === context) return calculate();
    if (Object.hasOwn(owner, "resolutionContext")) {
      const previous = owner.resolutionContext;
      owner.resolutionContext = context;
      if (owner.resolutionContext === context) {
        try {
          return calculate();
        } finally {
          owner.resolutionContext = previous;
        }
      }
    }
    const descriptor = Object.getOwnPropertyDescriptor(
      owner,
      "resolutionContext",
    );
    if (descriptor?.writable) {
      owner.resolutionContext = context;
      try {
        return calculate();
      } finally {
        owner.resolutionContext = descriptor.value;
      }
    }
    Object.defineProperty(owner, "resolutionContext", {
      value: context,
      writable: true,
      configurable: true,
    });
    try {
      return calculate();
    } finally {
      if (descriptor)
        Object.defineProperty(owner, "resolutionContext", descriptor);
      else delete owner.resolutionContext;
    }
  },

  // Reference definitions must resolve in their own context, never in the
  // context of the item that happens to be reading them.
  referenceFor(plan, id, reference) {
    if (!reference) return reference;
    const context = this.context(plan);
    const nominalContext = context.itemReferences
      ? Object.freeze({ ...context, itemReferences: false })
      : context;
    return new Proxy(reference, {
      get(target, key) {
        const value = FloorPlanGeometry.withReferenceContext(
          plan,
          nominalContext,
          () => Reflect.get(target, key, target),
        );
        if (typeof value !== "function") return value;
        return (...args) => {
          if (
            context.itemReferences &&
            plan.roomDefinitions?.has(id) &&
            ["x0", "x1", "xc", "y0", "y1", "yc", "w", "l", "area"].includes(key)
          ) {
            let bounds = context.roomBoundsCache?.get(id);
            if (!bounds) {
              const nominalPlan = FloorPlanGeometry.inContext(plan, {
                itemReferences: false,
              });
              bounds = FloorPlanWalls.itemRoomBounds(nominalPlan, id);
              context.roomBoundsCache?.set(id, bounds);
            }
            return bounds[key]();
          }
          return FloorPlanGeometry.withReferenceContext(
            plan,
            nominalContext,
            () => value.apply(target, args),
          );
        };
      },
    });
  },
  stairSteps(stair) {
    if (stair.type === "solid-flared") {
      const widths = stair.steps?.widths;
      const cross = stair.stairAxis === "horizontal" ? stair.l : stair.w;
      if (
        !Array.isArray(widths) ||
        widths.length < 2 ||
        widths.some(
          (w, i) =>
            !Number.isFinite(w) ||
            w <= 0 ||
            w > cross + 1e-8 ||
            (i > 0 && w > widths[i - 1]),
        )
      ) {
        throw new Error(
          "Informe larguras positivas, da base ao topo, em ordem decrescente e dentro do lance",
        );
      }
      const run = stair.stairAxis === "horizontal" ? stair.w : stair.l;
      return {
        risers: widths.length,
        treads: widths.length,
        rise: stair.h / widths.length,
        run: run / widths.length,
      };
    }
    const risers = stair.risers ?? Math.max(1, Math.round(stair.h / 0.16));
    if (
      !Number.isInteger(risers) ||
      (risers < 2 && stair.risers !== undefined)
    ) {
      throw new Error(
        "O número de espelhos precisa ser um inteiro maior ou igual a 2",
      );
    }
    const treads = stair.risers === undefined ? risers : risers - 1;
    const run = stair.stairAxis === "horizontal" ? stair.w : stair.l;
    return { risers, treads, rise: stair.h / risers, run: run / treads };
  },

  stairBoxes(stair) {
    const { treads, run: treadRun, rise } = this.stairSteps(stair);
    const horizontal = stair.stairAxis === "horizontal";
    const run = horizontal ? stair.w : stair.l;
    const cross = horizontal ? stair.l : stair.w;
    const increasing =
      (stair.stairDirection !== "reverse") === (stair.stairRise !== "down");
    return Array.from({ length: treads }, (_, index) => {
      const solid = stair.type === "solid-flared";
      const depth = solid ? run - index * treadRun : treadRun;
      const width = solid ? stair.steps.widths[index] : cross;
      const offset = increasing
        ? index * treadRun
        : solid
          ? 0
          : run - (index + 1) * treadRun;
      const x = stair.x + (horizontal ? offset : (cross - width) / 2);
      const y = stair.y + (horizontal ? (cross - width) / 2 : offset);
      const h = (index + 1) * rise;
      return {
        x,
        y,
        w: horizontal ? depth : width,
        l: horizontal ? width : depth,
        z0: stair.z0,
        z1: stair.z0 + h,
        h,
        index,
      };
    });
  },

  stairGradientRange(floorZ, parts) {
    return {
      base: Math.min(floorZ, ...parts.map((part) => part.z0)),
      top: Math.max(floorZ, ...parts.map((part) => part.z1)),
    };
  },

  stairGradientRatio(z, range) {
    const span = range.top - range.base;
    return span > 0 ? Math.max(0, Math.min(1, (z - range.base) / span)) : 0;
  },

  resolveExpression(expression, localOrigin = null) {
    return FloorPlanExpressions.evaluate(expression, (token) =>
      this.resolve(token, localOrigin),
    );
  },

  resolve(value, localOrigin = null) {
    if (typeof value === "number") return value;

    if (typeof value === "string") {
      if (value.trim() !== "") {
        const numeric = Number(value);
        if (Number.isFinite(numeric)) return numeric;
      }
    }

    if (typeof value === "object" && value !== null) {
      return this.resolve(value.from, localOrigin) + Number(value.delta ?? 0);
    }

    const reference = String(value).trim();
    if (
      reference === "floor.x0" ||
      reference === "floor.y0" ||
      reference === "floor.z0"
    ) {
      const context = FloorPlanGeometry.context(this);
      if (context.floorId != null) {
        if (reference === "floor.x0") return context.floorX ?? 0;
        if (reference === "floor.y0") return context.floorY ?? 0;
        return context.floorZ ?? 0;
      }
    }
    if (reference === "x0" || reference === "y0" || reference === "z0") {
      if (localOrigin?.[reference] !== undefined) return localOrigin[reference];
      if (reference === "x0") return this.currentFloorX ?? 0;
      if (reference === "y0") return this.currentFloorY ?? 0;
      if (reference === "z0") return this.currentFloorHeight ?? 0;
    }
    if (
      reference.includes("(") ||
      reference.includes(")") ||
      reference.startsWith("+") ||
      reference.startsWith("-") ||
      reference.includes("*") ||
      reference.includes("/") ||
      /\s[+-]\s/.test(reference) ||
      /^(?:x0|y0|z0)\s*[+-]/.test(reference)
    ) {
      return this.resolveExpression(reference, localOrigin);
    }

    const partMatch = reference.match(
      /^([\w-]+)\.([\w-]+)\.(x|x0|x1|xc|y|y0|y1|yc|z0|z1|zc|w|l|h|area)(?:\s*([+-])\s*(\d+(?:\.\d+)?))?$/,
    );
    if (partMatch) {
      const [, roomId, partId, method, operator, amount] = partMatch;
      const room = FloorPlanGeometry.referenceFor(
        this,
        roomId,
        FloorPlanGeometry.context(this).partScopes.at(-1)?.get(roomId) ||
          this.references.get(roomId),
      );
      if (!room) {
        throw new Error(
          `Unknown room reference: ${roomId} in geometric expression "${reference}"`,
        );
      }
      const part = room.partReferences?.get(partId);
      if (!part) throw new Error(`Unknown part reference: ${roomId}.${partId}`);
      const offset = amount ? Number(amount) : 0;
      const resolvedMethod = { x: "x0", y: "y0" }[method] || method;
      return part[resolvedMethod]() + (operator === "-" ? -offset : offset);
    }

    const match = reference.match(
      /^([\w-]+)\.(x|x0|x1|xc|y|y0|y1|yc|z0|z1|zc|w|l|h|area)(?:\s*([+-])\s*(\d+(?:\.\d+)?))?$/,
    );
    if (!match) throw new Error(`Invalid geometric reference: ${value}`);

    const [, roomId, method, operator, amount] = match;
    const room = FloorPlanGeometry.referenceFor(
      this,
      roomId,
      FloorPlanGeometry.context(this).partScopes.at(-1)?.get(roomId) ||
        this.references.get(roomId),
    );
    if (!room) {
      throw new Error(
        `Unknown room reference: ${roomId} in geometric expression "${reference}"`,
      );
    }

    const offset = amount ? Number(amount) : 0;
    const resolvedMethod = { x: "x0", y: "y0" }[method] || method;
    return room[resolvedMethod]() + (operator === "-" ? -offset : offset);
  },
};

window.FloorPlanGeometry = FloorPlanGeometry;
