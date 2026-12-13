// Editing a club's income and expenditure over one period: an input for every item, the ones at nothing too, and whether
// the club's balance takes the differences. The game's record alone changes no money: it only says what came and went.

import { useContext, useId, useState } from "react";
import { toPounds, toShown } from "./currency";
import { setFinanceItems } from "./editing";
import { currencySymbol, describeError } from "./format";
import { clubProfileText as text, sponsorshipsText } from "./labels";
import type { FinanceItem, FinancePeriod } from "./types";
import { EditorContext } from "./useProfileEditing";

export function FinanceForm({ club, period, onClose }: { club: number; period: FinancePeriod; onClose: () => void }) {
  const { onEdited } = useContext(EditorContext);
  const base = useId();
  const items = [...period.income, ...period.expenditure].filter((item) => item.key !== "unnamed");
  const [before] = useState(() =>
    Object.fromEntries(items.map((item) => [item.key, String(Math.round(toShown(item.amount)))])),
  );
  const [typed, setTyped] = useState<Record<string, string>>(before);
  const [balance, setBalance] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const names: Record<string, string> = text.financeItems;
  const valid = (value: string) => /^-?\d+$/.test(value.trim());
  const changed = items.filter((item) => typed[item.key] !== before[item.key]);
  const bad = changed.some((item) => !valid(typed[item.key]));

  const save = async () => {
    if (bad || busy) {
      return;
    }
    if (changed.length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const values = changed.map((item) => ({ key: item.key, value: toPounds(Number(typed[item.key])) }));
      await setFinanceItems(club, period.period, values, balance);
      onEdited();
      onClose();
    } catch (e) {
      setFailure(describeError(e));
      setBusy(false);
      // The ones before the one refused are written.
      onEdited();
    }
  };

  const side = (title: string, rows: FinanceItem[]) => (
    <fieldset className="finance-side money-form" disabled={busy}>
      <legend>{`${title} (${currencySymbol})`}</legend>
      {rows
        .filter((item) => item.key !== "unnamed")
        .map((item) => (
          <div key={item.key} className="money-row">
            <label htmlFor={`${base}-${item.key}`}>{names[item.key] ?? item.key}</label>
            <input
              id={`${base}-${item.key}`}
              className="edit-input"
              inputMode="numeric"
              value={typed[item.key]}
              aria-invalid={!valid(typed[item.key]) || undefined}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setTyped((old) => ({ ...old, [item.key]: value }));
              }}
            />
          </div>
        ))}
    </fieldset>
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="finance-sides">
        {side(text.income, period.income)}
        {side(text.expenditure, period.expenditure)}
      </div>
      <label className="money-balance">
        <input type="checkbox" checked={balance} disabled={busy} onChange={(e) => setBalance(e.currentTarget.checked)} />{" "}
        {sponsorshipsText.toBalance}
      </label>
      <p className="note">{sponsorshipsText.balanceNote}</p>
      {failure && (
        <p className="note invalid" role="alert">
          {failure}
        </p>
      )}
      <div className="money-buttons">
        <button type="submit" className="primary" disabled={bad || busy}>
          {sponsorshipsText.save}
        </button>
        <button type="button" disabled={busy} onClick={onClose}>
          {sponsorshipsText.cancel}
        </button>
      </div>
    </form>
  );
}
