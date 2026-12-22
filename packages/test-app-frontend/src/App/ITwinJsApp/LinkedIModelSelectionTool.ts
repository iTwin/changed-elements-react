/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import type { Id64Arg } from "@itwin/core-bentley";
import { IModelConnection, SelectionProcessing, SelectionTool, type IModelDisplayReference } from "@itwin/core-frontend";

/**
 * Selection tool that can also locate and select elements displayed from linked iModels, e.g. the deleted elements that
 * version compare shows from the target iModel when `wantLinkedIModels` is enabled. Each element is added to the
 * selection set of the iModel it belongs to.
 * shortcut: core 5.17 adds `ToolSettings.selectionToolAllowExternalIModels`, which makes this class unnecessary; switch to it once the test app is on 5.17.
 */
export class LinkedIModelSelectionTool extends SelectionTool {
  public static override async startTool(): Promise<boolean> {
    return new LinkedIModelSelectionTool().run();
  }

  protected override get allowExternalIModels(): boolean {
    return true;
  }

  protected override async processSelections(
    elementIds: ReadonlyMap<IModelDisplayReference, Id64Arg>,
    process: SelectionProcessing,
  ): Promise<boolean> {
    const byIModel = new Map<IModelConnection, Id64Arg>();
    for (const [ref, ids] of elementIds) {
      byIModel.set(ref.iModel, ids);
    }

    let changed = false;
    for (const [iModel, ids] of byIModel) {
      switch (process) {
        case SelectionProcessing.AddElementToSelection:
          changed = iModel.selectionSet.add(ids) || changed;
          break;
        case SelectionProcessing.RemoveElementFromSelection:
          changed = iModel.selectionSet.remove(ids) || changed;
          break;
        case SelectionProcessing.InvertElementInSelection:
          changed = iModel.selectionSet.invert(ids) || changed;
          break;
        case SelectionProcessing.ReplaceSelectionWithElement:
          iModel.selectionSet.replace(ids);
          changed = true;
          break;
        default:
          return false;
      }
    }

    // Replacing the selection in one iModel clears it in the others displayed by the view
    if (process === SelectionProcessing.ReplaceSelectionWithElement) {
      for (const iModel of this.iModels) {
        if (!byIModel.has(iModel) && iModel.selectionSet.isActive) {
          iModel.selectionSet.emptyAll();
          changed = true;
        }
      }
    }

    if (changed) {
      this.syncSelectionMode();
    }
    return changed;
  }
}
