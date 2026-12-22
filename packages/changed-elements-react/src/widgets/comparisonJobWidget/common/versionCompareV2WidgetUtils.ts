/*---------------------------------------------------------------------------------------------
 * Copyright (c) Bentley Systems, Incorporated. All rights reserved.
 * See LICENSE.md in the project root for license terms and full copyright notice.
 *--------------------------------------------------------------------------------------------*/
import { Logger } from "@itwin/core-bentley";
import { IModelApp, NotifyMessageDetails, OutputMessagePriority, type IModelConnection } from "@itwin/core-frontend";
import { VersionCompare } from "../../../api/VersionCompare.js";
import type { ComparisonJobCompleted, ComparisonJobStarted, IComparisonJobClient } from "../../../clients/IComparisonJobClient.js";
import type { NamedVersion } from "../../../clients/iModelsClient.js";
import type { ComparisonJobUpdateType } from "../components/VersionCompareDialogProvider.js";
import type { JobAndNamedVersions, JobStatusAndJobProgress } from "../models/ComparisonJobModels.js";
import type { TargetVersionState } from "../models/VersionState.js";
import { toastComparisonVisualizationStarting } from "./versionCompareToasts.js";

export type ManagerStartComparisonV2Args = {
  comparisonJob: ComparisonJobCompleted;
  comparisonJobClient: IComparisonJobClient;
  iModelConnection: IModelConnection;
  /** Version to open the target iModel at. Must reference the named version's own changeset. */
  targetVersion: NamedVersion;
  currentVersion: NamedVersion;
  getToastsEnabled?: () => boolean;
  runOnJobUpdate?: (comparisonEventType: ComparisonJobUpdateType, jobAndNamedVersions?: JobAndNamedVersions) => Promise<void>;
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
    if (VersionCompare.changesProvider) {
      await manager.startDirectComparison(args.iModelConnection, args.currentVersion, args.targetVersion);
      return true;
    }

    const changedElements = await args.comparisonJobClient.getComparisonJobResult(args.comparisonJob);
    if (changedElements.changedElements.propertiesOmitted) {
      Logger.logWarning("VersionCompare", "Comparison result too large; property and checksum data was dropped.");
      IModelApp.notifications.outputMessage(
        new NotifyMessageDetails(
          OutputMessagePriority.Warning,
          IModelApp.localization.getLocalizedString("VersionCompare:versionCompare.warning_largeResult"),
          IModelApp.localization.getLocalizedString("VersionCompare:versionCompare.warning_largeResultDetails"),
        ),
      );
    }

    await manager.startComparisonV2(
      args.iModelConnection,
      args.currentVersion,
      args.targetVersion,
      [changedElements.changedElements],
    );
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

export type GetJobStatusAndJobProgress = {
  comparisonJobClient: IComparisonJobClient;
  entry: TargetVersionState;
  iTwinId: string;
  iModelId: string;
  currentChangesetId: string;
};

export const getJobStatusAndJobProgress = async (args: GetJobStatusAndJobProgress): Promise<JobStatusAndJobProgress> => {
  try {
    const res = await args.comparisonJobClient.getComparisonJob({
      iTwinId: args.iTwinId,
      iModelId: args.iModelId,
      jobId: `${args.entry.targetChangesetId}-${args.currentChangesetId}`,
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
