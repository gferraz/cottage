import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(projectRoot, "src/floor-plan.html");
const outputPath = resolve(projectRoot, "dist/index.html");
const schemaSourcePath = resolve(projectRoot, "src/floor-plan.schema.json");
const schemaOutputPath = resolve(projectRoot, "dist/floor-plan.schema.json");
const manifestPath = resolve(projectRoot, "src/module-manifest.json");
const source = await readFile(sourcePath, "utf8");
const moduleManifest = JSON.parse(await readFile(manifestPath, "utf8"));
if (
  !Array.isArray(moduleManifest) ||
  moduleManifest.some((entry) => typeof entry?.src !== "string")
) {
  throw new Error(
    "src/module-manifest.json must contain an ordered list of module paths",
  );
}
if (
  new Set(moduleManifest.map((entry) => entry.src)).size !==
  moduleManifest.length
) {
  throw new Error("src/module-manifest.json contains duplicate module paths");
}

const localPath = (url) => url.split("?", 1)[0];
const assetPath = (url) => resolve(dirname(sourcePath), localPath(url));
const readAsset = (relativePath) => readFile(assetPath(relativePath), "utf8");

const stylesheetPattern = /<link\s+rel="stylesheet"\s+href="([^"]+)"\s*\/?>/g;
const stylesheetLinks = [...source.matchAll(stylesheetPattern)];
const styles = await Promise.all(
  stylesheetLinks.map((match) => readAsset(match[1])),
);
const bundledStyles = `<style data-bundled-styles>\n${styles.join("\n\n")}\n</style>`;
const withStyles = source
  .replace(stylesheetPattern, "")
  .replace("</head>", `${bundledStyles}\n  </head>`);

const scripts = await Promise.all(
  moduleManifest.map(async ({ src }) => {
    if (
      assetPath(src) === resolve(projectRoot, "src/config/window-library.js")
    ) {
      const librarySource = await readFile(
        resolve(projectRoot, "lib/windows.json5"),
        "utf8",
      );
      const library = vm.runInNewContext(
        `(${librarySource})`,
        Object.create(null),
      );
      if (!library || typeof library !== "object" || Array.isArray(library)) {
        throw new Error("lib/windows.json5 must contain a model object");
      }
      return `window.FloorPlanWindowLibrary = ${JSON.stringify(library)};\nwindow.FloorPlanWindowLibraryReady = Promise.resolve();`;
    }
    if (assetPath(src) === resolve(projectRoot, "src/config/catalog.js")) {
      const items = JSON.parse(
        await readFile(resolve(projectRoot, "lib/items.json"), "utf8"),
      );
      if (!items || typeof items !== "object" || Array.isArray(items)) {
        throw new Error("lib/items.json must contain an item object");
      }
      const context = {
        window: {},
        module: { exports: {} },
        require: () => items,
      };
      vm.runInNewContext(await readAsset(src), context);
      return `window.FloorPlanCatalog = ${JSON.stringify(context.window.FloorPlanCatalog)};\nwindow.FloorPlanItemLibraryReady = Promise.resolve();`;
    }
    return readAsset(src);
  }),
);
const bundledScript = `<script data-bundled-scripts>\n${scripts.join("\n\n")}\nsetTimeout(() => window.FloorPlanBootstrap?.ready(), 0);\n</script>`;
const loaderTag = '<script src="config/module-loader.js" defer></script>';
if (!withStyles.includes(loaderTag))
  throw new Error("Source HTML must include the module loader");
const portableHtml = withStyles.replace(loaderTag, bundledScript);

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, portableHtml, "utf8");
await copyFile(schemaSourcePath, schemaOutputPath);
console.log(`Generated ${outputPath}`);
