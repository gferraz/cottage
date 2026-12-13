window.FloorPlanModulesReady = (async () => {
  const loaderUrl = document.currentScript.src;
  const sourceRoot = new URL("../", loaderUrl);
  const manifestUrl = new URL("../module-manifest.json", loaderUrl);
  const response = await fetch(manifestUrl);
  if (!response.ok) throw new Error(`Module manifest: HTTP ${response.status}`);
  const modules = await response.json();

  for (const entry of modules) {
    const script = document.createElement("script");
    script.src = new URL(entry.src, sourceRoot).href;
    script.async = false;
    await new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Application module failed to load: ${entry.src}`));
      document.head.append(script);
    });
  }
})();
