// Development speed: the select that has each rise of current ability the game gives count several times over, for a
// player (his Development tab), a team (its squad tab) or the players of a nation (its national team's profile), and
// the (i) that says how it works. Nothing is written at once: while the app is connected, it adds to the next rises
// the game gives, up to the player's potential (see `set_development_speed`, and development.rs in the app).

import { useContext, useEffect, useState } from "react";
import { developmentSpeeds, setDevelopmentSpeed } from "./editing";
import { describeError } from "./format";
import { InfoTip } from "./InfoTip";
import { developmentText as text } from "./labels";
import { EditorContext } from "./useProfileEditing";

/** The speeds offered, the game's own pace first, as the app takes them. */
export const DEVELOPMENT_SPEEDS = [1, 2, 3, 5, 10] as const;

interface DevelopmentSpeedSelectProps {
  /** The speed shown: 1 for the game's own pace; null while those it covers have different speeds. */
  value: number | null;
  /** The words before it, where they are not "Development speed". */
  label?: string;
  /** Hover text. */
  title: string;
  /** Whether it can do nothing now, as while the game cannot be written to: it is disabled. */
  waiting: boolean;
  /** Whether a change is under way: it is only dimmed (aria-disabled), so that it keeps focus. */
  busy: boolean;
  onChange: (speed: number) => void;
}

/**
 * The words, the select of the speeds and the (i). The note of the (i) opens under the nearest positioned element
 * around it, as wide as it, as the freezing boxes' does.
 */
export function DevelopmentSpeedSelect({
  value,
  label = text.label,
  title,
  waiting,
  busy,
  onChange,
}: DevelopmentSpeedSelectProps) {
  return (
    <>
      <label className="development-speed" data-tip={title}>
        <span>{label}</span>
        <select
          value={value ?? ""}
          disabled={waiting}
          aria-disabled={busy || undefined}
          onChange={(e) => {
            const picked = e.currentTarget.value;
            if (!busy && picked !== "") {
              onChange(Number(picked));
            }
          }}
        >
          {value === null && (
            <option value="" disabled>
              {text.mixed}
            </option>
          )}
          {DEVELOPMENT_SPEEDS.map((speed) => (
            <option key={speed} value={speed}>
              {speed === 1 ? text.normal : text.times(speed)}
            </option>
          ))}
        </select>
      </label>
      <InfoTip label={text.info.label} note={text.info.note} />
    </>
  );
}

/**
 * The speed of one player, at the head of his Development tab: asked for whenever his profile is read again, as his
 * team's squad tab may have changed it, and set at once when another is picked.
 */
export function PlayerDevelopmentSpeed({ uid, reread }: { uid: number; reread: unknown }) {
  const { editable, readOnlyNote, onEdited } = useContext(EditorContext);
  // Null until the app has said.
  const [speed, setSpeed] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    developmentSpeeds([uid])
      .then((speeds) => current && setSpeed(speeds[uid] ?? 1))
      .catch(() => current && setSpeed(1));
    return () => {
      current = false;
    };
  }, [uid, reread]);

  const change = async (next: number) => {
    setBusy(true);
    setError(null);
    try {
      await setDevelopmentSpeed([uid], next);
      setSpeed(next);
      // Nothing in the game has changed, but the squad tab of his club tags him: it reads again.
      onEdited();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="development-line">
      <span className="development-pick">
        <DevelopmentSpeedSelect
          value={speed ?? 1}
          title={editable ? text.title : readOnlyNote}
          waiting={!editable || speed === null}
          busy={busy}
          onChange={(next) => void change(next)}
        />
      </span>
      {error && (
        <p className="note error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
