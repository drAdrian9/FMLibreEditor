// What the filter inputs of the player list hold, and the filter they ask for. The bar with them is PlayerFilterBar.tsx.

import { toPounds } from "./currency";
import { countPersonFilters, NO_PERSON_FILTERS, toPersonFilter, whole, type PersonFilterFields } from "./FilterBar";
import { cleanNames } from "./FilterPanel";
import type { PositionKey } from "./labels";
import { PERSONALITY_TYPES, type PersonalityType } from "./personality";
import type { KeptLists, PlayerFilter } from "./types";

/** The positions in the select, from the goal to the front; their labels are in `POSITION_LABELS`. */
export const POSITION_ORDER: readonly PositionKey[] = [
  "gk",
  "sw",
  "dl",
  "dc",
  "dr",
  "wbl",
  "wbr",
  "dm",
  "ml",
  "mc",
  "mr",
  "aml",
  "amc",
  "amr",
  "st",
];

/** The players the game made (newgens): with the others (""), on their own, or left out. */
export type Newgens = "" | "only" | "excluded";

/** Who is injured (or banned): anyone (""), only those who are, or only those who are not. */
export type HealthState = "" | "only" | "excluded";

/** His stronger foot: anyone (""), left or right. */
export type StrongFoot = "" | "left" | "right";
export const STRONG_FEET: readonly StrongFoot[] = ["", "left", "right"];

/** Where he stands with the nation of the club the user manages: of it, or foreign to it. */
export type Standing = "" | "domestic" | "foreign";
export const STANDINGS: readonly Standing[] = ["", "domestic", "foreign"];

/** A trait row before its trait is picked: it filters nothing. */
export const NO_TRAIT = -1;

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
  strongFoot: StrongFoot;
  /** Part of the name of a nation he was trained in, and of a club he was trained at (his homegrown status). */
  homegrownNation: string;
  homegrownClub: string;
  /** Leaves out the players of the clubs the user's human managers run. */
  hideOwnClub: boolean;
  injured: HealthState;
  banned: HealthState;
  /** Bits of traits he must have at least one of; `NO_TRAIT` for a row whose trait is not picked yet. */
  traits: number[];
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

const TROUBLE: ReadonlySet<PersonalityType> = new Set<PersonalityType>([
  "temperamental",
  "slack",
  "casual",
  "mercenary",
  "fickle",
  "unambitious",
  "unsporting",
  "easilyDiscouraged",
  "lowDetermination",
  "spineless",
  "lowSelfBelief",
]);

/** Personality types picked together: the ones worth having, and all but the troublesome. */
const PERSONALITY_GROUPS: Record<string, readonly PersonalityType[]> = {
  good: [
    "modelCitizen",
    "perfectionist",
    "bornLeader",
    "charismaticLeader",
    "leader",
    "modelProfessional",
    "professional",
    "driven",
    "determined",
    "ironWilled",
    "resilient",
    "spirited",
    "resolute",
  ],
  noTrouble: PERSONALITY_TYPES.filter((type) => !TROUBLE.has(type)),
};

/** Whether `value` is one the personality select holds. */
export const isPersonality = (value: string): boolean =>
  value === "" || value === "good" || value === "noTrouble" || (PERSONALITY_TYPES as readonly string[]).includes(value);

export const NO_PLAYER_FILTERS: PlayerFilterFields = {
  ...NO_PERSON_FILTERS,
  position: "",
  nationSecondary: false,
  minValue: "",
  maxValue: "",
  freeAgents: false,
  transferListed: false,
  loanListed: false,
  minWage: "",
  maxWage: "",
  minAskingPrice: "",
  maxAskingPrice: "",
  excludeNation: "",
  newgens: "",
  minHeight: "",
  maxHeight: "",
  strongFoot: "",
  homegrownNation: "",
  homegrownClub: "",
  hideOwnClub: false,
  injured: "",
  banned: "",
  traits: [],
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

/** The most pounds the game keeps in a field, an i32: a larger bound would not survive the trip to the lists. */
const MOST_POUNDS = 2_147_483_647;

/** An amount typed in the currency shown, as the pounds the game keeps; nothing for an empty or unreadable input. */
function pounds(input: string): number | undefined {
  const value = Number(input);
  return input.trim() === "" || !Number.isFinite(value) || value < 0
    ? undefined
    : Math.min(MOST_POUNDS, toPounds(value));
}

function valueBound(typed: string): number | undefined {
  const amount = whole(typed, { min: 0, max: Number.MAX_SAFE_INTEGER });
  return amount === undefined ? undefined : toPounds(amount);
}

/** The filter the inputs ask for; a field with nothing in it is left out. `kept` holds the lists `only` picks from. */
export function toPlayerFilter(fields: PlayerFilterFields, kept: KeptLists): PlayerFilter {
  const traits = fields.traits.filter((bit) => bit !== NO_TRAIT);
  return {
    ...toPersonFilter(fields, kept, "player"),
    nation: cleanNames(fields.nation) || undefined,
    position: fields.position || undefined,
    nationSecondary: fields.nationSecondary || undefined,
    minValue: valueBound(fields.minValue),
    maxValue: valueBound(fields.maxValue),
    freeAgents: fields.freeAgents || undefined,
    transferListed: fields.transferListed || undefined,
    loanListed: fields.loanListed || undefined,
    minWage: pounds(fields.minWage),
    maxWage: pounds(fields.maxWage),
    minAskingPrice: pounds(fields.minAskingPrice),
    maxAskingPrice: pounds(fields.maxAskingPrice),
    excludeNation: cleanNames(fields.excludeNation) || undefined,
    minHeight: whole(fields.minHeight, HEIGHT_RANGE),
    maxHeight: whole(fields.maxHeight, HEIGHT_RANGE),
    strongFoot: fields.strongFoot || undefined,
    homegrownNation: fields.homegrownNation.trim() || undefined,
    homegrownClub: fields.homegrownClub.trim() || undefined,
    excludeOwnClub: fields.hideOwnClub || undefined,
    injured: fields.injured === "" ? undefined : fields.injured === "only",
    banned: fields.banned === "" ? undefined : fields.banned === "only",
    traits: traits.length > 0 ? traits : undefined,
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
    // Listed, on loan offer, free or with a release clause: any of the ones ticked will do.
    anyStatus: true,
  };
}

/** How many filters are in effect; each two-ended range counts as one, and each attribute bound as one. */
export function countFilters(filter: PlayerFilter | undefined): number {
  if (!filter) {
    return 0;
  }
  const single = [
    filter.position,
    filter.minValue ?? filter.maxValue,
    filter.freeAgents,
    filter.transferListed,
    filter.loanListed,
    filter.madeByGame,
    filter.minWage ?? filter.maxWage,
    filter.minAskingPrice ?? filter.maxAskingPrice,
    filter.excludeNation,
    filter.minHeight ?? filter.maxHeight,
    filter.strongFoot,
    filter.homegrownNation,
    filter.homegrownClub,
    filter.excludeOwnClub,
    filter.injured,
    filter.banned,
    filter.traits?.length,
    filter.personalities,
    filter.minPositions,
    filter.minGrowth ?? filter.maxGrowth,
    filter.releaseClause,
    filter.minReleaseClause ?? filter.maxReleaseClause,
    filter.standing,
  ].filter((value) => value !== undefined).length;
  return single + countPersonFilters(filter);
}
