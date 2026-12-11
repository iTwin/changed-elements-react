/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { useV3Comparison } from "./environment.js";

/** Which Changed Elements API the app uses. "v2-vs-v3" runs one viewer per API version, side by side. */
export type ApiMode = "v2" | "v3" | "v2-vs-v3";
export type PaneApiVersion = "v2" | "v3";
export type SplitOrientation = "side-by-side" | "stacked";

const apiModeKey = "test-app:api-mode";
const splitOrientationKey = "test-app:split-orientation";

// A pane of the "v2-vs-v3" mode is this same app in an iframe, configured through its URL.
const urlParams = new URLSearchParams(window.location.search);
const paneApi = urlParams.get("api");

/** True when this document is one of the two panes of the "v2-vs-v3" mode. */
export const isEmbeddedPane: boolean = urlParams.get("embed") === "1" && (paneApi === "v2" || paneApi === "v3");

/** Name of the channel that the two panes and their host talk over. */
export const paneSyncSession: string | undefined = isEmbeddedPane ? urlParams.get("session") ?? undefined : undefined;

export function getApiMode(): ApiMode {
  const stored = localStorage.getItem(apiModeKey);
  if (stored === "v2" || stored === "v3" || stored === "v2-vs-v3") {
    return stored;
  }

  // VITE_USE_V3_COMPARISON only sets the default
  return useV3Comparison ? "v3" : "v2";
}

export function setApiMode(mode: ApiMode): void {
  localStorage.setItem(apiModeKey, mode);
}

export function getSplitOrientation(): SplitOrientation {
  return localStorage.getItem(splitOrientationKey) === "stacked" ? "stacked" : "side-by-side";
}

export function setSplitOrientation(orientation: SplitOrientation): void {
  localStorage.setItem(splitOrientationKey, orientation);
}

/** True when this document hosts the two panes instead of running a viewer itself. */
export const isSplitHost: boolean = !isEmbeddedPane && getApiMode() === "v2-vs-v3";

/** API version of the viewer in this document. Not meaningful in the split host, which runs no viewer. */
export const apiVersion: PaneApiVersion = isEmbeddedPane
  ? paneApi as PaneApiVersion
  : getApiMode() === "v3" ? "v3" : "v2";
