/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import type { NamedVersion } from "@itwin/changed-elements-react";

import type { PaneApiVersion } from "../../settings.js";
import type { ComparisonDigest } from "./diffComparisons.js";

/** Messages exchanged between the two panes of the "v2-vs-v3" mode and their host. */
export type PaneMessage =
  /** Sender has just started listening and asks the panes to post their comparison again. */
  | { type: "hello"; }
  /** Sender's comparison has started (digest) or stopped (undefined). start lets the receiver start the same one. */
  | { type: "comparison"; digest: ComparisonDigest | undefined; start?: ComparisonStart; }
  /** Sender's view has changed. World frustum as 8 points, xyz each. */
  | { type: "view"; frustum: number[]; }
  | { type: "select"; elementIds: string[]; }
  /** Sender's comparison shows different elements or models than before. */
  | { type: "visibility"; visibility: ComparisonVisibility; }
  /** Sender has opened property comparison for the given elements. */
  | { type: "inspect"; elementIds: string[]; }
  | { type: "inspect-closed"; }
  /**
   * Host asks the panes to display only the elements that V2 and V3 report differently, or everything again.
   * groups narrows that down to the differences of the given `DiscrepancyGroup` keys; without it, all of them.
   */
  | { type: "discrepancies-only"; enabled: boolean; groups?: string[]; };

/** What a pane needs to start the comparison that another pane has started. */
export interface ComparisonStart {
  /** Changeset that, paired with the iModel's current changeset, identifies the comparison job. */
  jobChangesetId: string;
  /** The versions as the sender's version compare manager holds them. */
  currentVersion: NamedVersion;
  targetVersion: NamedVersion;
}

/** What a pane's comparison shows and hides. All lists are sorted. */
export interface ComparisonVisibility {
  /** Elements hidden through the changed elements list. */
  hiddenElements: string[];
  /** Deleted elements hidden through their model's row. */
  hiddenDeletedElements: string[];
  /** Models displayed in the view, when it is a spatial view. */
  viewedModels: string[] | undefined;
}

export interface PaneEnvelope {
  from: PaneApiVersion | "host";
  message: PaneMessage;
}

export interface PaneChannel {
  post: (message: PaneMessage) => void;
  close: () => void;
}

/** Opens the channel of the given session. The listener is not called for the opener's own messages. */
export function openPaneChannel(
  session: string,
  from: PaneEnvelope["from"],
  listener: (envelope: PaneEnvelope) => void,
): PaneChannel {
  const channel = new BroadcastChannel(`changed-elements-test-app:${session}`);
  channel.onmessage = (event: MessageEvent<PaneEnvelope>) => listener(event.data);
  return {
    post: (message) => channel.postMessage({ from, message } satisfies PaneEnvelope),
    close: () => channel.close(),
  };
}
