window.FloorPlanModulesReady = (async () => {
  const loaderUrl = document.currentScript.src;
  const sourceRoot = new URL("../", loaderUrl);
  const manifestUrl = new URL("../module-manifest.json", loaderUrl);
  const response = await fetch(manifestUrl, { cache: "no-cache" });
  if (!response.ok) throw new Error(`Module manifest: HTTP ${response.status}`);
  const modules = await response.json();

  for (const entry of modules) {
    const script = document.createElement("script");
    script.src = new URL(entry.src, sourceRoot).href;
    script.async = false;
    await new Promise((resolve, reject) => {
      script.onload = () =>
        window.FloorPlanBootstrap?.error
          ? reject(window.FloorPlanBootstrap.error)
          : resolve();
      script.onerror = () =>
        reject(new Error(`Application module failed to load: ${entry.src}`));
      document.head.append(script);
    });
  }
  if (window.FloorPlanBootstrap?.error) throw window.FloorPlanBootstrap.error;
  await Promise.all([
    window.FloorPlanWindowLibraryReady,
    window.FloorPlanItemLibraryReady,
  ]);
  if (window.FloorPlanBootstrap?.error) throw window.FloorPlanBootstrap.error;
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (window.FloorPlanBootstrap?.error) throw window.FloorPlanBootstrap.error;
  window.FloorPlanNavigation?.bind({
    navigation: document.querySelector(".project-navigation"),
    document,
    window,
  });
  window.FloorPlanBootstrap?.ready();
})();

window.FloorPlanModulesReady.catch((error) => {
  window.FloorPlanBootstrap?.fail(error);
});
