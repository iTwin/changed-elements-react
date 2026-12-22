/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { CompressedId64Set } from "@itwin/core-bentley";
import { Cartographic, QueryBinder, QueryParamType, type QueryOptions } from "@itwin/core-common";
import { BlankConnection, IModelApp, NoRenderApp } from "@itwin/core-frontend";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { ModelsCategoryCache } from "../api/ModelsCategoryCache.js";
import { mockChangedElementEntries } from "./TestUtilities.js";

// Appended to queried ids to tell mocked model ids apart from element ids; a hex digit so they remain valid Id64s
const MOCK_SUFFIX = "f";

const queryMockGenerator = (bindingPostfix = "") => {
  const func = async function* (
    _ecsql: string,
    params?: QueryBinder,
    _options?: QueryOptions,
  ): AsyncIterableIterator<any> {
    const array: any[] = [];
    const bindings = params?.serialize();
    if (bindings) {
      for (const val of Object.values(bindings)) {
        if (val?.type === QueryParamType.IdSet) {
          array.push(...CompressedId64Set.decompressSet(val.value));
        } else if (val?.value) {
          array.push(val.value);
        }
      }
    } else {
      array.push("0xF00D");
    }
    for (const value of array) {
      yield {
        catId: value + bindingPostfix,
        model: value + bindingPostfix,
        id: value,
      };
    }
  };
  return func;
};

