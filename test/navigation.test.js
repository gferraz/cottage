require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("navigation opens accordion targets on click and hash changes", () => {
  const listeners = {};
  const stored = new Map();
  const details = { open: false };
  const target = {
    closest: (selector) => (selector === "details" ? details : null),
  };
  const document = {
    getElementById: (id) => (id === "secondary-facade-section" ? target : null),
  };
  const link = {
    getAttribute: () => "#secondary-facade-section",
    setAttribute(name, value) {
      this[name] = value;
    },
    removeAttribute(name) {
      delete this[name];
    },
  };
  const window = {
    location: { hash: "" },
    addEventListener: (name, callback) => {
      listeners[name] = callback;
    },
    localStorage: {
      setItem: (key, value) => stored.set(key, value),
      getItem: (key) => stored.get(key) ?? null,
    },
  };
  let clickListener;
  let prevented = false;
  const navigation = {
    addEventListener: (name, callback) => {
      if (name === "click") clickListener = callback;
    },
    querySelectorAll: () => [link],
  };

  FloorPlanNavigation.bind({ navigation, document, window });
  assert.equal(details.open, false);

  clickListener({
    preventDefault: () => (prevented = true),
    target: {
      closest: () => link,
    },
  });
  assert.equal(details.open, true);
  assert.equal(prevented, true);
  assert.equal(link["aria-current"], "location");
  assert.equal(stored.get(FloorPlanNavigation.storageKey), "secondary-facade-section");

  details.open = false;
  window.location.hash = "#secondary-facade-section";
  listeners.hashchange();
  assert.equal(details.open, true);
});

test("navigation opens accordion targets already present in the initial hash", () => {
  const details = { open: false };
  const link = {
    getAttribute: () => "#facade-3d-section",
    setAttribute(name, value) {
      this[name] = value;
    },
    removeAttribute(name) {
      delete this[name];
    },
  };
  const window = {
    location: { hash: "#facade-3d-section" },
    addEventListener() {},
    localStorage: { setItem() {} },
  };
  const document = {
    getElementById: (id) =>
      id === "facade-3d-section" ? { closest: () => details } : null,
  };
  const navigation = { addEventListener() {}, querySelectorAll: () => [link] };
  FloorPlanNavigation.bind({ navigation, document, window });
  assert.equal(details.open, true);
  assert.equal(link["aria-current"], "location");
});

test("navigation restores its saved section when the page has no hash", () => {
  const listeners = {};
  const details = { open: false };
  const saved = "technical-section-title";
  let scrolled = false;
  const link = {
    getAttribute: () => `#${saved}`,
    setAttribute(name, value) {
      this[name] = value;
    },
    removeAttribute(name) {
      delete this[name];
    },
  };
  const window = {
    location: { hash: "" },
    addEventListener: (name, callback) => {
      listeners[name] = callback;
    },
    localStorage: {
      getItem: (key) =>
        key === FloorPlanNavigation.storageKey ? saved : null,
      setItem() {},
    },
  };
  const document = {
    getElementById: (id) =>
      id === saved
        ? {
            closest: () => details,
            scrollIntoView: () => (scrolled = true),
          }
        : null,
  };
  const navigation = { addEventListener() {}, querySelectorAll: () => [link] };

  FloorPlanNavigation.bind({ navigation, document, window });

  assert.equal(window.location.hash, "");
  assert.equal(details.open, true);
  assert.equal(link["aria-current"], "location");
  assert.equal(scrolled, true);
  assert.equal(listeners["floorplan:loaded"], undefined);
});

test("a shared-plan hash survives and restores the saved section after loading", () => {
  const listeners = {};
  const details = { open: false };
  const saved = "facade-3d-section";
  let scrollCount = 0;
  const link = {
    getAttribute: () => `#${saved}`,
    setAttribute(name, value) {
      this[name] = value;
    },
    removeAttribute(name) {
      delete this[name];
    },
  };
  const window = {
    location: { hash: "#json=shared-plan" },
    addEventListener: (name, callback) => {
      listeners[name] = callback;
    },
    localStorage: {
      getItem: () => saved,
      setItem() {},
    },
  };
  const document = {
    getElementById: (id) =>
      id === saved
        ? {
            closest: () => details,
            scrollIntoView: () => (scrollCount += 1),
          }
        : null,
  };
  const navigation = { addEventListener() {}, querySelectorAll: () => [link] };

  FloorPlanNavigation.bind({ navigation, document, window });
  listeners["floorplan:loaded"]();
  listeners["floorplan:loaded"]();

  assert.equal(window.location.hash, "#json=shared-plan");
  assert.equal(details.open, true);
  assert.equal(link["aria-current"], "location");
  assert.equal(scrollCount, 1);
});
