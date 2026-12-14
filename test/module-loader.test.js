const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const htmlSource = fs.readFileSync(
  path.join(__dirname, "../src/floor-plan.html"),
  "utf8",
);
const stylesheetSource = fs.readFileSync(
  path.join(__dirname, "../src/floor-plan.css"),
  "utf8",
);
const bootstrapSource = htmlSource.match(
  /<script data-bootstrap-handler>\s*([\s\S]*?)\s*<\/script>/,
)?.[1];
const loaderSource = fs.readFileSync(
  path.join(__dirname, "../src/config/module-loader.js"),
  "utf8",
);

function startLoader({
  eventType = null,
  detail = null,
  scriptError = false,
  manifestResponse = null,
  libraryPromises = [Promise.resolve(), Promise.resolve()],
  missingPanelChildren = false,
} = {}) {
  const listeners = new Map();
  const appended = [];
  const title = { textContent: "" };
  const description = { textContent: "" };
  const reloadButton = { hidden: true };
  const dismissButton = { hidden: false };
  const notice = {
    hidden: true,
    focused: false,
    querySelector(selector) {
      if (missingPanelChildren) return null;
      if (selector === "[data-notice-title]") return title;
      if (selector === "[data-notice-message]") return description;
      if (selector === "[data-notice-reload]") return reloadButton;
      if (selector === "[data-notice-dismiss]") return dismissButton;
      throw new Error(`Unexpected notice selector: ${selector}`);
    },
    focus() {
      this.focused = true;
    },
  };
  const logged = [];
  const window = {
    FloorPlanWindowLibraryReady: libraryPromises[0],
    FloorPlanItemLibraryReady: libraryPromises[1],
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
  };
  const document = {
    currentScript: { src: "https://example.test/config/module-loader.js" },
    createElement() {
      return {};
    },
    querySelector(selector) {
      assert.equal(selector, "#application-notice");
      return notice;
    },
    head: {
      append(script) {
        appended.push(script.src);
        assert.ok(
          listeners.has("error"),
          "error handler must be installed before scripts append",
        );
        assert.ok(
          listeners.has("unhandledrejection"),
          "rejection handler must be installed before scripts append",
        );
        if (scriptError) {
          script.onerror();
          return;
        }
        if (eventType) listeners.get(eventType)(detail);
        script.onload();
      },
    },
  };
  const response = manifestResponse ?? {
    ok: true,
    json: async () => [{ src: "config/app.js" }, { src: "views/after-app.js" }],
  };
  const context = {
    window,
    document,
    URL,
    Error,
    fetch: async (_url, options) => {
      assert.equal(options.cache, "no-cache");
      return response;
    },
    setTimeout(callback) {
      callback();
    },
    console: { error: (...args) => logged.push(args) },
  };

  assert.ok(
    bootstrapSource,
    "the page must install its bootstrap handlers inline",
  );
  vm.runInNewContext(bootstrapSource, context, {
    filename: "bootstrap-handler.js",
  });
  let readyCalls = 0;
  const markReady = window.FloorPlanBootstrap.ready;
  window.FloorPlanBootstrap.ready = () => {
    readyCalls += 1;
    markReady();
  };
  vm.runInNewContext(loaderSource, context, { filename: "module-loader.js" });

  return {
    appended,
    logged,
    notice,
    listeners,
    title,
    description,
    reloadButton,
    dismissButton,
    bootstrap: window.FloorPlanBootstrap,
    get readyCalls() {
      return readyCalls;
    },
    promise: window.FloorPlanModulesReady,
  };
}

function assertFailurePanel(state, message) {
  assert.equal(state.notice.hidden, false);
  assert.equal(state.notice.focused, true);
  assert.equal(state.reloadButton.hidden, false);
  assert.equal(state.dismissButton.hidden, true);
  assert.equal(state.title.textContent, "Não foi possível iniciar a aplicação");
  assert.match(state.description.textContent, /Recarregue a página/);
  assert.equal(state.readyCalls, 0, "ready() must not run after a failure");
  assert.equal(state.logged.length, 1);
  if (message) assert.match(state.logged[0][1].message, new RegExp(message));
}

test("the unified notice remains hidden until an error is reported", () => {
  assert.match(htmlSource, /id="application-notice"[^>]*\shidden(?:\s|>)/);
  assert.match(
    stylesheetSource,
    /\.application-notice\[hidden\]\s*\{\s*display:\s*none;\s*\}/,
  );
});

test("recoverable reports are dismissible and do not change bootstrap readiness", async () => {
  const state = startLoader();
  await state.promise;
  assert.equal(state.readyCalls, 1);
  const error = new Error("No plan loaded");

  state.bootstrap.report(error, {
    title: "Nenhuma planta carregada",
    message: "Carregue uma planta antes de exportar.",
  });

  assert.equal(state.notice.hidden, false);
  assert.equal(state.title.textContent, "Nenhuma planta carregada");
  assert.equal(
    state.description.textContent,
    "Carregue uma planta antes de exportar.",
  );
  assert.equal(state.reloadButton.hidden, true);
  assert.equal(state.dismissButton.hidden, false);
  assert.equal(state.readyCalls, 1);
  assert.equal(state.bootstrap.error, null);

  state.bootstrap.dismiss();
  assert.equal(state.notice.hidden, true);
});

