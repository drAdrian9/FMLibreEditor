// Replacing the head coach of a national team: the button over the federation's staff in the team's profile, and the
// dialog it opens, with a search for the member of staff who takes the place. The one he replaces is left without the
// job, and he takes over the contract with the federation as it is; a club he works for keeps him. Logged like any
// change: one undo from the Changes view brings the old one back.

import { useContext, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { call } from "./api";
import { nationalCoach } from "./editing";
import { describeError } from "./format";
import { jobLabel, moveText, nationalText, profileText } from "./labels";
import type { StaffPage, StaffSummary } from "./types";
import { useModal } from "./useModal";
import { EditorContext } from "./useProfileEditing";

const text = nationalText.coach;

/** How many members of staff the search shows, and how long it waits after the last key. */
const RESULT_LIMIT = 8;
const SEARCH_DELAY = 150;

interface NationalCoachProps {
  /** The national team's UID and name, and the kind of the nation's team picked. */
  uid: number;
  name: string;
  kind: number;
}

/** The button, and the dialog it opens. */
export function NationalCoachButton(props: NationalCoachProps) {
  const { editable, readOnlyNote, onEdited } = useContext(EditorContext);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Once the dialog is gone, focus goes back to the button that opened it.
  useEffect(() => {
    if (wasOpen.current && !open) {
      button.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        disabled={!editable}
        title={editable ? text.buttonTitle : readOnlyNote}
        onClick={() => setOpen(true)}
      >
        {text.button}
      </button>
      {open && <NationalCoachDialog {...props} onDone={onEdited} onClose={() => setOpen(false)} />}
    </>
  );
}

function NationalCoachDialog({
  uid,
  name,
  kind,
  onDone,
  onClose,
}: NationalCoachProps & { onDone: () => void; onClose: () => void }) {
  const base = useId();
  const id = (part: string) => `${base}-${part}`;
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ rows: StaffSummary[] } | { error: string } | null>(null);
  const [picked, setPicked] = useState<StaffSummary | null>(null);
  const [checked, setChecked] = useState<{ replaces: string } | { error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const running = useRef(false);

  useModal(dialog, !busy, onClose);
  useEffect(() => input.current?.focus(), []);

  // Asked a moment after the last key; an answer for an older text is dropped.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      call<StaffPage>("search_staff", { query, limit: RESULT_LIMIT }).then(
        (page) => !cancelled && setFound({ rows: page.rows }),
        (e) => !cancelled && setFound({ error: describeError(e) }),
      );
    }, SEARCH_DELAY);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  // Whether the one picked can take the place, and whom he replaces.
  const pickedUid = picked?.uid ?? null;
  useEffect(() => {
    setChecked(null);
    setFailure(null);
    if (pickedUid === null) {
      return;
    }
    let cancelled = false;
    nationalCoach(uid, kind, pickedUid, true).then(
      (answer) => !cancelled && setChecked(answer),
      (e) => !cancelled && setChecked({ error: describeError(e) }),
    );
    return () => {
      cancelled = true;
    };
  }, [uid, kind, pickedUid]);

  const ready = picked !== null && checked !== null && "replaces" in checked && !busy;
  const appoint = async () => {
    if (!ready || picked === null || running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await nationalCoach(uid, kind, picked.uid, false);
      onDone();
      onClose();
    } catch (e) {
      setFailure(describeError(e));
      setBusy(false);
    } finally {
      running.current = false;
    }
  };

  const plan: { tone: "pending" | "ok" | "refused"; message: string } =
    picked === null
      ? { tone: "pending", message: text.choose }
      : checked === null
        ? { tone: "pending", message: text.checking }
        : "error" in checked
          ? { tone: "refused", message: checked.error }
          : { tone: "ok", message: text.ready(checked.replaces, picked.name) };

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
        }
      }}
    >
      <div
        ref={dialog}
        className="modal move-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={id("title")}
        aria-describedby={id("team")}
        aria-busy={busy || undefined}
        tabIndex={-1}
      >
        <header className="modal-head">
          <h2 id={id("title")}>{text.title}</h2>
          <p id={id("team")} className="move-player">
            {name}
          </p>
        </header>

        <div className="modal-body">
          <section className="move-section">
            <input
              ref={input}
              className="move-input coach-search"
              type="search"
              aria-label={text.search}
              placeholder={text.search}
              value={query}
              readOnly={busy}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
            <div className="coach-results" role="group" aria-label={text.search}>
              {found === null ? (
                <p className="move-note">{moveText.searching}</p>
              ) : "error" in found ? (
                <p className="move-note invalid">{found.error}</p>
              ) : found.rows.length === 0 ? (
                <p className="move-note">{text.nobody}</p>
              ) : (
                found.rows.map((row) => (
                  <button
                    key={row.uid}
                    type="button"
                    className="coach-result"
                    aria-pressed={row.uid === pickedUid}
                    disabled={busy}
                    onClick={() => setPicked(row)}
                  >
                    <strong>{row.name}</strong>
                    <span className="muted">
                      {row.club === null ? profileText.unemployed : `${jobLabel(row.job)} · ${row.club}`} ·{" "}
                      {row.currentAbility}
                    </span>
                  </button>
                ))
              )}
            </div>
          </section>

          <p className={`move-plan ${plan.tone}`} role="status">
            {plan.message}
          </p>

          <section className="move-section" aria-labelledby={id("does")}>
            <h3 id={id("does")}>{text.doesHeading}</h3>
            <ul className="move-facts">
              {text.does.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        </div>

        {failure !== null && (
          <div className="banner move-error" role="alert">
            {failure}
          </div>
        )}

        <footer className="modal-foot">
          <button type="button" className="primary" disabled={!ready} onClick={() => void appoint()}>
            {text.appoint}
          </button>
          <button type="button" disabled={busy} onClick={onClose}>
            {moveText.cancel}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
