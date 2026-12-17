import type { ReactNode } from "react";
import { Field, FilterCard, NumberRange, PanelFoot, SuggestField, Toggle } from "./FilterPanel";
import { AttributeFilters, STAFF_ATTRIBUTES } from "./AttributeFilters";
import {
  attributeChips,
  countPersonFilters,
  FilterBar,
  NO_PERSON_FILTERS,
  personChips,
  readPersonFields,
  toPersonFilter,
  type FilterChip,
  type Gender,
  type Only,
  type PersonFilterFields,
} from "./FilterBar";
import { JOB_FILTER_OPTIONS, playerListText, staffListText } from "./labels";
import { isRecord } from "./restore";
import type { KeptLists, StaffFilter } from "./types";

const text = playerListText.filters;
const staffText = staffListText.filters;
const panel = text.panel;

/** What the filter inputs of the staff list hold, as typed: an empty string, or `false`, is no filter. */
export interface StaffFilterFields extends PersonFilterFields {
  /** A job code as the select holds it, or "" for any. */
  job: string;
  unemployed: boolean;
}

export const NO_STAFF_FILTERS: StaffFilterFields = { ...NO_PERSON_FILTERS, job: "", unemployed: false };

/** The filter the inputs ask for, or `undefined` while none is in effect. `kept` holds the lists `only` picks from. */
export function toStaffFilter(fields: StaffFilterFields, kept: KeptLists): StaffFilter | undefined {
  const filter: StaffFilter = {
    ...toPersonFilter(fields, kept, "staff"),
    job: fields.job === "" ? undefined : Number(fields.job),
    unemployed: fields.unemployed || undefined,
  };
  return countStaffFilters(filter) > 0 ? filter : undefined;
}

/** How many filters are in effect, counted as the player list counts them. */
export function countStaffFilters(filter: StaffFilter | undefined): number {
  if (!filter) {
    return 0;
  }
  return [filter.job, filter.unemployed].filter((value) => value !== undefined).length + countPersonFilters(filter);
}

/**
 * The inputs as they were before the language was switched (see `restore.ts`); a field that is missing or is not what
 * the bar holds is empty.
 */
export function readStaffFields(value: unknown): StaffFilterFields {
  const given = isRecord(value) ? value : {};
  return {
    ...readPersonFields(given, STAFF_ATTRIBUTES),
    job:
      typeof given.job === "string" && JOB_FILTER_OPTIONS.some(({ code }) => String(code) === given.job)
        ? given.job
        : NO_STAFF_FILTERS.job,
    unemployed: given.unemployed === true,
  };
}

interface StaffFilterBarProps {
  fields: StaffFilterFields;
  onChange: (fields: StaffFilterFields) => void;
  /** How many filters are in effect, from `countStaffFilters`. */
  active: number;
  /** Whether the game's layout tells women from men: only then is there a choice between them. */
  genderKnown: boolean;
  /** More controls after Clear in the head of the bar: those of the saved filters. */
  actions?: ReactNode;
}

/** The filter bar of the staff list: the player list's, with the job instead of the position. */
export function StaffFilterBar({ fields, onChange, active, genderKnown, actions }: StaffFilterBarProps) {
  const set = <K extends keyof StaffFilterFields>(key: K, value: StaffFilterFields[K]) =>
    onChange({ ...fields, [key]: value });
  const input = <K extends keyof StaffFilterFields>(key: K) => ({
    value: fields[key],
    onChange: (value: StaffFilterFields[K]) => set(key, value),
  });

  const chips: FilterChip[] = [];
  if (fields.job !== "") {
    const job = JOB_FILTER_OPTIONS.find(({ code }) => String(code) === fields.job);
    if (job) {
      chips.push({ key: "job", label: text.chipValue(staffText.job, job.label), remove: () => set("job", "") });
    }
  }
  chips.push(...personChips(fields, (next) => onChange({ ...fields, ...next })));
  if (fields.unemployed) {
    chips.push({ key: "unemployed", label: staffText.unemployedOnly, remove: () => set("unemployed", false) });
  }
  chips.push(...attributeChips(fields.attributes, STAFF_ATTRIBUTES, (rows) => set("attributes", rows)));

  const reset = () => onChange(NO_STAFF_FILTERS);
  const end = (
    key:
      "minAge" | "maxAge" | "minCurrentAbility" | "maxCurrentAbility" | "minPotentialAbility" | "maxPotentialAbility",
  ) => ({
    value: fields[key],
    onChange: (value: string) => set(key, value),
  });

  return (
    <FilterBar
      className="player-filter-bar"
      active={active}
      onClear={reset}
      chips={chips}
      actions={actions}
      footer={(close) => <PanelFoot reset={reset} show={panel.showStaff} active={active} close={close} />}
    >
      <FilterCard title={panel.staffRole}>
        <Field label={staffText.job}>
          <select value={fields.job} onChange={(e) => set("job", e.currentTarget.value)}>
            <option value="">{staffText.anyJob}</option>
            {JOB_FILTER_OPTIONS.map(({ code, label }) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <NumberRange label={text.age} min={end("minAge")} max={end("maxAge")} bounds={[0, 99]} />
        {genderKnown && (
          <Field label={text.gender}>
            <select value={fields.gender} onChange={(e) => set("gender", e.currentTarget.value as Gender)}>
              <option value="">{text.any}</option>
              <option value="men">{text.men}</option>
              <option value="women">{text.women}</option>
            </select>
          </Field>
        )}
        <Field label={text.show}>
          <select value={fields.only} onChange={(e) => set("only", e.currentTarget.value as Only)}>
            <option value="">{text.everyone}</option>
            <option value="favourites">{text.favourites}</option>
            <option value="recent">{text.recent}</option>
          </select>
        </Field>
        <div className="filter-cell">
          <span className="filter-boxes">
            <Toggle label={staffText.unemployedOnly} {...input("unemployed")} />
          </span>
        </div>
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
      </FilterCard>

      <FilterCard title={panel.staffOrigin}>
        <SuggestField label={text.nation} source="nations" {...input("nation")} />
        <SuggestField label={text.club} source="clubs" {...input("club")} />
        <Field label={text.contractEndsBy}>
          <input
            type="date"
            value={fields.contractExpiresBy}
            onChange={(e) => set("contractExpiresBy", e.currentTarget.value)}
          />
        </Field>
      </FilterCard>

      <FilterCard title={panel.staffAttributes} wide>
        <AttributeFilters
          rows={fields.attributes}
          choices={STAFF_ATTRIBUTES}
          onChange={(rows) => set("attributes", rows)}
        />
      </FilterCard>
    </FilterBar>
  );
}
