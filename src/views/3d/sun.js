const FloorPlan3DSun = {
  // Without terrain bearings, floor-plan X/Y use the canonical east/north frame.
  defaultLocalAxes: Object.freeze({ x: 90, y: 0 }),

  seasonDates: {
    "summer-solstice": "2026-12-21",
    equinox: "2026-03-20",
    "winter-solstice": "2026-06-21",
  },
  // Civil twilight: the lowest limit offered by the solar time control.
  twilightElevation: -6,
  // Lighting is interpolated by solar elevation so time and season both apply.
  lightingStops: [
    {
      elevation: -6,
      sunlight: 0xff8a4c,
      sunlightIntensity: 0,
      ambient: 0x8d99c4,
      ambientIntensity: 0.74,
      background: 0x46516e,
    },
    {
      elevation: -0.833,
      sunlight: 0xff8a4c,
      sunlightIntensity: 0,
      ambient: 0xb2bad5,
      ambientIntensity: 0.89,
      background: 0x907b97,
    },
    {
      elevation: 0,
      sunlight: 0xff8a4c,
      sunlightIntensity: 0.55,
      ambient: 0xe8cdc1,
      ambientIntensity: 1.02,
      background: 0xe6a981,
    },
    {
      elevation: 4,
      sunlight: 0xffb163,
      sunlightIntensity: 1.25,
      ambient: 0xfff0e2,
      ambientIntensity: 1.12,
      background: 0xf3d7b9,
    },
    {
      elevation: 12,
      sunlight: 0xffd59b,
      sunlightIntensity: 1.85,
      ambient: 0xfffaf4,
      ambientIntensity: 1.2,
      background: 0xf8ead7,
    },
    {
      elevation: 22,
      sunlight: 0xffefd0,
      sunlightIntensity: 2,
      ambient: 0xffffff,
      ambientIntensity: 1.2,
      background: 0xfaf9f4,
    },
    {
      elevation: 55,
      sunlight: 0xfff1d2,
      sunlightIntensity: 2.2,
      ambient: 0xffffff,
      ambientIntensity: 1.2,
      background: 0xfaf9f4,
    },
  ],
  parseAngle(value) {
    if (typeof value === "number") return value;
    const text = String(value ?? "").trim();
    const components = text.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    if (!components.length) return NaN;
    const magnitude =
      components[0] + (components[1] ?? 0) / 60 + (components[2] ?? 0) / 3600;
    return /[SW]/i.test(text) || text.startsWith("-") ? -magnitude : magnitude;
  },

  mixHexColor(from, to, amount) {
    const mix = (shift) => {
      const start = (from >> shift) & 0xff;
      const end = (to >> shift) & 0xff;
      return Math.round(start + (end - start) * amount) << shift;
    };
    return mix(16) | mix(8) | mix(0);
  },

  lighting(elevation) {
    const value = Number.isFinite(elevation) ? elevation : 45;
    const stops = this.lightingStops;
    const last = stops.length - 1;
    let index = 0;
    if (value >= stops[last].elevation) index = last - 1;
    else {
      while (index < last - 1 && value > stops[index + 1].elevation) {
        index += 1;
      }
    }
    const from = stops[index];
    const to = stops[index + 1];
    const span = to.elevation - from.elevation;
    const t =
      span > 0
        ? Math.min(1, Math.max(0, (value - from.elevation) / span))
        : 0;
    const amount = t * t * (3 - 2 * t);
    const mix = (start, end) => start + (end - start) * amount;
    return {
      sunlight: {
        color: this.mixHexColor(from.sunlight, to.sunlight, amount),
        intensity: mix(from.sunlightIntensity, to.sunlightIntensity),
      },
      ambient: {
        color: this.mixHexColor(from.ambient, to.ambient, amount),
        intensity: mix(from.ambientIntensity, to.ambientIntensity),
      },
      background: this.mixHexColor(from.background, to.background, amount),
    };
  },

  interpolatePosition(from, to, amount) {
    if (!from || !to) return to ?? from;
    const t = Math.min(1, Math.max(0, Number(amount) || 0));
    const mix = (start, end) => start + (end - start) * t;
    const direction = from.direction.map((value, index) =>
      mix(value, to.direction[index]),
    );
    const length = Math.hypot(...direction);
    if (length > 1e-9) {
      for (let index = 0; index < direction.length; index += 1) {
        direction[index] /= length;
      }
    } else {
      direction.splice(0, direction.length, ...to.direction);
    }
    return {
      ...to,
      elevation: mix(from.elevation, to.elevation),
      direction,
    };
  },

  localAxes(terrainReference, latitude, longitude) {
    const x = terrainReference?.localXAxisAzimuth;
    const y = terrainReference?.localYAxisAzimuth;
    const axes =
      Number.isFinite(x) && Number.isFinite(y)
        ? { x, y }
        : { ...this.defaultLocalAxes };
    if (terrainReference?.azimuthReference !== "grid") return axes;
    const zone =
      Number(terrainReference.utmZone) ||
      this.standardUtmZoneForLongitude(longitude);
    const convergence = this.utmMeridianConvergence(latitude, longitude, zone);
    if (convergence === null) return null;
    return { x: axes.x + convergence, y: axes.y + convergence };
  },

  standardUtmZoneForLongitude(longitude) {
    if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
    return Math.min(60, Math.floor((longitude + 180) / 6) + 1);
  },

  utmMeridianConvergence(latitude, longitude, zone) {
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) return null;
    const utmZone = Number(zone);
    if (!Number.isInteger(utmZone) || utmZone < 1 || utmZone > 60) return null;
    const degrees = Math.PI / 180;
    const centralMeridian = utmZone * 6 - 183;
    return (
      Math.atan(
        Math.tan((longitude - centralMeridian) * degrees) *
          Math.sin(latitude * degrees),
      ) / degrees
    );
  },

  position(config, terrainReference) {
    const coordinates = config.coordinates;
    const solar = config.solar ?? {};
    if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
    const latitude = this.parseAngle(coordinates[0]);
    const longitude = this.parseAngle(coordinates[1]);
    const [hours, minutes] = String(solar.time ?? "12:00")
      .split(":")
      .map(Number);
    const season = solar.season ?? "equinox";
    const date =
      solar.dates?.[season] ??
      solar.date ??
      this.seasonDates[season] ??
      this.seasonDates.equinox;
    const utcOffset = Number(solar.utc_offset ?? -3);
    if (
      ![latitude, longitude, hours, minutes, utcOffset].every(
        Number.isFinite,
      ) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      hours < 0 ||
      hours > 23 ||
      minutes < 0 ||
      minutes > 59 ||
      utcOffset < -14 ||
      utcOffset > 14
    ) {
      return null;
    }

    // NOAA's compact solar-position equations, using the configured local time
    // and UTC offset. Azimuth is measured clockwise from true north.
    const localDate = new Date(
      `${date}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00Z`,
    );
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(localDate.getTime()) ||
      localDate.toISOString().slice(0, 10) !== date
    ) return null;
    const utcDate = new Date(localDate.getTime() - utcOffset * 60 * 60 * 1000);
    const julianDay = utcDate.getTime() / 86400000 + 2440587.5;
    const century = (julianDay - 2451545) / 36525;
    const degrees = Math.PI / 180;
    const meanLongitude =
      (280.46646 + century * (36000.76983 + century * 0.0003032)) % 360;
    const meanAnomaly =
      357.52911 + century * (35999.05029 - 0.0001537 * century);
    const eccentricity =
      0.016708634 - century * (0.000042037 + 0.0000001267 * century);
    const anomalyRadians = meanAnomaly * degrees;
    const equationOfCenter =
      Math.sin(anomalyRadians) *
        (1.914602 - century * (0.004817 + 0.000014 * century)) +
      Math.sin(2 * anomalyRadians) * (0.019993 - 0.000101 * century) +
      Math.sin(3 * anomalyRadians) * 0.000289;
    const trueLongitude = meanLongitude + equationOfCenter;
    const omega = (125.04 - 1934.136 * century) * degrees;
    const apparentLongitude =
      (trueLongitude - 0.00569 - 0.00478 * Math.sin(omega)) * degrees;
    const meanObliquity =
      23 +
      (26 +
        (21.448 -
          century * (46.815 + century * (0.00059 - century * 0.001813))) /
          60) /
        60;
    const obliquity = (meanObliquity + 0.00256 * Math.cos(omega)) * degrees;
    const declination = Math.asin(
      Math.sin(obliquity) * Math.sin(apparentLongitude),
    );
    const y = Math.tan(obliquity / 2) ** 2;
    const longitudeRadians = meanLongitude * degrees;
    const equationOfTime =
      4 *
      ((y * Math.sin(2 * longitudeRadians) -
        2 * eccentricity * Math.sin(anomalyRadians) +
        4 *
          eccentricity *
          y *
          Math.sin(anomalyRadians) *
          Math.cos(2 * longitudeRadians) -
        0.5 * y ** 2 * Math.sin(4 * longitudeRadians) -
        1.25 * eccentricity ** 2 * Math.sin(2 * anomalyRadians)) /
        degrees);
    const utcMinutes =
      utcDate.getUTCHours() * 60 +
      utcDate.getUTCMinutes() +
      utcDate.getUTCSeconds() / 60;
    const solarMinutes =
      (((utcMinutes + equationOfTime + 4 * longitude) % 1440) + 1440) % 1440;
    const hourAngle = solarMinutes / 4 - 180;
    const hourAngleRadians = hourAngle * degrees;
    const latitudeRadians = latitude * degrees;
    const elevation = Math.asin(
      Math.sin(latitudeRadians) * Math.sin(declination) +
        Math.cos(latitudeRadians) *
          Math.cos(declination) *
          Math.cos(hourAngleRadians),
    );
    const azimuth =
      (Math.atan2(
        Math.sin(hourAngleRadians),
        Math.cos(hourAngleRadians) * Math.sin(latitudeRadians) -
          Math.tan(declination) * Math.cos(latitudeRadians),
      ) /
        degrees +
        180 +
        360) %
      360;
    const localAxes = this.localAxes(terrainReference, latitude, longitude);
    if (!localAxes) return null;
    const localXAxisAzimuth = localAxes.x * degrees;
    const localYAxisAzimuth = localAxes.y * degrees;
    const azimuthRadians = azimuth * degrees;
    const horizontalProjection = Math.cos(elevation);
    return {
      azimuth,
      elevation: elevation / degrees,
      direction: [
        horizontalProjection *
          Math.cos(azimuthRadians - localXAxisAzimuth),
        horizontalProjection *
          Math.cos(azimuthRadians - localYAxisAzimuth),
        Math.sin(elevation),
      ],
      season,
      time: solar.time ?? "12:00",
      date,
    };
  },

  addToScene({ THREE, scene, position, enabled = true, bounds }) {
    const ambient = new THREE.AmbientLight(0xffffff, 2);
    scene.add(ambient);
    const target = new THREE.Object3D();
    target.position.set(
      (bounds.x0 + bounds.x1) / 2,
      (bounds.y0 + bounds.y1) / 2,
      (bounds.z0 + bounds.z1) / 2,
    );
    scene.add(target);
    const distance =
      Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0, 12) * 3;
    const sunlight = new THREE.DirectionalLight(0xfff1d2, 2.2);
    sunlight.target = target;
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(2048, 2048);
    sunlight.shadow.camera.left = -distance / 2;
    sunlight.shadow.camera.right = distance / 2;
    sunlight.shadow.camera.top = distance / 2;
    sunlight.shadow.camera.bottom = -distance / 2;
    sunlight.shadow.camera.updateProjectionMatrix();
    sunlight.shadow.bias = -0.0002;
    scene.add(sunlight);
    const setLightColor = (light, color) => {
      if (light.color?.set) light.color.set(color);
      else light.color = color;
    };
    const setBackground = (color) => {
      if (scene.background?.set) scene.background.set(color);
    };
    const update = (position, enabled = true) => {
      if (!enabled) {
        // Uniform ambient mode remains clear and unshaded.
        setLightColor(ambient, 0xffffff);
        ambient.intensity = 1.8;
        sunlight.visible = false;
        setBackground(0xfaf9f4);
        return;
      }
      // Unlocated studies use illustrative daylight.
      position ??= { elevation: 45, direction: [-0.5, -0.5, Math.SQRT1_2] };
      const lighting = this.lighting(position.elevation);
      setLightColor(ambient, lighting.ambient.color);
      ambient.intensity = lighting.ambient.intensity;
      setLightColor(sunlight, lighting.sunlight.color);
      sunlight.intensity = lighting.sunlight.intensity;
      setBackground(lighting.background);
      sunlight.visible = lighting.sunlight.intensity > 0;
      sunlight.castShadow = position.elevation > 3;
      if (!sunlight.visible) return;
      sunlight.position.set(
        target.position.x + position.direction[0] * distance,
        target.position.y + position.direction[1] * distance,
        target.position.z + Math.max(0, position.direction[2]) * distance,
      );
      sunlight.shadow.needsUpdate = true;
    };
    update(position, enabled);
    return update;
  },
};

window.FloorPlan3DSun = FloorPlan3DSun;
