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
            // feature -> core/ui/util is always fine.
            {
              from: { element: { type: 'feature' } },
              allow: { to: { element: { types: ['core', 'ui', 'util'] } } },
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
              allow: { to: { element: { types: ['core', 'ui', 'util', 'layout', 'feature'] } } },
            },
          ],
        },
      ],
    },
  },
]);
