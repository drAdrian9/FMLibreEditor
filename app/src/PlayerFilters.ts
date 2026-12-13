// What the filter inputs of the player list hold, and the filter they ask for. The bar with them is PlayerFilterBar.tsx.

import { toPounds } from "./currency";
import { countPersonFilters, NO_PERSON_FILTERS, toPersonFilter, whole, type PersonFilterFields } from "./FilterBar";
import { cleanNames } from "./FilterPanel";
import type { PositionKey } from "./labels";
import { PERSONALITY_TYPES, type PersonalityType } from "./personality";
import type { PlayerFilter } from "./types";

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
  /** Centimetres. */
  minHeight: string;
  maxHeight: string;
  foot: Foot;
  /** A personality type, or one of the groups of them (`PERSONALITY_GROUPS`). */
  personality: string;
  /** The least positions he plays at 15 or more. */
  minPositions: string;
  /** Potential less current ability. */
  minGrowth: string;
  maxGrowth: string;
  releaseClause: boolean;
  minReleaseClause: string;
  maxReleaseClause: string;
  standing: Standing;
}

/** The foot he prefers; "either" is strong with both. */
export type Foot = "" | "left" | "right" | "either";
export const FEET: readonly Foot[] = ["", "left", "right", "either"];

/** Where he stands with the club the user manages: trained there, trained in its nation, of its nation, or foreign. */
export type Standing = "" | "trainedAtClub" | "trainedInNation" | "domestic" | "foreign";
export const STANDINGS: readonly Standing[] = ["", "trainedAtClub", "trainedInNation", "domestic", "foreign"];

const TROUBLE: ReadonlySet<PersonalityType> = new Set<PersonalityType>([
  "temperamental", "slack", "casual", "mercenary", "fickle", "unambitious", "unsporting", "easilyDiscouraged",
  "lowDetermination", "spineless", "lowSelfBelief",
]);

/** Personality types picked together: the ones worth having, and all but the troublesome. */
const PERSONALITY_GROUPS: Record<string, readonly PersonalityType[]> = {
  good: [
    "modelCitizen", "perfectionist", "bornLeader", "charismaticLeader", "leader", "modelProfessional", "professional",
    "driven", "determined", "ironWilled", "resilient", "spirited", "resolute",
  ],
  noTrouble: PERSONALITY_TYPES.filter((type) => !TROUBLE.has(type)),
};

/** Whether `value` is one the personality select holds. */
export const isPersonality = (value: string): boolean =>
  value === "" ||
  value === "good" ||
  value === "noTrouble" ||
  (PERSONALITY_TYPES as readonly string[]).includes(value);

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
  minHeight: "",
  maxHeight: "",
  foot: "",
  personality: "",
  minPositions: "",
  minGrowth: "",
  maxGrowth: "",
  releaseClause: false,
  minReleaseClause: "",
  maxReleaseClause: "",
  standing: "",
};

const HEIGHT_RANGE = { min: 1, max: 300 };
const GROWTH_RANGE = { min: 0, max: 199 };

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
    nation: cleanNames(fields.nation) || undefined,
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
    excludeNation: cleanNames(fields.excludeNation) || undefined,
    minHeight: whole(fields.minHeight, HEIGHT_RANGE),
    maxHeight: whole(fields.maxHeight, HEIGHT_RANGE),
    foot: fields.foot || undefined,
    personalities:
      fields.personality === "" ? undefined : (PERSONALITY_GROUPS[fields.personality] ?? [fields.personality]),
    minPositions: whole(fields.minPositions, { min: 1, max: 15 }),
    minGrowth: whole(fields.minGrowth, GROWTH_RANGE),
    maxGrowth: whole(fields.maxGrowth, GROWTH_RANGE),
    releaseClause: fields.releaseClause || undefined,
    minReleaseClause: valueBound(fields.minReleaseClause),
    maxReleaseClause: valueBound(fields.maxReleaseClause),
    standing: fields.standing || undefined,
    madeByGame: fields.newgens === "" ? undefined : fields.newgens === "only",
  };
  // Listed, on loan offer, free or with a release clause: any of the ones ticked will do.
  return countFilters(filter) > 0 ? { ...filter, anyStatus: true } : undefined;
}

/** How many filters are in effect; the two ends of the age range count as one, and each attribute bound as one. */
export function countFilters(filter: PlayerFilter | undefined): number {
  if (!filter) {
    return 0;
  }
  // A range counts once, by either of its ends: the person filters count the least CA and PA already.
  const single = [
    filter.position,
    filter.minValue ?? filter.maxValue,
    filter.freeAgents,
    filter.transferListed,
    filter.loanListed,
    filter.madeByGame,
    filter.minCurrentAbility === undefined ? filter.maxCurrentAbility : undefined,
    filter.minPotentialAbility === undefined ? filter.maxPotentialAbility : undefined,
    filter.minWage ?? filter.maxWage,
    filter.minAskingPrice ?? filter.maxAskingPrice,
    filter.excludeNation,
    filter.minHeight ?? filter.maxHeight,
    filter.foot,
    filter.personalities,
    filter.minPositions,
    filter.minGrowth ?? filter.maxGrowth,
    filter.releaseClause,
    filter.minReleaseClause ?? filter.maxReleaseClause,
    filter.standing,
  ].filter((value) => value !== undefined).length;
  return single + countPersonFilters(filter);
}