test("report tolerates missing error-panel child elements", async () => {
  const state = startLoader({ missingPanelChildren: true });
  await state.promise;

  assert.doesNotThrow(() => state.bootstrap.report(new Error("Recoverable")));
  assert.equal(state.notice.hidden, false);
});

test("recoverable and runtime reports cannot replace a fatal startup notice", async () => {
  const state = startLoader({
    eventType: "error",
    detail: { error: new Error("fatal pre-ready") },
  });
  await assert.rejects(state.promise, /fatal pre-ready/);
  const fatalTitle = state.title.textContent;
  const fatalMessage = state.description.textContent;

  state.bootstrap.report(new Error("recoverable"), {
    title: "Recuperável",
  });
  state.bootstrap.reportRuntimeError(new Error("late runtime error"));

  assert.equal(state.notice.hidden, false);
  assert.equal(state.reloadButton.hidden, false);
  assert.equal(state.dismissButton.hidden, true);
  assert.equal(state.title.textContent, fatalTitle);
  assert.equal(state.description.textContent, fatalMessage);
});

test("clear resets both notice actions", async () => {
  const state = startLoader({
    eventType: "error",
    detail: { error: new Error("fatal pre-ready") },
  });
  await assert.rejects(state.promise, /fatal pre-ready/);

  state.bootstrap.clear();

  assert.equal(state.notice.hidden, true);
  assert.equal(state.reloadButton.hidden, true);
  assert.equal(state.dismissButton.hidden, false);
});

test("a post-ready runtime exception appears in the top notice", async () => {
  const state = startLoader();
  await state.promise;
  const error = new Error("Cannot read properties of undefined");

  state.listeners.get("error")({ error });

  assert.equal(state.notice.hidden, false);
  assert.equal(state.title.textContent, "Ocorreu um erro inesperado");
  assert.equal(state.description.textContent, error.message);
  assert.equal(
    state.readyCalls,
    1,
    "a runtime exception does not undo readiness",
  );
  assert.equal(state.bootstrap.error, null);

  state.bootstrap.dismiss();
  assert.equal(state.notice.hidden, true);
});

test("a post-ready unhandled rejection appears in the top notice", async () => {
  const state = startLoader();
  await state.promise;
  const reason = new Error("Unexpected view update failure");

  state.listeners.get("unhandledrejection")({ reason });

  assert.equal(state.notice.hidden, false);
  assert.equal(state.title.textContent, "Ocorreu um erro inesperado");
  assert.equal(state.description.textContent, reason.message);
  assert.equal(state.readyCalls, 1);
  assert.equal(state.bootstrap.error, null);
});

test("a top-level exception in a loaded module rejects bootstrap and shows the error panel", async () => {
  const state = startLoader({
    eventType: "error",
    detail: { error: new Error("FloorPlan constructor failed") },
  });
  await assert.rejects(state.promise, /FloorPlan constructor failed/);
  assertFailurePanel(state, "FloorPlan constructor failed");
  assert.equal(
    state.appended.length,
    1,
    "loading stops after the failed module",
  );
});

test("an unhandled bootstrap rejection also shows the error panel", async () => {
  const state = startLoader({
    eventType: "unhandledrejection",
    detail: { reason: new Error("Startup promise failed") },
  });
  await assert.rejects(state.promise, /Startup promise failed/);
  assertFailurePanel(state, "Startup promise failed");
  assert.equal(
    state.appended.length,
    1,
    "loading stops after the failed module",
  );
});

test("a script network failure rejects bootstrap and shows the error panel", async () => {
  const state = startLoader({ scriptError: true });
  await assert.rejects(state.promise, /Application module failed to load/);
  assertFailurePanel(state, "Application module failed to load");
  assert.equal(state.appended.length, 1);
});

test("a non-OK manifest response rejects bootstrap and shows the error panel", async () => {
  const state = startLoader({
    manifestResponse: { ok: false, status: 503 },
  });
  await assert.rejects(state.promise, /Module manifest: HTTP 503/);
  assertFailurePanel(state, "Module manifest: HTTP 503");
  assert.equal(state.appended.length, 0);
});

test("bootstrap waits for required library fetches and reports their failures", async () => {
  let rejectWindowLibrary;
  const windowLibraryReady = new Promise((_resolve, reject) => {
    rejectWindowLibrary = reject;
  });
  const state = startLoader({
    libraryPromises: [windowLibraryReady, Promise.resolve()],
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.appended.length, 2);
  assert.equal(state.readyCalls, 0, "ready() waits for library fetches");

  rejectWindowLibrary(new Error("Biblioteca de janelas: HTTP 503"));
  await assert.rejects(state.promise, /Biblioteca de janelas: HTTP 503/);
  assertFailurePanel(state, "Biblioteca de janelas: HTTP 503");
});
