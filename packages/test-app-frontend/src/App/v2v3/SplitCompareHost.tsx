/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { PageLayout } from "@itwin/itwinui-layouts-react";
import { Button, Checkbox, Popover, Text } from "@itwin/itwinui-react";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import { comparisonRange, setComparisonRangeInUrl, type PaneApiVersion } from "../../settings.js";
import { useAppContext } from "../AppContext.js";
import {
  diffComparisons, discrepancyCategories, isSameComparison, type ComparisonDiff, type ComparisonDigest
} from "./diffComparisons.js";
import { openPaneChannel, type PaneChannel } from "./paneChannel.js";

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
  const [filter, setFilter] = useState<DiscrepancyFilter>({ enabled: false });
  const filterRef = useRef(filter);
  const channelRef = useRef<PaneChannel>();

  useEffect(
    () => {
      const channel = openPaneChannel(session, "host", ({ from, message }) => {
        if (from !== "host" && message.type === "comparison") {
          setDigests((prev) => ({ ...prev, [from]: message.digest }));
        } else if (message.type === "hello" && filterRef.current.enabled) {
          // A pane that has just been loaded does not know what the others were asked to display
          channel.post({ type: "discrepancies-only", ...filterRef.current });
        }
      });
      channelRef.current = channel;
      // Panes that were loaded before this listener post their comparison again
      channel.post({ type: "hello" });
      return () => channel.close();
    },
    [session],
  );

  // Once both panes are on the same comparison, the URL of this page opens that comparison in both
  const { v2, v3 } = digests;
  const sharedComparison = v2 && v3 && isSameComparison(v2, v3) ? v2 : undefined;
  const startChangesetIndex = sharedComparison?.startChangesetIndex;
  const endChangesetIndex = sharedComparison?.endChangesetIndex;
  useEffect(
    () => {
      if (startChangesetIndex !== undefined && endChangesetIndex !== undefined) {
        setComparisonRangeInUrl({ startChangesetIndex, endChangesetIndex });
      }
    },
    [startChangesetIndex, endChangesetIndex],
  );

  const handleFilterChange = (newFilter: DiscrepancyFilter) => {
    filterRef.current = newFilter;
    setFilter(newFilter);
    channelRef.current?.post({ type: "discrepancies-only", ...newFilter });
  };

  const paneUrl = (api: PaneApiVersion) => {
    const params = new URLSearchParams({ embed: "1", api, session });
    // The comparison that this page was opened with, not the one in its URL now: changing an iframe's URL reloads it
    if (comparisonRange) {
      params.set("startChangesetIndex", String(comparisonRange.startChangesetIndex));
      params.set("endChangesetIndex", String(comparisonRange.endChangesetIndex));
    }

    return `/itwinjs/open-imodel/${props.iTwinId}/${props.iModelId}?${params.toString()}`;
  };

  return (
    <PageLayout.Content>
      <div className="split-compare">
        <ComparisonSummary
          v2={digests.v2}
          v3={digests.v3}
          filter={filter}
          onFilterChange={handleFilterChange}
        />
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

/** What "Show Only Discrepancies" shows: every difference, or the kinds with the given `DiscrepancyGroup` keys. */
interface DiscrepancyFilter {
  enabled: boolean;
  groups?: string[];
}

interface ComparisonSummaryProps {
  v2: ComparisonDigest | undefined;
  v3: ComparisonDigest | undefined;
  filter: DiscrepancyFilter;
  onFilterChange: (filter: DiscrepancyFilter) => void;
}

function ComparisonSummary(props: ComparisonSummaryProps): ReactElement {
  const { v2, v3, filter } = props;
  const onlyDiscrepancies = filter.enabled;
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
      {diff && <DifferenceLegend />}
      <Button
        size="small"
        styleType={onlyDiscrepancies ? "high-visibility" : "default"}
        aria-pressed={onlyDiscrepancies}
        // Can always be turned off, but turning it on takes results to compare
        disabled={!diff && !onlyDiscrepancies}
        title="Display only the elements that V2 and V3 report differently, in both views"
        onClick={() => props.onFilterChange({ ...filter, enabled: !onlyDiscrepancies })}
      >
        Show Only Discrepancies
      </Button>
      {diff && diff.groups.size > 0 && (
        <DiscrepancyTypePicker
          diff={diff}
          selected={filter.groups}
          onChange={(groups) => props.onFilterChange({ ...filter, groups })}
        />
      )}
    </div>
  );
}

const legendItems = [
  { color: "differing", label: "Reported differently", title: "Both API versions report the element, with different content. The row's tooltip lists the differences." },
  { color: "missing", label: "Only in one API", title: "Only one of the two API versions reports the element as changed." },
  { color: "differing", striped: true, label: "Children reported differently", title: "The element itself matches. Elements below it are reported differently." },
  { color: "missing", striped: true, label: "Children only in one API", title: "The element itself matches. At least one element below it is reported by only one API version." },
];

/** Explains the row backgrounds that the changed elements lists of the panes use. */
function DifferenceLegend(): ReactElement {
  return (
    <ul className="split-compare-legend" aria-label="Legend of the changed elements lists">
      {legendItems.map((item) => (
        <li key={item.label} title={item.title}>
          <span className="split-compare-legend-swatch" data-color={item.color} data-striped={item.striped} />
          <Text variant="small">{item.label}</Text>
        </li>
      ))}
    </ul>
  );
}
interface DiscrepancyTypePickerProps {
  diff: ComparisonDiff;
  /** Keys of the kinds to show. Every kind when undefined. */
  selected: string[] | undefined;
  onChange: (selected: string[] | undefined) => void;
}

/** Picks the kinds of differences that "Show Only Discrepancies" shows. */
function DiscrepancyTypePicker(props: DiscrepancyTypePickerProps): ReactElement {
  const { diff } = props;
  // Keys of another comparison select nothing here, and nothing selected means every kind. The panes do the same.
  const selected = props.selected?.filter((key) => diff.groups.has(key)) ?? [];
  const isAll = selected.length === 0;

  const toggle = (key: string) => {
    // Unchecking a kind while all are shown leaves the others
    const current = isAll ? [...diff.groups.keys()] : selected;
    const next = current.includes(key) ? current.filter((other) => other !== key) : [...current, key];
    props.onChange(next.length === 0 || next.length === diff.groups.size ? undefined : next);
  };

  const categories = discrepancyCategories
    .map((category) => ({
      category,
      groups: [...diff.groups.values()]
        .filter((group) => group.category === category)
        .sort((a, b) => b.elementIds.size - a.elementIds.size || a.label.localeCompare(b.label)),
    }))
    .filter(({ groups }) => groups.length > 0);

  return (
    <Popover
      applyBackground
      className="split-compare-types-popover"
      placement="bottom-end"
      content={
        <div className="split-compare-types">
          <Button size="small" styleType="borderless" disabled={isAll} onClick={() => props.onChange(undefined)}>
            Select all
          </Button>
          {categories.map(({ category, groups }) => (
            <fieldset key={category}>
              <legend>{category}</legend>
              {groups.map((group) => (
                <Checkbox
                  key={group.key}
                  label={`${group.label} (${group.elementIds.size})`}
                  checked={isAll || selected.includes(group.key)}
                  onChange={() => toggle(group.key)}
                />
              ))}
            </fieldset>
          ))}
        </div>
      }
    >
      <Button size="small" aria-haspopup="dialog" title="Kinds of differences that Show Only Discrepancies shows">
        {isAll ? "All types" : `${selected.length} of ${diff.groups.size} types`} ▾
      </Button>
    </Popover>
  );
}