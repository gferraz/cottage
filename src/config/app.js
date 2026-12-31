const floor = new FloorPlan({
  dom: {
    root: document.querySelector("#floor-plan"),
    terrainLayer: document.querySelector("#terrain-layer"),
    guidesLayer: document.querySelector("#guides-layer"),
    facadeLayer: document.querySelector("#facade-list"),
    secondaryFacadeLayer: document.querySelector("#secondary-facade-list"),
    facade3dLayer: document.querySelector("#facade-3d-list"),
    facade3dCameraControls: document.querySelector(
      "#facade-3d-camera-controls",
    ),
    solarSeasonSelect: document.querySelector("#solar-season"),
    solarLightEnabledInput: document.querySelector("#solar-light-enabled"),
    solarTimeDisplay: document.querySelector("#solar-time"),
    solarTimePrevious: document.querySelector("#solar-time-previous"),
    solarTimeNext: document.querySelector("#solar-time-next"),
    viewportSummary: document.querySelector("#viewport-summary"),
    titleElement: document.querySelector("#project-title"),
    floorOptions: document.querySelector("#floor-options"),
    downloadButton: document.querySelector("#download-html"),
    markdownButton: document.querySelector("#download-markdown"),
    svgButton: document.querySelector("#download-svg"),
    dxfButton: document.querySelector("#download-dxf"),
    headroomSwitch: document.querySelector("#show-headroom"),
    jsonInput: document.querySelector("#json-file"),
    layerOptions: document.querySelector("#layer-options"),
  },
  catalog: window.FloorPlanCatalog,
  scale: 56,
});

window.floor = floor;

const minimumPlanSource = `{
  coordinate_system: "cartesian",
  title: "Minha planta",
  // Terreno plano de 12 × 16 metros.
  terrain: {
    boundary_order: ["P1", "P2", "P3", "P4"],
    corners: {
      P1: { easting: 0, northing: 0, z: 0 },
      P2: { easting: 12, northing: 0, z: 0 },
      P3: { easting: 12, northing: 16, z: 0 },
      P4: { easting: 0, northing: 16, z: 0 },
    },
  },
  building: { anchor: "terrain.front-start", position: { x: 3, y: 3 } },
  floors: [{
    id: "ground",
    label: "Térreo",
    z0: 0,
    h: 2.7,
    // As coordenadas dos ambientes são em metros.
    rooms: [
      {
        id: "sala",
        label: "Sala",
        from: [0, 0],
        to: [4, 4],
        walls: ["front", "left", "right", "rear"],
        doors: [{ wall: "front", to: "exterior", offset: 1, w: 0.9, h: 2.1 }],
      },
      {
        id: "quarto",
        label: "Quarto",
        from: ["sala.x1", 0],
        to: ["x0 + 3", 4],
        walls: ["front", "right", "rear"],
        windows: [{ wall: "front", to: "exterior", offset: 1, w: 1.2, h: 1, z0: 1 }],
      },
    ],
  }],
  // Telhado de duas águas cobrindo os dois ambientes.
  roofs: [{
    id: "telhado-principal",
    label: "Telhado principal",
    type: "gable",
    orientation: "longitudinal",
    rectangle: [0, 0, 7, 4],
    z0: 2.7,
    pitch: 30,
    eaves: { left: 0.3, right: 0.3 },
  }],
}
`;

const editor = document.querySelector("#plan-editor");
const editorForm = document.querySelector("#plan-editor-form");
const editorSource = document.querySelector("#plan-editor-source");
const editorError = document.querySelector("#plan-editor-error");
const savePlanButton = document.querySelector("#save-plan-json5");
const newPlanButton = document.querySelector("#empty-new-plan");
const editPlanButton = document.querySelector("#edit-plan-source");
let appliedEditorSource = "";
let editorLoading = false;
let hasAppliedEditorPlan = false;
let currentPlanFilename = "minha-planta.json5";

function rememberEditorSource(source, filename) {
  currentPlanFilename = filename || "minha-planta.json5";
  editorSource.value = source;
  appliedEditorSource = source;
  hasAppliedEditorPlan = true;
}

