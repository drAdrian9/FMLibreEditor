// A club's sponsorship deals, in its finances (#114): each deal by the name the game's Sponsorship screen gives its
// kind, what it pays per season and in all, its term, and the change a relegation (or a promotion) brings. Edit on a deal
// changes what it pays, the day it ends and its kind. The editor reads them from the game each time the finances show, a
// few pointers and no scan; the deals that have ended, which the game's screen leaves out, are listed last and marked.

import { useContext, useEffect, useId, useState } from "react";
import { call } from "./api";
import { toPounds, toShown } from "./currency";
import { isoFromNumber, numberFromDate, numberFromIso, setSponsorship, type DealValues } from "./editing";
import { currencySymbol, describeError, formatDate, formatMoney } from "./format";
import { sponsorshipsText as text } from "./labels";
import { Fact } from "./ProfileParts";
import type { ClubSponsorships, Sponsorship } from "./types";
import { EditorContext } from "./useProfileEditing";

type Read = { view: ClubSponsorships } | { error: string };

/** The kinds the game's screen names, which a deal can be changed to (see `kind_name` in sponsorship.rs). */
const KINDS: readonly [number, string][] = [
  [1, "Main Kit"],
  [3, "Stadium"],
  [4, "General"],
  [5, "Individual TV Deal"],
  [7, "Club Membership"],
  [8, "Away Kit"],
  [9, "Additional Kit Sponsor"],
  [11, "Back of Shirt"],
  [12, "Shorts"],
  [13, "Training Kit"],
  [14, "Youth Team"],
  [15, "Training Ground"],
  [16, "Continental Competition"],
  [19, "Shirt Sleeve"],
  [22, "Kit Manufacturer"],
];

/** The deals of the club `club`, read when its finances are shown and when the data is read again. */
export function SponsorshipsGroup({ club, version }: { club: number; version: number }) {
  const [read, setRead] = useState<Read | null>(null);

  useEffect(() => {
    let alive = true;
    call<ClubSponsorships>("club_sponsorships", { club }).then(
      (view) => alive && setRead({ view }),
      (e) => alive && setRead({ error: describeError(e) }),
    );
    return () => {
      alive = false;
    };
  }, [club, version]);

  const view = read && "view" in read ? read.view : null;
  // Each with its place in the game's list, which a change names it by. The deals the game's screen lists come first, as
  // they stand in the game; the ended ones after them.
  const placed = view?.deals.map((deal, index) => ({ deal, index })) ?? [];
  const deals = [...placed.filter(({ deal }) => !deal.ended), ...placed.filter(({ deal }) => deal.ended)];
  const season = placed.reduce((sum, { deal }) => sum + (deal.ended ? 0 : deal.perSeason), 0);
  return (
    <section className="profile-group sponsorships" aria-busy={read === null}>
      <h3>{text.title}</h3>
      {read === null ? (
        <p className="note">{text.reading}</p>
      ) : "error" in read ? (
        <p className="note invalid" role="alert">
          {read.error}
        </p>
      ) : view?.unavailable ? (
        <p className="note">{view.unavailable === "unreadable" ? text.unavailableUnreadable : text.unavailableBuild}</p>
      ) : deals.length === 0 ? (
        <p className="note">{text.none}</p>
      ) : (
        <>
          <p className="note">{text.seasonTotal(formatMoney(season))}</p>
          {deals.map(({ deal, index }) => (
            <Deal key={index} club={club} index={index} deal={deal} />
          ))}
          <p className="note">{text.note}</p>
        </>
      )}
    </section>
  );
}

function Deal({ club, index, deal }: { club: number; index: number; deal: Sponsorship }) {
  const { editable, readOnlyNote } = useContext(EditorContext);
  const [editing, setEditing] = useState(false);
  const term = [formatDate(deal.start), formatDate(deal.end)].filter(Boolean).join(" – ");
  return (
    <div className={`sponsor-deal${deal.ended ? " ended" : ""}`}>
      <h4>
        <span data-tip={deal.name === null ? text.unnamedTitle : undefined}>{deal.name ?? text.unnamed(deal.kind)}</span>
        {deal.ended && (
          <span className="sponsor-ended" data-tip={text.endedTitle}>
            {text.ended}
          </span>
        )}
        {!editing && (
          <button
            type="button"
            className="money-edit"
            disabled={!editable}
            title={editable ? undefined : readOnlyNote}
            onClick={() => setEditing(true)}
          >
            {text.edit}
          </button>
        )}
      </h4>
      {editing ? (
        <DealForm club={club} index={index} deal={deal} onClose={() => setEditing(false)} />
      ) : (
        <>
          <dl className="stats">
            {/* Many deals keep no amount per season (0), only their total: the line would say £0. */}
            {deal.perSeason > 0 && <Fact label={text.perSeason}>{formatMoney(deal.perSeason)}</Fact>}
            <Fact label={text.total}>{formatMoney(deal.total)}</Fact>
            {term !== "" && (
              <Fact label={text.term}>{deal.years === null ? term : `${term} (${text.years(deal.years)})`}</Fact>
            )}
          </dl>
          {deal.percent > 0 && (
            <p className="note">{deal.rises ? text.rises(deal.percent) : text.falls(deal.percent)}</p>
          )}
        </>
      )}
    </div>
  );
}

