/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { CheckpointConnection, IModelApp, NoRenderApp, type IModelConnection } from "@itwin/core-frontend";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { VersionCompareManager } from "../api/VersionCompareManager.js";

type OpenAlongside = <T>(
  iTwinId: string,
  iModelId: string,
  changesetId: string,
  work: () => Promise<T>,
) => Promise<[IModelConnection, T]>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("VersionCompareManager target iModel overlap", () => {
  let openAlongside: OpenAlongside;

  beforeAll(async () => {
    await NoRenderApp.startup();
    const manager = new VersionCompareManager({ createVisualizationHandler: vi.fn() } as never);
    openAlongside = (manager as unknown as { _openTargetIModelAlongside: OpenAlongside; })
      ._openTargetIModelAlongside.bind(manager);
  });

  afterAll(async () => {
    await IModelApp.shutdown();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens the target iModel while work is still pending", async () => {
    const target = { close: vi.fn() } as unknown as IModelConnection;
    const openRemote = vi.spyOn(CheckpointConnection, "openRemote").mockResolvedValue(target as CheckpointConnection);
    const work = deferred<string>();

    const result = openAlongside("iTwin", "iModel", "cs", () => work.promise);
    await Promise.resolve();
    expect(openRemote).toHaveBeenCalledOnce();

    work.resolve("done");
    expect(await result).toEqual([target, "done"]);
    expect(target.close).not.toHaveBeenCalled();
  });

  it("closes the opened target iModel when work fails", async () => {
    const target = { close: vi.fn(async () => undefined) } as unknown as IModelConnection;
    vi.spyOn(CheckpointConnection, "openRemote").mockResolvedValue(target as CheckpointConnection);

    await expect(openAlongside("iTwin", "iModel", "cs", async () => {
      throw new Error("work failed");
    })).rejects.toThrow("work failed");
    expect(target.close).toHaveBeenCalledOnce();
  });

  it("reports the target open failure when both fail", async () => {
    vi.spyOn(CheckpointConnection, "openRemote").mockRejectedValue(new Error("open failed"));

    await expect(openAlongside("iTwin", "iModel", "cs", async () => {
      throw new Error("work failed");
    })).rejects.toThrow("open failed");
  });
});
