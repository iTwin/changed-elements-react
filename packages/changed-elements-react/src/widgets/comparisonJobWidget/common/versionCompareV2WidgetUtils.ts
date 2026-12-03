/*---------------------------------------------------------------------------------------------
 * Copyright (c) Bentley Systems, Incorporated. All rights reserved.
 * See LICENSE.md in the project root for license terms and full copyright notice.
 *--------------------------------------------------------------------------------------------*/
import { Logger } from "@itwin/core-bentley";
import { IModelApp, NotifyMessageDetails, OutputMessagePriority, type IModelConnection } from "@itwin/core-frontend";
import { VersionCompare } from "../../../api/VersionCompare.js";
import type { ComparisonJobCompleted, ComparisonJobStarted, IComparisonJobClient } from "../../../clients/IComparisonJobClient.js";
import type { IModelsClient, NamedVersion } from "../../../clients/iModelsClient.js";
import type { ComparisonJobUpdateType } from "../components/VersionCompareDialogProvider.js";
import type { JobAndNamedVersions, JobStatusAndJobProgress } from "../models/ComparisonJobModels.js";
import type { VersionState } from "../models/VersionState.js";
import { toastComparisonVisualizationStarting } from "./versionCompareToasts.js";

export type ManagerStartComparisonV2Args = {
  comparisonJob: ComparisonJobCompleted;
  comparisonJobClient: IComparisonJobClient;
  iModelConnection: IModelConnection;
  targetVersion: NamedVersion;
  currentVersion: NamedVersion;
  getToastsEnabled?: () => boolean;
  runOnJobUpdate?: (comparisonEventType: ComparisonJobUpdateType, jobAndNamedVersions?: JobAndNamedVersions) => Promise<void>;
  iModelsClient: IModelsClient;
};

export const runManagerStartComparisonV2 = async (args: ManagerStartComparisonV2Args): Promise<boolean> => {
  if (VersionCompare.manager?.isComparing) {
    await VersionCompare.manager?.stopComparison();
  }
  if (args.getToastsEnabled?.()) {
    toastComparisonVisualizationStarting();
  }

  const jobAndNamedVersion: JobAndNamedVersions = {
    comparisonJob: args.comparisonJob,
    targetNamedVersion: args.targetVersion,
    currentNamedVersion: args.currentVersion,
  };
  if (args.runOnJobUpdate) {
    void args.runOnJobUpdate("ComparisonVisualizationStarting", jobAndNamedVersion);
  }

  const manager = VersionCompare.manager;
  if (!manager) {
    Logger.logError("VersionCompare", "VersionCompare manager is not initialized");
    return false;
  }

  try {
    // Resolve the target changeset once and reuse it for whichever comparison path runs
    const targetVersion = await updateTargetVersion(args.iModelConnection, args.targetVersion, args.iModelsClient);
    if (VersionCompare.changesProvider) {
      await manager.startDirectComparison(args.iModelConnection, args.currentVersion, targetVersion);
      return true;
    }

    // Download the comparison result while the manager opens the target iModel
    let jobResultFailed = false;
    const changedElements = args.comparisonJobClient.getComparisonJobResult(args.comparisonJob).then(
      (result) => {
        if (result.changedElements.propertiesOmitted) {
          Logger.logWarning("VersionCompare", "Comparison result too large; property and checksum data was dropped.");
          IModelApp.notifications.outputMessage(
            new NotifyMessageDetails(
              OutputMessagePriority.Warning,
              IModelApp.localization.getLocalizedString("VersionCompare:versionCompare.warning_largeResult"),
              IModelApp.localization.getLocalizedString("VersionCompare:versionCompare.warning_largeResultDetails"),
            ),
          );
        }
        return [result.changedElements];
      },
      (error: unknown) => {
        jobResultFailed = true;
        throw error;
      },
    );

    const started = await manager.startComparisonV2(
      args.iModelConnection,
      args.currentVersion,
      targetVersion,
      changedElements,
    );
    // The manager already notified the user of the failure; report it to the caller like before
    if (!started && jobResultFailed) {
      Logger.logError("VersionCompare", "Error starting comparison: could not retrieve the comparison result");
      return false;
    }

    return true;
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Unknown Error";
    Logger.logError("VersionCompare", `Error starting comparison: ${errorMessage}`);

    const briefError = IModelApp.localization.getLocalizedString("VersionCompare:versionCompare.error_versionCompare");
    const detailed = IModelApp.localization.getLocalizedString("VersionCompare:versionCompare.error_cantStart");
    IModelApp.notifications.outputMessage(
      new NotifyMessageDetails(OutputMessagePriority.Error, briefError, `${detailed}: ${errorMessage}`),
    );
    return false;
  }
};