const loadPlanFile = floor.loadFile.bind(floor);
floor.loadFile = async (file) => {
  const result = await loadPlanFile(file);
  if (floor.currentSourceText !== null && floor.currentSourceText !== undefined) {
    rememberEditorSource(floor.currentSourceText, file.name);
  }
  return result;
};

async function loadEditorSource(source, filename = currentPlanFilename) {
  editorLoading = true;
  editorSource.readOnly = true;
  editorError.hidden = true;
  try {
    await floor.loadFile(new File([source], filename));
    appliedEditorSource = source;
    hasAppliedEditorPlan = true;
    return true;
  } catch (error) {
    editorError.textContent = error.message;
    editorError.hidden = false;
    return false;
  } finally {
    editorSource.readOnly = false;
    editorLoading = false;
  }
}

newPlanButton.addEventListener("click", async () => {
  if (editorLoading) return;
  if (
    hasAppliedEditorPlan &&
    editorSource.value !== appliedEditorSource &&
    !window.confirm("Descartar as alterações do editor e criar uma nova planta?")
  ) return;

  editorSource.value = minimumPlanSource;
  editor.showModal();
  currentPlanFilename = "minha-planta.json5";
  await loadEditorSource(minimumPlanSource, currentPlanFilename);
});
editPlanButton.addEventListener("click", () => {
  if (editorLoading || !hasAppliedEditorPlan) return;
  editorError.hidden = true;
  editor.showModal();
});
document.querySelector("#close-plan-editor").addEventListener("click", () => editor.close());
savePlanButton.addEventListener("click", () => {
  const blob = new Blob([editorSource.value], { type: "application/json5;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const download = document.createElement("a");
  download.href = url;
  download.download = `${currentPlanFilename.replace(/\.json5?$/i, "")}.json5`;
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
editorForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editorLoading && await loadEditorSource(editorSource.value)) editor.close();
});

const exampleButtons = [...document.querySelectorAll("[data-load-example]")];
exampleButtons.forEach((button) => {
  button.addEventListener("click", async () => {
    const labels = exampleButtons.map((control) => control.textContent);
    exampleButtons.forEach((control) => {
      control.disabled = true;
      control.textContent = "Carregando exemplo…";
      control.setAttribute("aria-busy", "true");
    });
    try {
      const filename = "cottage-ferraz-cesar-2-level-floors.json5";
      const response = await fetch(
        `https://raw.githubusercontent.com/gferraz/cottage/refs/heads/main/plans/archive/${filename}`,
        { cache: "no-cache", signal: AbortSignal.timeout(30000) },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await floor.loadFile(new File([await response.text()], filename));
    } catch (error) {
      window.FloorPlanBootstrap?.report(error, {
        title: "Não foi possível carregar a planta exemplo",
        message: "Verifique sua conexão e tente novamente.",
      });
    } finally {
      exampleButtons.forEach((control, index) => {
        control.disabled = false;
        control.textContent = labels[index];
        control.removeAttribute("aria-busy");
      });
    }
  });
});

document.addEventListener(
  "keydown",
  (event) => {
    if (
      !(event.metaKey || event.ctrlKey) ||
      event.repeat ||
      event.isComposing ||
      !(
        event.key === "/" ||
        event.code === "Slash" ||
        event.code === "NumpadDivide"
      )
    )
      return;

    event.preventDefault();
    document.querySelector("#json-file").click();
  },
  { capture: true },
);

async function loadJsonFromCommandLine() {
  const encoded = window.location.hash.startsWith("#json=")
    ? window.location.hash.slice("#json=".length)
    : "";
  if (!encoded) return;

  try {
    await Promise.all([
      window.FloorPlanWindowLibraryReady,
      window.FloorPlanItemLibraryReady,
    ]);
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, (character) =>
      character.charCodeAt(0),
    );
    const source = new TextDecoder().decode(bytes);
    floor.currentSourceText = source;
    floor.load(FloorPlanParser.parse(source));
    rememberEditorSource(source, "planta-compartilhada.json5");
  } catch (error) {
    window.FloorPlanBootstrap?.report(error, {
      title: "Não foi possível carregar a planta compartilhada",
      message: error.message,
    });
  }
}

loadJsonFromCommandLine();
