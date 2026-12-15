require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("navigation opens accordion targets on click and hash changes", () => {
  const listeners = {};
  const details = { open: false };
  const target = {
    closest: (selector) => (selector === "details" ? details : null),
  };
  const document = {
    getElementById: (id) => (id === "secondary-facade-section" ? target : null),
  };
  const window = {
    location: { hash: "" },
    addEventListener: (name, callback) => {
      listeners[name] = callback;
    },
  };
  let clickListener;
  const navigation = {
    addEventListener: (name, callback) => {
      if (name === "click") clickListener = callback;
    },
  };

  FloorPlanNavigation.bind({ navigation, document, window });
  assert.equal(details.open, false);

  clickListener({
    target: {
      closest: () => ({
        getAttribute: () => "#secondary-facade-section",
      }),
    },
  });
  assert.equal(details.open, true);

  details.open = false;
  window.location.hash = "#secondary-facade-section";
  listeners.hashchange();
  assert.equal(details.open, true);
});

test("navigation opens accordion targets already present in the initial hash", () => {
  const details = { open: false };
  const window = {
    location: { hash: "#facade-3d-section" },
    addEventListener() {},
  };
  const document = {
    getElementById: (id) =>
      id === "facade-3d-section" ? { closest: () => details } : null,
  };
  FloorPlanNavigation.bind({ document, window });
  assert.equal(details.open, true);
});
