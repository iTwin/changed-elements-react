/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/

// This module has no imports on purpose: it is pure data comparison, shared by the panes and their host.

/** What one API version reported for a changed element. */
export interface ElementDigest {
  id: string;
  /** DbOpcode */
  opcode: number;
  /** TypeOfChange bit flags */
  type: number;
  modelId?: string;
  parent?: string;
  /**
   * Names of the changed properties. Checksums are left out on purpose: V3 does not report them, because it
   * decides whether a property changed from the changes themselves.
   */
  properties: string[];
}

/** What one API version reported for a whole comparison. */
export interface ComparisonDigest {
  currentChangesetId: string | undefined;
  targetChangesetId: string | undefined;
  targetVersionName: string | undefined;
  /** Indexes of the first and the last changeset compared, when known. They go into the shareable URL. */
  startChangesetIndex?: number;
  endChangesetIndex?: number;
  elements: ElementDigest[];
}

export interface ComparisonDiff {
  /** Element id to the list of everything that V2 and V3 report differently for it. */
  differences: Map<string, string[]>;
  /** Ids, among those of differences, of the elements that only one of the two reports. */
  onlyInOne: Set<string>;
  /**
   * The differences by kind, keyed by `DiscrepancyGroup.key`. An element is in every group that one of its
   * differences belongs to.
   */
  groups: Map<string, DiscrepancyGroup>;
  onlyV2: number;
  onlyV3: number;
  /** Elements that both report, with different content. */
  differing: number;
  /** Remarks about the comparison as a whole. */
  notes: string[];
}

/** Elements that V2 and V3 report differently in the same way, for example the same property only in V2. */
export interface DiscrepancyGroup {
  /** Stable for a kind of difference, whatever the comparison. */
  key: string;
  /** Heading that the group is listed under. */
  category: string;
  label: string;
  elementIds: Set<string>;
}

/** Categories in the order to list them in. */
export const discrepancyCategories = ["Element", "Change", "Type of change", "Model", "Parent", "Properties"];

type AddToGroup = (key: string, category: string, label: string) => void;

/**
 * The elements of the given groups. No keys, or only keys that the comparison has no group for (they are from
 * another comparison then), mean every element with a difference.
 */
export function getDiscrepancyElementIds(diff: ComparisonDiff, groupKeys: string[] | undefined): Set<string> {
  const groups = (groupKeys ?? []).map((key) => diff.groups.get(key)).filter((group) => group !== undefined);
  if (groups.length === 0) {
    return new Set(diff.differences.keys());
  }

  const ids = new Set<string>();
  for (const group of groups) {
    group.elementIds.forEach((id) => ids.add(id));
  }

  return ids;
}

const opcodeNames: Record<number, string> = { 9: "Deleted", 18: "Added", 23: "Modified" };
const typeOfChangeFlags: Array<[number, string]> = [
  [1, "Property"],
  [2, "Geometry"],
  [4, "Placement"],
  [8, "Indirect"],
  [16, "Hidden property"],
  [32, "Parent"],
];
const maxListedProperties = 50;

/** True when both digests describe a comparison between the same two changesets. */
export function isSameComparison(a: ComparisonDigest, b: ComparisonDigest): boolean {
  return a.currentChangesetId === b.currentChangesetId && a.targetChangesetId === b.targetChangesetId;
}

