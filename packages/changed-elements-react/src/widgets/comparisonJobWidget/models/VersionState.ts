/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import type { NamedVersion } from "../../../clients/iModelsClient.js";
import type { JobProgress, JobStatus } from "./ComparisonJobModels.js";
import type { VersionProcessedState } from "./VersionProcessedState.js";

/**
 * Holds the state of of the version and its subsequent meta data.
*/
export type VersionState = {
  version: NamedVersion;
  state: VersionProcessedState;
  // nullable because we don't run jobs in V1. For v2 use only.
  jobStatus?: JobStatus;
  // nullable because we don't run jobs in V1. For v2 use only.
  jobProgress?: JobProgress;
};

/**
 * State of a named version that can be compared against the current version.
 */
export type TargetVersionState = VersionState & {
  /**
   * Start changeset to use for Changed Elements API requests. The named version's own changeset is already applied
   * to it, so comparisons start at the following changeset. `version` keeps the named version's own changeset, which
   * is the one to open the target iModel at.
   * @see https://developer.bentley.com/tutorials/changed-elements-api/#221-using-the-api-to-get-changed-elements
   */
  targetChangesetId: string;
};
