/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { UiFramework } from "@itwin/appui-react";
import {
  getVersionComparisonNeverDrawn, type ChangedElementEntry, type ChangedElementEntryDecoration,
  type ComparisonJobCompleted, type IComparisonJobClient, type VersionCompareManager
} from "@itwin/changed-elements-react";
import { DbOpcode } from "@itwin/core-bentley";
import { Frustum } from "@itwin/core-common";
import {
  IModelApp, NotifyMessageDetails, OutputMessagePriority, type Viewport
} from "@itwin/core-frontend";
import { Presentation, type SelectionChangeEventArgs } from "@itwin/presentation-frontend";

import { apiVersion, paneSyncSession } from "../../settings.js";
import { getComparisonRange, isAutoStartingComparison } from "../ITwinJsApp/autoStartComparison.js";
import { PropertyComparisonFrontstage } from "../ITwinJsApp/AppUi/PropertyComparisonFrontstage.js";
import {
  diffComparisons, getDiscrepancyElementIds, isSameComparison, type ComparisonDiff, type ComparisonDigest,
  type ElementDigest
} from "./diffComparisons.js";
import {
  openPaneChannel, type ComparisonStart, type ComparisonVisibility, type PaneChannel, type PaneEnvelope
} from "./paneChannel.js";

/**
 * Keeps this pane of the "v2-vs-v3" mode in step with the other one: same comparison, same view, same selection,
 * same visible elements and models, same property comparison, and a list of what the two API versions report differently.
 */

const selectionSource = "V2V3PaneSync";
/** A view applied from the other pane raises local view events; they are not sent back for this long. */
const viewEchoMs = 300;
const maxSyncedSelection = 100;
/** One click in the changed elements list changes visibility in several steps; they are sent as one change. */
const visibilitySettleMs = 100;

const otherApiVersion = apiVersion === "v2" ? "V3" : "V2";

let channel: PaneChannel | undefined;
let manager: VersionCompareManager | undefined;
let comparisonJobClient: IComparisonJobClient | undefined;
/** Job of the comparison result that this pane has loaded last. */
let lastLoadedJob: ComparisonJobCompleted["comparisonJob"] | undefined;
let localDigest: ComparisonDigest | undefined;
let localStart: ComparisonStart | undefined;
let remoteDigest: ComparisonDigest | undefined;
let differences = new Map<string, string[]>();
/** Elements of differences that the other pane's API version does not report at all. */
let onlyInOne = new Set<string>();
let childrenDecorations = new WeakMap<ChangedElementEntry, ChangedElementEntryDecoration | undefined>();
let showOnlyDiscrepancies = false;
/** Keys of the kinds of differences to show then. All of them when undefined. */
let discrepancyGroups: string[] | undefined;
/** Defined while both panes are on the same comparison, which is when differences mean something. */
let diff: ComparisonDiff | undefined;

let ignoreLocalViewUntil = 0;
let viewPostScheduled = false;
let lastPostedFrustum = "";
let lastSelectionKey = "";
let applyingRemoteInspect = false;
let suppressNextClosePost = false;
let followingRemoteComparison = false;
let visibilityPostTimer: ReturnType<typeof setTimeout> | undefined;
let lastVisibilityKey = "";
let remoteVisibilityQueue = Promise.resolve();
let applyingRemoteVisibility = false;

/** Starts synchronizing this pane. Does nothing unless this document is a pane of the "v2-vs-v3" mode. */
export function initializePaneSync(versionCompareManager: VersionCompareManager): void {
  if (paneSyncSession === undefined || channel !== undefined) {
    return;
  }

  manager = versionCompareManager;
  channel = openPaneChannel(paneSyncSession, apiVersion, handleMessage);

  manager.versionCompareStarted.addListener(() => {
    localStart = createComparisonStart(versionCompareManager);
    setLocalDigest(createDigest(versionCompareManager));
  });
  manager.versionCompareStopped.addListener(() => setLocalDigest(undefined));
  manager.versionCompareStartFailed.addListener(() => setLocalDigest(undefined));

  IModelApp.viewManager.onViewOpen.addListener((vp) => {
    vp.onViewChanged.addListener(handleLocalViewChanged);
    vp.onNeverDrawnChanged.addListener(handleLocalVisibilityChanged);
    vp.onViewedModelsChanged.addListener(handleLocalVisibilityChanged);
  });
  Presentation.selection.selectionChange.addListener(handleLocalSelectionChanged);
  UiFramework.frontstages.onFrontstageActivatedEvent.addListener((args) => {
    if (args.deactivatedFrontstageDef?.id !== PropertyComparisonFrontstage.id) {
      return;
    }

    if (suppressNextClosePost) {
      suppressNextClosePost = false;
    } else {
      channel?.post({ type: "inspect-closed" });
    }
  });

  channel.post({ type: "hello" });
}

