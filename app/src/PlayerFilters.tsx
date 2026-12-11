import { useId, type ReactNode } from "react";
import { AttributeFilters, PLAYER_ATTRIBUTES } from "./AttributeFilters";
import { toPounds } from "./currency";
import {
  AgeInputs,
  CheckInput,
  ContractEndInput,
  countPersonFilters,
  FilterBar,
  GenderInput,
  NO_PERSON_FILTERS,
  TextInput,
  toPersonFilter,
  whole,
  type PersonFilterFields,
} from "./FilterBar";
import { currencySymbol } from "./format";
import { playerListText, POSITION_LABELS, type PositionKey } from "./labels";
import type { PlayerFilter } from "./types";

const text = playerListText.filters;

/** The positions in the select, from the goal to the front; their labels are in `POSITION_LABELS`. */
export const POSITION_ORDER: readonly PositionKey[] = [
  "gk", "sw", "dl", "dc", "dr", "wbl", "wbr", "dm", "ml", "mc", "mr", "aml", "amc", "amr", "st",
];

/** The players the game made (newgens): with the others (""), on their own, or left out. */
export type Newgens = "" | "only" | "excluded";

/** What the filter inputs hold, as typed: an empty string, or `false`, is no filter. */
export interface PlayerFilterFields extends PersonFilterFields {
  /** A position key. */
  position: string;
  /** Also match the secondary nationalities by the nation filter. */
  nationSecondary: boolean;
  minValue: string;
  maxValue: string;
  freeAgents: boolean;
  transferListed: boolean;
  loanListed: boolean;
  maxCurrentAbility: string;
  maxPotentialAbility: string;
  /** Money in the currency shown; the filter asks for pounds, as the game keeps them. */
  minWage: string;
  maxWage: string;
  minAskingPrice: string;
  maxAskingPrice: string;
  /** Part of a nation's name whose players are left out. */
  excludeNation: string;
  newgens: Newgens;
}

export const NO_PLAYER_FILTERS: PlayerFilterFields = {
  ...NO_PERSON_FILTERS,
  position: "",
  nationSecondary: false,
  minValue: "",
  maxValue: "",
  freeAgents: false,
  transferListed: false,
  loanListed: false,
  maxCurrentAbility: "",
  maxPotentialAbility: "",
  minWage: "",
  maxWage: "",
  minAskingPrice: "",
  maxAskingPrice: "",
  excludeNation: "",
  newgens: "",
};

/** A whole number from 1 to 200, as an ability; nothing for an empty or unreadable input. */
function ability(input: string): number | undefined {
  const value = Number(input);
  return input.trim() === "" || !Number.isFinite(value) ? undefined : Math.min(200, Math.max(1, Math.round(value)));
}

/** An amount typed in the currency shown, as the pounds the game keeps; nothing for an empty or unreadable input. */
function pounds(input: string): number | undefined {
  const value = Number(input);
  return input.trim() === "" || !Number.isFinite(value) || value < 0
    ? undefined
    : Math.min(2_147_483_647, toPounds(value));
}

function valueBound(typed: string): number | undefined {
  const amount = whole(typed, { min: 0, max: Number.MAX_SAFE_INTEGER });
  return amount === undefined ? undefined : toPounds(amount);
}

/** The filter the inputs ask for, or `undefined` while none is in effect. */
export function toPlayerFilter(fields: PlayerFilterFields): PlayerFilter | undefined {
  const filter: PlayerFilter = {
    ...toPersonFilter(fields),
    position: fields.position || undefined,
    nationSecondary: fields.nationSecondary || undefined,
    minValue: valueBound(fields.minValue),
    maxValue: valueBound(fields.maxValue),
    freeAgents: fields.freeAgents || undefined,
    transferListed: fields.transferListed || undefined,
    loanListed: fields.loanListed || undefined,
    maxCurrentAbility: ability(fields.maxCurrentAbility),
    maxPotentialAbility: ability(fields.maxPotentialAbility),
    minWage: pounds(fields.minWage),
    maxWage: pounds(fields.maxWage),
    minAskingPrice: pounds(fields.minAskingPrice),
    maxAskingPrice: pounds(fields.maxAskingPrice),
    excludeNation: fields.excludeNation.trim() || undefined,
    madeByGame: fields.newgens === "" ? undefined : fields.newgens === "only",
  };
  return countFilters(filter) > 0 ? filter : undefined;
}

