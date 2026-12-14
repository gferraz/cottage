require("./helpers/load-modules");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("HTML and Markdown exports report missing plans through the page notice", async (t) => {
  const previousBootstrap = window.FloorPlanBootstrap;
  t.after(() => {
    window.FloorPlanBootstrap = previousBootstrap;
  });

  const reports = [];
  window.FloorPlanBootstrap = {
    report(error, options) {
      reports.push({ error, options });
    },
  };
  const plan = { currentConfig: null };

  FloorPlanTextExport.downloadMarkdown(plan);
  await FloorPlanHtmlExport.downloadHtml(plan);

  assert.equal(reports.length, 2);
  assert.match(reports[0].error.message, /exportar o layout/);
  assert.equal(reports[0].options.title, "Nenhuma planta carregada");
  assert.equal(
    reports[0].options.message,
    "Carregue uma planta antes de exportar o layout.",
  );
  assert.match(reports[1].error.message, /exportar o HTML/);
  assert.equal(reports[1].options.title, "Nenhuma planta carregada");
  assert.equal(
    reports[1].options.message,
    "Carregue uma planta antes de exportar o HTML.",
  );
});
