/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { ThemeType } from "@itwin/itwinui-react";
import { createContext, useContext } from "react";

import type { SplitOrientation } from "../settings.js";

export interface AppContext {
  theme: ThemeType;
  setTheme: (theme: ThemeType) => void;
  /** How the two panes of the "V2 vs V3" mode are laid out. */
  splitOrientation: SplitOrientation;
  setSplitOrientation: (orientation: SplitOrientation) => void;
}

export const appContext = createContext<AppContext>({
  theme: "os",
  setTheme: () => { },
  splitOrientation: "side-by-side",
  setSplitOrientation: () => { },
});

export function useAppContext(): AppContext {
  return useContext(appContext);
}