/**
 * Call with the client that this pane loads comparisons with, so that a comparison started in one pane can be
 * started in the other. Does nothing unless this document is a pane of the "v2-vs-v3" mode.
 */
export function trackComparisonJobClient(client: IComparisonJobClient): void {
  if (paneSyncSession === undefined || comparisonJobClient === client) {
    return;
  }

  // The version compare manager is handed only the result of a job. Note which job it was: the other pane finds
  // its own job for the same comparison from it.
  const getComparisonJobResult = client.getComparisonJobResult.bind(client);
  client.getComparisonJobResult = async (args) => {
    lastLoadedJob = args.comparisonJob;
    return getComparisonJobResult(args);
  };
  comparisonJobClient = client;
}

/**
 * Makes this pane's comparison display only the elements that V2 and V3 report differently, when the host has asked
 * for that. Call when the comparison's visualization has been created again, because that resets what it displays.
 */
export async function applyDiscrepancyFilter(): Promise<void> {
  const visualization = manager?.visualization?.getSingleViewVisualizationManager();
  const onlyElementsWithDiscrepancies = showOnlyDiscrepancies && diff
    ? getDiscrepancyElementIds(diff, discrepancyGroups)
    : undefined;
  if (!visualization || (onlyElementsWithDiscrepancies === undefined && visualization.displayOptions.onlyElementsWithDiscrepancies === undefined)) {
    return;
  }

  visualization.displayOptions.onlyElementsWithDiscrepancies = onlyElementsWithDiscrepancies;
  // The changed elements list filters its rows by this option when it renders
  manager?.entryDecorationsChanged.raiseEvent();
  await visualization.resetDisplay();
}

/** Decoration for a row of the changed elements list: what the other API version reports differently. */
export function getEntryDecoration(entry: ChangedElementEntry): ChangedElementEntryDecoration | undefined {
  const lines = differences.get(entry.id);
  if (lines === undefined) {
    return getChildrenDecoration(entry);
  }

  return { highlight: onlyInOne.has(entry.id) ? "strong" : true, tooltip: `V2 vs V3 differences:\n${lines.map((line) => `- ${line}`).join("\n")}` };
}

/** Decoration for a row that has no differences itself, when elements below it have. */
function getChildrenDecoration(entry: ChangedElementEntry): ChangedElementEntryDecoration | undefined {
  // The row may hold the entry as it was before it loaded, which is when its children become known. The cache
  // replaces the entry object then, so the object is a good key.
  const current = manager?.changedElementsManager.entryCache.changedElementEntries.get(entry.id) ?? entry;
  if (childrenDecorations.has(current)) {
    return childrenDecorations.get(current);
  }

  // `children` lists every element below the entry, not only the direct children
  const differing = (current.children ?? []).filter((id) => differences.has(id));
  const unreported = differing.filter((id) => onlyInOne.has(id)).length;
  const decoration: ChangedElementEntryDecoration | undefined = differing.length === 0 ? undefined : {
    highlight: unreported > 0 ? "strong" : true,
    striped: true,
    tooltip: `V2 vs V3 differences are in ${differing.length} of the elements below this one, not in this one.`
      + (unreported > 0 ? `\n- ${unreported} reported by only one API version` : "")
      + (differing.length > unreported ? `\n- ${differing.length - unreported} reported differently` : ""),
  };
  childrenDecorations.set(current, decoration);
  return decoration;
}

/** Call after this pane has opened property comparison, so that the other pane opens it for the same elements. */
export function notifyPropertyComparisonStarted(elementIds: string[]): void {
  if (!applyingRemoteInspect) {
    channel?.post({ type: "inspect", elementIds });
  }
}

