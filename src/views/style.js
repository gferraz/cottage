const FloorPlanViewStyle = {
  read(plan) {
    const declaration = getComputedStyle(plan.root);
    return {
      value(name, fallback = "") {
        return declaration.getPropertyValue(name).trim() || fallback;
      },
      number(name, fallback = 0) {
        const value = Number.parseFloat(declaration.getPropertyValue(name));
        return Number.isFinite(value) ? value : fallback;
      },
    };
  },
};

window.FloorPlanViewStyle = FloorPlanViewStyle;

const FloorPlanColors = {
  themedValue(plan, color, purpose = "fill") {
    const value = plan.theme?.colors?.[color];
    if (typeof value === "string") return value;
    return purpose === "line"
      ? value?.line || color || "#777"
      : value?.fill || value?.line || color || "transparent";
  },

  create(plan, style) {
    const parsedColors = new Map();
    let declaration;
    const styleValue = (name) => {
      if (style) return style.value(name);
      declaration ??= getComputedStyle(plan.root);
      return declaration.getPropertyValue(name).trim();
    };
    const resolveCssColor = (
      value,
      { purpose = "fill", themed = true } = {},
    ) => {
      const source = themed
        ? this.themedValue(plan, value, purpose)
        : String(value ?? "");
      const key = `${purpose}:${themed}:${source}`;
      if (parsedColors.has(key)) return parsedColors.get(key);
      const resolved = source.replace(
        /var\(\s*(--[\w-]+)(?:\s*,\s*([^()]*))?\s*\)/g,
        (_match, property, fallback) => styleValue(property) || fallback || "",
      );
      const rgba = resolved.match(
        /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i,
      );
      const result = Object.freeze(
        rgba
          ? {
              css: resolved,
              color: `rgb(${rgba[1]}, ${rgba[2]}, ${rgba[3]})`,
              opacity: Number(rgba[4]),
            }
          : { css: resolved, color: resolved, opacity: 1 },
      );
      parsedColors.set(key, result);
      return result;
    };
    const applyMaterialColor = (material, value, options) => {
      const resolved = resolveCssColor(value, options);
      material.color.set(resolved.color);
      if (resolved.opacity < 1) {
        material.opacity *= resolved.opacity;
        material.transparent = material.opacity < 1;
      }
      return material;
    };
    const createMaterial = (Material, color, properties = {}, colorOptions) => {
      const material = new Material(properties);
      applyMaterialColor(material, color, colorOptions);
      return material;
    };
    return { resolveCssColor, applyMaterialColor, createMaterial };
  },
};

window.FloorPlanColors = FloorPlanColors;
