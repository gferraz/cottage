const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/load-modules");

test("Markdown includes current project and headroom data in presentation floor order", () => {
  const upper = {
    id: "upper",
    label: "Superior",
    storey: "upper",
    z0: 3,
    rooms: [],
  };
  const ground = {
    id: "ground",
    label: "Térreo",
    storey: "ground",
    z0: 0,
    rooms: [],
  };
  const reference = {
    area: () => 12,
    x0: () => 0,
    y0: () => 0,
    w: () => 3,
    l: () => 4,
  };
  const rear = {
    id: "rear",
    label: "Fundos",
    storey: "ground",
    z0: 0.5,
    rooms: [],
  };
  const typedRooms = [
    { id: "typed-bedroom", type: "bedroom" },
    { id: "typed-bathroom", type: "bathroom" },
    { id: "typed-social", type: "social" },
  ];
  ground.rooms = typedRooms;
  const typedRoomReferences = new Map(
    typedRooms.map((room, index) => [
      room.id,
      {
        id: room.id,
        floorId: "ground",
        x0: () => index,
        x1: () => index + 1,
        y0: () => 0,
        y1: () => 1,
        area: () => 1,
      },
    ]),
  );
  const asciiFilters = [];
  const loads = [];
  const plan = {
    currentConfig: {
      title: "Casa",
      description: "Projeto atual",
      style: "Campo",
    },
    model: { floors: [upper, ground, rear] },
    currentFloorId: "upper",
    multiFloorMode: true,
    allRooms: [{ id: "room", label: "Sala", floorId: "ground", reference }],
    allSlabs: [],
    roomElements: [],
    roomDefinitions: new Map(typedRooms.map((room) => [room.id, room])),
    roomReferences: typedRoomReferences,
    allRoofs: [],
    allStairs: [],
    independentWalls: new Map(),
    communicationResults: [],
    netRoomAreas: new Map([["room", 10]]),
    headroomResults: new Map([
      [
        "room",
        {
          heightRange: { min: 1.5, max: 3 },
          areas: [{ height: 2.1, area: 8 }],
        },
      ],
    ]),
    terrainArea: 100,
    errors: [],
    warnings: [{ message: "Campo antigo", path: "rooms[0]" }],
    load(config) {
      loads.push(config.activeFloor);
    },
    renderMultiFloorUnderlay() {},
    formatMeters: (value) => String(value),
    getRoomGeometry: () => ({ normalizedParts: [] }),
    markdownText: (value) => FloorPlanTextExport.markdownText(null, value),
  };
  const originalRendered = FloorPlanOpenings.rendered;
  const originalAscii = FloorPlanAsciiExport.layout;
  const originalExport = globalThis.FloorPlanExport;
  let output;
  try {
    FloorPlanOpenings.rendered = () => [];
    FloorPlanAsciiExport.layout = (_plan, options) => {
      asciiFilters.push(options.floorIds);
      return "planta";
    };
    globalThis.FloorPlanExport = {
      downloadText: (text) => {
        output = text;
      },
    };
    FloorPlanTextExport.downloadMarkdown(plan);
    assert.match(output, /Projeto atual/);
    assert.match(output, /### Programa de cômodos/);
    assert.match(output, /- Banheiro: 01/);
    assert.match(output, /- Dormitório: 01/);
    assert.match(output, /- Social: 01/);
    assert.match(output, /Área usada:\*\* 10 m²/);
    assert.match(output, /Altura mín\. → máx\. \(m\)/);
    assert.match(output, /\| 12 \| 10 \| 1.5 → 3 \| 8 \|/);
    assert.match(output, /Avisos de depreciação/);
    assert.match(output, /Campo antigo \(rooms\[0\]\)/);
    assert.ok(
      output.indexOf("## 05.1 — Térreo") <
        output.indexOf("## 05.2 — Superior"),
    );
    assert.deepEqual(asciiFilters, [["ground", "rear"], ["upper"]]);
    assert.equal((output.match(/```text/g) ?? []).length, 2);
    assert.deepEqual(loads, []);
    assert.equal(plan.multiFloorMode, true);
  } finally {
    FloorPlanOpenings.rendered = originalRendered;
    FloorPlanAsciiExport.layout = originalAscii;
    globalThis.FloorPlanExport = originalExport;
  }
});

test("Markdown assigns precomputed communications to their grouped storeys", async () => {
  const upper = {
    id: "upper",
    label: "Superior",
    storey: "upper",
    z0: 3,
    rooms: [],
  };
  const groundA = {
    id: "ground-a",
    label: "Térreo frente",
    storey: "ground",
    z0: 0,
    rooms: [],
  };
  const groundB = {
    id: "ground-b",
    label: "Térreo fundos",
    storey: "ground",
    z0: 0,
    rooms: [],
  };
  const reference = {
    area: () => 12,
    x0: () => 0,
    y0: () => 0,
    w: () => 3,
    l: () => 4,
  };
  const communications = [
    {
      id: "ground-link",
      floorId: "ground-b",
      firstLabel: "Sala",
      secondLabel: "Varanda",
      length: 2,
      orientation: "Norte",
    },
    {
      id: "upper-link",
      floorId: "upper",
      firstLabel: "Quarto",
      secondLabel: "Sacada",
      length: 1,
      orientation: "Leste",
    },
  ];
  let output = "";
  const plan = {
    currentConfig: { floors: [groundA, groundB, upper] },
    model: { floors: [groundA, groundB, upper] },
    currentFloorId: "ground-a",
    multiFloorMode: true,
    allRooms: [{ id: "room", label: "Sala", floorId: "ground-a", reference }],
    allSlabs: [],
    roomElements: [],
    roomDefinitions: new Map(),
    roomReferences: new Map(),
    allRoofs: [],
    allStairs: [],
    independentWalls: new Map(),
    communicationResults: communications,
    netRoomAreas: new Map(),
    headroomResults: new Map(),
    terrainArea: 0,
    errors: [],
    warnings: [],
    formatMeters: String,
    getRoomGeometry: () => ({ normalizedParts: [] }),
    markdownText: (_value) => String(_value ?? ""),
  };
  const originalRendered = FloorPlanOpenings.rendered;
  const originalAscii = FloorPlanAsciiExport.layout;
  const originalExport = globalThis.FloorPlanExport;
  try {
    FloorPlanOpenings.rendered = () => [];
    FloorPlanAsciiExport.layout = () => "planta";
    globalThis.FloorPlanExport = {
      downloadText: (text) => {
        output = text;
      },
    };
    await FloorPlanTextExport.downloadMarkdown(plan);
    const groundSection = output.slice(
      output.indexOf("## 05.1 — Térreo frente"),
      output.indexOf("## 05.2 — Superior"),
    );
    const upperSection = output.slice(output.indexOf("## 05.2 — Superior"));
    assert.match(groundSection, /ground-link/);
    assert.doesNotMatch(groundSection, /upper-link/);
    assert.match(upperSection, /upper-link/);
    assert.doesNotMatch(upperSection, /ground-link/);
  } finally {
    FloorPlanOpenings.rendered = originalRendered;
    FloorPlanAsciiExport.layout = originalAscii;
    globalThis.FloorPlanExport = originalExport;
  }
});

test("virtual room walls retain plan geometry without physical solids", () => {
  const config = {
    floors: [
      {
        id: "ground",
        z0: 0,
        h: 3,
        rooms: [
          {
            id: "room",
            pos: [0, 0],
            size: [4, 3],
            walls: {
              front: "virtual",
              right: "open",
              rear: "open",
              left: "open",
            },
          },
        ],
      },
    ],
  };
  const plan = Object.assign(Object.create(FloorPlan.prototype), {
    catalog: FloorPlanCatalog,
    errors: [],
    walls: new Map(),
    independentWalls: new Map(),
  });
  plan.prepareProject(config);
  const wall = plan.walls.get("room-front");
  assert.equal(wall.state, "virtual");
  assert.equal(wall.solids, undefined);
  assert.deepEqual(plan.wallRenderParts, [wall]);
});

test("ASCII combines floors by storey, mirrors the horizontal axis, and hides unused labels", () => {
  const room = (id, floorId, x, unused = false) => ({
    id,
    unused,
    floorId,
    reference: {
      id,
      label: id,
      x0: () => x,
      x1: () => x + 4,
      y0: () => 0,
      y1: () => 3,
      wallState: () => "solid",
    },
  });
  const plan = {
    currentConfig: {
      floors: [{ id: "front" }, { id: "rear" }, { id: "upper" }],
    },
    currentFloorId: "upper",
    allRooms: [
      room("FRENTE", "front", 0),
      room("FUNDOS", "rear", 4),
      room("SUPERIOR", "upper", 100),
      room("UNUSED", "front", 0, true),
    ],
    allOpenings: [],
    allWindows: [],
    openings: [],
    windows: [],
    independentWalls: new Map(),
  };
  const output = FloorPlanAsciiExport.layout(plan, {
    floorIds: ["front", "rear"],
  });
  // ASCII uses two character columns per cell.
  assert.match(output, /F R E N T E/);
  assert.match(output, /F U N D O S/);
  assert.doesNotMatch(output, /S U P E R I O R/);
  assert.doesNotMatch(output, /U N U S E D/);
  assert.ok(Math.max(...output.split("\n").map((line) => line.length)) < 70);

  const oriented = FloorPlanAsciiExport.layout(
    {
      ...plan,
      allRooms: [
        {
          id: "esquerda",
          label: "Esq",
          floorId: "front",
          reference: {
            id: "esq",
            label: "Esq",
            x0: () => 0,
            x1: () => 2,
            y0: () => 0,
            y1: () => 2,
            wallState: () => "solid",
          },
        },
        {
          id: "direita",
          label: "Dir",
          floorId: "front",
          reference: {
            id: "dir",
            label: "Dir",
            x0: () => 8,
            x1: () => 10,
            y0: () => 0,
            y1: () => 2,
            wallState: () => "solid",
          },
        },
      ],
    },
    { floorIds: ["front"] },
  );
  assert.ok(oriented.indexOf("D I R") < oriented.indexOf("E S Q"));
  assert.equal(
    FloorPlanAsciiExport.layout(plan, { floorIds: ["empty"] }),
    "(nenhum cômodo carregado)",
  );
});

test("ASCII keeps a vertical opening on its source wall after mirroring", () => {
  const room = {
    id: "sala",
    label: "Sala",
    x0: () => 0,
    x1: () => 4,
    y0: () => 0,
    y1: () => 4,
    wallState: () => "solid",
  };
  const plan = {
    currentConfig: { floors: [{ id: "ground" }] },
    allRooms: [{ id: "sala", floorId: "ground", reference: room }],
    independentWalls: new Map(),
  };
  const originalRendered = FloorPlanOpenings.rendered;
  try {
    FloorPlanOpenings.rendered = () => [
      {
        type: "door",
        roomId: "sala",
        floorId: "ground",
        wall: "right",
        position: 1,
        w: 1,
      },
    ];
    const output = FloorPlanAsciiExport.layout(plan, {
      floorIds: ["ground"],
    });
    const doorRow = output.split("\n")[4];
    assert.match(doorRow, /^└─/);
    assert.match(doorRow, /│$/);
  } finally {
    FloorPlanOpenings.rendered = originalRendered;
  }
});