function handleMessage({ from, message }: PaneEnvelope): void {
  switch (message.type) {
    case "hello":
      if (localDigest !== undefined) {
        channel?.post({ type: "comparison", digest: localDigest, start: localStart });
      }
      break;
    case "comparison":
      if (from !== "host") {
        remoteDigest = message.digest;
        updateDifferences();
        if (message.digest !== undefined && message.start !== undefined) {
          void followRemoteComparison(message.digest, message.start);
        }
      }
      break;
    case "view":
      applyRemoteView(message.frustum);
      break;
    case "select":
      applyRemoteSelection(message.elementIds);
      break;
    case "visibility": {
      const { visibility } = message;
      remoteVisibilityQueue = remoteVisibilityQueue
        .then(async () => applyRemoteVisibility(visibility))
        // A change that could not be applied must not hold up the ones after it
        .catch(() => { });
      break;
    }
    case "inspect":
      void applyRemoteInspect(message.elementIds);
      break;
    case "discrepancies-only":
      showOnlyDiscrepancies = message.enabled;
      discrepancyGroups = message.groups;
      void applyDiscrepancyFilter();
      break;
    case "inspect-closed":
      if (UiFramework.frontstages.activeFrontstageId === PropertyComparisonFrontstage.id) {
        suppressNextClosePost = true;
        void UiFramework.frontstages.closeNestedFrontstage();
      }
      break;
  }
}

// Comparison results

function createDigest(versionCompareManager: VersionCompareManager): ComparisonDigest {
  const elements = versionCompareManager.changedElementsManager.entryCache.getAll().map((entry): ElementDigest => ({
    id: entry.id,
    opcode: entry.opcode,
    type: entry.type,
    modelId: entry.modelId,
    parent: entry.parent,
    properties: [...entry.properties?.keys() ?? []].sort(),
  }));
  return {
    currentChangesetId: versionCompareManager.currentVersion?.changesetId ?? undefined,
    targetChangesetId: versionCompareManager.targetVersion?.changesetId ?? undefined,
    targetVersionName: versionCompareManager.targetVersion?.displayName,
    ...getComparisonRange(versionCompareManager),
    elements,
  };
}

function createComparisonStart(versionCompareManager: VersionCompareManager): ComparisonStart | undefined {
  const job = lastLoadedJob;
  lastLoadedJob = undefined;
  const currentChangesetId = versionCompareManager.currentIModel?.changeset.id;
  const { currentVersion, targetVersion } = versionCompareManager;
  // The widgets do not agree on which end of the job is the current changeset, so take the end that is not
  const jobChangesetId = [job?.startChangesetId, job?.endChangesetId].find((id) => id && id !== currentChangesetId);
  if (!jobChangesetId || !currentVersion || !targetVersion) {
    return undefined;
  }

  return { jobChangesetId, currentVersion, targetVersion };
}

