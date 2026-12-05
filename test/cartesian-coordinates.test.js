require("./helpers/load-modules");
const { test } = require('node:test');
const assert = require('node:assert/strict');
globalThis.window = globalThis;
require('../src/models/openings.js');
require('../src/config/coordinates.js');

test('wall aliases preserve qualified IDs and do not change lateral or unrelated names', () => {
  for (const [external, internal] of [['front', 'top'], ['rear', 'bottom'],
    ['room.front', 'room.top'], ['room.rear', 'room.bottom'], ['room.left', 'room.left'],
    ['room.right', 'room.right'], ['front-room', 'front-room']]) {
    assert.equal(FloorPlanCoordinates.internalWall(external), internal);
    assert.equal(FloorPlanCoordinates.publicWall(internal), external);
  }
  assert.equal(FloorPlanCoordinates.internalWall(null), null);
});

test('coordinate state selects the default and prevents repeated reflection', () => {
  const source = { coordinate_system: 'cartesian', rooms: [{ id: 'room', pos: [2, 0], size: [3, 2] }] };
  const state = FloorPlanCoordinates.readState(source);
  assert.deepEqual(state, { system: 'cartesian', normalized: false });
  const normalized = FloorPlanCoordinates.markNormalized(FloorPlanCoordinates.normalize(source, state), state);
  assert.deepEqual(normalized.rooms[0].pos, [-5, 0]);
  assert.equal(source.coordinate_system, 'cartesian');
  assert.deepEqual(source.rooms[0].pos, [2, 0]);
  assert.deepEqual(FloorPlanCoordinates.readState(normalized), { system: 'cartesian', normalized: true });
  assert.deepEqual(FloorPlanCoordinates.normalize(normalized, FloorPlanCoordinates.readState(normalized)).rooms[0].pos, [-5, 0]);
  assert.equal(JSON.stringify(normalized).includes('normalized-coordinate-system'), false);
  assert.throws(() => FloorPlanCoordinates.readState({ coordinate_system: 'invalid' }), /Sistema de coordenadas desconhecido/);
});

test('Symbolic reflection preserves local origins, asymmetric insets and roof defaults', () => {
  const config = {
    config: { roofs: { eaves: { left: 'params.a', right: 'params.b', pitch: 30 }, rake: [0.1, 0.4] } },
    zones: [{ id: 'box', rectangle: [2, 1, 'x0 + 4', 'y0 + 6'] },
      { id: 'inside', inset: ['box', 'params.a', 0, 'params.b', 0] }],
    roofs: [{ id: 'a', base: 'box', orientation: 'longitudinal' },
      { id: 'b', base: 'box', orientation: 'transverse' }],
  };
  const result = FloorPlanCoordinates.reflectX(config);
  assert.deepEqual(result.zones[0].rectangle, [-6, 1, -2, 'y0 + 6']);
  assert.deepEqual(result.zones[1].inset, ['box', 'params.b', 0, 'params.a', 0]);
  assert.deepEqual(result.roofs[0].eaves, { left: 'params.b', right: 'params.a', pitch: 30 });
  assert.deepEqual(result.roofs[1].eaves, { left: 'params.a', right: 'params.b', pitch: 30 });
  assert.deepEqual(result.roofs[1].rake, [0.4, 0.1]);
  const roundtrip = FloorPlanCoordinates.reflectX(result);
  assert.deepEqual(roundtrip.zones, config.zones.map((zone, i) => i ? zone : { ...zone, rectangle: [2, 1, 6, 'y0 + 6'] }));
  assert.deepEqual(roundtrip.roofs[0].eaves, config.config.roofs.eaves);
});
