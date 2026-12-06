const { test } = require('node:test');
const assert = require('node:assert/strict');
globalThis.window = globalThis;
require('../src/views/facade-geometry.js');
require('../src/views/facades.js');
require('../src/models/walls.js');

test('front SVG projection reflects geometry and keeps label anchors readable', () => {
  assert.equal(FloorPlanFacadeGeometry.reflectsFront('front', 'legacy'), true);
  assert.equal(FloorPlanFacadeGeometry.reflectsFront('front', 'cartesian'), false);
  assert.equal(FloorPlanFacadeGeometry.reflectsFront('rear', 'legacy'), false);
  assert.equal(FloorPlanFacadeGeometry.frontProjection(120), 'translate(120 0) scale(-1 1)');
  assert.deepEqual(FloorPlanFacadeGeometry.frontLabelProjection(15, 'rotate(90)', 'start'), {
    transform: 'rotate(90) translate(30 0) scale(-1 1)', anchor: 'end',
  });
  assert.deepEqual(FloorPlanFacadeGeometry.frontLabelProjection(-5, '', 'middle'), {
    transform: 'translate(-10 0) scale(-1 1)', anchor: 'middle',
  });
});

test('slab at foundation top remains visible over the foundation at either depth', () => {
  for (const edge of ['min', 'max']) {
    const slab = { depth: 1, slabZ: 0.45, occluder: {} };
    const foundation = { depth: 0, foundationTop: 0.45, occluder: {} };
    assert.deepEqual(FloorPlanFacades.occludingFaces(slab, [slab, foundation], edge), []);
    assert.deepEqual(FloorPlanFacades.occludingFaces(foundation, [slab, foundation], edge), [slab]);
  }
});

test('slab projection follows polygon edges instead of their bounding boxes', () => {
  const parts = [{ x: 0, y: 0, w: 2, l: 2, polygon: [[0, 0], [2, 1], [0, 2]] }];
  assert.deepEqual(FloorPlanFacades.slabProjection(parts, true, 'max'), [
    { start: 0, end: 1, depth: 2 }, { start: 1, end: 2, depth: 2 },
    { start: 0, end: 2, depth: 0 },
  ]);
});

test('bay faces and their windows share a depth in every elevation', () => {
  const wall = { bayFace: 'left', sourceSides: [{ side: 'left' }], from: [0, 0], to: [0.6, 0.6] };
  const opening = { bayRoomId: 'bay', diagonal: true, x: 0.1, y: 0.1, ux: Math.SQRT1_2, uy: Math.SQRT1_2, w: 0.4 };
  assert.equal(FloorPlanFacades.includesWall(wall, 'left'), true);
  for (const side of [false, true]) assert.equal(FloorPlanFacades.openingDepth(opening, wall, side), 0.3);
  assert.equal(FloorPlanFacades.includesWall({ sourceSides: [{ side: 'left' }] }, 'left'), false);
});

for (const edge of ['min', 'max']) {
  test(`facade at ${edge} depth paints nearby faces last and preserves openings on their wall`, () => {
    const sign = edge === 'min' ? 1 : -1;
    const faces = [
      { id: 'wall', depth: sign * 2 },
      { id: 'rear-roof', depth: sign * 8 },
      { id: 'window', depth: sign * 2 },
      { id: 'porch-shed', depth: sign },
      { id: 'rear-room-label', depth: sign * 6 },
    ];
    const original = [...faces];
    assert.deepEqual(FloorPlanFacades.depthOrderedFaces(faces, edge).map(face => face.id),
      ['rear-roof', 'rear-room-label', 'wall', 'window', 'porch-shed']);
    assert.deepEqual(faces, original);
  });
}

for (const edge of ['min', 'max']) {
  test(`facade at ${edge} masks rear contours and labels only with closer opaque faces`, () => {
    const sign = edge === 'min' ? 1 : -1;
    const rear = { depth: sign * 8, occluder: {} };
    const front = { depth: sign * 2, occluder: {} };
    const window = { depth: sign * 2 };
    const label = { depth: sign * 6 };
    const samePlane = { depth: sign * 8, occluder: {} };
    const faces = [rear, front, window, label, samePlane];
    assert.deepEqual(FloorPlanFacades.occludingFaces(rear, faces, edge), [front]);
    assert.deepEqual(FloorPlanFacades.occludingFaces(label, faces, edge), [front]);
    assert.deepEqual(FloorPlanFacades.occludingFaces(window, faces, edge), []);
    assert.deepEqual(FloorPlanFacades.occludingFaces(front, faces, edge), []);
  });
}


for (const facadeEdge of ['min', 'max']) {
  test(`a recessed bay roof projects into the ${facadeEdge} facade unless an explicit depth excludes it`, () => {
    const geometry = { bayRoomId: 'bay-suite', x0: 10, x1: 10.75, y0: 6, y1: 9 };
    const options = { side: false, facadeEdge, edge: facadeEdge === 'min' ? 0 : 16, depth: 3,
      explicitDepth: false, coversProjectedWall: false };
    assert.equal(FloorPlanFacades.roofWithinDepth(geometry, options), true);
    assert.equal(FloorPlanFacades.roofWithinDepth(geometry, { ...options, explicitDepth: true }), false);
    assert.equal(FloorPlanFacades.roofWithinDepth({ ...geometry, bayRoomId: undefined }, options), false);
    assert.equal(FloorPlanFacades.roofWithinDepth(geometry,
      { ...options, explicitDepth: true, coversProjectedWall: true }), true);
  });
}