/** The inputs of a deal: what it pays per season, which takes the total with it, the total, the last day and the kind. */
function DealForm({ club, index, deal, onClose }: { club: number; index: number; deal: Sponsorship; onClose: () => void }) {
  const { onEdited } = useContext(EditorContext);
  const base = useId();
  const before = {
    perSeason: String(Math.round(toShown(deal.perSeason))),
    total: String(Math.round(toShown(deal.total))),
    end: deal.end === null ? "" : isoFromNumber(numberFromDate(deal.end)),
    kind: String(deal.kind),
  };
  const [typed, setTyped] = useState(before);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const set = (values: Partial<typeof before>) => setTyped((old) => ({ ...old, ...values }));

  const amount = (value: string) => (/^\d+$/.test(value.trim()) ? toPounds(Number(value)) : null);
  const perSeason = amount(typed.perSeason);
  const total = amount(typed.total);
  const end = typed.end === "" ? null : numberFromIso(typed.end);
  const bad = perSeason === null || total === null || (typed.end !== before.end && end === null);

  const save = async () => {
    if (bad || busy) {
      return;
    }
    const values: DealValues = {
      ...(typed.perSeason !== before.perSeason && { perSeason }),
      ...(typed.total !== before.total && { total }),
      ...(typed.end !== before.end && end !== null && { end }),
      ...(typed.kind !== before.kind && { kind: Number(typed.kind) }),
    };
    if (Object.keys(values).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await setSponsorship(club, index, deal.kind, deal.total, values);
      onEdited();
      onClose();
    } catch (e) {
      setFailure(describeError(e));
      setBusy(false);
    }
  };

  return (
    <form
      className="money-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label htmlFor={`${base}-season`}>{`${text.perSeason} (${currencySymbol})`}</label>
      <input
        id={`${base}-season`}
        className="edit-input"
        inputMode="numeric"
        value={typed.perSeason}
        readOnly={busy}
        aria-invalid={perSeason === null || undefined}
        onChange={(e) => {
          const next = e.currentTarget.value;
          const value = Number(next);
          // The total is what the deal pays over its years.
          const whole = deal.years !== null && next.trim() !== "" && Number.isFinite(value);
          set({ perSeason: next, ...(whole && { total: String(Math.round(value * (deal.years ?? 1))) }) });
        }}
      />
      <label htmlFor={`${base}-total`}>{`${text.total} (${currencySymbol})`}</label>
      <input
        id={`${base}-total`}
        className="edit-input"
        inputMode="numeric"
        value={typed.total}
        readOnly={busy}
        aria-invalid={total === null || undefined}
        onChange={(e) => set({ total: e.currentTarget.value })}
      />
      <label htmlFor={`${base}-end`}>{text.end}</label>
      <input
        id={`${base}-end`}
        className="edit-input"
        type="date"
        value={typed.end}
        readOnly={busy}
        onChange={(e) => set({ end: e.currentTarget.value })}
      />
      <label htmlFor={`${base}-kind`}>{text.kind}</label>
      <select
        id={`${base}-kind`}
        className="edit-input"
        value={typed.kind}
        disabled={busy}
        onChange={(e) => set({ kind: e.currentTarget.value })}
      >
        {!KINDS.some(([kind]) => kind === deal.kind) && (
          <option value={deal.kind}>{deal.name ?? text.unnamed(deal.kind)}</option>
        )}
        {KINDS.map(([kind, name]) => (
          <option key={kind} value={kind}>
            {name}
          </option>
        ))}
      </select>
      {failure && (
        <p className="note invalid" role="alert">
          {failure}
        </p>
      )}
      <div className="money-buttons">
        <button type="submit" className="primary" disabled={bad || busy}>
          {text.save}
        </button>
        <button type="button" disabled={busy} onClick={onClose}>
          {text.cancel}
        </button>
      </div>
    </form>
  );
}