/** How many filters are in effect; the two ends of the age range count as one, and each attribute bound as one. */
export function countFilters(filter: PlayerFilter | undefined): number {
  if (!filter) {
    return 0;
  }
  // A range counts once, by either of its ends: the person filters count the least CA and PA already.
  const single = [
    filter.position,
    filter.minValue,
    filter.maxValue,
    filter.freeAgents,
    filter.transferListed,
    filter.loanListed,
    filter.madeByGame,
    filter.minCurrentAbility === undefined ? filter.maxCurrentAbility : undefined,
    filter.minPotentialAbility === undefined ? filter.maxPotentialAbility : undefined,
    filter.minWage ?? filter.maxWage,
    filter.minAskingPrice ?? filter.maxAskingPrice,
    filter.excludeNation,
  ].filter((value) => value !== undefined).length;
  return single + countPersonFilters(filter);
}

interface PlayerFilterBarProps {
  fields: PlayerFilterFields;
  onChange: (fields: PlayerFilterFields) => void;
  /** How many filters are in effect, from `countFilters`. */
  active: number;
  /** Whether the game's layout tells women from men: only then is there a choice between them. */
  genderKnown: boolean;
  /** Whether the game's layout places its mark of the players it made: only then can the list keep to or leave them. */
  madeByGameKnown: boolean;
  /** More controls after Clear in the head of the bar, e.g. those of the saved filters. */
  actions?: ReactNode;
}

interface RangeEnd {
  value: string;
  onChange: (value: string) => void;
}

/** The amounts money inputs offer to pick, in the currency shown, from ten thousand to five hundred trillion. */
const MONEY_PRESETS = [
  1e4, 1e5, 1e6, 1e7, 5e7, 1e8, 5e8, 1e9, 5e9, 1e10, 5e10, 1e11, 5e11, 1e12, 1e13, 1e14, 5e14,
];

/** Amounts the short way, as FM writes them whatever the currency: "10K", "1M", "5B", "1T". */
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 0 });

/** Two number inputs, the least and the most, under one label; `bounds` for an ability, `wide` for money, which
 * offers the presets to pick from as well as typing. */
function RangeInputs(props: {
  label: string;
  title: string;
  min: RangeEnd;
  max: RangeEnd;
  bounds?: [number, number];
  wide?: boolean;
}) {
  const { label, title, min, max, bounds, wide = false } = props;
  const id = useId();
  const presets = useId();
  const end = (end: RangeEnd, placeholder: string, name: string) => (
    <input
      type="number"
      list={wide ? presets : undefined}
      min={bounds?.[0] ?? 0}
      max={bounds?.[1]}
      step={1}
      placeholder={placeholder}
      aria-label={`${label}: ${name}`}
      value={end.value}
      onChange={(e) => end.onChange(e.currentTarget.value)}
    />
  );
  return (
    <div className={wide ? "filter-field filter-money-range" : "filter-field"} role="group" aria-labelledby={id} title={title}>
      <span id={id}>{label}</span>
      {end(min, text.minPlaceholder, text.minPlaceholder)}
      <span aria-hidden="true">–</span>
      {end(max, text.maxPlaceholder, text.maxPlaceholder)}
      {wide && (
        <datalist id={presets}>
          {MONEY_PRESETS.map((amount) => (
            <option key={amount} value={amount} label={`${currencySymbol} ${compact.format(amount)}`} />
          ))}
        </datalist>
      )}
    </div>
  );
}