describe("Models Category Cache Tests", () => {
  beforeAll(async () => {
    vi.mock("@itwin/core-frontend", async () => {
      const module = await vi.importActual<typeof import("@itwin/core-frontend")>("@itwin/core-frontend");
      const BlankConnection = {
        create: () => {
          const load = vi.fn();
          return {
            createQueryReader: queryMockGenerator(MOCK_SUFFIX),
            query: queryMockGenerator(MOCK_SUFFIX),
            models: { load },
            changeset: { id: "unknown" },
          };
        },
      };
      return { ...module, BlankConnection };
    });

    await NoRenderApp.startup();
  });

  afterAll(async () => {
    await IModelApp.shutdown();
    vi.restoreAllMocks();
  });

  it("Should load and maintain categories and models data", async () => {
    // Mock some entries
    const mockEntries = mockChangedElementEntries(300);
    const currentIModel = BlankConnection.create({ name: "", location: Cartographic.createZero(), extents: [] });
    const targetIModel = BlankConnection.create({ name: "", location: Cartographic.createZero(), extents: [] });
    // Test loading models category cache
    await ModelsCategoryCache.load(currentIModel, targetIModel, mockEntries);

    // The loading should have caused a models load on the target iModel to ensure visualization
    expect(targetIModel.models.load).toHaveBeenCalled();

    // We should have the resulting data defined
    const data = ModelsCategoryCache.getModelsCategoryData();
    expect(data).toBeDefined();
    expect(data?.categories).toBeDefined();
    expect(data?.deletedCategories).toBeDefined();
    expect(data?.deletedElementsModels).toBeDefined();
    expect(data?.updatedElementsModels).toBeDefined();

    // Test clearing
    ModelsCategoryCache.clear();
    const cleared = ModelsCategoryCache.getModelsCategoryData();
    expect(cleared).toBeUndefined();
  });

  it("Should restore cache when using different comparisons/changesets", async () => {
    // Mock iModel connections with query functions that return the bindings
    const currentIModel = BlankConnection.create({ name: "", location: Cartographic.createZero(), extents: [] });
    (currentIModel.changeset.id as unknown as string) = "changesetA";
    const targetIModel = BlankConnection.create({ name: "", location: Cartographic.createZero(), extents: [] });
    (targetIModel.changeset.id as unknown as string) = "changesetB";
    const targetIModel2 = BlankConnection.create({ name: "", location: Cartographic.createZero(), extents: [] });
    (targetIModel2.changeset.id as unknown as string) = "changesetC";

    // Mock some entries
    const mockEntries10 = mockChangedElementEntries(10);
    const mockEntries1 = mockChangedElementEntries(1);

    // Load current vs target with 10 mock entries
    await ModelsCategoryCache.load(currentIModel, targetIModel, mockEntries10);
    // The loading should have caused a models load on the target iModel to ensure visualization
    expect(targetIModel.models.load).toHaveBeenCalled();
    // We should have the resulting data defined
    const data = ModelsCategoryCache.getModelsCategoryData();
    expect(data).toBeDefined();
    expect(data?.categories).toBeDefined();
    expect(data?.deletedCategories).toBeDefined();
    expect(data?.deletedElementsModels).toBeDefined();
    expect(data?.updatedElementsModels).toBeDefined();
    // Since we are returning the binding array for entries,
    // we should have 10 model ids
    expect(data?.updatedElementsModels.size).toBe(mockEntries10.length);

    // Load against a "different" changeset with 1 mock entry
    await ModelsCategoryCache.load(currentIModel, targetIModel2, mockEntries1);
    // The loading should have caused a models load on the target iModel to ensure visualization
    expect(targetIModel2.models.load).toHaveBeenCalled();
    // We should have the resulting data defined
    const data2 = ModelsCategoryCache.getModelsCategoryData();
    expect(data2).toBeDefined();
    expect(data2?.categories).toBeDefined();
    expect(data2?.deletedCategories).toBeDefined();
    expect(data2?.deletedElementsModels).toBeDefined();
    expect(data2?.updatedElementsModels).toBeDefined();
    // Since we are returning the binding array for entries,
    // we should have 1 model id
    expect(data2?.updatedElementsModels.size).toBe(mockEntries1.length);
  });

  it("Should query target-side models of all updated elements in a single query", async () => {
    const currentIModel = BlankConnection.create({ name: "", location: Cartographic.createZero(), extents: [] });
    (currentIModel.changeset.id as unknown as string) = "changesetD";
    const targetIModel = BlankConnection.create({ name: "", location: Cartographic.createZero(), extents: [] });
    (targetIModel.changeset.id as unknown as string) = "changesetE";
    const querySpy = vi.spyOn(targetIModel, "createQueryReader");

    const entries = mockChangedElementEntries(3);
    // Change-data modelIds are current-side and must not stand in for the target-side model
    entries.forEach((entry, i) => (entry.modelId = `0xm${i}`));

    await ModelsCategoryCache.load(currentIModel, targetIModel, entries);

    const data = ModelsCategoryCache.getModelsCategoryData();
    expect(data?.updatedElementsModels).toEqual(new Set(entries.map((e) => `${e.id}${MOCK_SUFFIX}`)));
    const modelQueries = querySpy.mock.calls.filter(([ecsql]) => ecsql.includes("SELECT DISTINCT Model"));
    expect(modelQueries).toHaveLength(1);
  });

  it("Should report the changed elements' models that don't exist in the current iModel as deleted models", async () => {
    const currentIModel = BlankConnection.create({ name: "", location: Cartographic.createZero(), extents: [] });
    (currentIModel.changeset.id as unknown as string) = "changesetF";
    const targetIModel = BlankConnection.create({ name: "", location: Cartographic.createZero(), extents: [] });
    (targetIModel.changeset.id as unknown as string) = "changesetG";
    const entries = mockChangedElementEntries(3);
    // The target-side models are "<elementId>f"; only the first one still exists in the current iModel
    const existing = `${entries[0].id}${MOCK_SUFFIX}`;
    const defaultQuery = currentIModel.createQueryReader;
    currentIModel.createQueryReader = ((ecsql: string, ...args: never[]) => ecsql.includes("FROM BisCore.Model")
      ? (async function* () { yield { id: existing }; })()
      : defaultQuery(ecsql, ...args)) as never;

    await ModelsCategoryCache.load(currentIModel, targetIModel, entries);

    const data = ModelsCategoryCache.getModelsCategoryData();
    expect(data?.deletedModels).toEqual(new Set(entries.slice(1).map((e) => `${e.id}${MOCK_SUFFIX}`)));
  });
});
