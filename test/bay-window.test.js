const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
require('./helpers/load-modules');
for (const name of ['models/terrain', 'config/catalog', 'config/coordinates', 'models/geometry',
  'models/geometry-domain', 'models/walls', 'config/parser', 'models/model', 'models/validation',
  'models/openings', 'models/references', 'views/elements', 'views/3d/slabs', 'models/headroom',
  'exports/html', 'main']) require(`../src/${name}.js`);
window.FloorPlanWindowLibrary = FloorPlanParser.parse(fs.readFileSync('lib/windows.json5', 'utf8'));
const create = (bay = {}) => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), { catalog: FloorPlanCatalog });
  plan.prepareProject({ floors: [{ id: 'ground', z0: 0.45, ceiling_height: 3, rooms: [
    { id: 'living', pos: [0, 0.6], size: [4, 4], walls: 'solid' },
    { id: 'bay', type: 'bay-window', pos: [0.8, 0], size: [2.4, 0.6], ...bay },
  ] }] });
  return plan;
};

test('bay window generates exact floor area, three windows and a full-height shared opening', () => {
  const plan = create();
  assert.deepEqual(plan.errors, []);
  assert.deepEqual([...plan.preparedProject.floorErrors.values()].flat(), []);
  const bay = plan.getRoomGeometry('bay');
  assert.ok(Math.abs(bay.area() - 1.08) < 1e-8);
  assert.ok(Math.abs(plan.netRoomAreas.get('bay') - 1.08) < 1e-8);
  assert.equal(bay.w(), 2.4);
  assert.equal(bay.normalizedParts[0].polygon.length, 4);
  assert.equal([...plan.walls.values()].filter(wall => wall.sourceRoomIds.includes('bay')).length, 3);
  assert.equal(plan.allWindows.length, 3);
  assert.equal(plan.allWindows.filter(window => window.diagonal).length, 2);
  const opening = plan.allOpenings.find(opening => opening.id === 'bay-opening-back');
  assert.equal(opening.to, 'living');
  assert.equal(opening.z0, 0.45);
  assert.equal(opening.h, 3);
  assert.ok(Math.abs(opening.w - 2.4) < 1e-8);
  const cuts = FloorPlanWalls.coincidentOpeningCuts(plan.walls.get('living-top'), [opening]);
  assert.equal(cuts.length, 1);
  assert.equal(cuts[0].element, null);
  const slabArea = plan.allSlabs[0].parts.reduce((sum, part) => sum + FloorPlanGeometryOperations.area(FloorPlanGeometryOperations.footprint(part)), 0);
  assert.ok(Math.abs(slabArea - 17.08) < 1e-8);
});

test('bay geometry supports all orientations and angles measured from the facade', () => {
  for (const facing of ['front', 'rear', 'left', 'right']) {
    const side = facing === 'left' || facing === 'right';
    const plan = create({ facing, size: side ? [0.6, 2.4] : [2.4, 0.6], angle: 60 });
    assert.equal(plan.invalidRoomIds.has('bay'), false);
    const expected = 2.4 * 0.6 - 0.36 / Math.tan(Math.PI / 3);
    assert.ok(Math.abs(plan.getRoomGeometry('bay').area() - expected) < 1e-8);
  }
  for (const angle of [0, 90, -1]) assert.equal(create({ angle }).invalidRoomIds.has('bay'), true);
  assert.equal(create({ size: [1, 0.6] }).invalidRoomIds.has('bay'), true);
});

test('window list overrides each generated face and validates dimensions', () => {
  const plan = create({ windows: [{ from: 'front', model: 'cottage-fixed', h: 1, dz: 0.7, glazing: { columns: 2, rows: 1 } }] });
  const front = plan.allWindows.find(window => window.baySide === 'front');
  assert.equal(front.windowType, 'fixed');
  assert.ok(Math.abs(front.z0 - 1.15) < 1e-8);
  assert.equal(front.h, 1);
  assert.deepEqual(front.glazing, { columns: 2, rows: 1 });
  assert.equal(plan.allWindows.length, 3);
  const invalid = create({ windows: [{ from: 'front', w: 5 }] });
  assert.ok([...invalid.preparedProject.floorErrors.values()].flat().some(error => /fora da face/.test(error.message)));
});

test('empty corners of a bay envelope do not collide or contribute floor area', () => {
  const plan = create();
  const part = plan.getRoomGeometry('bay').normalizedParts[0];
  const corner = { x: 0.8, y: 0, w: 0.1, l: 0.1 };
  const result = FloorPlanOverlapAnalysis.analyze({ rooms: [
    { id: 'bay', parts: [part] }, { id: 'corner', parts: [corner] },
  ] });
  assert.deepEqual(result.errors, []);
});

test('cottage suite bay prepares on the right side with a shared opening', () => {
  const plan = Object.assign(Object.create(FloorPlan.prototype), { catalog: FloorPlanCatalog });
  plan.prepareProject(FloorPlanParser.parse(fs.readFileSync('cottage-left-living.json5', 'utf8')));
  assert.deepEqual(plan.errors, []);
  const errors = [...plan.preparedProject.floorErrors.values()].flat();
  assert.deepEqual(errors.filter(error => error.opening?.bayRoomId === 'bay-suite'), []);
  assert.equal(plan.allWindows.filter(window => window.roomId === 'bay-suite').length, 3);
  assert.equal(plan.allOpenings.find(opening => opening.id === 'bay-suite-opening-back').to, 'master-bedroom');
});
