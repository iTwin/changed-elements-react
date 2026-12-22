/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { render, waitFor } from "@testing-library/react";
import { useEffect, type ReactElement } from "react";
import { describe, expect, it } from "vitest";

import { useQueue } from "../NamedVersionSelector/useQueue.js";

describe("useQueue", () => {
  it("uses the latest callback for items added by child effects in the same commit", async () => {
    const seen: string[] = [];

    function Child(props: { addItem: (item: string) => { cancel: () => void; }; }): ReactElement {
      const { addItem } = props;
      useEffect(() => {
        const { cancel } = addItem("item");
        return () => cancel();
      }, [addItem]);
      return <></>;
    }

    function Parent(props: { data?: string; }): ReactElement {
      const { addItem } = useQueue(async (item: string) => {
        seen.push(`${item}:${props.data}`);
      });
      return <>{props.data && <Child addItem={addItem} />}</>;
    }

    const { rerender } = render(<Parent />);
    rerender(<Parent data="loaded" />);

    await waitFor(() => expect(seen).toEqual(["item:loaded"]));
  });
});
