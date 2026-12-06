const fs = require('fs'); const root = process.cwd();
const { test } = require('node:test');
const assert = require('node:assert/strict');
require(root+'/test/helpers/load-modules');
for (const n of ['models/terrain','models/metrics','config/catalog','models/geometry','models/geometry-domain','models/walls','models/model','models/validation','models/references','views/elements','views/3d/slabs','models/headroom','exports/dxf','main']) require(root+'/src/'+n+'.js');
window.FloorPlanWindowLibrary=FloorPlanParser.parse(fs.readFileSync('lib/windows.json5','utf8'));
const old={normalize: c=>FloorPlanLegacyCoordinateReflection.reflectX(c)};
// Compare physical DXF entities independent of ordering, line direction and
// insignificant floating point differences; retain duplicates and layer names.
const normalize = dxf => {
  const tokens = dxf.trim().split('\n');
  const entities = [];
  let entity;
  for (let i = 0; i < tokens.length; i += 2) {
    const [key, value] = tokens.slice(i, i + 2);
    if (key === '0') {
      entity = { type: value };
      entities.push(entity);
    } else if (entity) entity[key] = value;
  }
  return entities.filter(entry => ['LINE', 'ARC', 'TEXT'].includes(entry.type)).map(entry => {
    const number = key => Math.round(Number(entry[key]) * 1e5) / 1e5;
    if (entry.type === 'LINE') {
      let a = ['10', '20', '30'].map(number), b = ['11', '21', '31'].map(number);
      if (JSON.stringify(a) > JSON.stringify(b)) [a, b] = [b, a];
      return JSON.stringify([entry.type, entry['8'], a, b]);
    }
    if (entry.type === 'ARC') return JSON.stringify([entry.type, entry['8'],
      ...['10', '20', '30', '40', '50', '51'].map(number)]);
    return JSON.stringify([entry.type, entry['8'], entry['1'], ...['10', '20', '30', '40'].map(number)]);
  }).sort();
};
test('all active plans export the same physical DXF entities in either model frame', () => {
  for (const file of ['cottage-ferraz-cesar-2-level-floors.json5', 'cottage-ferraz-cesar-v1.0.json5',
    'cottage-ferraz-cesar-pisos-livres.json5', 'cottage-left-living.json5', 'kitnets-balneario-camboriu.json5']) {
    const source = FloorPlanParser.parse(fs.readFileSync(file, 'utf8'));
    const make = adapter => {
      const plan = Object.assign(Object.create(FloorPlan.prototype), { catalog: FloorPlanCatalog });
      plan.prepareProject(source, { coordinateAdapter: adapter });
      return {
        entities: normalize(FloorPlanExport.toDxf(plan)),
        openings: [...plan.allOpenings, ...plan.allWindows].map(opening => opening.id).sort(),
      };
    };
    assert.deepEqual(make(FloorPlanCoordinateAdapters.cartesianDirect), make(old), file);
  }
});
