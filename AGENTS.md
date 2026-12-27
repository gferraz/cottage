# Repository Guidelines

## Project Structure & Module Organization

This repository is a self-contained static floor-plan study. The application source is [`src/floor-plan.html`](src/floor-plan.html), which contains the page shell, controls, and legend. [`src/module-manifest.json`](src/module-manifest.json) is the single ordered list used by the source loader, build, and test helper. The build bundles the loaded stylesheets and modules into [`dist/index.html`](dist/index.html). Application modules and the shared floor-plan schema live in [`src/`](src/); current floor plans live in [`plans/`](plans/). Build and test scripts live in [`bin/`](bin/).

## Coding Style & Naming Conventions

Use two-space indentation, UTF-8 encoding, semantic HTML where practical, and lowercase kebab-case class names (`master-bath`, `mudroom`). Keep geometry in JSON and use the shared `.plan-item` rule to convert meter values using `--m`. Reserve room-specific classes for identity or appearance. Use Portuguese user-facing labels consistently with the current page (`lang="pt-BR"`).

In geometry and plan data, `top` and `bottom` are reserved for vertical direction along Z. Never use them for horizontal sides or directions in plan view. Use `front`/`rear` along Y and `left`/`right` along X. When adding or changing a directional field, document its axis and use the canonical names for that axis.

## Testing Guidelines

Domain tests run with Node's built-in test runner (no dependencies):

```sh
node --test test/*.test.js
```

Use stable floor-plan fixtures in `test/fixtures/` or archived plans in `plans/archive/`. Tests must never read floor plans from elsewhere under `plans/`, because those files can change.

The tests cover only the pure, DOM-free geometry and validation logic; no jsdom or package manager is used. Manually test every visual change in a current browser, checking room placement, labels, grid scaling, overflow, and legibility. Validate that the document still loads without console errors and that changes to dimensions do not create unintended overlaps.

After changing application code, run `bin/benchmark check` to check performance regressions in loading, parsing, and preparing a floor plan, elevations, the floor plan view, and the 3D perspective against the latest baseline in `bench/`. Generate a new dated baseline with `bin/benchmark baseline` only when intentionally resetting the performance reference.

## Atualização do distribuível

Sempre que alterar código da aplicação (HTML, CSS ou JavaScript), execute `bin/build` ao concluir e inclua `dist/index.html` na entrega.

Alterações somente nos arquivos JSON/JSON5 de definição da planta não exigem regenerar o `dist`.

Antes de finalizar, confirme que o build terminou sem erros e que o distribuível contém as alterações.

## Commit & Pull Request Guidelines

No repository Git history is available, so no established commit convention can be inferred. Use short imperative commit subjects, for example `Adjust garage proportions` or `Clarify floor plan legend`. Pull requests should explain the visual or structural change, identify the affected file, include screenshots for layout changes, and describe the browser/viewport used for verification.

## Security & Configuration Tips

The page is static and has no secrets or runtime configuration. Avoid adding external scripts, fonts, or tracking resources without documenting the dependency and its purpose; prefer self-contained HTML/CSS for this lightweight deliverable.
