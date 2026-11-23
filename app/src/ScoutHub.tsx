// The Scouting tab with this fork's Advisor in it: a switch on top between the Advisor (the whole squad at a glance:
// weak places for any team, local and foreign signings, staff, the best eleven and who is not ready) and upstream's
// Scouting (signings for one position and its roles, squad depth, players to let go). A place of the Advisor opens
// the Scouting for it, its position picked.

import { useState } from "react";
import { AdviceView } from "./AdviceView";
import { adviceText, scoutingText } from "./labels";
import { ScoutingBrowser } from "./ScoutingBrowser";
import type { FmDate } from "./types";

type Mode = "advice" | "scout";

export function ScoutHub({
  version,
  active,
  gameDate,
}: {
  version: number;
  active: boolean;
  /** The in-game date, for the scout reports. */
  gameDate: FmDate | null;
}) {
  const [mode, setMode] = useState<Mode>("advice");
  // The position the Advisor asked the Scouting for, with a count that tells one ask from the next.
  const [focus, setFocus] = useState<{
    position: string;
    inPossession?: string;
    outOfPossession?: string;
    nonce: number;
  } | null>(null);

  const className = ["workspace", "scout-hub", !active && "inactive"].filter(Boolean).join(" ");
  return (
    <div className={className} aria-hidden={!active || undefined}>
      <div className="profile-tabs hub-switch" role="tablist">
        {(["advice", "scout"] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            className="profile-tab"
            aria-selected={mode === id}
            onClick={() => setMode(id)}
          >
            {id === "advice" ? adviceText.nav : scoutingText.nav}
          </button>
        ))}
      </div>
      <div className="views hub-views">
        <AdviceView
          version={version}
          active={active && mode === "advice"}
          onScout={(position, inPossession, outOfPossession) => {
            setFocus((old) => ({ position, inPossession, outOfPossession, nonce: (old?.nonce ?? 0) + 1 }));
            setMode("scout");
          }}
        />
        <ScoutingBrowser version={version} active={active && mode === "scout"} gameDate={gameDate} focus={focus} />
      </div>
    </div>
  );
}
