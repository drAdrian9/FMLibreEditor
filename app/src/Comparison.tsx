// What puts players into a comparison and opens it: the Compare button in the header of a player's profile, and the
// tray under the player list with the players picked so far (see `useComparison`).

import { useEffect, useRef, useState } from "react";
import { call } from "./api";
import { ComparisonDialog } from "./ComparisonDialog";
import { comparisonText as text, positionLabel } from "./labels";
import { Picker, type Suggestion } from "./Suggest";
import type { PlayerSummary } from "./types";
import { MAX_COMPARED, type ComparedPlayer, type Comparison } from "./useComparison";

/**
 * The Compare button of a player's profile: it puts the player into the comparison, or takes them out again. A full
 * comparison takes no one more; the button then says so in its hover text. It is `aria-disabled` rather than disabled,
 * so that it stays on the Tab order and the explanation can be read out.
 */
export function CompareToggle({ comparison, player }: { comparison: Comparison; player: ComparedPlayer }) {
  const included = comparison.has(player.uid);
  const blocked = !included && comparison.full;
  return (
    <button
      type="button"
      className="compare-toggle"
      aria-pressed={included}
      aria-disabled={blocked || undefined}
      data-tip={included ? text.remove : blocked ? text.full(MAX_COMPARED) : text.add}
      onClick={() => {
        if (!blocked) {
          comparison.toggle(player);
        }
      }}
    >
      {text.compare}
    </button>
  );
}

/** Where focus goes when the control that has it goes away with the player or the tray: the search box of the list. */
const searchBoxOf = (tray: HTMLElement) => tray.closest(".players")?.querySelector<HTMLElement>(".search input");

/**
 * The slim tray under the player list: a chip for each player picked (with a × to take them out), Clear, and the
 * Compare button that opens the comparison. There is nothing of it while no one is picked.
 */
export function ComparisonTray({ comparison }: { comparison: Comparison }) {
  const { players, remove, clear } = comparison;
  // Whether the dialog is up: it shows the players picked, and follows one of the user's added to them there.
  const [open, setOpen] = useState(false);
  const opened = open ? players : null;
  const tray = useRef<HTMLElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Once the dialog is gone, focus goes back to the button that opened it. Doing it earlier, with the dialog still up,
  // would only make the dialog take focus back.
  useEffect(() => {
    if (wasOpen.current && opened === null) {
      openButton.current?.focus();
    }
    wasOpen.current = opened !== null;
  }, [opened]);

  if (players.length === 0) {
    return null;
  }

  /** Keyboard focus is not lost with the chip: it moves first to the next one, or to the last, or off the tray. */
  const removeAt = (index: number) => {
    const box = tray.current;
    if (box?.contains(document.activeElement)) {
      const buttons = Array.from(box.querySelectorAll<HTMLElement>(".compare-chip button"));
      (buttons[index + 1] ?? buttons[index - 1] ?? searchBoxOf(box))?.focus();
    }
    remove(players[index].uid);
  };

  const clearAll = () => {
    const box = tray.current;
    if (box?.contains(document.activeElement)) {
      searchBoxOf(box)?.focus();
    }
    clear();
  };

  return (
    <>
      <section ref={tray} className="compare-tray" aria-label={text.trayLabel}>
        <ul className="compare-chips">
          {players.map((player, index) => (
            <li key={player.uid} className="compare-chip">
              <span className="compare-chip-name" title={player.name}>
                {player.name}
              </span>
              <button
                type="button"
                className="icon-button"
                aria-label={text.removePlayer(player.name)}
                title={text.removePlayer(player.name)}
                onClick={() => removeAt(index)}
              >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="m5 5 10 10M15 5 5 15" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
        <AddMyPlayer comparison={comparison} />
        <button type="button" className="compare-clear" onClick={clearAll}>
          {text.clear}
        </button>
        {/* One player is no comparison yet: the button is plain until there are two, but the dialog says why. */}
        <button
          ref={openButton}
          type="button"
          className={players.length >= 2 ? "primary compare-open" : "compare-open"}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          {text.open(players.length)}
        </button>
      </section>
      {opened && (
        <ComparisonDialog
          players={opened}
          onClose={() => setOpen(false)}
          extra={<AddMyPlayer comparison={comparison} />}
        />
      )}
    </>
  );
}

/**
 * A picker of the players of the club the user manages, the best first: one picked joins the comparison, so a player
 * of another club can be set beside one's own without going to My club and back. Nothing while the comparison is full,
 * or while the user runs no club.
 */
function AddMyPlayer({ comparison }: { comparison: Comparison }) {
  const [mine, setMine] = useState<PlayerSummary[] | null>(null);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    let alive = true;
    call<PlayerSummary[]>("my_players").then(
      (found) => alive && setMine(found),
      () => alive && setMine([]),
    );
    return () => {
      alive = false;
    };
  }, []);

  if (comparison.full || !mine || mine.length === 0) {
    return null;
  }
  if (!picking) {
    return (
      <button type="button" className="compare-add-mine" title={text.addMineLabel} onClick={() => setPicking(true)}>
        {text.addMine}
      </button>
    );
  }
  const options: Suggestion[] = mine
    .filter((player) => !comparison.has(player.uid))
    .map((player) => ({
      value: String(player.uid),
      label: player.name,
      hint: [player.positions.map(positionLabel).join(", "), `CA ${player.currentAbility}`, player.age && `${player.age}`]
        .filter(Boolean)
        .join(" · "),
    }));
  return (
    <span
      className="compare-add-mine-picker"
      // Focus gone elsewhere without a pick: back to the button.
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setPicking(false);
        }
      }}
    >
      <Picker
        label={text.addMineLabel}
        value=""
        options={options}
        placeholder={text.addMinePlaceholder}
        autoFocus
        onChange={(value) => {
          const player = mine.find((one) => String(one.uid) === value);
          if (player) {
            comparison.toggle({ uid: player.uid, name: player.name });
          }
          setPicking(false);
        }}
      />
    </span>
  );
}
