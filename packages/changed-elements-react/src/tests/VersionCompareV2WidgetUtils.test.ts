/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { IModelApp, NoRenderApp, type IModelConnection } from "@itwin/core-frontend";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { IComparisonJobClient } from "../clients/IComparisonJobClient.js";
import type { IModelsClient, NamedVersion } from "../clients/iModelsClient.js";
import { runManagerStartComparisonV2 } from "../widgets/comparisonJobWidget/common/versionCompareV2WidgetUtils.js";

const managerMock = vi.hoisted(() => ({
  isComparing: false,
  stopComparison: vi.fn(),
  startComparisonV2: vi.fn(),
  startDirectComparison: vi.fn(),
}));

vi.mock("../api/VersionCompare.js", () => ({
  VersionCompare: { manager: managerMock, changesProvider: undefined },
}));

const namedVersion = (changesetId: string, changesetIndex: number) =>
  ({ id: changesetId, displayName: changesetId, changesetId, changesetIndex }) as NamedVersion;

describe("runManagerStartComparisonV2", () => {
  let iModelsClient: { getChangeset: ReturnType<typeof vi.fn>; getChangesets: ReturnType<typeof vi.fn>; };

  beforeAll(async () => {
    await NoRenderApp.startup();
  });

  afterAll(async () => {
    await IModelApp.shutdown();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    iModelsClient = {
      getChangeset: vi.fn(async () => ({ id: "resolvedTarget" })),
      getChangesets: vi.fn(),
    };
  });

  const run = (getComparisonJobResult: () => Promise<unknown>) => runManagerStartComparisonV2({
    comparisonJob: {} as never,
    comparisonJobClient: { getComparisonJobResult } as unknown as IComparisonJobClient,
    iModelConnection: { iModelId: "iModel" } as IModelConnection,
    currentVersion: namedVersion("current", 10),
    targetVersion: namedVersion("target", 5),
    iModelsClient: iModelsClient as unknown as IModelsClient,
  });

  it("resolves the target changeset once by index and passes the pending job result to the manager", async () => {
    let resolveResult!: (value: unknown) => void;
    const jobResult = new Promise((resolve) => resolveResult = resolve);
    managerMock.startComparisonV2.mockImplementation(async (_iModel, _current, target, changedElements) => {
      expect(target).toMatchObject({ changesetId: "resolvedTarget", changesetIndex: 4 });
      resolveResult({ changedElements: { propertiesOmitted: false } });
      expect(await changedElements).toEqual([{ propertiesOmitted: false }]);
      return true;
    });

    expect(await run(() => jobResult)).toBe(true);
    expect(iModelsClient.getChangeset).toHaveBeenCalledExactlyOnceWith({ iModelId: "iModel", changesetId: "4" });
    expect(iModelsClient.getChangesets).not.toHaveBeenCalled();
  });

  it("returns false when the comparison job result cannot be downloaded", async () => {
    managerMock.startComparisonV2.mockImplementation(async (_iModel, _current, _target, changedElements) => {
      await changedElements.catch(() => undefined);
      return false;
    });

    expect(await run(async () => { throw new Error("download failed"); })).toBe(false);
  });
});
