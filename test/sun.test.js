require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;
const sun = globalThis.FloorPlan3DSun;
const coordinates = [-25.75, -49.25];

test("solar direction uses explicit east/north axes when terrain orientation is absent", () => {
  assert.deepEqual(sun.localAxes(null), { x: 90, y: 0 });
  assert.deepEqual(sun.localAxes({ frontStart: { x: 0, y: 0 } }), {
    x: 90,
    y: 0,
  });
  assert.deepEqual(
    sun.localAxes({ localXAxisAzimuth: 112, localYAxisAzimuth: 22 }),
    { x: 112, y: 22 },
  );
});

test("grid-referenced terrain axes are corrected to true north with UTM convergence", () => {
  const latitude = -25.751861;
  const longitude = -49.258083;
  const convergence = sun.utmMeridianConvergence(latitude, longitude, 22);
  const axes = sun.localAxes(
    {
      azimuthReference: "grid",
      utmZone: 22,
      localXAxisAzimuth: 90,
      localYAxisAzimuth: 0,
    },
    latitude,
    longitude,
  );

  assert.ok(Math.abs(convergence - -0.757) < 0.001);
  assert.ok(Math.abs(axes.x - (90 + convergence)) < 1e-9);
  assert.ok(Math.abs(axes.y - convergence) < 1e-9);
  assert.equal(sun.standardUtmZoneForLongitude(longitude), 22);
});

test("uniform ambient light avoids directional shading while sunlight keeps shadows", () => {
  const lights = [];
  class Object3D {
    position = {
      set(x, y, z) {
        Object.assign(this, { x, y, z });
      },
    };
  }
  class AmbientLight {
    constructor(color, intensity) {
      Object.assign(this, { color, intensity });
    }
  }
  class DirectionalLight extends Object3D {
    shadow = { mapSize: { set() {} }, camera: { updateProjectionMatrix() {} } };
  }
  const scene = {
    background: {
      value: null,
      set(value) {
        this.value = value;
      },
    },
    add(object) {
      lights.push(object);
    },
  };
  const update = sun.addToScene({
    THREE: { Object3D, AmbientLight, DirectionalLight },
    scene,
    position: sun.position({}),
    bounds: { x0: 0, x1: 12, y0: 0, y1: 24, z0: 0, z1: 5 },
  });
  const ambient = lights.find((light) => light instanceof AmbientLight);
  assert.ok(ambient);
  assert.equal(ambient.color, 0xffffff);
  assert.equal(ambient.intensity, 1.2);
  assert.equal(scene.background.value, 0xfaf9f4);
  update({ elevation: 45, direction: [0.5, 0, Math.SQRT1_2] }, false);
  assert.equal(ambient.intensity, 1.8);
  assert.equal(scene.background.value, 0xfaf9f4);
  update({ elevation: 45, direction: [0.5, 0, Math.SQRT1_2] });
  assert.equal(ambient.intensity, 1.2);
  const daylight = lights.find((light) => light instanceof DirectionalLight);
  assert.ok(daylight);
  assert.equal(daylight.castShadow, true);
  assert.ok(daylight.position.z > daylight.target.position.z);
  update({ elevation: -1 });
  assert.equal(daylight.visible, false);
  assert.equal(daylight.castShadow, false);
  assert.ok(ambient.intensity < 1.2);
  assert.notEqual(scene.background.value, 0xfaf9f4);
  daylight.shadow.needsUpdate = false;
  update({ elevation: 45, direction: [0.5, 0, Math.SQRT1_2] });
  assert.equal(daylight.visible, true);
  assert.equal(daylight.castShadow, true);
  assert.equal(daylight.position.x, 42);
  assert.equal(daylight.shadow.needsUpdate, true);
  assert.equal(scene.background.value, 0xfaf9f4);
  update({ elevation: 45, direction: [0.5, 0, Math.SQRT1_2] }, false);
  assert.equal(daylight.visible, false);
  assert.equal(lights.length, 3);
});

test("solar lighting moves smoothly from daylight to civil twilight", () => {
  const daylight = sun.lighting(60);
  assert.deepEqual(daylight, {
    sunlight: { color: 0xfff1d2, intensity: 2.2 },
    ambient: { color: 0xffffff, intensity: 1.2 },
    background: 0xfaf9f4,
  });
  const civilTwilight = sun.lighting(-6);
  assert.deepEqual(sun.lighting(-12), civilTwilight);
  assert.equal(civilTwilight.sunlight.intensity, 0);
  assert.ok(civilTwilight.ambient.intensity < daylight.ambient.intensity);
  assert.notEqual(civilTwilight.background, daylight.background);
  const horizon = sun.lighting(0);
  const goldenHour = sun.lighting(4);
  assert.ok(horizon.sunlight.intensity > 0);
  assert.ok(horizon.sunlight.intensity < goldenHour.sunlight.intensity);
  assert.ok(goldenHour.sunlight.intensity < daylight.sunlight.intensity);
  assert.equal(sun.lighting(90).sunlight.intensity, 2.2);
  assert.deepEqual(sun.lighting(NaN), sun.lighting(45));
  const before = sun.lighting(3.999);
  const after = sun.lighting(4.001);
  assert.ok(
    Math.abs(before.sunlight.intensity - after.sunlight.intensity) < 0.01,
  );
});