/** Starts the comparison that the other pane has started, if this pane's API version has processed it already. */
async function followRemoteComparison(digest: ComparisonDigest, start: ComparisonStart): Promise<void> {
  const iModel = UiFramework.getIModelConnection();
  const client = comparisonJobClient;
  if (!manager || !client || !iModel?.iTwinId || !iModel.iModelId || !iModel.changeset.id) {
    return;
  }

  // Leave alone a pane that is on that comparison already, or busy starting one
  const isStarting = manager.isComparing && !manager.isComparisonReady;
  // ... or that is about to start the comparison of the URL parameters, which the other pane got as well
  if (
    followingRemoteComparison || isStarting || isAutoStartingComparison()
    || (localDigest && isSameComparison(localDigest, digest))
  ) {
    return;
  }

  followingRemoteComparison = true;
  try {
    const job = await client
      .getComparisonJob({
        iTwinId: iModel.iTwinId,
        iModelId: iModel.iModelId,
        jobId: `${start.jobChangesetId}-${iModel.changeset.id}`,
      })
      .catch(() => undefined);
    if (remoteDigest !== digest) {
      // The other pane has moved on while this one was looking
      return;
    }

    const versionName = `"${start.targetVersion.displayName}"`;
    if (job?.comparisonJob.status !== "Completed") {
      notify(
        OutputMessagePriority.Info,
        `The ${otherApiVersion} pane is comparing against ${versionName}, which ${apiVersion.toUpperCase()} has not `
        + "processed yet. Process it in this pane to compare the two.",
      );
      return;
    }

    if (manager.isComparing) {
      await manager.stopComparison();
    }

    const result = await client.getComparisonJobResult({ comparisonJob: job.comparisonJob });
    // The versions come from the other pane's manager, so they need none of the widgets' adjustments
    await manager.startComparisonV2(iModel, start.currentVersion, start.targetVersion, [result.changedElements]);
  } catch (error) {
    notify(
      OutputMessagePriority.Warning,
      `Could not start the comparison of the ${otherApiVersion} pane: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    followingRemoteComparison = false;
  }
}

function setLocalDigest(digest: ComparisonDigest | undefined): void {
  if (digest === undefined && localDigest === undefined) {
    return;
  }

  localDigest = digest;
  if (digest === undefined) {
    localStart = undefined;
  }

  channel?.post({ type: "comparison", digest, start: localStart });
  updateDifferences();
}

function updateDifferences(): void {
  if (localDigest !== undefined && remoteDigest !== undefined && isSameComparison(localDigest, remoteDigest)) {
    const [v2, v3] = apiVersion === "v2" ? [localDigest, remoteDigest] : [remoteDigest, localDigest];
    diff = diffComparisons(v2, v3);
    ({ differences, onlyInOne } = diff);
  } else {
    diff = undefined;
    differences = new Map();
    onlyInOne = new Set();
  }

  childrenDecorations = new WeakMap();
  void applyDiscrepancyFilter();
  manager?.entryDecorationsChanged.raiseEvent();
}

// View

function handleLocalViewChanged(vp: Viewport): void {
  if (viewPostScheduled || performance.now() < ignoreLocalViewUntil || vp !== IModelApp.viewManager.selectedView) {
    return;
  }

  viewPostScheduled = true;
  requestAnimationFrame(() => {
    viewPostScheduled = false;
    if (performance.now() < ignoreLocalViewUntil || vp.isDisposed) {
      return;
    }

    const frustum = vp.getWorldFrustum().points.flatMap((point) => [point.x, point.y, point.z]);
    // Many view changes do not move the camera (display style, categories, ...)
    const key = frustum.join();
    if (key !== lastPostedFrustum) {
      lastPostedFrustum = key;
      channel?.post({ type: "view", frustum });
    }
  });
}

function applyRemoteView(points: number[]): void {
  const vp = IModelApp.viewManager.selectedView ?? IModelApp.viewManager.getFirstOpenView();
  if (vp === undefined || points.length !== 24) {
    return;
  }

  const frustum = new Frustum();
  frustum.points.forEach((point, i) => point.set(points[3 * i], points[3 * i + 1], points[3 * i + 2]));
  ignoreLocalViewUntil = performance.now() + viewEchoMs;
  try {
    vp.setupViewFromFrustum(frustum);
  } catch {
    // The two panes can be showing views of different kinds, in which case the frustum does not apply
  }
}

// Visibility of elements and models

/** What this pane's comparison shows and hides, or undefined while there is no comparison on the main view. */
function getVisibility(): { visibility: ComparisonVisibility; vp: Viewport; } | undefined {
  const vp = IModelApp.viewManager.getFirstOpenView();
  const visualization = manager?.visualization?.getSingleViewVisualizationManager();
  if (
    !manager?.isComparisonReady || !vp || !visualization
    || UiFramework.frontstages.activeFrontstageId === PropertyComparisonFrontstage.id
  ) {
    return undefined;
  }

  return {
    vp,
    visibility: {
      hiddenElements: [...getVersionComparisonNeverDrawn(vp)].sort(),
      hiddenDeletedElements: [...visualization.displayOptions.hiddenDeletedElements ?? []].sort(),
      viewedModels: vp.view.isSpatialView() ? [...vp.view.modelSelector.models].sort() : undefined,
    },
  };
}

function handleLocalVisibilityChanged(): void {
  clearTimeout(visibilityPostTimer);
  visibilityPostTimer = setTimeout(
    () => {
      const visibility = applyingRemoteVisibility ? undefined : getVisibility()?.visibility;
      const key = JSON.stringify(visibility);
      if (visibility !== undefined && key !== lastVisibilityKey) {
        lastVisibilityKey = key;
        channel?.post({ type: "visibility", visibility });
      }
    },
    visibilitySettleMs,
  );
}

async function applyRemoteVisibility(remote: ComparisonVisibility): Promise<void> {
  const local = getVisibility();
  const visualization = manager?.visualization?.getSingleViewVisualizationManager();
  if (!local || !visualization) {
    return;
  }

  const { vp, visibility } = local;
  applyingRemoteVisibility = true;
  try {
    if (remote.viewedModels && visibility.viewedModels) {
      const toAdd = difference(remote.viewedModels, visibility.viewedModels);
      const toDrop = difference(visibility.viewedModels, remote.viewedModels);
      if (toDrop.length > 0) {
        vp.changeModelDisplay(toDrop, false);
      }

      if (toAdd.length > 0) {
        await vp.addViewedModels(toAdd);
      }
    }

    const toShow = difference(visibility.hiddenElements, remote.hiddenElements);
    const toHide = difference(remote.hiddenElements, visibility.hiddenElements);
    const deletedChanged = remote.hiddenDeletedElements.join() !== visibility.hiddenDeletedElements.join();
    visualization.displayOptions.hiddenDeletedElements = new Set(remote.hiddenDeletedElements);
    if (toShow.length > 0) {
      await visualization.toggleElementsVisibility(true, new Set(toShow));
    }

    if (toHide.length > 0) {
      await visualization.toggleElementsVisibility(false, new Set(toHide));
    }

    if (deletedChanged && toShow.length === 0 && toHide.length === 0) {
      await visualization.resetDisplay();
    }

    // The list listens to the viewport, which does not know about hidden deleted elements. This event makes it
    // render its rows again.
    manager?.entryDecorationsChanged.raiseEvent();
  } finally {
    applyingRemoteVisibility = false;
    // What this pane shows now is what the other pane shows, so it is not news to send back
    lastVisibilityKey = JSON.stringify(getVisibility()?.visibility);
  }
}

/** Items of the first list that are not in the second. */
function difference(a: string[], b: string[]): string[] {
  const exclude = new Set(b);
  return a.filter((item) => !exclude.has(item));
}

// Selection
function handleLocalSelectionChanged(args: SelectionChangeEventArgs): void {
  const iModel = manager?.currentIModel;
  if (iModel === undefined || args.imodel !== iModel) {
    return;
  }

  const elementIds = selectedElementIds();
  // An empty selection is not synchronized: opening property comparison clears it in one pane only.
  if (elementIds.length === 0 || elementIds.length > maxSyncedSelection) {
    return;
  }

  const key = selectionKey(elementIds);
  if (key !== lastSelectionKey) {
    lastSelectionKey = key;
    channel?.post({ type: "select", elementIds });
  }
}

function selectedElementIds(): string[] {
  const iModel = manager?.currentIModel;
  if (iModel === undefined) {
    return [];
  }

  const ids = new Set<string>();
  Presentation.selection.getSelection(iModel).instanceKeys.forEach((keys) => keys.forEach((id) => ids.add(id)));
  return [...ids];
}

function selectionKey(elementIds: string[]): string {
  return [...elementIds].sort().join();
}

function applyRemoteSelection(elementIds: string[]): void {
  void selectChangedElements(elementIds, () => true);
}

/** Selects those of the given elements that this pane's comparison reports and the filter accepts. */
async function selectChangedElements(
  elementIds: string[],
  filter: (entry: ChangedElementEntry) => boolean,
): Promise<string[]> {
  const iModel = manager?.currentIModel;
  if (manager === undefined || iModel === undefined) {
    return [];
  }

  // Deleted elements do not exist in the current iModel
  const ids = manager.changedElementsManager.entryCache.getCached(elementIds)
    .filter((entry) => entry.opcode !== DbOpcode.Delete && filter(entry))
    .map((entry) => entry.id);
  const key = selectionKey(ids);
  if (ids.length === 0 || key === lastSelectionKey) {
    return ids;
  }

  lastSelectionKey = key;
  iModel.selectionSet.replace(ids);
  try {
    await Presentation.selection.replaceSelectionWithScope(selectionSource, iModel, ids, "element");
  } catch {
    return [];
  }

  return ids;
}

// Property comparison

async function applyRemoteInspect(elementIds: string[]): Promise<void> {
  if (manager === undefined || UiFramework.frontstages.activeFrontstageId === PropertyComparisonFrontstage.id) {
    return;
  }

  if (!manager.isComparisonReady) {
    notify(
      OutputMessagePriority.Warning,
      `Property comparison was started in the ${otherApiVersion} pane, but this pane has no active comparison.`,
    );
    return;
  }

  // Property comparison works on the current selection
  lastSelectionKey = "";
  const ids = await selectChangedElements(elementIds, (entry) => entry.opcode === DbOpcode.Update);
  if (ids.length === 0) {
    notify(
      OutputMessagePriority.Warning,
      `Property comparison was started in the ${otherApiVersion} pane for ${elementIds.join(", ")}, `
      + `which ${apiVersion.toUpperCase()} does not report as modified.`,
    );
    return;
  }

  applyingRemoteInspect = true;
  try {
    await manager.initializePropertyComparison();
  } finally {
    applyingRemoteInspect = false;
  }
}

function notify(priority: OutputMessagePriority, message: string): void {
  IModelApp.notifications.outputMessage(new NotifyMessageDetails(priority, "V2 vs V3", message));
}
