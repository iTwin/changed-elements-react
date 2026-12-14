/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import {
  VersionCompare, type ComparisonJobCompleted, type IComparisonJobClient, type IModelsClient, type NamedVersion,
  type VersionCompareManager
} from "@itwin/changed-elements-react";
import {
  IModelApp, NotifyMessageDetails, OutputMessagePriority, type IModelConnection
} from "@itwin/core-frontend";

import { comparisonRange, type ComparisonRange } from "../../settings.js";

const requestTimeoutMs = 60_000;
const resultTimeoutMs = 5 * 60_000;
const pollIntervalMs = 5_000;
const processingTimeoutMs = 30 * 60_000;

let state: "idle" | "running" | "done" = "idle";

/** True while the comparison of the URL parameters is being looked up, processed or loaded. */
export function isAutoStartingComparison(): boolean {
  return state === "running";
}

/** The changesets that the manager's comparison covers, in the form of the URL parameters. */
export function getComparisonRange(manager: VersionCompareManager): ComparisonRange | undefined {
  const endChangesetIndex = manager.currentIModel?.changeset.index ?? manager.currentVersion?.changesetIndex;
  // The manager holds the version to compare against, which is the state before the first changeset compared
  const targetIndex = manager.targetVersion?.changesetIndex;
  if (endChangesetIndex === undefined || targetIndex === undefined || targetIndex + 1 > endChangesetIndex) {
    return undefined;
  }

  return { startChangesetIndex: targetIndex + 1, endChangesetIndex };
}

/**
 * Starts the comparison that the URL parameters ask for, once per document. Has the comparison processed first
 * when the API has not done so yet. Does nothing without the URL parameters.
 */
export async function autoStartComparison(
  iModel: IModelConnection,
  iModelsClient: IModelsClient,
  client: IComparisonJobClient,
): Promise<void> {
  const manager = VersionCompare.manager;
  const { iTwinId, iModelId } = iModel;
  if (!comparisonRange || state !== "idle" || !manager || !iTwinId || !iModelId) {
    return;
  }

  state = "running";
  const { startChangesetIndex, endChangesetIndex } = comparisonRange;
  const label = `changesets ${startChangesetIndex} to ${endChangesetIndex}`;
  try {
    const changesets = await iModelsClient.getChangesets({ iModelId, signal: AbortSignal.timeout(requestTimeoutMs) });
    const start = changesets.find((changeset) => changeset.index === startChangesetIndex);
    const end = changesets.find((changeset) => changeset.index === endChangesetIndex);
    if (!start || !end) {
      throw new Error(`the iModel has no changeset with index ${start ? endChangesetIndex : startChangesetIndex}`);
    }

    // Only for their names, so the comparison starts without them too
    const namedVersions = await iModelsClient
      .getNamedVersions({ iModelId, signal: AbortSignal.timeout(requestTimeoutMs) })
      .catch((): NamedVersion[] => []);
    const toVersion = (index: number): NamedVersion => {
      const changeset = changesets.find((candidate) => candidate.index === index);
      return namedVersions.find((version) => version.changesetIndex === index) ?? {
        id: `changeset-${index}`,
        displayName: `Changeset #${index}`,
        changesetId: changeset?.id ?? null,
        changesetIndex: index,
        description: null,
        createdDateTime: changeset?.pushDateTime ?? "",
      };
    };

    const job = await getCompletedJob(client, { iTwinId, iModelId, startChangesetId: start.id, endChangesetId: end.id }, label);
    const result = await client.getComparisonJobResult({
      comparisonJob: job.comparisonJob,
      signal: AbortSignal.timeout(resultTimeoutMs),
    });
    if (manager.isComparing) {
      // Someone has started a comparison by hand in the meantime
      return;
    }

    await manager.startComparisonV2(
      iModel,
      toVersion(endChangesetIndex),
      toVersion(startChangesetIndex - 1),
      [result.changedElements],
    );
  } catch (error) {
    notify(
      OutputMessagePriority.Error,
      `Could not start the comparison of ${label}: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    state = "done";
  }
}

interface JobChangesets {
  iTwinId: string;
  iModelId: string;
  startChangesetId: string;
  endChangesetId: string;
}

async function getCompletedJob(
  client: IComparisonJobClient,
  args: JobChangesets,
  label: string,
): Promise<ComparisonJobCompleted> {
  const getJob = async () => client.getComparisonJob({
    iTwinId: args.iTwinId,
    iModelId: args.iModelId,
    jobId: `${args.startChangesetId}-${args.endChangesetId}`,
    signal: AbortSignal.timeout(requestTimeoutMs),
  });

  // The API answers with an error for a comparison that it has not been asked for yet
  let job = await getJob().catch(() => undefined);
  if (job === undefined) {
    job = await client.postComparisonJob({ ...args, signal: AbortSignal.timeout(requestTimeoutMs) });
  }

  if (job.comparisonJob.status !== "Completed") {
    notify(OutputMessagePriority.Info, `Processing the comparison of ${label}. It starts when that is done.`);
  }

  const deadline = Date.now() + processingTimeoutMs;
  while (job.comparisonJob.status === "Queued" || job.comparisonJob.status === "Started") {
    if (Date.now() > deadline) {
      throw new Error("processing it takes too long. Reload the page to check again.");
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    job = await getJob();
  }

  if (job.comparisonJob.status !== "Completed") {
    const details = job.comparisonJob.status === "Failed" ? job.comparisonJob.errorDetails : "";
    throw new Error(`processing it failed. ${details}`);
  }

  return job as ComparisonJobCompleted;
}

function notify(priority: OutputMessagePriority, message: string): void {
  IModelApp.notifications.outputMessage(new NotifyMessageDetails(priority, "Comparison from URL", message));
}