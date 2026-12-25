const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { TextDecoder } = require("node:util");
const vm = require("node:vm");

const appSource = fs.readFileSync(
  path.join(__dirname, "../src/config/app.js"),
  "utf8",
);

class ElementStub {
  constructor(textContent = "") {
    this.textContent = textContent;
    this.value = "";
    this.disabled = false;
    this.listeners = new Map();
    this.attributes = new Map();
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  click() {
    this.clicked = true;
  }

  showModal() {
    this.open = true;
  }

  close() {
    this.open = false;
  }
}

function bootApp({
  hash = "",
  fetchImpl = async () => ({ ok: true, text: async () => "{}" }),
  libraryPromises = [Promise.resolve(), Promise.resolve()],
  parseImpl = (source) => ({ parsed: source }),
} = {}) {
  const elements = new Map();
  const exampleButtons = [
    new ElementStub("Exemplo"),
    new ElementStub("Exemplo 2"),
  ];
  const documentListeners = new Map();
  const reports = [];
  const calls = { parsed: [], loaded: [], files: [] };
  const downloads = [];
  const timers = [];
  const revokedUrls = [];
  const catalog = { items: {} };
  const window = {
    location: { hash },
    FloorPlanCatalog: catalog,
    FloorPlanWindowLibraryReady: libraryPromises[0],
    FloorPlanItemLibraryReady: libraryPromises[1],
    FloorPlanBootstrap: {
      report(error, options) {
        reports.push({ error, options });
      },
    },
  };
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new ElementStub());
      return elements.get(selector);
    },
    querySelectorAll(selector) {
      assert.equal(selector, "[data-load-example]");
      return exampleButtons;
    },
    addEventListener(type, listener) {
      documentListeners.set(type, listener);
    },
    createElement() {
      return { click() { downloads.push({ href: this.href, filename: this.download }); } };
    },
  };
  function FloorPlan(options) {
    calls.options = options;
    this.loadFile = async (file) => {
      calls.files.push(file);
      this.currentSourceText = await file.text();
      return this;
    };
    this.load = (value) => calls.loaded.push(value);
    calls.floor = this;
  }
  class FileStub {
    constructor(parts, name) {
      this.parts = parts;
      this.name = name;
    }

    async text() {
      return this.parts.join("");
    }
  }
  const context = {
    AbortSignal: { timeout: (duration) => ({ duration }) },
    File: FileStub,
    FloorPlan,
    FloorPlanCatalog: catalog,
    FloorPlanParser: {
      parse(source) {
        calls.parsed.push(source);
        return parseImpl(source);
      },
    },
    TextDecoder,
    Uint8Array,
    Blob,
    URL: {
      createObjectURL: () => "blob:plan",
      revokeObjectURL: (url) => revokedUrls.push(url),
    },
    setTimeout: (callback, delay) => {
      timers.push({ callback, delay });
      return timers.length;
    },
    atob: (value) => Buffer.from(value, "base64").toString("binary"),
    document,
    fetch: fetchImpl,
    window,
  };

  vm.runInNewContext(appSource, context, { filename: "config/app.js" });
  return {
    calls,
    downloads,
    documentListeners,
    elements,
    exampleButtons,
    reports,
    revokedUrls,
    timers,
    window,
  };
}

test("the initial new plan button protects unapplied editor changes", async () => {
  const { elements, calls, window } = bootApp();
  const dialog = elements.get("#plan-editor");
  const source = elements.get("#plan-editor-source");
  window.confirm = () => { throw new Error("Não deve confirmar na primeira planta"); };
  await elements.get("#empty-new-plan").listeners.get("click")();
  assert.equal(dialog.open, true);
  const template = source.value;
  assert.match(template, /title: "Minha planta"/);
  assert.equal(calls.files.length, 1);

  dialog.close();
  source.value += "// Alteração";
  const newPlan = elements.get("#empty-new-plan").listeners.get("click");
  window.confirm = () => false;
  await newPlan();
  assert.equal(dialog.open, false);
  assert.match(source.value, /Alteração$/);
  assert.equal(calls.files.length, 1);

  window.confirm = () => true;
  await newPlan();
  assert.equal(dialog.open, true);
  assert.equal(source.value, template);
  assert.equal(calls.files.length, 2);
});

test("saving the plant downloads the current JSON5 editor contents", async () => {
  const { elements, downloads, revokedUrls, timers } = bootApp();
  const source = elements.get("#plan-editor-source");
  source.value = '{ title: "Rascunho" }';
  elements.get("#save-plan-json5").listeners.get("click")();
  assert.deepEqual(downloads, [{ href: "blob:plan", filename: "minha-planta.json5" }]);
  assert.deepEqual(revokedUrls, []);
  assert.equal(timers[0].delay, 1000);
  timers[0].callback();
  assert.deepEqual(revokedUrls, ["blob:plan"]);
});

