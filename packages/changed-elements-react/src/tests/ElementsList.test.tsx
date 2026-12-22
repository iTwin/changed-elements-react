/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import type { TreeNodeItem } from "@itwin/components-react";
import { BeEvent } from "@itwin/core-bentley";
import { act, render, waitFor } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ElementsList } from "../widgets/ElementsList.js";

vi.mock("@itwin/presentation-frontend", () => ({
  Presentation: { selection: { selectionChange: new BeEvent() } },
}));
vi.mock("../widgets/ElementNodeComponent.js", () => ({
  ElementNodeComponent: (props: { id: string; }) => <div>{props.id}</div>,
}));

describe("ElementsList", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class {
      constructor(private _callback: ResizeObserverCallback) { }
      public observe() {
        this._callback([{ contentRect: { width: 300, height: 300 } } as ResizeObserverEntry], this as never);
      }
      public disconnect() { }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ["the same rendered range", ["child"]],
    ["a different rendered range", ["child1", "child2", "child3"]],
  ])("loads unloaded nodes once when they replace a list with %s", async (_, childIds) => {
    const loaded = new Set(["model"]);
    const loadNodes = vi.fn(async (nodes: TreeNodeItem[]) => {
      await Promise.resolve();
      nodes.forEach((node) => loaded.add(node.id));
    });
    const nodesReloaded = new BeEvent<() => void>();
    let inspect = () => { };

    function Host(): ReactElement {
      const [nodes, setNodes] = useState<TreeNodeItem[]>([{ id: "model" } as TreeNodeItem]);
      inspect = () => {
        // Mirrors the inspector: setState followed by the reload event in the same batch
        setNodes(childIds.map((id) => ({ id }) as TreeNodeItem));
        nodesReloaded.raiseEvent();
      };
      return (
        <ElementsList
          nodes={nodes}
          loadNodes={loadNodes}
          isLoaded={(node) => loaded.has(node.id)}
          emptyMessage=""
          isVisible={() => true}
          toggleVisibility={() => { }}
          onInspect={async () => { }}
          onNodeClick={() => { }}
          onPropertyCompare={() => { }}
          isSelected={() => false}
          hasChildren={() => false}
          nodesReloaded={nodesReloaded}
        />
      );
    }

    render(<Host />);
    expect(loadNodes).not.toHaveBeenCalled();

    await act(async () => {
      await Promise.resolve();
      inspect();
    });

    await waitFor(() => expect(loadNodes).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(loadNodes).toHaveBeenCalledTimes(1);
    expect(loadNodes.mock.calls[0][0].map((node) => node.id)).toEqual(childIds);
  });
});
