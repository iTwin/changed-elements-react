---
"@itwin/changed-elements-react": patch
---

- Fix `NamedVersionSelectorWidget` header losing the compared versions after returning from property comparison.
- Fix `NamedVersionSelectorWidget` entries sometimes staying on "Checking availability" until the panel is resized.
- Fix version compare opening the target iModel one changeset before the selected named version, which could show the wrong or an empty target version in side-by-side property comparison. Named versions now always keep their own changeset; the following changeset is only used for Changed Elements API requests.
- Fix model nodes being hidden by change type filters when the matching changes are only in descendants of the model's elements.
- Fix element labels sometimes staying on "Loading..." after inspecting a node whose children fit in the list without scrolling.
