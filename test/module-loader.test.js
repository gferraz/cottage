const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const htmlSource = fs.readFileSync(
  path.join(__dirname, "../src/floor-plan.html"),
  "utf8",
);
const bootstrapSource = htmlSource.match(
  /<script data-bootstrap-handler>\s*([\s\S]*?)\s*<\/script>/,
)?.[1];
const loaderSource = fs.readFileSync(
  path.join(__dirname, "../src/config/module-loader.js"),
  "utf8",
);

async function loadWithFailure(eventType, detail) {
  const listeners = new Map();
  const appended = [];
  const message = {
    hidden: true,
    focused: false,
    focus() {
      this.focused = true;
    },
  };
  const logged = [];
  const window = {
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
      assert.equal(selector, "#application-load-error");
      return message;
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
        listeners.get(eventType)(detail);
        script.onload();
      },
    },
  };
  const context = {
    window,
    document,
    URL,
    Error,
    fetch: async (_url, options) => {
      assert.equal(options.cache, "no-cache");
      return {
        ok: true,
        json: async () => [
          { src: "config/app.js" },
          { src: "views/after-app.js" },
        ],
      };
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
  vm.runInNewContext(loaderSource, context, { filename: "module-loader.js" });

  return { appended, logged, message, promise: window.FloorPlanModulesReady };
}

test("a top-level exception in a loaded module rejects bootstrap and shows the error panel", async () => {
  const state = await loadWithFailure("error", {
    error: new Error("FloorPlan constructor failed"),
  });
  await assert.rejects(state.promise, /FloorPlan constructor failed/);
  assert.equal(state.message.hidden, false);
  assert.equal(state.message.focused, true);
  assert.equal(
    state.appended.length,
    1,
    "loading stops after the failed module",
  );
  assert.equal(state.logged.length, 1);
});

test("an unhandled bootstrap rejection also shows the error panel", async () => {
  const state = await loadWithFailure("unhandledrejection", {
    reason: new Error("Startup promise failed"),
  });
  await assert.rejects(state.promise, /Startup promise failed/);
  assert.equal(state.message.hidden, false);
  assert.equal(state.message.focused, true);
  assert.equal(
    state.appended.length,
    1,
    "loading stops after the failed module",
  );
  assert.equal(state.logged.length, 1);
});
