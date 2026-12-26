// Transitional bridge between the historical and Cartesian X axes.
const FloorPlanLegacyCoordinateReflection = {
  get positionAnchorX() {
    return FloorPlanCoordinates.positionAnchorX;
  },

  // The former terrain frame starts at the first front vertex but points
  // left. Convert its building offset once after reference bounds exist.
  prepareSitePlacement(plan, config) {
    const building = config.building;
    if (
      !config.terrain?.boundary_order?.length ||
      !building?.position ||
      (building.anchor && building.anchor !== "terrain.front-start")
    )
      return;
    const x = Number(building.position.x);
    if (!Number.isFinite(x))
      throw new Error("Building position needs numeric x and y values");
    building.position.x = -x - plan.buildingReferenceBounds().width;
  },
  // Small arithmetic trees keep references and parameters symbolic during an
  // axis change. No user expression is evaluated as JavaScript.
  expression(value) {
    if (typeof value === "number") return value;
    const tokens =
      String(value).match(
        /[A-Za-z_][\w.-]*|\d+(?:\.\d+)?(?:e[+-]?\d+)?|[()+*/-]/gi,
      ) ?? [];
    if (tokens.join("") !== String(value).replace(/\s/g, ""))
      throw new Error(`Expressão geométrica inválida: ${value}`);
    let index = 0;
    const primary = () => {
      const token = tokens[index++];
      if (token === "-") return this.negate(primary());
      if (token === "+") return primary();
      if (token === "(") {
        const node = sum();
        if (tokens[index++] !== ")")
          throw new Error(`Expressão geométrica inválida: ${value}`);
        return node;
      }
      if (!token || [")", "*", "/"].includes(token))
        throw new Error(`Expressão geométrica inválida: ${value}`);
      return Number.isFinite(Number(token)) ? Number(token) : token;
    };
    const product = () => {
      let node = primary();
      while (["*", "/"].includes(tokens[index]))
        node = this.operation(tokens[index++], node, primary());
      return node;
    };
    const sum = () => {
      let node = product();
      while (["+", "-"].includes(tokens[index]))
        node = this.operation(tokens[index++], node, product());
      return node;
    };
    const result = sum();
    if (index !== tokens.length)
      throw new Error(`Expressão geométrica inválida: ${value}`);
    return result;
  },

  negate(node) {
    if (typeof node === "number") return -node || 0;
    if (node?.op === "neg") return node.a;
    if (node?.op === "+")
      return this.operation("+", this.negate(node.a), this.negate(node.b));
    if (node?.op === "-")
      return this.operation("+", this.negate(node.a), node.b);
    return { op: "neg", a: node };
  },

  operation(op, a, b) {
    if (typeof a === "number" && typeof b === "number") {
      if (op === "/" && b === 0)
        throw new Error("Divisão por zero na transformação dos eixos");
      return Number(
        {
          "+": () => a + b,
          "-": () => a - b,
          "*": () => a * b,
          "/": () => a / b,
        }
          [op]()
          .toPrecision(15),
      );
    }
    if (op === "+" || op === "-") {
      const terms = new Map();
      let constant = 0;
      const collect = (node, sign) => {
        if (typeof node === "number") constant += sign * node;
        else if (node?.op === "neg") collect(node.a, -sign);
        else if (node?.op === "+" || node?.op === "-") {
          collect(node.a, sign);
          collect(node.b, node.op === "-" ? -sign : sign);
        } else {
          const key = this.format(node);
          const term = terms.get(key) ?? { node, count: 0 };
          term.count += sign;
          terms.set(key, term);
        }
      };
      collect(a, 1);
      collect(b, op === "-" ? -1 : 1);
      let result = null;
      for (const { node, count } of terms.values()) {
        if (!count) continue;
        const term =
          Math.abs(count) === 1
            ? node
            : { op: "*", a: Math.abs(count), b: node };
        result =
          result === null
            ? count < 0
              ? this.negate(term)
              : term
            : { op: count < 0 ? "-" : "+", a: result, b: term };
      }
      constant = Number(constant.toPrecision(15));
      if (result === null) return constant;
      return constant === 0
        ? result
        : { op: constant < 0 ? "-" : "+", a: result, b: Math.abs(constant) };
    }
    if (op === "*" && (a === 0 || b === 0)) return 0;
    if ((op === "*" || op === "/") && b === 1) return a;
    return { op, a, b };
  },

  map(node, replace) {
    if (typeof node === "string") return replace(node);
    if (typeof node === "number") return node;
    if (node.op === "neg") return this.negate(this.map(node.a, replace));
    return this.operation(
      node.op,
      this.map(node.a, replace),
      this.map(node.b, replace),
    );
  },

  format(node, parent = 0) {
    if (typeof node !== "object") return String(node);
    const precedence =
      node.op === "neg" ? 3 : ["*", "/"].includes(node.op) ? 2 : 1;
    const text =
      node.op === "neg"
        ? `-${this.format(node.a, precedence)}`
        : `${this.format(node.a, precedence)} ${node.op} ${this.format(node.b, precedence + (node.op === "-" || node.op === "/" ? 1 : 0))}`;
    return precedence < parent ? `(${text})` : text;
  },

  scalar(value) {
    if (
      typeof value !== "string" ||
      !/(?:\.(?:x0|x1|xc|x)\b|\bx0\b)/.test(value)
    )
      return value;
    const node = this.map(this.expression(value), (name) => {
      if (name === "x0" || name === "floor.x0") return this.negate(name);
      const match = name.match(/^(?!params\.)(.+)\.(x0|x1|xc|x)$/);
      if (!match) return name;
      const axis = { x0: "x1", x1: "x0", x: "x1", xc: "xc" }[match[2]];
      return this.negate(`${match[1]}.${axis}`);
    });
    return typeof node === "number" ? node : this.format(node);
  },

  arithmetic(op, a, b) {
    const result = this.operation(op, this.expression(a), this.expression(b));
    return typeof result === "number" ? result : this.format(result);
  },

  negative(value) {
    const result = this.negate(this.expression(value));
    return typeof result === "number" ? result : this.format(result);
  },

  reflectX(config, catalog = window.FloorPlanCatalog) {
    const preserved = new Set([
      "terrain",
      "building",
      "parameters",
      "id",
      "label",
      "title",
      "summary",
      "$schema",
      "classes",
      "color",
    ]);
    const visit = (value, key) => {
      if (preserved.has(key)) return FloorPlanParser.cloneWithMetadata(value);
      if (!value || typeof value !== "object")
        return ["x0", "x1"].includes(key) ? value : this.scalar(value);
      const result = Array.isArray(value)
        ? value.map((child) => visit(child))
        : Object.fromEntries(
            Object.entries(value).map(([name, child]) => [
              name,
              visit(child, name),
            ]),
          );
      return FloorPlanParser.copyMetadata(value, result);
    };
    const result = visit(config);
    const side = (value) =>
      value === "left" ? "right" : value === "right" ? "left" : value;
    const point = (values) => [this.negative(values[0]), ...values.slice(1)];
    const houseWalls = config.config?.room_wall_sides === "house";
    if (houseWalls) delete result.config.room_wall_sides;
    if (result.viewport?.origin)
      result.viewport.origin[0] = this.arithmetic(
        "-",
        this.negative(result.viewport.origin[0]),
        result.viewport.size[0],
      );
    const widthOf = (entry) =>
      entry.size?.[0] ??
      entry.w ??
      (entry.type === "range" && entry.burners === 6
        ? 0.681
        : catalog?.items?.[entry.type]?.size?.[0]);
    const openingDefaults = window.FloorPlanOpeningDefinitions.verticalDefaults(
      { catalog: catalog ?? {}, currentConfig: result },
    );
    const opening = (entry, owner, category) => {
      const sourceKey = entry.wall !== undefined ? "wall" : "from";
      const source = entry[sourceKey];
      const match =
        typeof source === "string" &&
        source.match(/^(.*\.)(left|right|front|rear)$/);
      const wall = match?.[2] ?? source;
      if (["front", "rear"].includes(wall) && entry.xc !== undefined)
        entry.xc = this.negative(entry.xc);
      const positionKey = ["offset", "dx", "position", "x"].find(
        (key) => entry[key] !== undefined,
      );
      if (["front", "rear"].includes(wall) && positionKey) {
        const roomId = match ? match[1].slice(0, -1) : owner;
        const model = result.models?.[entry.model];
        const modelWidth = model?.type === category ? model.w : undefined;
        const width =
          entry.w ?? entry.length ?? modelWidth ?? openingDefaults[category]?.w;
        if (!roomId || width === undefined)
          throw new Error(
            "A transformação da abertura precisa do cômodo e da largura",
          );
        entry[positionKey] = this.arithmetic(
          "-",
          this.arithmetic("-", `${roomId}.w`, entry[positionKey]),
          width,
        );
      }
      if (["front", "rear"].includes(wall) && category === "door")
        entry.hinge = (entry.hinge ?? "start") === "start" ? "end" : "start";
      if (typeof source === "string")
        entry[sourceKey] = (match?.[1] ?? "") + side(wall);
      if (
        entry.rectangle ||
        entry.pos ||
        entry.parts ||
        entry.inset ||
        entry.outset ||
        entry.x0 !== undefined ||
        entry.x1 !== undefined
      )
        geometry(entry);
    };
    const geometry = (entry) => {
      if (entry.x0 !== undefined && entry.x1 !== undefined) {
        const x0 = entry.x0;
        const x1 = entry.x1;
        entry.x0 = this.negative(this.scalar(x1));
        entry.x1 = this.negative(this.scalar(x0));
      }
      if (entry.rectangle) {
        const [a, y, b, y1] = entry.rectangle;
        // x0 in a rectangle's far endpoint refers to its first point. Expand
        // it before exchanging the endpoints, so local offsets retain meaning.
        const expand = (value) => {
          if (typeof value !== "string") return value;
          return this.format(
            this.map(this.expression(value), (name) =>
              name === "x0" ? this.expression(this.negative(a)) : name,
            ),
          );
        };
        entry.rectangle = [
          this.negative(expand(b)),
          y,
          this.negative(a),
          expand(y1),
        ];
      }
      if (entry.pos) {
        const width = widthOf(entry) ?? 0;
        entry.pos = point(entry.pos);
        entry.pos[0] = this.arithmetic("-", entry.pos[0], width);
        // After reflection, pos identifies the maximum X edge of the
        // footprint rather than its minimum. Preserve that anchor explicitly.
        if (
          entry.rotation !== undefined ||
          window.FloorPlanStairPath?.isPath(entry)
        )
          entry[this.positionAnchorX] = "max";
      }
      if (entry.anchor && window.FloorPlanStairPath?.isPath(entry)) {
        const anchor = entry.anchor;
        const reflected = {};
        for (const [key, value] of Object.entries(anchor)) {
          reflected[key === "x0" ? "x1" : key === "x1" ? "x0" : key] =
            key === "x0" || key === "x1"
              ? this.negative(this.scalar(value))
              : value;
        }
        entry.anchor =
          window.FloorPlanParser?.copyLocation(anchor, reflected) ?? reflected;
      }
      if (entry.facing === "left") entry.facing = "right";
      else if (entry.facing === "right") entry.facing = "left";
      // Path directions follow the same reflected axis as explicit endpoints.
      if (entry.direction === "+x") entry.direction = "-x";
      else if (entry.direction === "-x") entry.direction = "+x";
      if (Array.isArray(entry.from)) entry.from = point(entry.from);
      if (Array.isArray(entry.to)) entry.to = point(entry.to);
      if (entry.path?.points) entry.path.points = entry.path.points.map(point);
      if (entry.rotation !== undefined) {
        entry.rotation =
          typeof entry.rotation === "number"
            ? (((360 - entry.rotation) % 360) + 360) % 360
            : this.negative(entry.rotation);
      }
      if (Array.isArray(entry.chairs)) entry.chairs = entry.chairs.map(side);
      if (!houseWalls && Array.isArray(entry.walls))
        entry.walls = entry.walls.map(side);
      else if (!houseWalls && entry.walls && typeof entry.walls === "object") {
        entry.walls = Object.fromEntries(
          Object.entries(entry.walls).map(([key, value]) => [side(key), value]),
        );
      }
      for (const key of ["inset", "outset"])
        if (entry[key]?.length === 5)
          [entry[key][1], entry[key][3]] = [entry[key][3], entry[key][1]];
      entry.parts?.forEach(geometry);
      window.FloorPlanOpenings.visit(entry, (item, type) =>
        opening(item, entry.id, type),
      );
    };
    const roofDefaults = result.config?.roofs ?? {};
    const roof = (entry) => {
      // Defaults shared by longitudinal and transverse roofs cannot share a
      // single reflected side order. Keep their formulas on each roof instead.
      for (const key of ["eave", "rake", "slope"])
        if (entry[key] === undefined && roofDefaults[key] !== undefined)
          entry[key] = structuredClone(roofDefaults[key]);
      if (roofDefaults.eaves || entry.eaves) {
        const legacy =
          entry.eave === undefined
            ? {}
            : {
                left: Array.isArray(entry.eave) ? entry.eave[0] : entry.eave,
                right: Array.isArray(entry.eave) ? entry.eave[1] : entry.eave,
              };
        entry.eaves = { ...roofDefaults.eaves, ...legacy, ...entry.eaves };
      }
      if (
        (entry.type ?? roofDefaults.type) === "shed" &&
        entry.orientation === "longitudinal" &&
        entry.slope === undefined
      )
        entry.slope = "right";
      geometry(entry);
      if (entry.base && typeof entry.base === "object") geometry(entry.base);
      if (entry.orientation === "longitudinal") {
        if (entry.eaves)
          [entry.eaves.left, entry.eaves.right] = [
            entry.eaves.right,
            entry.eaves.left,
          ];
        if (Array.isArray(entry.eave)) entry.eave.reverse();
        if (entry.slope) entry.slope = side(entry.slope);
      } else if (Array.isArray(entry.rake)) entry.rake.reverse();
    };
    const floor = (entry) => {
      entry.rooms?.forEach(geometry);
      entry.stairs?.forEach(geometry);
      entry.items?.forEach(geometry);
      entry.zones?.forEach(geometry);
      entry.guides?.forEach(geometry);
      entry.walls?.forEach(geometry);
      entry.roofs?.forEach(roof);
      entry.slabs?.forEach((slab) => {
        slab.openings?.forEach(geometry);
      });
      entry.slab?.openings?.forEach(geometry);
      window.FloorPlanOpenings.visit(entry, (item, type) =>
        opening(item, undefined, type),
      );
    };
    const reflectPaths = (paths) => {
      for (const path of Array.isArray(paths) ? paths : []) {
        if (Array.isArray(path?.edge)) path.edge = path.edge.map(point);
        for (const key of ["a", "b"]) {
          const edge = path?.edges?.[key];
          if (Array.isArray(edge))
            path.edges[key] = edge.map((p) =>
              Array.isArray(p) &&
              [2, 3].includes(p.length) &&
              ["number", "string"].includes(typeof p[0])
                ? point(p)
                : p,
            );
        }
      }
    };
    reflectPaths(result.paths);
    reflectPaths(result.terrain?.paths);
    reflectPaths(result.terrain?.walls);
    result.terrain?.walls?.forEach(geometry);
    floor(result);
    result.floors?.forEach(floor);
    for (const key of ["eaves", "eave", "rake", "slope"])
      delete roofDefaults[key];
    return result;
  },
};

window.FloorPlanLegacyCoordinateReflection =
  FloorPlanLegacyCoordinateReflection;
