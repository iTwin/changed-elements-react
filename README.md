# iTwin Changed Elements

> [!IMPORTANT]
> **This is the `diegop/v2-vs-v3-mode` branch, not the released code.** For the `@itwin/changed-elements-react` package and its example app, use the [`master`](https://github.com/iTwin/changed-elements-react/tree/master) branch.
>
> **What this branch is for.** It adds a "V2 vs V3" mode to the test app: a tool for checking the V3 Changed Elements API against V2. It runs the same comparison through both API versions side by side, keeps the two viewers in step, and highlights the changed elements that the two versions report differently. See [V2 vs V3 mode](#v2-vs-v3-mode) below.
>
> **What to expect.**
>
> * Nothing here is published. The branch has no changesets on purpose, is never released, and is not meant to be merged into `master` as a whole.
> * It changes `@itwin/changed-elements-react` itself to support the tool (row decorations in the changed elements list, the `onlyElementsWithDiscrepancies` display option). Those APIs exist only on this branch, may change or disappear, and are not in any published version of the package.
> * The test app on this branch is a validation tool, not an example of how to use the package. For that, read the test app on `master`.
> * It is kept up to date with `master` by merging, when someone needs it. It can lag behind and its history may be rewritten.
> * A difference that the tool highlights means the two API versions answered differently. It does not by itself mean that either answer is wrong.
> * It is provided as is, without support.

[![CI](https://github.com/iTwin/changed-elements-react/actions/workflows/CI.yaml/badge.svg)](https://github.com/iTwin/changed-elements-react/actions/workflows/CI.yaml) [![CodeQL](https://github.com/iTwin/changed-elements-react/actions/workflows/codeql.yml/badge.svg)](https://github.com/iTwin/changed-elements-react/actions/workflows/codeql.yml)

## Packages

[@itwin/changed-elements-react](./packages/changed-elements-react/)

## Setup

```shell
pnpm install
```

## Commands

* `pnpm start` – starts the test app, available on [http://localhost:2363](http://localhost:2363)
  * To enable iTwin Platform features, create `packages/test-app-frontend/.env.local` file based on contents of `packages/test-app-frontend/.env`
* `pnpm test` – runs all unit tests
* `pnpm run cover` – runs all unit tests and calculates test coverage
* `pnpm run lint` – runs ESLint on all TypeScript files in this repository
* `pnpm run typecheck` – type checks all packages in this repository

## V2 vs V3 mode

Only on this branch. Start the test app with `pnpm start`, then:

* The settings menu (gear icon) in the test app header selects the Changed Elements API version: V2, V3, or "V2 vs V3". The `VITE_USE_V3_COMPARISON` environment variable only sets the default.
* "V2 vs V3" splits the screen into one viewer per API version, side by side or stacked. Views, selection, visibility toggles and property comparison are synchronized between the two.
* Start a comparison in either pane. The other pane starts the same one if its API version has processed it already; otherwise process it there too.
* The header above the panes summarizes what the two versions report differently, with a legend of the row colors used in the changed elements lists: yellow for an element that both report with different content, orange for an element that only one reports, and stripes for an element whose children have the difference. Each row's tooltip lists the differences.
* "Show Only Discrepancies" reduces both views and both lists to the elements that differ, and the models and parent elements that contain them. The dropdown next to it picks which kinds of differences that covers. Differences are grouped by kind: elements only one version reports, each pair of differing changes, each type-of-change flag only one version sets, model, parent, and each property only one version reports.
* The `startChangesetIndex` and `endChangesetIndex` URL parameters of the open iModel page make the app open the iModel at the end changeset and start the comparison of that range of changesets by itself, having it processed first if needed. The app writes them into the URL whenever a comparison starts (in the "V2 vs V3" mode, once both panes are on the same one), so the URL can be shared to open the same comparison. The API mode is not part of the URL.
## Contributing

### Issues

We welcome contributions to make this package better. You can submit feature requests or report bugs by creating an [issue](https://github.com/iTwin/changed-elements-react/issues).

### Versioning with Changesets

This repository uses [Changesets](https://github.com/changesets/changesets) to manage package versioning and changelogs. When making changes that affect the public API or behavior, please add a changeset by running:

```shell
pnpm changeset
```

Follow the prompts to describe your changes and select the appropriate version bump (major, minor, or patch). Versioning should follow [semver](https://semver.org/) conventions. If no version bump is required (such as for documentation-only changes), use `npx changeset --empty`.

When changesets are added and merged into the main branch, a release pull request (PR) will be automatically created by the Changesets GitHub Action. This PR will contain the version updates and changelog entries generated from your changesets. Review the release PR to ensure the version bumps and changelog messages are accurate before merging. Once the release PR is merged, the new package version will be published automatically.

For more details, see the [Changesets documentation](https://github.com/changesets/changesets/blob/main/README.md).

---

Copyright © Bentley Systems, Incorporated. All rights reserved. See [LICENSE.md](./LICENSE.md) for license terms and full copyright notice.
