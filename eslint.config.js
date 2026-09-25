// @ts-check
const eslint = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');
const boundaries = require('eslint-plugin-boundaries');

module.exports = defineConfig([
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          // Same two namespaces as the component-selector rule below: 'app' for app-owned
          // directives, 'ams' for the ones that ship as part of the ui/ library contract
          // (e.g. *amsHasPermission, used from core/permissions but styled like a ui primitive).
          prefix: ['app', 'ams'],
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          // Both prefixes are legitimate here: `app-*` for routed/feature components, `ams-*`
          // for the White ERP component library in `ui/` (see G2 — the prototype's own
          // component naming). Not a relaxation of the selector rule, just two namespaces.
          prefix: ['app', 'ams'],
          style: 'kebab-case',
        },
      ],
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {},
  },
  {
    // Modular-monolith boundary, enforced the way the API repo enforces its own with
    // AMS0001/AMS0002 (src/Ams.Analyzers) — a rule that fails the build, not a folder
    // convention nobody checks. See G1's proof step: a deliberate cross-feature import must
    // make `ng lint` fail, naming the rule and the file, before this is trusted.
    files: ['src/app/**/*.ts'],
    plugins: { boundaries },
    settings: {
      'import/resolver': {
        typescript: {
          project: 'tsconfig.json',
        },
      },
      'boundaries/elements': [
        { type: 'core', pattern: 'src/app/core/**' },
        { type: 'ui', pattern: 'src/app/ui/**' },
        { type: 'util', pattern: 'src/app/util/**' },
        { type: 'layout', pattern: 'src/app/layout/**' },
        // M0: the new shared-data layer, one 'data' type covering every data/<module> folder,
        // with the module name captured so 'data/reference' (the one sub-folder every module and
        // the shell itself may reach) can be told apart from the still-empty
        // data/inventory|suppliers|beneficiaries|kitchen siblings (reserved for M1-M8, only their
        // owning feature may ever import them, and even then no cross-feature reach-through is
        // implied — see the 'data' -> 'data' policy below).
        { type: 'data', pattern: 'src/app/data/*/**', capture: ['dataModule'] },
        // One 'feature' type covering every feature folder, with the folder name captured so
        // same-feature imports (a feature importing its own files) can be told apart from
        // cross-feature ones (disallowed) below.
        { type: 'feature', pattern: 'src/app/features/*/**', capture: ['featureName'] },
        // Root wiring files (app.ts, app.config.ts, app.routes.ts) — allowed to reach every
        // layer, including features, since app.routes.ts lazy-loads them via loadChildren.
        { type: 'app-root', pattern: 'src/app/*.ts', partialMatch: false },
      ],
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            // ui may import only util (and its own sibling components).
            { from: { element: { type: 'ui' } }, allow: { to: { element: { types: ['ui', 'util'] } } } },
            // util may only import util.
            { from: { element: { type: 'util' } }, allow: { to: { element: { types: ['util'] } } } },
            // core may never import a feature. core -> core/util only.
            { from: { element: { type: 'core' } }, allow: { to: { element: { types: ['core', 'util'] } } } },
            // layout composes core/ui/util (sidebar, header, shell) but never a feature.
            {
              from: { element: { type: 'layout' } },
              allow: { to: { element: { types: ['layout', 'core', 'ui', 'util'] } } },
            },
            // M0: layout -> data, but ONLY into data/reference. The shell owns the module
            // switcher and the header's warehouse/kitchen scope selectors, so it needs the
            // `mine` clients and reference-store caches — without this narrow carve-out the shell
            // could not call them at all (the general layout allow above deliberately excludes
            // 'data' entirely). It must NOT gain the four still-empty module data folders.
            {
              from: { element: { type: 'layout' } },
              allow: { to: { element: { type: 'data', captured: { dataModule: 'reference' } } } },
            },
            // feature -> core/ui/util/data is always fine. 'data' is unrestricted here (unlike
            // layout's reference-only carve-out above) — a feature is expected to import its own
            // data/<module> folder, and every feature may also read data/reference.
            {
              from: { element: { type: 'feature' } },
              allow: { to: { element: { types: ['core', 'ui', 'util', 'data'] } } },
            },
            // data -> core/util only...
            {
              from: { element: { type: 'data' } },
              allow: { to: { element: { types: ['core', 'util'] } } },
            },
            // ...plus data -> data, but ONLY into data/reference (never into a sibling module
            // folder like data/inventory from inside data/kitchen).
            {
              from: { element: { type: 'data' } },
              allow: { to: { element: { type: 'data', captured: { dataModule: 'reference' } } } },
            },
            // ...and data -> itself (a data/<module> file importing another file in that same
            // data/<module> folder, e.g. `products-api.service.ts` importing its own
            // `models/inventory.model.ts`) — the same "last-write-wins, narrower allow after the
            // general rule" shape as the feature self-import carve-out below. M0 never needed
            // this (every data/<module> folder but `reference` was still empty), so the gap went
            // unexercised until M1's first multi-file data/inventory/ module.
            {
              from: { element: { type: 'data' } },
              allow: {
                to: { element: { type: 'data', captured: { dataModule: '{{ from.element.captured.dataModule }}' } } },
              },
            },
            // No feature may import another feature — general case.
            { from: { element: { type: 'feature' } }, disallow: { to: { element: { type: 'feature' } } } },
            // ...except itself. Last-write-wins: this narrower allow, listed after the
            // general disallow above, overrides it only when the captured feature name on
            // both sides matches (i.e. a feature importing its own files).
            {
              from: { element: { type: 'feature' } },
              allow: {
                to: {
                  element: { type: 'feature', captured: { featureName: '{{ from.element.captured.featureName }}' } },
                },
              },
            },
            // Root wiring may reach every layer.
            {
              from: { element: { type: 'app-root' } },
              allow: { to: { element: { types: ['core', 'ui', 'util', 'layout', 'feature', 'data'] } } },
            },
          ],
        },
      ],
    },
  },
]);
