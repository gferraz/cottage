// biome-ignore lint/correctness/noUnusedVariables: consumed by the later classic 3D renderer script
const FloorPlan3DElements = {
  createColorTools(plan, style) {
    const parsedColors = new Map();
    let declaration;
    const styleValue = (name) => {
      if (style) return style.value(name);
      declaration ??= getComputedStyle(plan.root);
      return declaration.getPropertyValue(name).trim();
    };
    const resolveCssColor = (value, { themed = true } = {}) => {
      const source = themed ? plan.themeFillColor(value) : String(value ?? "");
      const key = `${themed ? "theme" : "raw"}:${source}`;
      if (parsedColors.has(key)) return parsedColors.get(key);
      const resolved = source.replace(
        /var\((--[\w-]+)\)/g,
        (_match, property) => styleValue(property),
      );
      const rgba = resolved.match(
        /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i,
      );
      const result = rgba
        ? {
            color: `rgb(${rgba[1]}, ${rgba[2]}, ${rgba[3]})`,
            opacity: Number(rgba[4]),
          }
        : { color: resolved, opacity: 1 };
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
    return { resolveCssColor, applyMaterialColor };
  },

  heightMaterial(plan, THREE, baseMaterial, stair, z, colorTools) {
    colorTools ??= this.createColorTools(plan);
    const analysis = plan.stairAboveHeadroom?.get(stair.ownerId);
    if (analysis?.active) {
      const steps = analysis.parts.get(stair.id)?.steps ?? [];
      const step = steps.find((entry) => Math.abs(entry.z1 - z) < 1e-7);
      if (step) {
        const material = baseMaterial.clone();
        const color = FloorPlanStairHeadroom.aboveColor(step.minimum);
        colorTools.applyMaterialColor(material, color, { themed: false });
        return material;
      }
    }
    if (!stair.stairGradient) return baseMaterial;
    const low = new THREE.Color(
      colorTools.resolveCssColor("var(--theme-circulation)", {
        themed: false,
      }).color,
    );
    const high = new THREE.Color(
      colorTools.resolveCssColor("var(--theme-stair-gradient-dark)", {
        themed: false,
      }).color,
    );
    const ratio =
      1 - FloorPlanGeometry.stairGradientRatio(z, stair.stairGradient);
    const material = baseMaterial.clone();
    // Match the sRGB interpolation used by color-mix in the plan view.
    material.color.copy(
      low
        .convertLinearToSRGB()
        .lerp(high.convertLinearToSRGB(), ratio)
        .convertSRGBToLinear(),
    );
    return material;
  },

  renderItems({
    plan,
    THREE,
    scene,
    wallMaterial,
    finite,
    reportInvalid,
    colorTools,
  }) {
    colorTools ??= this.createColorTools(plan);
    (plan.allItems ?? []).forEach((item) => {
      if (["railing", "stair-railing"].includes(item.type)) return;
      const roundTable = item.type === "round-table";
      const kind = roundTable
        ? "table"
        : [
            "rug",
            "queen-bed",
            "twin-bed",
            "car",
            "table",
            "chair",
            "washing-machine",
            "three-seat-sofa",
            "armchair",
            "fireplace",
            "toilet",
            "vanity",
            "shower",
          ].find((name) => item.type === name);
      const defaults = { rug: 0.01, car: 1.45, table: 0.75, fireplace: 1.8 };
      const x = Number(item.x),
        y = Number(item.y),
        w = Number(item.w),
        l = Number(item.l);
      const z0 = Number(item.z0 ?? 0);
      const configuredHeight = Number(item.h ?? Number(item.z1) - z0);
      const h =
        configuredHeight > 0 ? configuredHeight : (defaults[kind] ?? 0.6);
      const rotation = Number(item.rotation ?? 0);
      if (
        !finite(x, y, w, l, z0, h, rotation) ||
        w <= 0 ||
        l <= 0 ||
        h <= 0 ||
        configuredHeight < 0
      ) {
        reportInvalid("item", item.id || item.title || item.label);
        return;
      }
      const material = wallMaterial.clone();
      colorTools.applyMaterialColor(material, item.color ?? "item");
      if (item.type === "laundry-chute") {
        material.metalness = 0.72;
        material.roughness = 0.32;
      }
      const detailMaterial = (color) => {
        const result = material.clone();
        result.color.set(color);
        return result;
      };
      const light = detailMaterial("#e9e2d6");
      const dark = detailMaterial("#44494b");
      const glass = detailMaterial("#8ba3af");
      const group = new THREE.Group();
      group.position.set(x + w / 2, y + l / 2, z0);
      group.rotation.z = (rotation * Math.PI) / 180;
      group.userData.domainId = item.id || "";
      group.userData.itemType = item.type || kind || "generic";
      group.name = item.label || item.title || item.id || "Item";
      // Fractions of the configured envelope keep every detail within its size.
      const box = (sx, sy, sz, cx, cy, cz, fill = material) => {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(w * sx, l * sy, h * sz),
          fill,
        );
        mesh.position.set(w * cx, l * cy, h * cz);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.domainId = item.id || "";
        group.add(mesh);
      };
      if (item.type === "laundry-chute") {
        const chute = new THREE.Mesh(
          new THREE.CylinderGeometry(
            Math.min(w, l) / 2,
            Math.min(w, l) / 2,
            h,
            32,
          ),
          material,
        );
        chute.rotation.x = Math.PI / 2;
        chute.position.z = h / 2;
        chute.castShadow = true;
        chute.receiveShadow = true;
        chute.userData.domainId = item.id || "";
        group.add(chute);
      } else if (item.type === "post" && item.plinth) {
        const baseHeight = Number(item.plinth.h);
        const baseWidth = Number(item.plinth.w);
        const baseLength = Number(item.plinth.l);
        if (
          !finite(baseHeight, baseWidth, baseLength) ||
          baseHeight <= 0 ||
          baseHeight >= h ||
          baseWidth < w ||
          baseLength < l
        ) {
          reportInvalid("plinto do post", item.id || item.label);
          return;
        }
        const baseMaterial = material.clone();
        colorTools.applyMaterialColor(
          baseMaterial,
          item.plinth.color ?? item.color ?? "item",
        );
        const stemHeight = h - baseHeight;
        const stem = new THREE.Mesh(
          new THREE.BoxGeometry(w, l, stemHeight),
          material,
        );
        stem.position.z = baseHeight + stemHeight / 2;
        stem.castShadow = true;
        stem.receiveShadow = true;
        stem.userData.domainId = item.id || "";
        group.add(stem);
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(baseWidth, baseLength, baseHeight),
          baseMaterial,
        );
        base.position.z = baseHeight / 2;
        base.castShadow = true;
        base.receiveShadow = true;
        base.userData.domainId = item.id || "";
        group.add(base);
      } else if (item.type === "range") {
        box(1, 1, 0.94, 0, 0, 0.47, light);
        box(1, 1, 0.04, 0, 0, 0.96, glass);
        for (const cx of [-0.25, 0.25])
          for (const cy of item.burners === 6
            ? [-0.32, 0, 0.32]
            : [-0.25, 0.25]) {
            const burner = new THREE.Mesh(
              new THREE.CylinderGeometry(
                Math.min(w, l) * 0.13,
                Math.min(w, l) * 0.13,
                0.015,
                24,
              ),
              dark,
            );
            burner.rotation.x = Math.PI / 2;
            burner.position.set(w * cx, l * cy, h * 0.99);
            burner.userData.domainId = item.id || "";
            group.add(burner);
          }
        // The range faces the open kitchen, towards decreasing X.
        box(0.02, 0.72, 0.42, -0.49, 0, 0.42, dark);
        box(0.025, 0.68, 0.04, -0.49, 0, 0.72, glass);
      } else if (item.type === "fridge") {
        // Match the plan symbol: a deep body and two shallow front doors (+Y).
        // Separate solids keep both door outlines visible from above.
        box(1, 0.82, 1, 0, -0.09, 0.5);
        for (const cx of [-0.25, 0.25])
          box(0.48, 0.17, 0.98, cx, 0.415, 0.5, glass);
        for (const cx of [-0.055, 0.055])
          box(0.018, 0.025, 0.4, cx, 0.4875, 0.53, dark);
      } else if (item.type === "sink") {
        // Each basin sits on the countertop; the inner surface reads as a recessed bowl.
        box(1, 1, 1, 0, 0, 0.5, glass);
        box(0.76, 0.72, 0.12, 0, 0, 0.94, dark);
        box(0.68, 0.64, 0.1, 0, 0, 1.0, light);
      } else if (kind === "queen-bed" || kind === "twin-bed") {
        // The headboard rises 1.30 m from the floor, independently of mattress height.
        box(
          1,
          Math.min(0.08, l) / l,
          1.3 / h,
          0,
          -0.5 + Math.min(0.08, l) / (2 * l),
          0.65 / h,
        );
        box(1, 1, 0.45, 0, 0, 0.225);
        box(0.96, 0.96, 0.4, 0, 0, 0.65, light);
        box(0.8, 0.2, 0.15, 0, -0.33, 0.925, light);
      } else if (kind === "toilet") {
        box(0.85, 0.35, 0.95, 0, -0.325, 0.475);
        box(0.7, 0.6, 0.45, 0, 0.16, 0.225);
        box(0.85, 0.62, 0.12, 0, 0.16, 0.48, light);
      } else if (kind === "vanity") {
        box(1, 1, 0.85, 0, 0, 0.425);
        box(1, 1, 0.1, 0, 0, 0.9, light);
        box(0.55, 0.55, 0.03, 0, 0.05, 0.965, glass);
        box(0.05, 0.05, 0.16, 0, -0.36, 0.92, dark);
      } else if (kind === "shower") {
        box(1, 1, 0.015, 0, 0, 0.0075, light);
        box(0.025, 1, 0.98, -0.4875, 0, 0.51, glass);
        box(1, 0.025, 0.98, 0, 0.4875, 0.51, glass);
        box(0.16, 0.16, 0.025, 0, -0.3, 0.96, dark);
      } else if (kind === "chair") {
        box(1, 1, 0.1, 0, 0, 0.5);
        box(1, 0.12, 0.45, 0, 0.44, 0.775);
        for (const cx of [-0.4, 0.4])
          for (const cy of [-0.4, 0.4]) box(0.1, 0.1, 0.45, cx, cy, 0.225);
      } else if (kind === "car") {
        box(0.9, 1, 0.48, 0, 0, 0.36);
        box(0.76, 0.48, 0.4, 0, -0.03, 0.8, glass);
        for (const cx of [-0.45, 0.45])
          for (const cy of [-0.32, 0.32])
            box(0.1, 0.16, 0.26, cx, cy, 0.13, dark);
      } else if (kind === "table") {
        if (roundTable) {
          const top = new THREE.Mesh(
            new THREE.CylinderGeometry(0.5, 0.5, h * 0.1, 48),
            material,
          );
          top.rotation.x = Math.PI / 2;
          top.scale.set(w, 1, l);
          top.position.set(0, 0, h * 0.95);
          top.castShadow = true;
          top.receiveShadow = true;
          top.userData.domainId = item.id || "";
          group.add(top);
        } else {
          box(1, 1, 0.1, 0, 0, 0.95);
        }
        for (const cx of roundTable ? [-0.28, 0.28] : [-0.42, 0.42])
          for (const cy of roundTable ? [-0.28, 0.28] : [-0.4, 0.4])
            box(0.08, 0.08, 0.9, cx, cy, 0.45);
      } else if (kind === "three-seat-sofa" || kind === "armchair") {
        box(1, 1, 0.45, 0, 0, 0.225);
        box(1, 0.16, 0.55, 0, -0.42, 0.725);
        for (const cx of [-0.44, 0.44]) box(0.12, 0.84, 0.35, cx, 0.08, 0.625);
      } else {
        box(1, 1, 1, 0, 0, 0.5);
        if (kind === "washing-machine")
          box(0.55, 0.015, 0.55, 0, -0.4925, 0.5, glass);
        if (kind === "fireplace") box(0.72, 0.015, 0.5, 0, -0.4925, 0.35, dark);
      }
      scene.add(group);
    });
  },

  render({
    plan,
    THREE,
    scene,
    stairFlights,
    stairLandings = [],
    wallMaterial,
    finite,
    reportInvalid,
    colorTools,
  }) {
    colorTools ??= this.createColorTools(plan);
    stairFlights.forEach((stair) => {
      const x = Number(stair.x);
      const y = Number(stair.y);
      const width = Number(stair.w);
      const length = Number(stair.l);
      const z0 = Number(stair.z0);
      const height = Number(stair.h);
      const axis =
        stair.stairAxis || (width >= length ? "horizontal" : "vertical");
      const run = axis === "horizontal" ? width : length;
      if (
        !finite(x, y, width, length, z0, height, run) ||
        width <= 0 ||
        length <= 0 ||
        height <= 0 ||
        run <= 0
      ) {
        reportInvalid("lance de escada", stair.id);
        return;
      }

      let steps;
      try {
        steps = FloorPlanGeometry.stairSteps({ ...stair, stairAxis: axis });
      } catch {
        reportInvalid("lance de escada", stair.id);
        return;
      }
      const { treads: stepCount, run: stepRun, rise: stepRise } = steps;
      const ascendsWithIncreasingAxis =
        (stair.stairDirection !== "reverse") === (stair.stairRise !== "down");
      for (let index = 0; index < stepCount; index += 1) {
        const offset = ascendsWithIncreasingAxis
          ? index * stepRun
          : run - (index + 1) * stepRun;
        const stepHeight = (index + 1) * stepRise;
        const solidStair = stair.type === "solid-flared";
        const stepWidth = solidStair
          ? stair.steps.widths[index]
          : axis === "horizontal"
            ? length
            : width;
        // Each tier continues to the porch: the bottom tier encloses all others.
        const depth = solidStair ? run - index * stepRun : stepRun;
        const start = solidStair
          ? ascendsWithIncreasingAxis
            ? index * stepRun
            : 0
          : offset;
        const dimensions =
          axis === "horizontal"
            ? [depth, stepWidth, stepHeight]
            : [stepWidth, depth, stepHeight];
        const center =
          axis === "horizontal"
            ? [x + start + depth / 2, y + length / 2, z0 + stepHeight / 2]
            : [x + width / 2, y + start + depth / 2, z0 + stepHeight / 2];
        // Keep the space below the flight open. The underside follows the
        // same ideal inclined plane used to limit walls, without a guessed
        // structural thickness.
        const faces = FloorPlanWallGeometry.boxFaces(
          center[0] - dimensions[0] / 2,
          center[1] - dimensions[1] / 2,
          z0,
          center[0] + dimensions[0] / 2,
          center[1] + dimensions[1] / 2,
          z0 + stepHeight,
        );
        const solid = solidStair
          ? faces
          : FloorPlanWallGeometry.clipSolid(
              faces,
              FloorPlanWalls.stairUndersidePlane(stair).map((value) => -value),
            );
        const vertices = [];
        solid.forEach((face) => {
          for (let i = 1; i < face.length - 1; i++)
            vertices.push(...face[0], ...face[i], ...face[i + 1]);
        });
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          "position",
          new THREE.Float32BufferAttribute(vertices, 3),
        );
        geometry.computeVertexNormals();
        let material = this.heightMaterial(
          plan,
          THREE,
          wallMaterial,
          stair,
          z0 + stepHeight,
          colorTools,
        );
        if (solidStair) {
          const riserMaterial = wallMaterial.clone();
          riserMaterial.color.set(stair.colors?.riser || "#c5bba9");
          const treadMaterial = plan.stairAboveHeadroom?.get(stair.ownerId)
            ?.active
            ? material.clone()
            : wallMaterial.clone();
          if (!plan.stairAboveHeadroom?.get(stair.ownerId)?.active)
            treadMaterial.color.set(stair.colors?.thread || "#928c7e");
          let start = 0;
          solid.forEach((face) => {
            const count = (face.length - 2) * 3;
            geometry.addGroup(
              start,
              count,
              face.every((p) => Math.abs(p[2] - z0 - stepHeight) < 1e-8)
                ? 1
                : 0,
            );
            start += count;
          });
          material = [riserMaterial, treadMaterial];
        }
        const step = new THREE.Mesh(geometry, material);
        step.castShadow = true;
        step.receiveShadow = true;
        step.userData.domainId = stair.id;
        step.userData.stepIndex = index;
        scene.add(step);
      }
      // With one fewer tread than risers, the destination supplies the last
      // horizontal surface. Draw its arrival riser explicitly: a zero-height
      // landing cannot close the gap above the flight's last tread.
      if (steps.risers > stepCount) {
        const end =
          (axis === "horizontal" ? x : y) +
          (ascendsWithIncreasingAxis ? run : 0);
        const bottom = z0 + stepCount * stepRise;
        const top = z0 + height;
        const face =
          axis === "horizontal"
            ? [
                [end, y, bottom],
                [end, y, top],
                [end, y + length, top],
                [end, y + length, bottom],
              ]
            : [
                [x, end, bottom],
                [x + width, end, bottom],
                [x + width, end, top],
                [x, end, top],
              ];
        if (!ascendsWithIncreasingAxis) face.reverse();
        const vertices = [
          ...face[0],
          ...face[1],
          ...face[2],
          ...face[0],
          ...face[2],
          ...face[3],
        ];
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          "position",
          new THREE.Float32BufferAttribute(vertices, 3),
        );
        geometry.computeVertexNormals();
        const material = this.heightMaterial(
          plan,
          THREE,
          wallMaterial,
          stair,
          top,
          colorTools,
        );
        const riser = new THREE.Mesh(geometry, material);
        riser.castShadow = true;
        riser.receiveShadow = true;
        riser.userData.domainId = stair.id;
        riser.userData.stepIndex = stepCount;
        riser.userData.stairFace = "arrival-riser";
        scene.add(riser);
      }

      if (!["left", "right", "both"].includes(stair.handrails)) return;
      const handrailMaterial = new THREE.MeshStandardMaterial();
      colorTools.applyMaterialColor(
        handrailMaterial,
        stair.colors?.handrail ?? stair.colors?.railing ?? "#f5f2e9",
      );
      const direction = ascendsWithIncreasingAxis ? 1 : -1;
      const sideOffsets =
        axis === "horizontal"
          ? [
              y + Math.min(0.08, length * 0.1),
              y + length - Math.min(0.08, length * 0.1),
            ]
          : [
              x + Math.min(0.08, width * 0.1),
              x + width - Math.min(0.08, width * 0.1),
            ];
      const leftIndex =
        axis === "horizontal" ? (direction > 0 ? 1 : 0) : direction > 0 ? 0 : 1;
      const sideIndexes =
        stair.handrails === "both"
          ? [0, 1]
          : [stair.handrails === "left" ? leftIndex : 1 - leftIndex];
      sideIndexes.forEach((sideIndex) => {
        const side = sideOffsets[sideIndex];
        const lower =
          axis === "horizontal"
            ? [x + (direction > 0 ? 0 : run), side, z0 + 0.9]
            : [side, y + (direction > 0 ? 0 : run), z0 + 0.9];
        const upper =
          axis === "horizontal"
            ? [x + (direction > 0 ? run : 0), side, z0 + height + 0.9]
            : [side, y + (direction > 0 ? run : 0), z0 + height + 0.9];
        const start = new THREE.Vector3(...lower);
        const end = new THREE.Vector3(...upper);
        const delta = end.clone().sub(start);
        const rail = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.035, delta.length(), 8),
          handrailMaterial,
        );
        rail.position.copy(start).add(end).multiplyScalar(0.5);
        rail.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          delta.normalize(),
        );
        rail.castShadow = true;
        rail.receiveShadow = true;
        rail.userData.domainId = stair.id;
        rail.userData.stairHandrail = true;
        scene.add(rail);

        const postCount = Math.max(2, Math.floor(run / 0.16));
        for (let index = 0; index < postCount; index += 1) {
          const fraction = (index + 0.5) / postCount;
          const postHeight = 0.84;
          const post = new THREE.Mesh(
            new THREE.BoxGeometry(0.045, 0.045, postHeight),
            handrailMaterial,
          );
          post.position.set(
            axis === "horizontal"
              ? x + (direction > 0 ? run * fraction : run * (1 - fraction))
              : side,
            axis === "horizontal"
              ? side
              : y + (direction > 0 ? run * fraction : run * (1 - fraction)),
            z0 + height * fraction + postHeight / 2,
          );
          post.castShadow = true;
          post.receiveShadow = true;
          post.userData.domainId = stair.id;
          post.userData.stairHandrail = true;
          scene.add(post);
        }
      });
    });

    if (stairLandings.length) {
      stairLandings.forEach((landing) => {
        const { x, y, w, l, z0 } = landing;
        if (!finite(x, y, w, l, z0) || w <= 0 || l <= 0) {
          reportInvalid("patamar de escada", landing.id);
          return;
        }
        const landingMaterial = this.heightMaterial(
          plan,
          THREE,
          wallMaterial,
          landing,
          z0,
          colorTools,
        ).clone();
        landingMaterial.side = THREE.DoubleSide;
        // The landing has no structural thickness in the model. Its surface
        // covers coplanar wall caps without changing either object's elevation.
        landingMaterial.polygonOffset = true;
        landingMaterial.polygonOffsetFactor = -1;
        landingMaterial.polygonOffsetUnits = -1;
        if (landing.color && !landing.stairGradient) {
          colorTools.applyMaterialColor(landingMaterial, landing.color);
        }
        const surface = new THREE.Mesh(
          new THREE.PlaneGeometry(w, l),
          landingMaterial,
        );
        surface.position.set(x + w / 2, y + l / 2, z0);
        surface.castShadow = true;
        surface.receiveShadow = true;
        surface.userData.domainId = landing.id;
        scene.add(surface);
      });
    }

    (plan.allItems || [])
      .filter((item) => ["railing", "stair-railing"].includes(item.type))
      .forEach((item) => {
        const x = Number(item.x);
        const y = Number(item.y);
        const width = Number(item.w);
        const height = Number(item.h ?? item.z1 - item.z0);
        const z0 = Number(item.z0 ?? 0);
        const length = Number(item.l ?? item.length ?? item.w);
        if (
          !finite(x, y, width, length, height, z0) ||
          width <= 0 ||
          length <= 0 ||
          height <= 0
        )
          return;
        const railingMaterial = new THREE.MeshLambertMaterial();
        colorTools.applyMaterialColor(railingMaterial, item.color ?? "#ffffff");
        {
          const fence = new THREE.Group();
          fence.position.set(x + width / 2, y + length / 2, z0);
          fence.rotation.z = (Number(item.rotation ?? 0) * Math.PI) / 180;
          fence.userData.domainId = item.id || "";
          const railThickness = Math.min(0.055, height * 0.08);
          const makePart = (partWidth, partLength, partHeight, px, py, pz) => {
            const board = new THREE.Mesh(
              new THREE.BoxGeometry(partWidth, partLength, partHeight),
              railingMaterial,
            );
            board.position.set(px, py, pz);
            board.castShadow = true;
            board.receiveShadow = true;
            board.userData.domainId = item.id || "";
            fence.add(board);
          };
          makePart(
            width,
            length,
            railThickness,
            0,
            0,
            height - railThickness / 2,
          );
          makePart(width, length, railThickness, 0, 0, railThickness / 2);
          const usableHeight = Math.max(0, height - railThickness * 2);
          const horizontal = width >= length;
          const run = horizontal ? width : length;
          const boardCount = Math.max(2, Math.floor(run / 0.16));
          const postWidth = Math.min(width, 0.045);
          const postDepth = Math.min(length, 0.045);
          for (let index = 0; index < boardCount; index++) {
            const along = -run / 2 + ((index + 0.5) * run) / boardCount;
            makePart(
              horizontal ? postWidth : width,
              horizontal ? length : postDepth,
              usableHeight,
              horizontal ? along : 0,
              horizontal ? 0 : along,
              height / 2,
            );
          }
          scene.add(fence);
          return;
        }
      });
  },
};
