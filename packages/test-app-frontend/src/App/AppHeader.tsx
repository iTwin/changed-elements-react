/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/
import { SvgDeveloper, SvgMoon, SvgSettings, SvgSun } from "@itwin/itwinui-icons-react";
import {
  Button, DropdownMenu, Header, HeaderLogo, IconButton, MenuDivider, MenuItem, Avatar, getUserColor
} from "@itwin/itwinui-react";
import { type ReactElement, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getApiMode, setApiMode, type ApiMode, type SplitOrientation } from "../settings.js";
import { useAppContext } from "./AppContext.js";
import { AuthorizationState, useAuthorization } from "./Authorization.js";
import { GetUserProfileResult, getUserProfile } from "./ITwinApi.js";

export function AppHeader(): ReactElement {
  const { state, signIn, signOut, authorizationClient } = useAuthorization();
  const navigate = useNavigate();

  const [user, setUser] = useState<UserProfile>();
  useEffect(
    () => {
      if (state !== AuthorizationState.SignedIn) {
        return;
      }

      let disposed = false;
      void (async () => {
        const profile = await getUserProfile({ authorizationClient });
        if (!disposed) {
          setUser(profile?.user);
        }
      })();

      return () => { disposed = true; };
    },
    [state, authorizationClient],
  );

  const UserIcon = (state === AuthorizationState.SignedIn && user !== undefined)
    ? () => <HeaderUserIcon profile={user} signOut={signOut} />
    : null;

  const actions = [
    <SettingsButton key="Settings" />,
    <ThemeButton key="Theme Toggle" />,
    <IconButton
      key="Repository"
      as="a"
      href="https://github.com/iTwin/changed-elements-react"
      title="Source code"
      styleType="borderless"
    >
      <GitHubLogo />
    </IconButton>,
    UserIcon && <UserIcon key="User Icon" />,
  ];

  if (state === AuthorizationState.SignedOut) {
    actions.push(<Button key="signin" styleType="borderless" onClick={signIn}>Sign In</Button>);
  }

  return (
    <Header
      appLogo={<HeaderLogo logo={<SvgDeveloper />} onClick={() => navigate("/")}>Changed Elements Test App</HeaderLogo>}
      actions={actions}
    />
  );
}

interface HeaderUserIconProps {
  profile: UserProfile | undefined;
  signOut: () => void;
}

type UserProfile = GetUserProfileResult["user"];

function HeaderUserIcon(props: HeaderUserIconProps): ReactElement | null {
  const { profile, signOut } = props;
  const preferredName = profile?.displayName || profile?.givenName;
  const initials = (profile?.givenName && profile?.surname)
    ? profile.givenName[0] + profile.surname[0]
    : (preferredName ?? "?").substring(0, 2);
  const displayName = preferredName ?? "Unknown Account";

  return (
    <DropdownMenu menuItems={() => [<MenuItem key="signout" onClick={signOut}>Sign Out</MenuItem>]}>
      <IconButton styleType="borderless" title="Account Actions">
        <Avatar title={displayName} abbreviation={initials} backgroundColor={getUserColor(displayName)} />
      </IconButton>
    </DropdownMenu>
  );
}

interface GitHubLogoProps {
  className?: string | undefined;
}

function GitHubLogo(props: GitHubLogoProps): ReactElement {
  return (
    <svg className={props.className} style={{ fill: "currentColor" }} viewBox="0 0 44 44">
      <path
        d="M21.998.009C9.85.009 0 9.859 0 22.009c0 9.72 6.303 17.966 15.045 20.876 1.101.202 1.502-.478 1.502-1.061 0
-.522-.019-1.906-.03-3.741-6.119 1.329-7.41-2.95-7.41-2.95-1-2.54-2.443-3.217-2.443-3.217-1.998-1.365.15-1.338.15-1.338
2.21.156 3.37 2.267 3.37 2.267 1.963 3.362 5.15 2.39 6.404 1.829.2-1.422.767-2.392 1.396-2.942C13.1 31.177 7.963 29.29
7.963 20.86c0-2.401.858-4.365 2.265-5.903-.227-.557-.982-2.793.215-5.823 0 0 1.847-.591 6.05 2.256a21.071 21.071 0 0 1
5.508-.74c1.868.008 3.75.252 5.507.74 4.2-2.847 6.044-2.256 6.044-2.256 1.2 3.03.446 5.266.219 5.823 1.41 1.538 2.262
3.502 2.262 5.903 0 8.452-5.144 10.312-10.045 10.856.79.68 1.493 2.022 1.493 4.074 0 2.94-.027 5.314-.027 6.035 0 .589
.396 1.273 1.513 1.059C37.702 39.967 44 31.727 44 22.01 44 9.859 34.149.009 21.998.009"
      />
    </svg>
  );
}

function ThemeButton(): ReactElement {
  const { theme, setTheme } = useAppContext();

  const handleClick = () => {
    setTheme(theme !== "dark" ? "dark" : "light");
  };

  return (
    <IconButton styleType="borderless" onClick={handleClick}>
      {theme !== "dark" ? <SvgMoon /> : <SvgSun />}
    </IconButton>
  );
}

const apiModes: Array<{ mode: ApiMode; label: string; sublabel: string; }> = [
  { mode: "v2", label: "V2 API", sublabel: "Comparison jobs" },
  { mode: "v3", label: "V3 API", sublabel: "Diff jobs" },
  { mode: "v2-vs-v3", label: "V2 vs V3", sublabel: "Both, in a split screen" },
];

const splitOrientations: Array<{ orientation: SplitOrientation; label: string; }> = [
  { orientation: "side-by-side", label: "Split side by side" },
  { orientation: "stacked", label: "Split stacked" },
];

function SettingsButton(): ReactElement {
  const { splitOrientation, setSplitOrientation } = useAppContext();
  const apiMode = getApiMode();

  const handleApiModeClick = (mode: ApiMode) => {
    if (mode !== apiMode) {
      setApiMode(mode);
      // The API version is wired into the viewer when it starts
      window.location.reload();
    }
  };

  return (
    <DropdownMenu
      menuItems={(close) => [
        ...apiModes.map(({ mode, label, sublabel }) => (
          <MenuItem key={mode} isSelected={mode === apiMode} sublabel={sublabel} onClick={() => handleApiModeClick(mode)}>
            {label}
          </MenuItem>
        )),
        <MenuDivider key="divider" />,
        ...splitOrientations.map(({ orientation, label }) => (
          <MenuItem
            key={orientation}
            isSelected={orientation === splitOrientation}
            disabled={apiMode !== "v2-vs-v3"}
            onClick={() => { setSplitOrientation(orientation); close(); }}
          >
            {label}
          </MenuItem>
        )),
      ]}
    >
      <IconButton styleType="borderless" label="Changed Elements API settings">
        <SvgSettings />
      </IconButton>
    </DropdownMenu>
  );
}