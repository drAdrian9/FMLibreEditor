// The filter bar of the player list: its head, the filters in effect as chips, and the panel with the inputs, in cards
// by what they are about. Every change counts at once. What the inputs hold is in PlayerFilters.ts.

import { useEffect, useState, type ReactNode } from "react";
import { call } from "./api";
import { AttributeFilters, PLAYER_ATTRIBUTES, toAttributeBounds } from "./AttributeFilters";
import { isoFromNumber, numberFromDate } from "./editing";
import { FilterBar, type Gender } from "./FilterBar";
import {
  cleanNames,
  Field,
  FilterCard,
  MoneyRange,
  NamesInput,
  NumberRange,
  Pill,
  readNames,
  shortAmount,
  Toggle,
} from "./FilterPanel";
import { currencySymbol } from "./format";
import { ATTRIBUTE_LABELS, PERSONALITY_TYPE_LABELS, playerListText, POSITION_LABELS, type PositionKey } from "./labels";
import { PERSONALITY_TYPES, type PersonalityType } from "./personality";
import { FEET, NO_PLAYER_FILTERS, POSITION_ORDER, STANDINGS, type PlayerFilterFields } from "./PlayerFilters";
import { roleName } from "./ScoutParts";
import type { FmDate, Role } from "./types";

const text = playerListText.filters;
const panel = text.panel;

/** One filter in effect, as its chip says it, and the fields without it. */
interface Chip {
  key: string;
  label: string;
  without: Partial<PlayerFilterFields>;
}

/** "≥ 10", "≤ 20" or "10–20"; null for no bound. */
function rangeText(min: string, max: string, show: (value: string) => string = (value) => value): string | null {
  if (min.trim() === "" && max.trim() === "") {
    return null;
  }
  return max.trim() === "" ? `≥ ${show(min)}` : min.trim() === "" ? `≤ ${show(max)}` : `${show(min)}–${show(max)}`;
}

const personalityName = (value: string) =>
  value === "good" || value === "noTrouble"
    ? panel.personalityGroups[value]
    : (PERSONALITY_TYPE_LABELS[value as PersonalityType] ?? value);

/** The filters in effect, in the order of the cards. */
function chipsOf(f: PlayerFilterFields): Chip[] {
  const chips: Chip[] = [];
  const add = (key: string, label: string | null, without: Partial<PlayerFilterFields>) => {
    if (label !== null) {
      chips.push({ key, label, without });
    }
  };
  const named = (name: string, value: string | null) => (value === null ? null : `${name}: ${value}`);

  add("position", named(text.position, f.position === "" ? null : POSITION_LABELS[f.position as PositionKey]), {
    position: "",
  });
  add("age", named(text.age, rangeText(f.minAge, f.maxAge)), { minAge: "", maxAge: "" });
  add("foot", named(panel.foot, f.foot === "" ? null : panel.feet[f.foot]), { foot: "" });
  add("height", named(panel.height, rangeText(f.minHeight, f.maxHeight)), { minHeight: "", maxHeight: "" });
  add("positions", f.minPositions === "" ? null : panel.positionsCount(Number(f.minPositions)), { minPositions: "" });
  add("gender", f.gender === "" ? null : f.gender === "men" ? text.men : text.women, { gender: "" });
  const newgens = f.newgens === "" ? null : f.newgens === "only" ? text.newgensOnly : text.newgensExcluded;
  add("newgens", named(text.newgens, newgens), { newgens: "" });

  add("ca", named(text.currentAbility, rangeText(f.minCurrentAbility, f.maxCurrentAbility)), {
    minCurrentAbility: "",
    maxCurrentAbility: "",
  });
  add("pa", named(text.potentialAbility, rangeText(f.minPotentialAbility, f.maxPotentialAbility)), {
    minPotentialAbility: "",
    maxPotentialAbility: "",
  });
  add("growth", named(panel.growthShort, rangeText(f.minGrowth, f.maxGrowth)), { minGrowth: "", maxGrowth: "" });
  add("personality", named(panel.personality, f.personality === "" ? null : personalityName(f.personality)), {
    personality: "",
  });

  add("value", named(panel.value, rangeText(f.minValue, f.maxValue, shortAmount)), { minValue: "", maxValue: "" });
  add("wage", named(panel.wage, rangeText(f.minWage, f.maxWage, shortAmount)), { minWage: "", maxWage: "" });
  add("price", named(panel.askingPrice, rangeText(f.minAskingPrice, f.maxAskingPrice, shortAmount)), {
    minAskingPrice: "",
    maxAskingPrice: "",
  });
  add("clause", named(panel.releaseClause, rangeText(f.minReleaseClause, f.maxReleaseClause, shortAmount)), {
    minReleaseClause: "",
    maxReleaseClause: "",
  });
  add("ends", named(text.contractEndsBy, f.contractExpiresBy || null), { contractExpiresBy: "" });
  add("listed", f.transferListed ? panel.transferListed : null, { transferListed: false });
  add("loan", f.loanListed ? panel.loanListed : null, { loanListed: false });
  add("free", f.freeAgents ? panel.freeAgents : null, { freeAgents: false });
  add("hasClause", f.releaseClause ? panel.hasReleaseClause : null, { releaseClause: false });

  add("nation", named(text.nation, cleanNames(f.nation) || null), { nation: "" });
  add("not", named(text.excludeNation, cleanNames(f.excludeNation) || null), { excludeNation: "" });
  add("club", named(text.club, f.club.trim() || null), { club: "" });
  add("standing", f.standing === "" ? null : panel.standings[f.standing], { standing: "" });

  f.attributes.forEach((row, index) => {
    if (toAttributeBounds([row]) !== undefined) {
      const label = (ATTRIBUTE_LABELS as Record<string, string>)[row.key] ?? row.key;
      add(`attribute${index}`, `${label} ${rangeText(row.min, row.max)}`, {
        attributes: f.attributes.filter((_, at) => at !== index),
      });
    }
  });
  return chips;
}

