require("./helpers/load-modules");
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
globalThis.window = globalThis;
require("../src/models/terrain.js");
for (const name of ['config/catalog', 'config/coordinates', 'models/geometry-box', 'models/geometry', 'models/geometry-domain',
  'models/walls', 'config/parser', 'models/model', 'models/validation', 'views/roofs',
  'models/openings', 'models/references', 'views/elements', 'main']) require(`../src/${name}.js`);

function prepare() {
  const model = FloorPlanModel.fromConfig(FloorPlanParser.parse(fs.readFileSync('test/fixtures/archive/cottage-ferraz-cesar.json5', 'utf8')));
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    model, currentConfig: model.config, errors: [], invalidRoomIds: new Set(), partReferenceStack: [],
    currentFloorHeight: 0, catalog: FloorPlanCatalog, itemTypes: FloorPlanCatalog.items, walls: new Map(), independentWalls: new Map(),
  });
  plan.prepareRoomReferences(model.config);
  plan.rooms = new Map([...plan.roomDefinitions.keys()].map((id) => [id, plan.getRoomGeometry(id)]));
  plan.currentFloorHeight = 3;
  return plan;
}

test('catalog item dimensions survive item resolution and geometry normalization', () => {
  const plan = prepare();
  const item = plan.resolveItemType({ type: 'shower', pos: [0, 0], l: 1.2 });
  const geometry = plan.normalizeGeometry(item);
  assert.deepEqual([geometry.w, geometry.l, geometry.h], [0.9, 1.2, 2.1]);
});


test('item references resolve before rendering either floor', () => {
  const plan = prepare();
  for (const floor of plan.currentConfig.floors) {
    for (const item of floor.items ?? []) {
      const geometry = plan.normalizeGeometryAtFloor(plan.resolveItemType(item), floor);
      assert.ok(Number.isFinite(geometry.x));
      assert.ok(Number.isFinite(geometry.y));
    }
  }
});

test('vestibule door fits the shared living wall', () => {
  const plan = prepare();
  const room = plan.roomDefinitions.get('vestibule');
  plan.currentFloorHeight = 0;
  plan.normalizeOpening({ ...FloorPlanOpenings.collect(room)[0], from: plan.model.coordinateFrame === 'cartesian' ? 'vestibule.left' : 'vestibule.right' });
});
