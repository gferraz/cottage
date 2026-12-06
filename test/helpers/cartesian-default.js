// Opt-in test harness for the target Cartesian model; application defaults stay unchanged.
globalThis.window = globalThis;
require('../../src/config/parser');
require('../../src/legacy/coordinate-reflection');
require('../../src/config/coordinates');
FloorPlanCoordinateAdapters.cartesian = FloorPlanCoordinateAdapters.cartesianDirect;
FloorPlanCoordinateAdapters.legacy = FloorPlanCoordinateAdapters.legacyToCartesian;
