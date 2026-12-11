/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { PageLayout } from "@itwin/itwinui-layouts-react";
import { Text } from "@itwin/itwinui-react";
import { useEffect, useMemo, useState, type ReactElement } from "react";

import type { PaneApiVersion } from "../../settings.js";
import { useAppContext } from "../AppContext.js";
import { diffComparisons, isSameComparison, type ComparisonDigest } from "./diffComparisons.js";
import { openPaneChannel } from "./paneChannel.js";

import "./SplitCompareHost.css";

export interface SplitCompareHostProps {
  iTwinId: string;
  iModelId: string;
}

/**
 * The "V2 vs V3" mode: runs the viewer twice, once per Changed Elements API version, and summarizes what the two
 * report differently. Each viewer is this same app in an iframe, because iTwin.js and version compare keep
 * their state in singletons and cannot run twice in one document.
 */
export function SplitCompareHost(props: SplitCompareHostProps): ReactElement {
  const { splitOrientation } = useAppContext();
  const [session] = useState(() => crypto.randomUUID());
  const [digests, setDigests] = useState<Partial<Record<PaneApiVersion, ComparisonDigest>>>({});

  useEffect(
    () => {
      const channel = openPaneChannel(session, "host", ({ from, message }) => {
        if (from !== "host" && message.type === "comparison") {
          setDigests((prev) => ({ ...prev, [from]: message.digest }));
        }
      });
      // Panes that were loaded before this listener post their comparison again
      channel.post({ type: "hello" });
      return () => channel.close();
    },
    [session],
  );

  const paneUrl = (api: PaneApiVersion) => {
    const params = new URLSearchParams({ embed: "1", api, session });
    return `/itwinjs/open-imodel/${props.iTwinId}/${props.iModelId}?${params.toString()}`;
  };

  return (
    <PageLayout.Content>
      <div className="split-compare">
        <ComparisonSummary v2={digests.v2} v3={digests.v3} />
        <div className="split-compare-panes" data-orientation={splitOrientation}>
          {(["v2", "v3"] as const).map((api) => (
            <div key={api} className="split-compare-pane">
              <Text className="split-compare-pane-label" variant="small">
                {api.toUpperCase()} API
                {digests[api] && ` – comparing against ${digests[api].targetVersionName ?? "unnamed version"}`}
              </Text>
              <iframe title={`${api.toUpperCase()} comparison`} src={paneUrl(api)} />
            </div>
          ))}
        </div>
      </div>
    </PageLayout.Content>
  );
}

interface ComparisonSummaryProps {
  v2: ComparisonDigest | undefined;
  v3: ComparisonDigest | undefined;
}

function ComparisonSummary({ v2, v3 }: ComparisonSummaryProps): ReactElement {
  const diff = useMemo(
    () => v2 && v3 && isSameComparison(v2, v3) ? diffComparisons(v2, v3) : undefined,
    [v2, v3],
  );

  let status: "neutral" | "positive" | "warning" = "neutral";
  let text: string;
  if (!v2 && !v3) {
    text = "Start a comparison against the same named version in both panes to see what V2 and V3 report differently.";
  } else if (!v2 || !v3) {
    text = `Waiting for the ${v2 ? "V3" : "V2"} pane to start the same comparison.`;
  } else if (!diff) {
    status = "warning";
    text = "The panes are comparing different versions, so their results are not compared.";
  } else if (diff.differences.size === 0) {
    status = "positive";
    text = `V2 and V3 report the same ${v2.elements.length} changed elements.`;
  } else {
    status = "warning";
    text = `${diff.differences.size} elements differ: ${diff.onlyV2} only in V2, ${diff.onlyV3} only in V3, `
      + `${diff.differing} reported differently. They are highlighted in the changed elements lists.`;
  }

  return (
    <div className="split-compare-summary" data-status={status}>
      <Text variant="small">{[text, ...diff?.notes ?? []].join(" ")}</Text>
    </div>
  );
}
