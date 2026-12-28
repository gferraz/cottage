#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const defaultBaseline = path.join(__dirname, "benchmark-baseline.json");
const args = process.argv.slice(2);
let mode = "check";
let baselinePath = defaultBaseline;
let samples = 7;
let rounds = 100;
let tolerance = 0.3;
let jsonOutput = false;
for (let index = 0; index < args.length; index++) {
  const arg = args[index];
  if (arg === "--write-baseline") mode = "write";
  else if (arg === "--check") mode = "check";
  else if (arg === "--baseline") baselinePath = path.resolve(args[++index]);
  else if (arg === "--samples") samples = Number(args[++index]);
  else if (arg === "--rounds") rounds = Number(args[++index]);
  else if (arg === "--tolerance") tolerance = Number(args[++index]);
  else if (arg === "--json") jsonOutput = true;
  else throw new Error(`Opção desconhecida: ${arg}`);
}
if (![samples, rounds].every((value) => Number.isInteger(value) && value > 0)) {
  throw new Error("--samples e --rounds devem ser inteiros positivos.");
}
if (!Number.isFinite(tolerance) || tolerance < 0) {
  throw new Error("--tolerance deve ser um percentual positivo ou zero.");
}

function runJson(script) {
  const result = spawnSync(process.execPath, [
    path.join(__dirname, script),
    String(samples),
    String(rounds),
  ], { encoding: "utf8" });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout);
    throw new Error(`${script} terminou com código ${result.status}`);
  }
  return JSON.parse(result.stdout);
}

const elevations = runJson("benchmark-facade-walls.js");
const otherViews = runJson("benchmark-plan-and-perspective.js");
const current = {
  generatedAt: new Date().toISOString(),
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  },
  workload: { samples, rounds },
  elevationMode: elevations.actualSourceMode,
  medianMs: {
    elevations: elevations.totalMedianMs[elevations.actualSourceMode] / rounds,
    planLoading: otherViews.medianMs.planLoading / rounds,
    planParsing: otherViews.medianMs.planParsing / rounds,
    planPreparation: otherViews.medianMs.planPreparation / rounds,
    planLoadParsePrepare: otherViews.medianMs.planLoadParsePrepare / rounds,
    floorPlan: otherViews.medianMs.floorPlanIndependentWalls / rounds,
    perspective3D: otherViews.medianMs.perspective3DWallMeshes / rounds,
  },
};

if (mode === "write") {
  fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
  fs.writeFileSync(baselinePath, `${JSON.stringify(current, null, 2)}\n`);
  console.log(`Baseline gravada em ${baselinePath}`);
  console.log(JSON.stringify(current, null, 2));
  process.exit(0);
}
if (!fs.existsSync(baselinePath)) {
  throw new Error(`Baseline não encontrada em ${baselinePath}. Gere uma com --write-baseline.`);
}
const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
if (Number.isInteger(baseline.workload?.rounds) && baseline.workload.rounds !== rounds) {
  throw new Error(
    `A baseline usa ${baseline.workload.rounds} renderizações por amostra. Use --rounds ${baseline.workload.rounds} ou gere uma baseline com a nova carga.`,
  );
}
const comparison = Object.fromEntries(Object.entries(current.medianMs).filter(([name]) =>
  Number.isFinite(baseline.medianMs?.[name]) && baseline.medianMs[name] > 0,
).map(([name, value]) => {
  const reference = baseline.medianMs?.[name];
  if (!Number.isFinite(reference) || reference <= 0) {
    throw new Error(`A baseline não contém uma mediana válida para ${name}.`);
  }
  const change = value / reference - 1;
  return [name, {
    baselineMs: reference,
    currentMs: value,
    changePercent: change * 100,
    regressed: change > tolerance,
  }];
}));
const regressions = Object.entries(comparison).filter(([, result]) => result.regressed);
const report = {
  baseline: baselinePath,
  tolerancePercent: tolerance * 100,
  comparison,
  result: regressions.length ? "regression" : "pass",
};
if (jsonOutput) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const labels = {
    elevations: "Elevações",
    planLoading: "Carregamento da planta",
    planParsing: "Parsing da planta",
    planPreparation: "Preparação da planta",
    planLoadParsePrepare: "Carregar e preparar planta",
    floorPlan: "Planta baixa",
    perspective3D: "Perspectiva 3D",
  };
  const rows = Object.entries(comparison).map(([name, result]) => ({
    flow: labels[name] ?? name,
    baseline: `${result.baselineMs.toFixed(3)} ms`,
    current: `${result.currentMs.toFixed(3)} ms`,
    change: `${result.changePercent >= 0 ? "+" : ""}${result.changePercent.toFixed(1)}%`,
    result: result.regressed ? "REGRESSÃO" : "OK",
  }));
  const widths = {
    flow: Math.max("Fluxo".length, ...rows.map((row) => row.flow.length)),
    baseline: Math.max("Baseline".length, ...rows.map((row) => row.baseline.length)),
    current: Math.max("Atual".length, ...rows.map((row) => row.current.length)),
    change: Math.max("Variação".length, ...rows.map((row) => row.change.length)),
  };
  const line = (row) =>
    `${row.flow.padEnd(widths.flow)}  ${row.baseline.padStart(widths.baseline)}  ${row.current.padStart(widths.current)}  ${row.change.padStart(widths.change)}  ${row.result}`;
  console.log(`Benchmark de performance, tolerância ${report.tolerancePercent.toFixed(0)}%`);
  const baselineDate =
    path.basename(baselinePath).match(/\d{4}-\d{2}-\d{2}/)?.[0] ??
    baseline.generatedAt?.slice(0, 10) ??
    "data indisponível";
  console.log(`Baseline de ${baselineDate} · ${baselinePath}`);
  console.log(line({ flow: "Fluxo", baseline: "Baseline", current: "Atual", change: "Variação", result: "Resultado" }));
  console.log("-".repeat(widths.flow + widths.baseline + widths.current + widths.change + 22));
  rows.forEach((row) => console.log(line(row)));
  const phaseRows = ["planLoading", "planParsing", "planPreparation"]
    .filter((name) => Number.isFinite(current.medianMs[name]) && !comparison[name])
    .map((name) => `${labels[name]} ${current.medianMs[name].toFixed(3)} ms/rodada`);
  if (phaseRows.length) console.log(`Diagnóstico separado, sem baseline histórica · ${phaseRows.join(" · ")}`);
  console.log(`\n${report.result === "pass" ? "Sem regressão acima da tolerância." : `${regressions.length} fluxo(s) ultrapassaram a tolerância.`}`);
}
if (regressions.length) process.exitCode = 1;