test("app bootstrap constructs FloorPlan and registers the keyboard shortcut", () => {
  const state = bootApp();
  assert.ok(state.calls.floor);
  assert.equal(state.window.floor, state.calls.floor);
  assert.equal(state.calls.options.dom.root, state.elements.get("#floor-plan"));
  assert.equal(
    state.calls.options.dom.terrainLayer,
    state.elements.get("#terrain-layer"),
  );
  assert.equal(state.calls.options.catalog, state.window.FloorPlanCatalog);
  assert.ok(state.documentListeners.has("keydown"));
  assert.deepEqual(state.reports, []);
});

test("the example button loads a file and restores its controls", async () => {
  let resolveFetch;
  const state = bootApp({
    fetchImpl: (url, options) => {
      assert.match(url, /cottage-ferraz-cesar-2-level-floors\.json5$/);
      assert.equal(options.cache, "no-cache");
      assert.equal(options.signal.duration, 30000);
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    },
  });
  const [button, secondButton] = state.exampleButtons;
  const loading = button.listeners.get("click")();

  assert.equal(button.disabled, true);
  assert.equal(secondButton.disabled, true);
  assert.equal(button.attributes.get("aria-busy"), "true");
  resolveFetch({ ok: true, text: async () => "{ floors: [] }" });
  await loading;

  assert.equal(button.disabled, false);
  assert.equal(secondButton.disabled, false);
  assert.equal(button.textContent, "Exemplo");
  assert.equal(button.attributes.has("aria-busy"), false);
  assert.equal(state.calls.files.length, 1);
  assert.equal(
    state.calls.files[0].name,
    "cottage-ferraz-cesar-2-level-floors.json5",
  );
  assert.equal(state.calls.files[0].parts.length, 1);
  assert.equal(state.calls.files[0].parts[0], "{ floors: [] }");
  assert.deepEqual(state.reports, []);
});

test("the loaded plan can reopen its source editor and save with its filename", async () => {
  const state = bootApp({
    fetchImpl: async () => ({ ok: true, text: async () => '{ title: "Loaded example" }' }),
  });
  await state.exampleButtons[0].listeners.get("click")();

  const dialog = state.elements.get("#plan-editor");
  const source = state.elements.get("#plan-editor-source");
  await state.elements.get("#edit-plan-source").listeners.get("click")();
  assert.equal(dialog.open, true);
  assert.equal(source.value, '{ title: "Loaded example" }');

  state.elements.get("#save-plan-json5").listeners.get("click")();
  assert.deepEqual(state.downloads, [
    { href: "blob:plan", filename: "cottage-ferraz-cesar-2-level-floors.json5" },
  ]);
});

test("the example loader reports failures in the page and restores its controls", async () => {
  const failure = new Error("network unavailable");
  const state = bootApp({
    fetchImpl: async () => {
      throw failure;
    },
  });
  const [button, secondButton] = state.exampleButtons;

  await button.listeners.get("click")();

  assert.equal(state.reports.length, 1);
  assert.equal(state.reports[0].error, failure);
  assert.equal(
    state.reports[0].options.title,
    "Não foi possível carregar a planta exemplo",
  );
  assert.equal(
    state.reports[0].options.message,
    "Verifique sua conexão e tente novamente.",
  );
  assert.equal(button.disabled, false);
  assert.equal(secondButton.disabled, false);
});

test("the #json= path waits for both libraries before parsing and loading", async () => {
  let resolveWindowLibrary;
  let resolveItemLibrary;
  const windowLibrary = new Promise((resolve) => {
    resolveWindowLibrary = resolve;
  });
  const itemLibrary = new Promise((resolve) => {
    resolveItemLibrary = resolve;
  });
  const source = '{ "floors": [] }';
  const encoded = Buffer.from(source).toString("base64");
  const state = bootApp({
    hash: `#json=${encoded}`,
    libraryPromises: [windowLibrary, itemLibrary],
  });

  resolveWindowLibrary();
  await Promise.resolve();
  assert.deepEqual(state.calls.loaded, []);
  resolveItemLibrary();
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(state.calls.parsed, [source]);
  assert.deepEqual(state.calls.loaded, [{ parsed: source }]);
  assert.deepEqual(state.reports, []);
});

test("the #json= path reports parse and library failures in the page", async () => {
  const failure = new Error("invalid JSON");
  const source = "not-json";
  const state = bootApp({
    hash: `#json=${Buffer.from(source).toString("base64")}`,
    parseImpl() {
      throw failure;
    },
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(state.reports.length, 1);
  assert.equal(state.reports[0].error, failure);
  assert.equal(
    state.reports[0].options.title,
    "Não foi possível carregar a planta compartilhada",
  );
  assert.equal(state.reports[0].options.message, "invalid JSON");
});
