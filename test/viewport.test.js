require('./helpers/load-modules');
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/views/viewport.js');

test('drag translates the rotated viewport in metres without mutating its starting origin', () => {
  const origin = [-7, 3];
  assert.deepEqual(FloorPlanViewport.originAfterDrag(origin, 80, -40, 20), [-3, 1]);
  assert.deepEqual(origin, [-7, 3]);
  assert.deepEqual(FloorPlanViewport.originAfterDrag(origin, -20, 60, 20), [-8, 6]);
  assert.deepEqual(FloorPlanViewport.originAfterDrag(origin, 80, -40, 20, 'cartesian'), [-11, 1]);
  assert.deepEqual(FloorPlanViewport.originAfterDrag(origin, -20, 60, 20, 'cartesian'), [-6, 6]);
});

test('terrain padding shifts Cartesian viewport once and preserves panning', () => {
  const styles = new Map();
  const plan = { model: { coordinateFrame: 'cartesian' }, viewport: { origin: [-13, -1], size: [14, 26] },
    viewportScale: 10, viewportSummary: {}, formatMeters: String,
    root: { style: { setProperty: (key, value) => styles.set(key, value) } } };
  FloorPlanViewport.setTerrainOffset(plan, 14, 2);
  assert.deepEqual(plan.viewport.origin, [1, 1]);
  assert.match(plan.viewportSummary.textContent, /origem \(-13, -1\)/);
  FloorPlanViewport.setTerrainOffset(plan, 14, 2);
  assert.deepEqual(plan.viewport.origin, [1, 1]);
  plan.viewport.origin[0] -= 3;
  FloorPlanViewport.setTerrainOffset(plan, 15, 2);
  assert.deepEqual(plan.viewport.origin, [-1, 1]);
  FloorPlanViewport.setTerrainOffset(plan);
  assert.deepEqual(plan.viewport.origin, [-16, -1]);
  assert.equal(styles.get('--viewport-origin-x'), -16);
});

test('responsive scale changes redraw existing elevations once at the new scale', () => {
  const styles = new Map();
  const definitions = [{ direction: 'front' }];
  const calls = [];
  const plan = {
    viewport: { size: [24, 32] }, viewportScale: 56,
    root: { parentElement: { clientWidth: 960 }, style: { setProperty: (key, value) => styles.set(key, value) } },
    facadeDefinitions: definitions,
    facadeLayer: { querySelector: () => ({}) },
    renderFacades: value => calls.push([value, plan.viewportScale]),
  };
  FloorPlanViewport.resize(plan);
  assert.equal(styles.get('--m'), '40px');
  assert.deepEqual(calls, [[definitions, 40]]);
  FloorPlanViewport.resize(plan);
  assert.equal(calls.length, 1);
  plan.root.parentElement.clientWidth = 720;
  FloorPlanViewport.resize(plan);
  assert.equal(calls[1][1], 30);
});


test("migrated sites align the legacy viewport with terrain padding", () => {
  const styles = new Map();
  const plan = { model: { coordinateFrame: "legacy", cartesianSite: true },
    viewport: { origin: [-1, -1], size: [14, 26] }, viewportScale: 10,
    viewportSummary: {}, formatMeters: String, root: { style: { setProperty: (key, value) => styles.set(key, value) } } };
  FloorPlanViewport.setTerrainOffset(plan, 2, 2);
  assert.deepEqual(plan.viewport.origin, [1, 1]);
  assert.match(plan.viewportSummary.textContent, /origem \(-1, -1\)/);
  FloorPlanViewport.setTerrainOffset(plan, 2, 2);
  assert.deepEqual(plan.viewport.origin, [1, 1]);
});