test("solar controls include civil twilight and keep the three seasons", () => {
  assert.deepEqual(Object.keys(sun.seasonDates), [
    "summer-solstice",
    "equinox",
    "winter-solstice",
  ]);
  const plan = {
    currentConfig: {
      coordinates: ["25°45'06.7\"S", "49°15'29.1\"W"],
      solar: { season: "equinox", utc_offset: -3 },
    },
    solarSeason: "equinox",
    formatSolarTime(hour) {
      const minutes = Math.round(hour * 60);
      return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    },
  };
  const hours = FloorPlanSolarCameraControls.availableSolarHours(plan);
  const positions = hours.map((hour) =>
    sun.position({
      ...plan.currentConfig,
      solar: {
        ...plan.currentConfig.solar,
        season: plan.solarSeason,
        time: plan.formatSolarTime(hour),
      },
    }),
  );
  assert.ok(positions.some((position) => position.elevation < 0));
  assert.ok(positions.every((position) => position.elevation >= -6));
});

test("solar defaults use noon for every season", () => {
  const dates = {
    "summer-solstice": "2026-12-21",
    equinox: "2026-03-20",
    "winter-solstice": "2026-06-21",
  };
  for (const season of Object.keys(dates)) {
    assert.deepEqual(
      sun.position({ coordinates, solar: { season } }),
      sun.position({
        coordinates,
        solar: {
          season,
          dates,
          date: "2026-03-20",
          time: "12:00",
          utc_offset: -3,
        },
      }),
    );
  }
  assert.deepEqual(
    sun.position({ coordinates }),
    sun.position({ coordinates, solar: { season: "equinox" } }),
  );
});

test("high summer sun keeps the 3D light direction close across half an hour", () => {
  const config = {
    coordinates: ["25°45'06.7\"S", "49°15'29.1\"W"],
    solar: { season: "summer-solstice", utc_offset: -3 },
  };
  const noon = sun.position({ ...config, solar: { ...config.solar, time: "12:00" } });
  const halfPast = sun.position({
    ...config,
    solar: { ...config.solar, time: "12:30" },
  });
  assert.ok(noon.elevation > 85);
  assert.ok(halfPast.elevation > 85);
  const dot = noon.direction.reduce(
    (sum, value, index) => sum + value * halfPast.direction[index],
    0,
  );
  assert.ok(Math.acos(Math.min(1, Math.max(-1, dot))) < (8 * Math.PI) / 180);
  assert.ok(Math.abs(Math.hypot(...noon.direction) - 1) < 1e-12);
});

test("invalid civil times, dates, and UTC offsets do not produce a sun position", () => {
  for (const solar of [
    { time: "24:00" },
    { time: "12:60" },
    { time: "12:00", utc_offset: 15 },
    { date: "2026-02-30" },
  ]) {
    assert.equal(sun.position({ coordinates, solar }), null);
  }
});

test("site-axis rotation keeps the sun vector aligned with configured bearings", () => {
  const position = sun.position(
    {
      coordinates,
      solar: { date: "2026-03-20", time: "08:00", utc_offset: -3 },
    },
    { localXAxisAzimuth: 90, localYAxisAzimuth: 0 },
  );
  assert.ok(position);
  const horizontal = Math.cos((position.elevation * Math.PI) / 180);
  assert.ok(Math.abs(Math.hypot(position.direction[0], position.direction[1]) - horizontal) < 1e-12);
  assert.ok(Math.abs(position.direction[2] - Math.sin((position.elevation * Math.PI) / 180)) < 1e-12);
});

test("solar transitions interpolate elevation and keep direction normalized", () => {
  const config = {
    coordinates,
    solar: { date: "2026-03-20", utc_offset: -3 },
  };
  const from = sun.position({
    ...config,
    solar: { ...config.solar, time: "06:00" },
  });
  const to = sun.position({
    ...config,
    solar: { ...config.solar, time: "06:30" },
  });
  const middle = sun.interpolatePosition(from, to, 0.5);
  assert.ok(
    Math.abs(middle.elevation - (from.elevation + to.elevation) / 2) < 1e-12,
  );
  assert.ok(Math.abs(Math.hypot(...middle.direction) - 1) < 1e-12);
  assert.equal(middle.time, to.time);
  const before = sun.interpolatePosition(from, to, -1);
  assert.ok(Math.abs(before.elevation - from.elevation) < 1e-12);
  assert.ok(Math.abs(Math.hypot(...before.direction) - 1) < 1e-12);
  const after = sun.interpolatePosition(from, to, 2);
  assert.ok(Math.abs(after.elevation - to.elevation) < 1e-12);
  assert.equal(sun.interpolatePosition(null, to, 0.5), to);
});

test("explicit solar dates still override application defaults", () => {
  assert.equal(
    sun.position({ coordinates, solar: { date: "2027-03-21" } }).date,
    "2027-03-21",
  );
  assert.equal(
    sun.position({
      coordinates,
      solar: {
        date: "2027-03-21",
        dates: { equinox: "2028-03-20" },
      },
    }).date,
    "2028-03-20",
  );
});
