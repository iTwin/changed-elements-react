---
"@itwin/changed-elements-react": minor
---

Added the beta `wantLinkedIModels` option to `VersionCompareOptions`. When enabled (and passed to `VersionCompareVisualizationManager` via `VersionCompareManager.wantLinkedIModels`), version compare displays deleted and modified elements from the target iModel in spatial views using iTwin.js linked iModels instead of proxy tile trees. Tools that opt in via `LocateOptions.allowExternalIModels` (and `ToolSettings.selectionToolAllowExternalIModels` on iTwin.js versions that support it) can then locate and select these elements. The default display is unchanged, and 2d views always use the proxy tile trees.

Requires `@itwin/core-*` and `@itwin/presentation-*` peer dependencies `^5.16.1`.