/** Lists everything that the V2 and V3 results of the same comparison report differently. */
export function diffComparisons(v2: ComparisonDigest, v3: ComparisonDigest): ComparisonDiff {
  const diff: ComparisonDiff = { differences: new Map(), onlyInOne: new Set(), groups: new Map(), onlyV2: 0, onlyV3: 0, differing: 0, notes: [] };

  // A result too large to load in full comes without property data. Comparing properties then would flag every
  // modified element, so say it once instead.
  const v2HasProperties = v2.elements.some((element) => element.properties.length > 0);
  const v3HasProperties = v3.elements.some((element) => element.properties.length > 0);
  const compareProperties = v2HasProperties === v3HasProperties;
  if (!compareProperties) {
    diff.notes.push(
      `${v2HasProperties ? "V3" : "V2"} has no changed property data (not reported, or omitted because the result is large), so properties are not compared.`,
    );
  }

  const addToGroup = (id: string): AddToGroup => (key, category, label) => {
    let group = diff.groups.get(key);
    if (group === undefined) {
      group = { key, category, label, elementIds: new Set() };
      diff.groups.set(key, group);
    }

    group.elementIds.add(id);
  };

  const v3Elements = new Map(v3.elements.map((element) => [element.id, element]));
  for (const a of v2.elements) {
    const b = v3Elements.get(a.id);
    if (b === undefined) {
      diff.differences.set(a.id, ["Not reported by V3"]);
      diff.onlyInOne.add(a.id);
      addToGroup(a.id)("only:v2", "Element", "Not reported by V3");
      diff.onlyV2 += 1;
      continue;
    }

    v3Elements.delete(a.id);
    const lines = diffElements(a, b, compareProperties, addToGroup(a.id));
    if (lines.length > 0) {
      diff.differences.set(a.id, lines);
      diff.differing += 1;
    }
  }

  for (const id of v3Elements.keys()) {
    diff.differences.set(id, ["Not reported by V2"]);
    diff.onlyInOne.add(id);
    addToGroup(id)("only:v3", "Element", "Not reported by V2");
    diff.onlyV3 += 1;
  }

  return diff;
}

function diffElements(a: ElementDigest, b: ElementDigest, compareProperties: boolean, addToGroup: AddToGroup): string[] {
  const lines: string[] = [];
  if (a.opcode !== b.opcode) {
    const change = `V2 = ${opcodeName(a.opcode)}, V3 = ${opcodeName(b.opcode)}`;
    lines.push(`Change: ${change}`);
    addToGroup(`change:${a.opcode}:${b.opcode}`, "Change", change);
  }

  if (a.type !== b.type) {
    const onlyA = typeOfChangeNames(a.type & ~b.type);
    const onlyB = typeOfChangeNames(b.type & ~a.type);
    // One group per flag and side, so that for example every "Geometry only in V2" can be looked at together
    for (const name of onlyA.split(", ").filter(Boolean)) {
      addToGroup(`type:v2:${name}`, "Type of change", `${name} only in V2`);
    }

    for (const name of onlyB.split(", ").filter(Boolean)) {
      addToGroup(`type:v3:${name}`, "Type of change", `${name} only in V3`);
    }

    lines.push(
      "Type of change: "
      + [onlyA && `only V2 has ${onlyA}`, onlyB && `only V3 has ${onlyB}`].filter(Boolean).join("; "),
    );
  }

  if (a.modelId !== b.modelId) {
    lines.push(`Model: V2 = ${a.modelId ?? "none"}, V3 = ${b.modelId ?? "none"}`);
    addToGroup("model", "Model", "Different model");
  }

  if (a.parent !== b.parent) {
    lines.push(`Parent: V2 = ${a.parent ?? "none"}, V3 = ${b.parent ?? "none"}`);
    if (a.parent === undefined) {
      addToGroup("parent:v3", "Parent", "Parent only in V3");
    } else if (b.parent === undefined) {
      addToGroup("parent:v2", "Parent", "Parent only in V2");
    } else {
      addToGroup("parent:different", "Parent", "Different parent");
    }
  }

  if (compareProperties) {
    const bProperties = new Set(b.properties);
    const onlyA = a.properties.filter((name) => !bProperties.delete(name));
    pushList(lines, "Properties only in V2", onlyA);
    pushList(lines, "Properties only in V3", [...bProperties]);
    // One group per property and side: the same property missing on many elements is usually one cause
    onlyA.forEach((name) => addToGroup(`property:v2:${name}`, "Properties", `${name} only in V2`));
    bProperties.forEach((name) => addToGroup(`property:v3:${name}`, "Properties", `${name} only in V3`));
  }

  return lines;
}

function pushList(lines: string[], title: string, names: string[]): void {
  if (names.length === 0) {
    return;
  }

  const listed = names.slice(0, maxListedProperties).join(", ");
  const more = names.length > maxListedProperties ? `, and ${names.length - maxListedProperties} more` : "";
  lines.push(`${title} (${names.length}): ${listed}${more}`);
}

function opcodeName(opcode: number): string {
  return opcodeNames[opcode] ?? `unknown (${opcode})`;
}

function typeOfChangeNames(type: number): string {
  const names = typeOfChangeFlags.filter(([flag]) => (type & flag) !== 0).map(([, name]) => name);
  const unknown = type & ~63;
  if (unknown !== 0) {
    names.push(`unknown (${unknown})`);
  }

  return names.join(", ");
}