/** The day `months` after `date`, as a date input holds it; the month's last day where it is shorter. */
function monthsAfter(date: FmDate, months: number): string {
  const month = date.month - 1 + months;
  const year = date.year + Math.floor(month / 12);
  const last = new Date(Date.UTC(year, (month % 12) + 1, 0)).getUTCDate();
  return isoFromNumber(numberFromDate({ year, month: (month % 12) + 1, day: Math.min(date.day, last) }));
}

/** The fields that hold a text: all the inputs but the boxes and the rows of attributes. */
type TextField = {
  [K in keyof PlayerFilterFields]: PlayerFilterFields[K] extends string ? K : never;
}[keyof PlayerFilterFields];

interface PlayerFilterBarProps {
  fields: PlayerFilterFields;
  onChange: (fields: PlayerFilterFields) => void;
  /** How many filters are in effect, from `countFilters`. */
  active: number;
  /** Whether the game's layout tells women from men: only then is there a choice between them. */
  genderKnown: boolean;
  /** Whether the game's layout places its mark of the players it made: only then can the list keep to or leave them. */
  madeByGameKnown: boolean;
  /** The in-game date, which the quick contract ends count from. */
  gameDate: FmDate | null;
  /** More controls after Clear in the head of the bar, e.g. those of the saved filters. */
  actions?: ReactNode;
}

