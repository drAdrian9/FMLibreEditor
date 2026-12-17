// The parts of the player filters' panel: a card for each group of filters, a labelled field, a range of numbers or of
// money, names as tokens, and quick choices as pills.

import { useId, useState, type ReactNode } from "react";
import { playerListText } from "./labels";
import { UNITS } from "./quickSearchParse";
import { SuggestInput, type SuggestSource } from "./Suggest";

const text = playerListText.filters;

export function FilterCard({ title, wide, children }: { title: string; wide?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section className={wide ? "filter-card wide" : "filter-card"} aria-labelledby={id}>
      <h4 id={id}>{title}</h4>
      <div className="filter-card-fields">{children}</div>
    </section>
  );
}

/** A control under its label; `hint` goes under the control. */
export function Field(props: { label: string; title?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="filter-cell" title={props.title}>
      <span>{props.label}</span>
      {props.children}
      {props.hint && <small>{props.hint}</small>}
    </label>
  );
}

export interface RangeEnd {
  value: string;
  onChange: (value: string) => void;
}

interface RangeProps {
  label: string;
  title?: string;
  min: RangeEnd;
  max: RangeEnd;
}

/** The least and the most of a number, side by side under one label; `children` go under them: pills, say. */
export function NumberRange(props: RangeProps & { bounds: [number, number]; children?: ReactNode }) {
  const { label, title, min, max, bounds, children } = props;
  const id = useId();
  const input = (end: RangeEnd, name: string) => (
    <input
      type="number"
      min={bounds[0]}
      max={bounds[1]}
      step={1}
      placeholder={name}
      aria-label={`${label}: ${name}`}
      value={end.value}
      onChange={(e) => end.onChange(e.currentTarget.value)}
    />
  );
  return (
    <div className="filter-cell" role="group" aria-labelledby={id} title={title}>
      <span id={id}>{label}</span>
      <span className="filter-range">
        {input(min, text.minPlaceholder)}
        <i aria-hidden="true">–</i>
        {input(max, text.maxPlaceholder)}
      </span>
      {children}
    </div>
  );
}

/** Amounts the short way, as FM writes them whatever the currency: "10K", "1.5M", "5B". */
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 3 });

/** An amount kept as digits, the short way; "" for none. */
export const shortAmount = (digits: string) => (digits === "" ? "" : compact.format(Number(digits)));

/** The amount typed, "5B", "1.5m", "100jt" or plain digits; null for what is none. */
export function readAmount(typed: string): number | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*([a-z]*)\s*$/i.exec(typed);
  const unit = match?.[2].toLowerCase() ?? "";
  if (!match || (unit !== "" && UNITS[unit] === undefined)) {
    return null;
  }
  return Math.round(Number(match[1].replace(",", ".")) * (unit === "" ? 1 : UNITS[unit]));
}

/** An amount of money, kept as digits and shown the short way while it is not being typed. */
function AmountInput({ label, end, name }: { label: string; end: RangeEnd; name: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const bad = typed !== null && typed.trim() !== "" && readAmount(typed) === null;
  return (
    <input
      type="text"
      autoComplete="off"
      spellCheck={false}
      placeholder={name}
      aria-label={`${label}: ${name}`}
      aria-invalid={bad || undefined}
      value={typed ?? shortAmount(end.value)}
      onBlur={() => setTyped(null)}
      onChange={(e) => {
        const next = e.currentTarget.value;
        setTyped(next);
        const amount = readAmount(next);
        // What cannot be read asks for nothing, so the list never keeps to an amount that is not on show.
        end.onChange(amount === null ? "" : String(amount));
      }}
    />
  );
}

export function MoneyRange({ label, title, min, max }: RangeProps) {
  const id = useId();
  return (
    <div className="filter-cell" role="group" aria-labelledby={id} title={title}>
      <span id={id}>{label}</span>
      <span className="filter-range">
        <AmountInput label={label} end={min} name={text.minPlaceholder} />
        <i aria-hidden="true">–</i>
        <AmountInput label={label} end={max} name={text.maxPlaceholder} />
      </span>
    </div>
  );
}

/** The names in a list parted by commas, and the one still being typed, after the last comma. */
export function readNames(value: string): { names: string[]; draft: string } {
  const parts = value.split(",");
  const draft = (parts.pop() ?? "").trimStart();
  return { names: parts.map((part) => part.trim()).filter(Boolean), draft };
}

/** `value` without empty names, for a filter: "Indonesia, Brazil"; "" for none. */
export const cleanNames = (value: string) =>
  value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");

interface NamesInputProps extends RangeEnd {
  label: string;
  placeholder: string;
  children?: ReactNode;
}

/** Names, any of which will do: each becomes a token at Enter or a comma, and the one being typed counts already. */
export function NamesInput({ label, placeholder, value, onChange, children }: NamesInputProps) {
  const id = useId();
  const { names, draft } = readNames(value);
  const join = (kept: string[], rest: string) => onChange([...kept, rest].join(","));
  const settle = () => {
    if (draft.trim() !== "") {
      join([...names, draft.trim()], "");
    }
  };
  return (
    <div className="filter-cell" role="group" aria-labelledby={id}>
      <span id={id}>{label}</span>
      <span className="filter-names">
        {names.map((name, index) => (
          <span key={`${name}${index}`} className="filter-token">
            {name}
            <button
              type="button"
              aria-label={text.panel.remove(name)}
              onClick={() =>
                join(
                  names.filter((_, at) => at !== index),
                  draft,
                )
              }
            >
              ×
            </button>
          </span>
        ))}
        <input
          type="text"
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          placeholder={names.length === 0 ? placeholder : undefined}
          value={draft}
          onChange={(e) => join(names, e.currentTarget.value)}
          onBlur={settle}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              settle();
            } else if (e.key === "Backspace" && draft === "" && names.length > 0) {
              // The last token comes back as text.
              e.preventDefault();
              join(names.slice(0, -1), names[names.length - 1]);
            }
          }}
        />
      </span>
      {children}
    </div>
  );
}

/** A quick choice: pressed while it is what the inputs hold. */
export function Pill({ label, pressed, onPress }: { label: string; pressed: boolean; onPress: () => void }) {
  return (
    <button type="button" className="filter-pill" aria-pressed={pressed} onClick={onPress}>
      {label}
    </button>
  );
}

/** A yes-or-no as a box with its words in a frame. */
export function Toggle(props: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className={props.value ? "filter-box on" : "filter-box"}>
      <input type="checkbox" checked={props.value} onChange={(e) => props.onChange(e.currentTarget.checked)} />
      <span>{props.label}</span>
    </label>
  );
}

/** A name typed with the nations or the clubs of the game offered as it is. */
export function SuggestField(props: {
  label: string;
  source: SuggestSource;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="filter-cell">
      <span>{props.label}</span>
      <SuggestInput label={props.label} source={props.source} value={props.value} onChange={props.onChange} />
    </div>
  );
}

/** The foot of a panel of cards: Reset all, and the button that closes the panel on the list it filtered. */
export function PanelFoot({
  reset,
  show,
  active,
  close,
}: {
  reset: () => void;
  show: string;
  active: number;
  close: () => void;
}) {
  return (
    <>
      <button type="button" disabled={active === 0} onClick={reset}>
        {playerListText.filters.panel.reset}
      </button>
      <button type="button" className="filter-show" onClick={close}>
        {show}
      </button>
    </>
  );
}
