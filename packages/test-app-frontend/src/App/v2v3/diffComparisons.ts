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
  onlyV2: number;
  onlyV3: number;
  /** Elements that both report, with different content. */
  differing: number;
  /** Remarks about the comparison as a whole. */
  notes: string[];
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
  const diff: ComparisonDiff = { differences: new Map(), onlyInOne: new Set(), onlyV2: 0, onlyV3: 0, differing: 0, notes: [] };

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

  const v3Elements = new Map(v3.elements.map((element) => [element.id, element]));
  for (const a of v2.elements) {
    const b = v3Elements.get(a.id);
    if (b === undefined) {
      diff.differences.set(a.id, ["Not reported by V3"]);
      diff.onlyInOne.add(a.id);
      diff.onlyV2 += 1;
      continue;
    }

    v3Elements.delete(a.id);
    const lines = diffElements(a, b, compareProperties);
    if (lines.length > 0) {
      diff.differences.set(a.id, lines);
      diff.differing += 1;
    }
  }

  for (const id of v3Elements.keys()) {
    diff.differences.set(id, ["Not reported by V2"]);
    diff.onlyInOne.add(id);
    diff.onlyV3 += 1;
  }

  return diff;
}

function diffElements(a: ElementDigest, b: ElementDigest, compareProperties: boolean): string[] {
  const lines: string[] = [];
  if (a.opcode !== b.opcode) {
    lines.push(`Change: V2 = ${opcodeName(a.opcode)}, V3 = ${opcodeName(b.opcode)}`);
  }

  if (a.type !== b.type) {
    const onlyA = typeOfChangeNames(a.type & ~b.type);
    const onlyB = typeOfChangeNames(b.type & ~a.type);
    lines.push(
      "Type of change: "
      + [onlyA && `only V2 has ${onlyA}`, onlyB && `only V3 has ${onlyB}`].filter(Boolean).join("; "),
    );
  }

  if (a.modelId !== b.modelId) {
    lines.push(`Model: V2 = ${a.modelId ?? "none"}, V3 = ${b.modelId ?? "none"}`);
  }

  if (a.parent !== b.parent) {
    lines.push(`Parent: V2 = ${a.parent ?? "none"}, V3 = ${b.parent ?? "none"}`);
  }

  if (compareProperties) {
    const bProperties = new Set(b.properties);
    pushList(lines, "Properties only in V2", a.properties.filter((name) => !bProperties.delete(name)));
    pushList(lines, "Properties only in V3", [...bProperties]);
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