export function PlayerFilterBar(props: PlayerFilterBarProps) {
  const { fields, onChange, active, genderKnown, madeByGameKnown, gameDate, actions } = props;
  const set = (values: Partial<PlayerFilterFields>) => onChange({ ...fields, ...values });
  const end = (key: TextField) => ({
    value: fields[key] as string,
    onChange: (value: string) => set({ [key]: value }),
  });
  const pick = (key: TextField) => ({
    value: fields[key] as string,
    onChange: (event: { currentTarget: { value: string } }) => set({ [key]: event.currentTarget.value }),
  });
  // Pressed again, a pill takes away what it set.
  const pill = (label: string, values: Partial<PlayerFilterFields>) => {
    const keys = Object.keys(values) as (keyof PlayerFilterFields)[];
    const pressed = keys.every((key) => fields[key] === values[key]);
    const none = Object.fromEntries(keys.map((key) => [key, NO_PLAYER_FILTERS[key]]));
    return <Pill key={label} label={label} pressed={pressed} onPress={() => set(pressed ? none : values)} />;
  };
  const reset = () => onChange(NO_PLAYER_FILTERS);
  const chips = chipsOf(fields);

  return (
    <FilterBar
      className="player-filter-bar"
      active={active}
      onClear={reset}
      actions={actions}
      chips={
        chips.length > 0 && (
          <div className="filter-chips" role="group" aria-label={panel.inEffect}>
            {chips.map((chip) => (
              <span key={chip.key} className="filter-token">
                {chip.label}
                <button type="button" aria-label={panel.remove(chip.label)} onClick={() => set(chip.without)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )
      }
      footer={(close) => (
        <>
          <button type="button" disabled={active === 0} onClick={reset}>
            {panel.reset}
          </button>
          <button type="button" className="filter-show" onClick={close}>
            {panel.show}
          </button>
        </>
      )}
    >
      <FilterCard title={panel.profile}>
        <Field label={text.position}>
          <select {...pick("position")}>
            <option value="">{text.any}</option>
            {POSITION_ORDER.map((key) => (
              <option key={key} value={key}>
                {POSITION_LABELS[key]}
              </option>
            ))}
          </select>
        </Field>
        <NumberRange label={text.age} min={end("minAge")} max={end("maxAge")} bounds={[0, 99]}>
          <span className="filter-pills">
            {pill("U21", { minAge: "", maxAge: "21" })}
            {pill("U23", { minAge: "", maxAge: "23" })}
          </span>
        </NumberRange>
        <Field label={panel.foot}>
          <select {...pick("foot")}>
            {FEET.map((foot) => (
              <option key={foot} value={foot}>
                {foot === "" ? text.any : panel.feet[foot]}
              </option>
            ))}
          </select>
        </Field>
        <NumberRange label={panel.height} min={end("minHeight")} max={end("maxHeight")} bounds={[100, 230]} />
        <Field label={panel.versatility} title={panel.versatilityTitle}>
          <select {...pick("minPositions")}>
            <option value="">{text.any}</option>
            {[2, 3, 4, 5].map((count) => (
              <option key={count} value={count}>
                {panel.positionsCount(count)}
              </option>
            ))}
          </select>
        </Field>
        {genderKnown && (
          <Field label={text.gender}>
            <select value={fields.gender} onChange={(e) => set({ gender: e.currentTarget.value as Gender })}>
              <option value="">{text.any}</option>
              <option value="men">{text.men}</option>
              <option value="women">{text.women}</option>
            </select>
          </Field>
        )}
        {madeByGameKnown && (
          <Field label={text.newgens} title={text.newgensTitle}>
            <select className="newgens-select" {...pick("newgens")}>
              <option value="">{text.any}</option>
              <option value="only">{text.newgensOnly}</option>
              <option value="excluded">{text.newgensExcluded}</option>
            </select>
          </Field>
        )}
      </FilterCard>

      <FilterCard title={panel.ability}>
        <NumberRange
          label={text.currentAbility}
          title={text.currentAbilityTitle}
          min={end("minCurrentAbility")}
          max={end("maxCurrentAbility")}
          bounds={[1, 200]}
        />
        <NumberRange
          label={text.potentialAbility}
          title={text.potentialAbilityTitle}
          min={end("minPotentialAbility")}
          max={end("maxPotentialAbility")}
          bounds={[1, 200]}
        />
        <NumberRange
          label={panel.growth}
          title={panel.growthTitle}
          min={end("minGrowth")}
          max={end("maxGrowth")}
          bounds={[0, 199]}
        >
          <span className="filter-pills">
            {pill("+20", { minGrowth: "20", maxGrowth: "" })}
            {pill("+40", { minGrowth: "40", maxGrowth: "" })}
          </span>
        </NumberRange>
        <Field label={panel.personality}>
          <select {...pick("personality")}>
            <option value="">{text.any}</option>
            <option value="good">{panel.personalityGroups.good}</option>
            <option value="noTrouble">{panel.personalityGroups.noTrouble}</option>
            <optgroup label={panel.personalityTypes}>
              {/* The editor cannot tell the devoted from the very loyal yet (see personality.ts). */}
              {PERSONALITY_TYPES.filter((type) => type !== "devoted").map((type) => (
                <option key={type} value={type}>
                  {PERSONALITY_TYPE_LABELS[type]}
                </option>
              ))}
            </optgroup>
          </select>
        </Field>
      </FilterCard>

      <FilterCard title={panel.market}>
        <MoneyRange
          label={`${panel.value} (${currencySymbol})`}
          title={panel.amountTitle}
          min={end("minValue")}
          max={end("maxValue")}
        />
        <MoneyRange label={text.wage(currencySymbol)} title={text.wageTitle} min={end("minWage")} max={end("maxWage")} />
        <MoneyRange
          label={text.askingPrice(currencySymbol)}
          title={text.askingPriceTitle}
          min={end("minAskingPrice")}
          max={end("maxAskingPrice")}
        />
        <MoneyRange
          label={`${panel.releaseClause} (${currencySymbol})`}
          title={panel.releaseClauseTitle}
          min={end("minReleaseClause")}
          max={end("maxReleaseClause")}
        />
        <div className="filter-cell" role="group" aria-label={text.contractEndsBy}>
          <span>{text.contractEndsBy}</span>
          <input type="date" aria-label={text.contractEndsBy} {...pick("contractExpiresBy")} />
          {gameDate && (
            <span className="filter-pills">
              {([6, 12, 24] as const).map((months) =>
                pill(panel.within[months], { contractExpiresBy: monthsAfter(gameDate, months) }),
              )}
            </span>
          )}
        </div>
        <div className="filter-cell span" role="group" aria-label={panel.status}>
          <span>{panel.status}</span>
          <span className="filter-boxes">
            <Toggle
              label={panel.transferListed}
              value={fields.transferListed}
              onChange={(transferListed) => set({ transferListed })}
            />
            <Toggle label={panel.loanListed} value={fields.loanListed} onChange={(loanListed) => set({ loanListed })} />
            <Toggle label={panel.freeAgents} value={fields.freeAgents} onChange={(freeAgents) => set({ freeAgents })} />
            <Toggle
              label={panel.hasReleaseClause}
              value={fields.releaseClause}
              onChange={(releaseClause) => set({ releaseClause })}
            />
          </span>
          <small>{panel.statusHint}</small>
        </div>
      </FilterCard>

      <FilterCard title={panel.origin}>
        <NamesInput label={text.nation} placeholder={panel.nationPlaceholder} {...end("nation")}>
          {(readNames(fields.nation).names.length > 0 || readNames(fields.nation).draft !== "") && (
            <Toggle
              label={text.nationSecondary}
              value={fields.nationSecondary}
              onChange={(nationSecondary) => set({ nationSecondary })}
            />
          )}
        </NamesInput>
        <NamesInput label={text.excludeNation} placeholder={panel.excludePlaceholder} {...end("excludeNation")} />
        <Field label={text.club}>
          <input type="text" autoComplete="off" spellCheck={false} {...pick("club")} />
        </Field>
        <Field label={panel.standing} title={panel.standingTitle}>
          <select {...pick("standing")}>
            {STANDINGS.map((standing) => (
              <option key={standing} value={standing}>
                {standing === "" ? text.any : panel.standings[standing]}
              </option>
            ))}
          </select>
        </Field>
      </FilterCard>

      <FilterCard title={panel.attributes} wide>
        <RolePreset onPick={(attributes) => set({ attributes })} />
        <AttributeFilters
          rows={fields.attributes}
          choices={PLAYER_ATTRIBUTES}
          onChange={(attributes) => set({ attributes })}
        />
      </FilterCard>
    </FilterBar>
  );
}

/** The least a role preset asks of the attributes the role leans on, until another is picked; and the choices. */
const PRESET_LEAST = 13;
const PRESET_LEASTS = [10, 11, 12, 13, 14, 15, 16, 17, 18];

const roleValue = (role: Role) => `${role.phase}:${role.key}:${role.line}`;

/** A role, whose key attributes become the rows of attributes, each at the least picked; the rows there were go. */
function RolePreset({ onPick }: { onPick: (rows: PlayerFilterFields["attributes"]) => void }) {
  const [roles, setRoles] = useState<Role[]>([]);
  const [picked, setPicked] = useState("");
  const [least, setLeast] = useState(PRESET_LEAST);
  useEffect(() => {
    let alive = true;
    call<Role[]>("player_roles").then(
      (found) => alive && setRoles(found),
      // Without the roles the preset has nothing to offer; the rows are there as ever.
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);

  const apply = (value: string, from: number) => {
    setPicked(value);
    setLeast(from);
    const role = roles.find((one) => roleValue(one) === value);
    if (role) {
      onPick(role.keyAttributes.map((key) => ({ key, min: String(from), max: "" })));
    }
  };
  const group = (phase: Role["phase"], label: string) => (
    <optgroup label={label}>
      {roles
        .filter((role) => role.phase === phase)
        .map((role) => (
          <option key={roleValue(role)} value={roleValue(role)}>
            {roleName(role.key)}
          </option>
        ))}
    </optgroup>
  );
  return (
    <>
      <Field label={panel.rolePreset} hint={panel.rolePresetHint}>
        <select value={picked} onChange={(e) => apply(e.currentTarget.value, least)}>
          <option value="">{panel.pickRole}</option>
          {group("inPossession", panel.inPossession)}
          {group("outOfPossession", panel.outOfPossession)}
        </select>
      </Field>
      <Field label={panel.presetLeast}>
        <select value={least} onChange={(e) => apply(picked, Number(e.currentTarget.value))}>
          {PRESET_LEASTS.map((value) => (
            <option key={value} value={value}>
              ≥ {value}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}