const updateTargetVersion = async (iModelConnection: IModelConnection, targetVersion: NamedVersion, iModelsClient: IModelsClient) => {
  // we need to update the changesetId and index of the target version.
  // earlier we updated all named versions to have an offset of 1, so we undo this offset to get the proper results from any VersionCompare.manager?.startComparisonV2 calls
  // on this target version
  // the change elements API requires an offset, but the IModels API does not.
  const iModelId = iModelConnection?.iModelId as string;
  const updatedTargetVersion = { ...targetVersion };
  updatedTargetVersion.changesetIndex = targetVersion.changesetIndex - 1;
  // Index 0 is the baseline, which has no changeset to look up. Otherwise fetch only the changeset we need, the iModels
  // API accepts a changeset index in place of its id
  if (updatedTargetVersion.changesetIndex > 0) {
    const actualChangeSet = await iModelsClient.getChangeset({
      iModelId,
      changesetId: updatedTargetVersion.changesetIndex.toString(),
    });
    if (actualChangeSet) {
      updatedTargetVersion.changesetId = actualChangeSet.id;
    }
  }
  return updatedTargetVersion;
};

export type GetJobStatusAndJobProgress = {
  comparisonJobClient: IComparisonJobClient;
  entry: VersionState;
  iTwinId: string;
  iModelId: string;
  currentChangesetId: string;
};

export const getJobStatusAndJobProgress = async (args: GetJobStatusAndJobProgress): Promise<JobStatusAndJobProgress> => {
  try {
    const res = await args.comparisonJobClient.getComparisonJob({
      iTwinId: args.iTwinId,
      iModelId: args.iModelId,
      jobId: `${args.entry.version.changesetId}-${args.currentChangesetId}`,
    });
    if (res) {
      switch (res.comparisonJob.status) {
        case "Completed": {
          return {
            jobStatus: "Available",
            jobProgress: {
              currentProgress: 0,
              maxProgress: 0,
            },
          };
        }
        case "Queued": {
          return {
            jobStatus: "Queued",
            jobProgress: {
              currentProgress: 0,
              maxProgress: 0,
            },
          };
        }
        case "Started": {
          const progressingJob = res as ComparisonJobStarted;
          return {
            jobStatus: "Processing",
            jobProgress: {
              currentProgress: progressingJob.comparisonJob.currentProgress,
              maxProgress: progressingJob.comparisonJob.maxProgress,
            },
          };
        }
        case "Failed":
          return {
            jobStatus: "Error",
            jobProgress: {
              currentProgress: 0,
              maxProgress: 0,
            },
          };
      }
    }
    return {
      jobStatus: "Not Processed",
      jobProgress: {
        currentProgress: 0,
        maxProgress: 0,
      },
    };
  } catch {
    return {
      jobStatus: "Not Processed",
      jobProgress: {
        currentProgress: 0,
        maxProgress: 0,
      },
    };
  }
};

export const createJobId = (startNamedVersion: NamedVersion, endNamedVersion: NamedVersion) => {
  return `${startNamedVersion.changesetId}-${endNamedVersion.changesetId}`;
};
