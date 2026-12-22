/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import type { IModelConnection } from "@itwin/core-frontend";
import { render, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import type { IComparisonJobClient } from "../clients/IComparisonJobClient.js";
import type { IModelsClient, NamedVersion } from "../clients/iModelsClient.js";
import {
  useNamedVersionLoader, type NamedVersionLoaderState
} from "../widgets/comparisonJobWidget/hooks/useNamedVersionLoader.js";

describe("useNamedVersionLoader", () => {
  it("keeps the named version's own changeset and queries comparison jobs from the following changeset", async () => {
    const namedVersion = (changesetIndex: number): NamedVersion => ({
      id: `nv${changesetIndex}`,
      displayName: `V${changesetIndex}`,
      changesetId: `cs${changesetIndex}`,
      changesetIndex,
      description: "",
      createdDateTime: "",
    });
    const iModelsClient = {
      getNamedVersions: vi.fn(async ({ skip }: { skip?: number; }) => skip ? [] : [namedVersion(14), namedVersion(10)]),
      getChangeset: vi.fn(async ({ changesetId }: { changesetId: string; }) => ({ id: `cs${changesetId}` })),
    } as unknown as IModelsClient;
    const getComparisonJob = vi.fn(async () => { throw new Error("ComparisonNotFound"); });
    const comparisonJobClient = { getComparisonJob } as unknown as IComparisonJobClient;
    const iModel = {
      iTwinId: "itwin",
      iModelId: "imodel",
      changeset: { id: "cs14", index: 14 },
    } as unknown as IModelConnection;

    let state: NamedVersionLoaderState | undefined;
    function Loader(): ReactElement {
      useNamedVersionLoader(iModel, iModelsClient, comparisonJobClient, (newState) => { state = newState; }, () => []);
      return <></>;
    }
    render(<Loader />);

    await waitFor(() => expect(state?.namedVersions.entries).toHaveLength(1));
    const [entry] = state!.namedVersions.entries;
    expect(entry.version).toMatchObject({ changesetId: "cs10", changesetIndex: 10 });
    expect(entry.targetChangesetId).toBe("cs11");
    expect(getComparisonJob).toHaveBeenCalledWith(expect.objectContaining({ jobId: "cs11-cs14" }));
  });
});
