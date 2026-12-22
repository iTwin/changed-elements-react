/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { DbOpcode, ObservableMap } from "@itwin/core-bentley";
import { DisplayStyleSettings, SubCategoryOverride } from "@itwin/core-common";
import { FeatureSymbology, PerModelCategoryVisibility } from "@itwin/core-frontend";
import { describe, expect, it, vi } from "vitest";

import { Provider } from "../api/VersionCompareTiles.js";
import { mockChangedElementEntry } from "./TestUtilities.js";

describe("VersionCompareTiles Provider", () => {
  const fakeViewport = {
    view: { is3d: () => false, clone: () => ({ getViewedModel: () => undefined }) },
    onViewportChanged: { addListener: () => () => { } },
    addTiledGraphicsProvider() { },
    addFeatureOverrideProvider() { },
    isFadeOutActive: false,
    invalidateScene() { },
    setFeatureOverrideProviderChanged() { },
  };

  const entries = [
    mockChangedElementEntry("0x1", DbOpcode.Insert),
    mockChangedElementEntry("0x2", DbOpcode.Update),
    mockChangedElementEntry("0x3", DbOpcode.Delete),
  ];

  const makeSelectors = (models: Set<string>, categories: Set<string>) => ({
    modelSelector: {
      models,
      has: (id: string) => models.has(id),
      addModels: (ids: string[]) => ids.forEach((id) => models.add(id)),
      dropModels: (ids: string[]) => ids.forEach((id) => models.delete(id)),
    },
    categorySelector: {
      categories,
      has: (id: string) => categories.has(id),
      addCategories: (ids: string[]) => ids.forEach((id) => categories.add(id)),
      dropCategories: (ids: string[]) => ids.forEach((id) => categories.delete(id)),
    },
  });

  const makeProvider = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const provider: any = new Provider(fakeViewport as never, {} as never, entries, {
      wantModified: true, hideUnchanged: false, hideRemoved: false, hideModified: false,
    });
    // FeatureSymbology.Overrides(undefined) yields empty overrides; avoids needing a real view state
    provider.viewport = undefined;
    return provider;
  };

  it("colors visible inserted/updated elements and hidden elements from the cached partition", () => {
    const provider = makeProvider();
    provider.hiddenChangedElems = [mockChangedElementEntry("0x9", DbOpcode.Update)];
    const overrides = new FeatureSymbology.Overrides();
    provider.addFeatureOverrides(overrides);

    expect(overrides.getElementOverridesById("0x1")).toBeDefined();
    expect(overrides.getElementOverridesById("0x2")).toBeDefined();
    expect(overrides.getElementOverridesById("0x9")).toBeDefined();
    expect(overrides.getElementOverridesById("0x3")).toBeUndefined();

    provider.visibleChangedElems = [mockChangedElementEntry("0x7", DbOpcode.Insert)];
    const afterChange = new FeatureSymbology.Overrides();
    provider.addFeatureOverrides(afterChange);
    expect(afterChange.getElementOverridesById("0x7")).toBeDefined();
    expect(afterChange.getElementOverridesById("0x1")).toBeUndefined();
  });

  it("builds the secondary iModel overrides once per invalidation", () => {
    const provider = makeProvider();
    const initSpy = vi.spyOn(provider, "initOverrides");

    const first = provider.secondaryIModelOverrides;
    expect(first.getElementOverridesById("0x3")).toBeDefined();
    expect(first.getElementOverridesById("0x2")).toBeDefined();
    expect(provider.secondaryIModelOverrides).toBe(first);
    expect(initSpy).toHaveBeenCalledTimes(1);

    provider.viewport = fakeViewport;
    provider.updateOptions({ wantModified: true, hideUnchanged: false, hideRemoved: true, hideModified: false });
    provider.updateOptions({ wantModified: true, hideUnchanged: false, hideRemoved: true, hideModified: true });
    provider.viewport = undefined;
    expect(initSpy).toHaveBeenCalledTimes(1);

    const rebuilt = provider.secondaryIModelOverrides;
    expect(rebuilt).not.toBe(first);
    expect(rebuilt.getElementOverridesById("0x3")).toBeUndefined();
    expect(rebuilt.getElementOverridesById("0x2")).toBeUndefined();
    expect(initSpy).toHaveBeenCalledTimes(2);
  });

  it("honors externally assigned secondary iModel overrides", () => {
    const provider = makeProvider();
    const custom = new FeatureSymbology.Overrides();
    provider.secondaryIModelOverrides = custom;
    expect(provider.secondaryIModelOverrides).toBe(custom);
  });

  it("draws only the visible changed elements from the secondary iModel", () => {
    const provider = makeProvider();

    // Deleted and modified elements are drawn together; neither replaces the other
    const both = provider.secondaryIModelOverrides;
    expect(both.isAlwaysDrawnExclusive).toBe(true);
    expect(both.alwaysDrawn.hasId("0x3")).toBe(true);
    expect(both.alwaysDrawn.hasId("0x2")).toBe(true);

    // With removed and modified elements hidden, nothing from the secondary iModel is drawn
    provider.viewport = fakeViewport;
    provider.updateOptions({ wantModified: false, hideUnchanged: false, hideRemoved: true, hideModified: false });
    provider.viewport = undefined;
    const none = provider.secondaryIModelOverrides;
    expect(none.isAlwaysDrawnExclusive).toBe(true);
    expect(none.alwaysDrawn.isEmpty).toBe(true);
  });

  it("draws the target iModel through proxy tile trees unless linked iModels are wanted", () => {
    const link = vi.fn();
    const view = {
      is3d: () => true,
      isSpatialView: () => true,
      addViewedModel: vi.fn(),
      categorySelector: { addCategories: vi.fn() },
      iModelRefs: { link },
    };
    new Provider({ ...fakeViewport, view } as never, {} as never, entries, undefined, new Set(["0xm2"]), new Set(["0xc2"]));

    expect(link).not.toHaveBeenCalled();
    expect(view.addViewedModel).toHaveBeenCalledWith("0xm2");
  });

  it("links the target iModel to spatial views and mirrors the primary model/category visibility", () => {
    const viewedModels = new Set(["0xm1", "0xm2"]);
    const viewedCategories = new Set(["0xc1"]);
    type PerModelEntry = { modelId: string; categoryId: string; visible: boolean; };
    const primaryPerModel: PerModelEntry[] = [{ modelId: "0xm2", categoryId: "0xc1", visible: false }];
    const linkedPerModel = {
      entries: [] as PerModelEntry[],
      clearOverrides: vi.fn(() => { linkedPerModel.entries = []; }),
      setOverride: (modelId: string, categoryId: string, override: PerModelCategoryVisibility.Override) => {
        linkedPerModel.entries.push({ modelId, categoryId, visible: override === PerModelCategoryVisibility.Override.Show });
      },
      [Symbol.iterator]: () => linkedPerModel.entries[Symbol.iterator](),
    };
    const hidden = SubCategoryOverride.fromJSON({ invisible: true });
    const style = { settings: new DisplayStyleSettings({}) };
    style.settings.subCategoryOverrides.set("0xs1", hidden);
    const linkedSubCategories = new ObservableMap([["0xs9", hidden]]);
    const linkedRef = {
      viewedModels: new Set<string>(),
      viewedCategories: new Set<string>(),
      perModelCategoryVisibility: linkedPerModel,
      subCategoryOverrides: linkedSubCategories,
      featureOverrideProviders: new Set(),
      invalidateSymbologyOverrides: vi.fn(),
      parent: { unlink: vi.fn() },
    };
    const link = vi.fn((args: { viewedModels: Iterable<string>; viewedCategories: Iterable<string>; }) => {
      linkedRef.viewedModels = new Set(args.viewedModels);
      linkedRef.viewedCategories = new Set(args.viewedCategories);
      return linkedRef;
    });
    const view = {
      is3d: () => true,
      isSpatialView: () => true,
      ...makeSelectors(viewedModels, viewedCategories),
      iModelRefs: { link },
      displayStyle: style,
    };
    let onChanged: (vp: unknown, flags: object) => void = () => { };
    const vp = {
      ...fakeViewport,
      view,
      onViewportChanged: { addListener: (fn: typeof onChanged) => { onChanged = fn; return () => { }; } },
      primaryIModelRef: { perModelCategoryVisibility: { [Symbol.iterator]: () => primaryPerModel[Symbol.iterator]() } },
      dropFeatureOverrideProvider() { },
      dropTiledGraphicsProvider() { },
    };
    const target = { id: "target" };

    const options = { hideUnchanged: false, hideRemoved: false, hideModified: false, wantLinkedIModels: true };
    // 0xm2/0xc1 exist in both versions and are shown, 0xm4/0xc5 exist in both and are hidden, 0xm3/0xc2 are target-only
    const provider = new Provider(
      vp as never, target as never, entries, options, new Set(["0xm2", "0xm3", "0xm4"]), new Set(["0xc1", "0xc2", "0xc5"]),
      undefined, undefined, { models: ["0xm3"], categories: ["0xc2"] },
    );

    expect(link).toHaveBeenCalledOnce();
    expect(link.mock.calls[0][0]).toMatchObject({ iModel: target });
    // Only the target-only ids are added to the view: hidden shared models/categories stay hidden in both versions
    expect([...viewedModels]).toEqual(["0xm1", "0xm2", "0xm3"]);
    expect([...viewedCategories]).toEqual(["0xc1", "0xc2"]);
    expect([...linkedRef.viewedModels]).toEqual(["0xm2", "0xm3"]);
    expect([...linkedRef.viewedCategories]).toEqual(["0xc1", "0xc2"]);
    expect(linkedRef.featureOverrideProviders.size).toBe(1);

    // Hiding a model/category in the primary view hides it in the linked iModel too
    viewedModels.delete("0xm3");
    viewedCategories.delete("0xc2");
    onChanged(vp, { viewedModels: true, viewedCategories: true });
    expect([...linkedRef.viewedModels]).toEqual(["0xm2"]);
    expect([...linkedRef.viewedCategories]).toEqual(["0xc1"]);

    // Per-model category visibility is copied on link and kept in sync, without rewriting unchanged overrides
    expect(linkedPerModel.entries).toEqual(primaryPerModel);
    primaryPerModel.push({ modelId: "0xm3", categoryId: "0xc2", visible: true });
    onChanged(vp, { viewedCategoriesPerModel: true });
    expect(linkedPerModel.entries).toEqual(primaryPerModel);
    linkedPerModel.clearOverrides.mockClear();
    onChanged(vp, { viewedCategoriesPerModel: true });
    expect(linkedPerModel.clearOverrides).not.toHaveBeenCalled();

    // Subcategory overrides are copied on link (dropping stale ones), then each change is forwarded
    expect([...linkedSubCategories]).toEqual([["0xs1", hidden]]);
    style.settings.subCategoryOverrides.delete("0xs1");
    style.settings.subCategoryOverrides.set("0xs2", hidden);
    expect([...linkedSubCategories]).toEqual([["0xs2", hidden]]);
    const setAll = vi.spyOn(linkedSubCategories, "setAll");
    onChanged(vp, { displayStyle: true });
    expect(setAll).not.toHaveBeenCalled();

    // Replacing the display style copies the new style's overrides and stops following the old one
    const oldSettings = style.settings;
    style.settings = new DisplayStyleSettings({});
    style.settings.subCategoryOverrides.set("0xs3", hidden);
    onChanged(vp, { displayStyle: true });
    expect([...linkedSubCategories]).toEqual([["0xs3", hidden]]);
    oldSettings.subCategoryOverrides.set("0xs4", hidden);
    expect(linkedSubCategories.has("0xs4")).toBe(false);

    provider.updateOptions(undefined);
    expect(linkedRef.invalidateSymbologyOverrides).toHaveBeenCalled();

    provider.dispose();
    expect(linkedRef.parent.unlink).toHaveBeenCalledWith(linkedRef);
    style.settings.subCategoryOverrides.set("0xs5", hidden);
    expect(linkedSubCategories.has("0xs5")).toBe(false);
  });

  it("re-adds only target-only ids when the view changes and removes them on dispose", () => {
    const makeView = (models: string[], categories: string[]) => {
      const viewedModels = new Set(models);
      const viewedCategories = new Set(categories);
      const iModelRefs = {
        link: vi.fn((args: { viewedModels: Iterable<string>; viewedCategories: Iterable<string>; }) => ({
          viewedModels: new Set(args.viewedModels),
          viewedCategories: new Set(args.viewedCategories),
          perModelCategoryVisibility: [],
          subCategoryOverrides: new ObservableMap(),
          featureOverrideProviders: new Set(),
          invalidateSymbologyOverrides: vi.fn(),
          parent: iModelRefs,
        })),
        unlink: vi.fn(),
      };
      return {
        viewedModels,
        viewedCategories,
        is3d: () => true,
        isSpatialView: () => true,
        ...makeSelectors(viewedModels, viewedCategories),
        iModelRefs,
        displayStyle: { settings: new DisplayStyleSettings({}) },
      };
    };
    let onChanged: (vp: unknown, flags: object) => void = () => { };
    const vp = {
      ...fakeViewport,
      view: makeView(["0xm2"], ["0xc1"]),
      onViewportChanged: { addListener: (fn: typeof onChanged) => { onChanged = fn; return () => { }; } },
      primaryIModelRef: { perModelCategoryVisibility: [] },
      dropFeatureOverrideProvider() { },
      dropTiledGraphicsProvider() { },
    };
    const options = { hideUnchanged: false, hideRemoved: false, hideModified: false, wantLinkedIModels: true };
    const provider = new Provider(
      vp as never, {} as never, entries, options, new Set(["0xm2", "0xm3"]), new Set(["0xc1", "0xc2"]),
      undefined, undefined, { models: ["0xm3"], categories: ["0xc2"] },
    );
    const firstView = vp.view;
    expect([...firstView.viewedModels]).toEqual(["0xm2", "0xm3"]);

    // Applying a saved view that hides the shared model: it stays hidden, and the target-only ids move to the new view
    vp.view = makeView(["0xm1"], ["0xc1"]);
    onChanged(vp, { viewState: true });
    expect(firstView.iModelRefs.unlink).toHaveBeenCalledOnce();
    expect([...firstView.viewedModels]).toEqual(["0xm2"]);
    expect([...firstView.viewedCategories]).toEqual(["0xc1"]);
    expect([...vp.view.viewedModels]).toEqual(["0xm1", "0xm3"]);
    expect([...vp.view.viewedCategories]).toEqual(["0xc1", "0xc2"]);
    const linkedRef = vp.view.iModelRefs.link.mock.results[0].value;
    expect([...linkedRef.viewedModels]).toEqual(["0xm3"]);

    provider.dispose();
    expect(vp.view.iModelRefs.unlink).toHaveBeenCalledWith(linkedRef);
    expect([...vp.view.viewedModels]).toEqual(["0xm1"]);
    expect([...vp.view.viewedCategories]).toEqual(["0xc1"]);
  });

  it("snapshots visibleChangedElems on assignment so later edits to the source array have no effect", () => {
    const provider = makeProvider();
    const source = [...entries];
    provider.visibleChangedElems = source;
    source.push(mockChangedElementEntry("0x8", DbOpcode.Insert));
    source.splice(0, 1);
    const overrides = new FeatureSymbology.Overrides();
    provider.addFeatureOverrides(overrides);
    expect(overrides.getElementOverridesById("0x8")).toBeUndefined();
    expect(overrides.getElementOverridesById("0x1")).toBeDefined();
    expect(provider.visibleChangedElems.map((e: { id: string; }) => e.id)).toEqual(["0x1", "0x2", "0x3"]);
  });
});