/** The filter bar of the player list: a button with the number of filters in effect, and the inputs behind it. */
export function PlayerFilterBar({
  fields,
  onChange,
  active,
  genderKnown,
  madeByGameKnown,
  actions,
}: PlayerFilterBarProps) {
  const set = <K extends keyof PlayerFilterFields>(key: K, value: PlayerFilterFields[K]) =>
    onChange({ ...fields, [key]: value });
  const input = <K extends keyof PlayerFilterFields>(key: K) => ({
    value: fields[key],
    onChange: (value: PlayerFilterFields[K]) => set(key, value),
  });

  return (
    <FilterBar active={active} onClear={() => onChange(NO_PLAYER_FILTERS)} actions={actions}>
      <label className="filter-field">
        <span>{text.position}</span>
        <select value={fields.position} onChange={(e) => set("position", e.currentTarget.value)}>
          <option value="">{text.any}</option>
          {POSITION_ORDER.map((key) => (
            <option key={key} value={key}>
              {POSITION_LABELS[key]}
            </option>
          ))}
        </select>
      </label>
      {genderKnown && <GenderInput {...input("gender")} />}
      <AgeInputs min={input("minAge")} max={input("maxAge")} />
      <RangeInputs
        label={text.currentAbility}
        title={text.currentAbilityTitle}
        min={input("minCurrentAbility")}
        max={input("maxCurrentAbility")}
        bounds={[1, 200]}
      />
      <RangeInputs
        label={text.potentialAbility}
        title={text.potentialAbilityTitle}
        min={input("minPotentialAbility")}
        max={input("maxPotentialAbility")}
        bounds={[1, 200]}
      />
      <RangeInputs
        label={text.wage(currencySymbol)}
        title={text.wageTitle}
        min={input("minWage")}
        max={input("maxWage")}
        wide
      />
      <RangeInputs
        label={text.askingPrice(currencySymbol)}
        title={text.askingPriceTitle}
        min={input("minAskingPrice")}
        max={input("maxAskingPrice")}
        wide
      />
      <ValueInput label={text.minValue} {...input("minValue")} />
      <ValueInput label={text.maxValue} {...input("maxValue")} />
      <NationInput
        {...input("nation")}
        secondary={fields.nationSecondary}
        onSecondary={(value) => set("nationSecondary", value)}
      />
      <TextInput label={text.excludeNation} {...input("excludeNation")} />
      <TextInput label={text.club} {...input("club")} />
      <CheckInput label={text.freeAgentsOnly} {...input("freeAgents")} />
      <ContractEndInput {...input("contractExpiresBy")} />
      <CheckInput label={text.transferListedOnly} {...input("transferListed")} />
      <CheckInput label={text.loanListedOnly} {...input("loanListed")} />
      {madeByGameKnown && (
        <label className="filter-field" title={text.newgensTitle}>
          <span>{text.newgens}</span>
          <select
            className="newgens-select"
            value={fields.newgens}
            onChange={(e) => set("newgens", e.currentTarget.value as Newgens)}
          >
            <option value="">{text.any}</option>
            <option value="only">{text.newgensOnly}</option>
            <option value="excluded">{text.newgensExcluded}</option>
          </select>
        </label>
      )}
      <AttributeFilters
        rows={fields.attributes}
        choices={PLAYER_ATTRIBUTES}
        onChange={(rows) => set("attributes", rows)}
      />
    </FilterBar>
  );
}

/**
 * The nation to match: part of the primary nation's name in the input, or, while the small "2" at its end is
 * pressed, of a secondary nationality too.
 */
function NationInput({
  value,
  onChange,
  secondary,
  onSecondary,
}: {
  value: string;
  onChange: (value: string) => void;
  secondary: boolean;
  onSecondary: (value: boolean) => void;
}) {
  const label = useId();
  return (
    <div className="filter-field nation-field-group" role="group" aria-labelledby={label}>
      <span id={label}>{text.nation}</span>
      <span className="nation-field">
        <input
          type="text"
          autoComplete="off"
          spellCheck={false}
          aria-label={text.nation}
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
        <button
          type="button"
          className="nation-toggle"
          aria-pressed={secondary}
          aria-label={text.nationSecondary}
          title={secondary ? text.nationSecondaryActive : text.nationSecondary}
          onClick={() => onSecondary(!secondary)}
        >
          2
        </button>
      </span>
    </div>
  );
}

function ValueInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="filter-field">
      <span>{label} ({currencySymbol})</span>
      <input type="number" min={0} step="any" value={value} onChange={(e) => onChange(e.currentTarget.value)} />
    </label>
  );
}
