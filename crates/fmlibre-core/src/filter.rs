use std::collections::HashMap;
use std::sync::LazyLock;

use serde::Deserialize;

use crate::clubs::ClubSummary;
use crate::date::FmDate;
use crate::details::{ATTRIBUTE_GROUPS, POSITIONS};
use crate::player_facts::{Foot, Standing};
use crate::players::{PLAYABLE_RATING, PlayerSummary};
use crate::scouting::known_value;
use crate::staff::{STAFF_ATTRIBUTE_GROUPS, StaffSummary};
use crate::text::fold;

/// The attribute keys of `groups`, group after group: the order of the summaries' `attributes`.
pub(crate) fn attribute_keys(
    groups: &'static [(&'static str, &'static [&'static str])],
) -> impl Iterator<Item = &'static str> {
    groups.iter().flat_map(|(_, keys)| keys.iter().copied())
}

/// Where each attribute sits in [`PlayerSummary::attributes`] and in [`StaffSummary::attributes`].
static PLAYER_ATTRIBUTES: LazyLock<HashMap<&'static str, usize>> =
    LazyLock::new(|| attribute_keys(ATTRIBUTE_GROUPS).enumerate().map(|(i, key)| (key, i)).collect());
static STAFF_ATTRIBUTES: LazyLock<HashMap<&'static str, usize>> =
    LazyLock::new(|| attribute_keys(STAFF_ATTRIBUTE_GROUPS).enumerate().map(|(i, key)| (key, i)).collect());

/// Where the attribute `key` sits in [`PlayerSummary::attributes`].
pub(crate) fn player_attribute(key: &str) -> Option<usize> {
    PLAYER_ATTRIBUTES.get(key).copied()
}

/// Where the attribute `key` sits in [`StaffSummary::attributes`].
pub(crate) fn staff_attribute(key: &str) -> Option<usize> {
    STAFF_ATTRIBUTES.get(key).copied()
}

/// A bound on one attribute as FM shows it (1–20): at least `min` and at most `max`, either of which may be unset.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AttributeBound {
    /// An attribute key of the list's entity, e.g. "finishing" for players or "tactical" for staff.
    pub key: String,
    pub min: Option<u8>,
    pub max: Option<u8>,
}

impl AttributeBound {
    /// Whether `values`, a summary's attributes, keep to the bound. An attribute the entity does not have, or one the
    /// game's layout does not place (0), keeps to no bound: a mass edit must never widen to everyone over it.
    fn holds(&self, index: &HashMap<&'static str, usize>, values: &[u8]) -> bool {
        match index.get(self.key.as_str()).and_then(|&i| values.get(i)) {
            Some(&value) if value > 0 => {
                self.min.is_none_or(|min| value >= min) && self.max.is_none_or(|max| value <= max)
            }
            _ => false,
        }
    }
}

/// Filters the player list applies on top of a name search. Unset fields match everyone.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlayerFilter {
    /// A [`POSITIONS`] key; matches players rated [`PLAYABLE_RATING`] or more there.
    pub position: Option<String>,
    pub min_age: Option<u16>,
    pub max_age: Option<u16>,
    pub min_current_ability: Option<u16>,
    pub max_current_ability: Option<u16>,
    pub min_potential_ability: Option<i16>,
    pub max_potential_ability: Option<i16>,
    /// Bounds on the wage, in pounds a week: a player without a contract matches none.
    pub min_wage: Option<i32>,
    pub max_wage: Option<i32>,
    /// Bounds on the asking price, in pounds: a player whose club has set none matches none.
    pub min_asking_price: Option<i32>,
    pub max_asking_price: Option<i32>,
    /// Part of the nation's name, accents and case ignored.
    pub nation: Option<String>,
    /// Leaves out the players whose nation's name has this in it: the foreign players of a club, for one.
    pub exclude_nation: Option<String>,
    /// Also matches part of a secondary nationality's name, accents and case ignored; with no `nation` it
    /// changes nothing.
    pub nation_secondary: bool,
    /// Part of the club's name, accents and case ignored.
    pub club: Option<String>,
    /// Only players of the club with this UID, e.g. those a player can swap with.
    pub club_uid: Option<u32>,
    /// Only players without a club.
    pub free_agents: bool,
    /// Only players whose contract ends on or before this date.
    pub contract_expires_by: Option<FmDate>,
    /// Only players their club has put on the transfer list, and on the loan list.
    pub transfer_listed: bool,
    pub loan_listed: bool,
    /// `Some(true)` for women only, `Some(false)` for men only. Whom the layout cannot tell apart matches neither.
    pub women: Option<bool>,
    /// `Some(true)` for the players the game made (newgens) only, `Some(false)` for the database's own only. Whom the
    /// layout cannot tell apart, as where it does not place the game's mark, matches neither.
    pub made_by_game: Option<bool>,
    /// Bounds on attributes, every one of which must hold.
    pub attributes: Vec<AttributeBound>,
    /// Bounds on the height, in centimetres, and on how much he can still grow (potential less current ability).
    pub min_height: Option<u16>,
    pub max_height: Option<u16>,
    pub min_growth: Option<i32>,
    pub max_growth: Option<i32>,
    pub foot: Option<Foot>,
    /// The keys of the personality types to keep (see [`PlayerSummary::personality_type`]); none keeps them all.
    pub personalities: Vec<String>,
    /// The least positions he plays naturally or nearly so, rated 15 or more.
    pub min_positions: Option<usize>,
    /// Only players with a release clause, and bounds on it, in pounds.
    pub release_clause: bool,
    pub min_release_clause: Option<i64>,
    pub max_release_clause: Option<i64>,
    /// Of the transfer list, the loan list, no club and a release clause, any one asked for is enough; every one
    /// asked for has to hold otherwise.
    pub any_status: bool,
    /// His standing with a club: the one the user manages, whose UID and nation's the app fills in.
    pub standing: Option<Standing>,
    #[serde(skip)]
    pub standing_club: Option<u32>,
    #[serde(skip)]
    pub standing_nation: Option<u32>,
}

impl PlayerFilter {
    /// Whether the filter asks for the players' release clauses, and for where they were trained: those are read only
    /// when one does (see `player_facts.rs`).
    pub fn asks_release_clause(&self) -> bool {
        self.release_clause || self.min_release_clause.is_some() || self.max_release_clause.is_some()
    }

    pub fn asks_training(&self) -> bool {
        matches!(self.standing, Some(Standing::TrainedAtClub | Standing::TrainedInNation))
    }

    /// Whether he is available in the ways asked for (see [`PlayerFilter::any_status`]).
    fn status(&self, p: &PlayerSummary) -> bool {
        let asked = [
            (self.transfer_listed, p.transfer_listed),
            (self.loan_listed, p.loan_listed),
            (self.free_agents, p.club.is_none()),
            (self.release_clause, p.facts.release_clause.is_some()),
        ];
        let mut asked = asked.into_iter().filter(|&(asked, _)| asked).map(|(_, holds)| holds).peekable();
        if self.any_status && asked.peek().is_some() { asked.any(|holds| holds) } else { asked.all(|holds| holds) }
    }

    /// Whether he has the standing asked for; with no club of the user's to have it with, nobody has.
    fn stands(&self, p: &PlayerSummary) -> bool {
        let Some(standing) = self.standing else {
            return true;
        };
        match standing {
            Standing::TrainedAtClub => self.standing_club.is_some_and(|uid| p.facts.trained_clubs.contains(&uid)),
            Standing::TrainedInNation => self.standing_nation.is_some_and(|uid| p.facts.trained_nations.contains(&uid)),
            Standing::Domestic => self.standing_nation.is_some_and(|uid| p.nation_uid == Some(uid)),
            Standing::Foreign => self.standing_nation.is_some_and(|uid| p.nation_uid.is_some_and(|his| his != uid)),
        }
    }

    /// Whether the filter asks for secondary nationalities: only alongside a non-blank `nation`, since without one
    /// the flag changes nothing.
    pub fn asks_secondary_nation(&self) -> bool {
        self.nation_secondary && self.nation.as_deref().is_some_and(|nation| !nation.trim().is_empty())
    }

    pub fn matches(&self, p: &PlayerSummary) -> bool {
        let position = match self.position.as_deref() {
            Some(key) => {
                POSITIONS.iter().position(|&k| k == key).is_some_and(|i| p.position_ratings[i] >= PLAYABLE_RATING)
            }
            None => true,
        };
        let nation = any_of(self.nation.as_deref(), |nation| {
            contains(p.nation.as_deref(), Some(nation))
                || (self.nation_secondary
                    && p.secondary_nations.iter().any(|name| contains(Some(name.as_str()), Some(nation))))
        });
        let excluded = self.exclude_nation.as_deref().unwrap_or_default().split(',');
        position
            && self.min_age.is_none_or(|min| p.age.is_some_and(|age| age >= min))
            && self.max_age.is_none_or(|max| p.age.is_some_and(|age| age <= max))
            && self.min_current_ability.is_none_or(|min| p.current_ability >= min)
            && self.max_current_ability.is_none_or(|max| p.current_ability <= max)
            && self.min_potential_ability.is_none_or(|min| p.potential_ability >= min)
            && self.max_potential_ability.is_none_or(|max| p.potential_ability <= max)
            && within(p.wage, self.min_wage, self.max_wage)
            && within(p.asking_price, self.min_asking_price, self.max_asking_price)
            && nation
            && excluded.map(Some).all(|nation| excludes(p.nation.as_deref(), nation))
            && contains(p.club.as_deref(), self.club.as_deref())
            && self.club_uid.is_none_or(|uid| p.club_uid == Some(uid))
            && self.status(p)
            && self.contract_expires_by.is_none_or(|by| p.contract_expires.is_some_and(|end| end <= by))
            && within(p.facts.release_clause, self.min_release_clause, self.max_release_clause)
            && within(Some(p.facts.height).filter(|&cm| cm > 0), self.min_height, self.max_height)
            && within(p.growth(), self.min_growth, self.max_growth)
            && self.foot.is_none_or(|foot| p.prefers(foot))
            && self.min_positions.is_none_or(|least| p.positions.len() >= least)
            && self.stands(p)
            && (self.personalities.is_empty()
                || p.personality_type().is_some_and(|key| self.personalities.iter().any(|wanted| wanted == key)))
            && self.women.is_none_or(|women| p.woman == Some(women))
            && self.made_by_game.is_none_or(|made| p.made_by_game == Some(made))
            && self.attributes.iter().all(|bound| bound.holds(&PLAYER_ATTRIBUTES, &p.attributes))
    }
}

/// The app's player list filter, also used to select the players for a mass edit or export.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlayerListFilter {
    #[serde(flatten)]
    pub player: PlayerFilter,
    /// Inclusive bounds on known transfer values, in pounds.
    pub min_value: Option<i64>,
    pub max_value: Option<i64>,
}

impl PlayerListFilter {
    pub fn matches(&self, player: &PlayerSummary) -> bool {
        (self.min_value.is_none() && self.max_value.is_none()
            || known_value(player.transfer_value).map(i64::from).is_some_and(|value| {
                self.min_value.is_none_or(|min| value >= min) && self.max_value.is_none_or(|max| value <= max)
            }))
            && self.player.matches(player)
    }
}

/// Whether `text` contains `needle`, ignoring accents and case; an empty needle matches anything.
/// Whether `holds` for any of the names in `list`, parted by commas; true for no list, or one with nothing in it.
fn any_of(list: Option<&str>, holds: impl Fn(&str) -> bool) -> bool {
    let mut names = list.unwrap_or_default().split(',').map(str::trim).filter(|name| !name.is_empty()).peekable();
    names.peek().is_none() || names.any(holds)
}

/// Whether `text` does not have `needle` in it, accents and case ignored; true for no needle, and for no text.
fn excludes(text: Option<&str>, needle: Option<&str>) -> bool {
    match needle.map(str::trim).filter(|n| !n.is_empty()) {
        Some(needle) => !text.is_some_and(|text| fold(text).contains(&fold(needle))),
        None => true,
    }
}

fn contains(text: Option<&str>, needle: Option<&str>) -> bool {
    match needle.map(str::trim).filter(|n| !n.is_empty()) {
        Some(needle) => text.is_some_and(|text| fold(text).contains(&fold(needle))),
        None => true,
    }
}

/// Columns the player list can be sorted by.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlayerSort {
    #[default]
    CurrentAbility,
    PotentialAbility,
    Age,
    Name,
    Nation,
    Club,
    ContractExpires,
    Value,
}

#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlayerOrder {
    pub by: PlayerSort,
    pub ascending: bool,
}

/// Sorts `players` by `order`; unknown values go last either way. Text compares without
/// accents or case. The sort is stable: equal players keep their order, which after a
/// search is best first.
pub fn sort_players(players: &mut [&PlayerSummary], order: PlayerOrder) {
    sort_rows(players, order.ascending, |p| match order.by {
        PlayerSort::CurrentAbility => Some(SortKey::Number(p.current_ability.into())),
        PlayerSort::PotentialAbility => Some(SortKey::Number(p.potential_ability.into())),
        PlayerSort::Age => p.age.map(|age| SortKey::Number(age.into())),
        PlayerSort::Name => Some(SortKey::Text(&p.name)),
        PlayerSort::Nation => p.nation.as_deref().map(SortKey::Text),
        PlayerSort::Club => p.club.as_deref().map(SortKey::Text),
        PlayerSort::ContractExpires => p.contract_expires.map(|end| SortKey::Number(end.to_number())),
        PlayerSort::Value => known_value(p.transfer_value).map(|value| SortKey::Number(value.into())),
    });
}

/// What a row of a list is sorted by: a number, or a text, which compares without accents or case.
enum SortKey<'a> {
    Number(i64),
    Text(&'a str),
}

/// Sorts `rows` by what `key` gives each, the lowest first when `ascending`; the rows it gives nothing for go last
/// either way. The sort is stable: equal rows keep their order.
fn sort_rows<'a, T>(rows: &mut [&'a T], ascending: bool, key: impl Fn(&'a T) -> Option<SortKey<'a>>) {
    /// A key as it is compared.
    #[derive(PartialEq, Eq, PartialOrd, Ord)]
    enum Compared {
        Number(i64),
        Text(String),
    }
    // Fold each distinct text once rather than on every comparison.
    let mut folded: HashMap<&str, String> = HashMap::new();
    let mut keyed: Vec<(Option<Compared>, &'a T)> = rows
        .iter()
        .map(|&row| {
            let compared = key(row).map(|key| match key {
                SortKey::Number(number) => Compared::Number(number),
                SortKey::Text(text) => Compared::Text(folded.entry(text).or_insert_with(|| fold(text)).clone()),
            });
            (compared, row)
        })
        .collect();
    keyed.sort_by(|(a, _), (b, _)| match (a, b) {
        (Some(a), Some(b)) if ascending => a.cmp(b),
        (Some(a), Some(b)) => b.cmp(a),
        _ => b.is_some().cmp(&a.is_some()),
    });
    for (slot, (_, row)) in rows.iter_mut().zip(keyed) {
        *slot = row;
    }
}

/// How good a member of staff without a contract must be at a job, as the average of its attributes ×10, to match a
/// filter on it: 11 of 20.
pub const FIT_FOR_JOB: u16 = 110;

/// Filters for the staff list, the player list's where they apply to staff. Unset fields match everyone.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StaffFilter {
    /// FM job code; a player-coach variant (code + 1) matches too.
    pub job: Option<u8>,
    pub min_age: Option<u16>,
    pub max_age: Option<u16>,
    pub min_current_ability: Option<u16>,
    pub min_potential_ability: Option<i16>,
    /// Part of the nation's name, accents and case ignored.
    pub nation: Option<String>,
    /// Part of the employer's name, accents and case ignored.
    pub club: Option<String>,
    /// Only the staff of the club with this UID, as its Staff tab lists them, e.g. for a mass edit of them all.
    pub club_uid: Option<u32>,
    /// Only staff without a contract.
    pub unemployed: bool,
    /// Only contracts ending on or before this date.
    pub contract_expires_by: Option<FmDate>,
    /// `Some(true)` for women only, `Some(false)` for men only. Whom the layout cannot tell apart matches neither.
    pub women: Option<bool>,
    /// Bounds on attributes, every one of which must hold.
    pub attributes: Vec<AttributeBound>,
}

impl StaffFilter {
    pub fn matches(&self, s: &StaffSummary) -> bool {
        self.job.is_none_or(|job| match s.job {
            Some(code) => code == job || code == job + 1,
            // Someone without a contract has no job: he matches one he would be fit for, as FM's own search does by
            // the jobs he would take.
            None => crate::advice::job_suitability(s, job).is_some_and(|score| score >= FIT_FOR_JOB),
        }) && self.min_age.is_none_or(|min| s.age.is_some_and(|age| age >= min))
            && self.max_age.is_none_or(|max| s.age.is_some_and(|age| age <= max))
            && self.min_current_ability.is_none_or(|min| s.current_ability >= min)
            && self.min_potential_ability.is_none_or(|min| s.potential_ability >= min)
            && contains(s.nation.as_deref(), self.nation.as_deref())
            && contains(s.club.as_deref(), self.club.as_deref())
            && self.club_uid.is_none_or(|uid| s.club_uid == Some(uid))
            && (!self.unemployed || s.job.is_none())
            && self.contract_expires_by.is_none_or(|by| s.contract_expires.is_some_and(|end| end <= by))
            && self.women.is_none_or(|women| s.woman == Some(women))
            && self.attributes.iter().all(|bound| bound.holds(&STAFF_ATTRIBUTES, &s.attributes))
    }
}

/// Columns the staff list can be sorted by.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StaffSort {
    #[default]
    CurrentAbility,
    PotentialAbility,
    Age,
    Name,
    Nation,
    Club,
}

#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StaffOrder {
    pub by: StaffSort,
    pub ascending: bool,
}

/// Sorts `staff` by `order` as [`sort_players`] sorts players. Unlike the search's own order, it does not put the
/// human manager first.
pub fn sort_staff(staff: &mut [&StaffSummary], order: StaffOrder) {
    sort_rows(staff, order.ascending, |s| match order.by {
        StaffSort::CurrentAbility => Some(SortKey::Number(s.current_ability.into())),
        StaffSort::PotentialAbility => Some(SortKey::Number(s.potential_ability.into())),
        StaffSort::Age => s.age.map(|age| SortKey::Number(age.into())),
        StaffSort::Name => Some(SortKey::Text(&s.name)),
        StaffSort::Nation => s.nation.as_deref().map(SortKey::Text),
        StaffSort::Club => s.club.as_deref().map(SortKey::Text),
    });
}

/// Filters for the club list. Unset fields match every club; a club whose nation, league or reputation is not known
/// keeps to no filter on it, so that a mass edit never widens to it.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ClubFilter {
    /// `Some(true)` for women's clubs only, `Some(false)` for men's clubs only.
    pub women: Option<bool>,
    /// Part of the name of the nation the club is from, accents and case ignored.
    pub nation: Option<String>,
    /// Only the clubs whose senior team plays in the league with this UID this season.
    pub league_uid: Option<u32>,
    /// Bounds on the reputation, 0–10000 as stored.
    pub min_reputation: Option<u16>,
    pub max_reputation: Option<u16>,
}

impl ClubFilter {
    pub fn matches(&self, c: &ClubSummary) -> bool {
        self.women.is_none_or(|women| c.women == women)
            && contains(c.nation.as_deref(), self.nation.as_deref())
            && self.league_uid.is_none_or(|uid| c.league_uid == Some(uid))
            && self.min_reputation.is_none_or(|min| c.reputation.is_some_and(|rep| rep >= min))
            && self.max_reputation.is_none_or(|max| c.reputation.is_some_and(|rep| rep <= max))
    }
}

/// Whether `value` lies within the bounds given, `min` and `max`: always without bounds, never without a value.
fn within<T: PartialOrd + Copy>(value: Option<T>, min: Option<T>, max: Option<T>) -> bool {
    if min.is_none() && max.is_none() {
        return true;
    }
    value.is_some_and(|value| min.is_none_or(|min| value >= min) && max.is_none_or(|max| value <= max))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn player(name: &str, age: Option<u16>, ca: u16, club: Option<&str>, st: u8) -> PlayerSummary {
        let mut position_ratings = [1u8; 15];
        position_ratings[12] = st;
        PlayerSummary {
            id: None,
            uid: 1,
            name: name.to_owned(),
            full_name: None,
            date_of_birth: None,
            age,
            nation: Some("Türkiye".to_owned()),
            nation_uid: None,
            secondary_nations: Vec::new(),
            club: club.map(str::to_owned),
            club_uid: None,
            positions: Vec::new(),
            contract_expires: Some(FmDate { year: 2027, month: 6, day: 30 }),
            current_ability: ca,
            potential_ability: ca as i16 + 10,
            position_ratings,
            nation_address: 0,
            attributes: vec![10; PLAYER_ATTRIBUTES.len()],
            transfer_listed: false,
            loan_listed: false,
            transfer_value: None,
            woman: Some(false),
            reputation: 0,
            wage: None,
            asking_price: None,
            value: None,
            made_by_game: Some(false),
            facts: Default::default(),
            address: 0,
            shift: 0,
        }
    }

    fn staff(name: &str, age: Option<u16>, ca: u16, club: Option<&str>, job: Option<u8>) -> StaffSummary {
        StaffSummary {
            uid: 1,
            name: name.to_owned(),
            full_name: None,
            date_of_birth: None,
            age,
            nation: Some("Nederland".to_owned()),
            nation_uid: None,
            nation_address: 0,
            club: club.map(str::to_owned),
            club_uid: None,
            job,
            current_ability: ca,
            potential_ability: ca as i16 + 5,
            is_human: false,
            attributes: vec![10; STAFF_ATTRIBUTES.len()],
            contract_expires: club.map(|_| FmDate { year: 2027, month: 7, day: 31 }),
            woman: Some(false),
            address: 0,
            shift: 0,
        }
    }

    fn bound(key: &str, min: Option<u8>, max: Option<u8>) -> AttributeBound {
        AttributeBound { key: key.to_owned(), min, max }
    }

    fn club(name: &str, nation: Option<&str>, league: Option<u32>, reputation: Option<u16>) -> ClubSummary {
        ClubSummary {
            uid: 1,
            name: name.to_owned(),
            short_name: None,
            women: false,
            reputation,
            founded: None,
            nation: nation.map(str::to_owned),
            nation_uid: None,
            league: league.map(|uid| format!("League {uid}")),
            league_uid: league,
            league_nation: None,
            address: 0,
        }
    }

    #[test]
    fn club_filters_combine() {
        let cardiff = club("Cardiff City", Some("Wales"), Some(9), Some(5273));
        let persija = club("Persija Jakarta", Some("Indonésia"), Some(70), Some(3200));
        let unknown = club("Somewhere", None, None, None);
        let by = |filter: ClubFilter| {
            [&cardiff, &persija, &unknown]
                .into_iter()
                .filter(|c| filter.matches(c))
                .map(|c| c.name.as_str())
                .collect::<Vec<_>>()
        };
        assert_eq!(by(ClubFilter::default()), ["Cardiff City", "Persija Jakarta", "Somewhere"]);
        // A nation by part of its name, accents and case ignored.
        assert_eq!(by(ClubFilter { nation: Some("indonesia".into()), ..Default::default() }), ["Persija Jakarta"]);
        assert_eq!(by(ClubFilter { league_uid: Some(9), ..Default::default() }), ["Cardiff City"]);
        assert_eq!(by(ClubFilter { min_reputation: Some(5000), ..Default::default() }), ["Cardiff City"]);
        assert_eq!(by(ClubFilter { max_reputation: Some(5000), ..Default::default() }), ["Persija Jakarta"]);
        // Every filter must hold; a club whose nation, league or reputation is unknown keeps to none of them.
        let both = ClubFilter { nation: Some("wal".into()), max_reputation: Some(5000), ..Default::default() };
        assert!(by(both).is_empty());
        assert_eq!(by(ClubFilter { women: Some(false), ..Default::default() }).len(), 3);
    }

    #[test]
    fn abilities_wages_and_prices_have_both_bounds() {
        let mut player = player("Rashford", Some(28), 140, Some("Barcelona"), 18);
        player.potential_ability = 150;
        player.wage = Some(300_000);
        player.asking_price = None;
        let bounded = |f: PlayerFilter| f.matches(&player);
        assert!(bounded(PlayerFilter { max_current_ability: Some(140), ..PlayerFilter::default() }));
        assert!(!bounded(PlayerFilter { max_current_ability: Some(139), ..PlayerFilter::default() }));
        assert!(!bounded(PlayerFilter { max_potential_ability: Some(149), ..PlayerFilter::default() }));
        assert!(bounded(PlayerFilter { min_wage: Some(200_000), max_wage: Some(300_000), ..PlayerFilter::default() }));
        assert!(!bounded(PlayerFilter { max_wage: Some(250_000), ..PlayerFilter::default() }));
        // No price set: any bound on the price leaves him out.
        assert!(!bounded(PlayerFilter { max_asking_price: Some(i32::MAX), ..PlayerFilter::default() }));
        player.asking_price = Some(50_000_000);
        assert!(PlayerFilter { min_asking_price: Some(10_000_000), ..PlayerFilter::default() }.matches(&player));
    }

    #[test]
    fn women_and_men() {
        let mut player = player("Bonmatí", Some(28), 170, Some("Barcelona"), 1);
        let women = PlayerFilter { women: Some(true), ..PlayerFilter::default() };
        let men = PlayerFilter { women: Some(false), ..PlayerFilter::default() };
        assert!(men.matches(&player) && !women.matches(&player));
        player.woman = Some(true);
        assert!(women.matches(&player) && !men.matches(&player));
        // Where the layout cannot tell, the player is neither, and only a list without the filter shows him.
        player.woman = None;
        assert!(!women.matches(&player) && !men.matches(&player));
        assert!(PlayerFilter::default().matches(&player));
    }

    #[test]
    fn newgens() {
        let mut player = player("Yıldız", Some(16), 90, Some("Fenerbahçe"), 1);
        let newgens = PlayerFilter { made_by_game: Some(true), ..PlayerFilter::default() };
        let database = PlayerFilter { made_by_game: Some(false), ..PlayerFilter::default() };
        assert!(!newgens.matches(&player) && database.matches(&player));
        player.made_by_game = Some(true);
        assert!(newgens.matches(&player) && !database.matches(&player));
        // With the other filters, as a mass edit of the newgens' potential takes them.
        let promising = PlayerFilter { min_potential_ability: Some(150), ..newgens.clone() };
        assert!(!promising.matches(&player));
        player.potential_ability = 170;
        assert!(promising.matches(&player));
        // Where the layout does not place the game's mark, neither: a mass edit must never widen to everyone.
        player.made_by_game = None;
        assert!(!newgens.matches(&player) && !database.matches(&player));
        assert!(PlayerFilter::default().matches(&player));
    }

    #[test]
    fn staff_filters_combine() {
        let mut coach = staff("Wiegman", Some(56), 160, Some("England Women"), Some(16));
        coach.woman = Some(true);
        let filter = StaffFilter {
            job: Some(16),
            min_age: Some(50),
            max_age: Some(60),
            min_current_ability: Some(150),
            min_potential_ability: Some(160),
            nation: Some("nederland".to_owned()),
            club: Some("england".to_owned()),
            contract_expires_by: Some(FmDate { year: 2027, month: 12, day: 31 }),
            women: Some(true),
            ..StaffFilter::default()
        };
        assert!(filter.matches(&coach));
        assert!(!StaffFilter { women: Some(false), ..StaffFilter::default() }.matches(&coach));
        assert!(!StaffFilter { max_age: Some(55), ..StaffFilter::default() }.matches(&coach));
        assert!(!StaffFilter { min_potential_ability: Some(170), ..StaffFilter::default() }.matches(&coach));
        assert!(!StaffFilter { club: Some("arsenal".to_owned()), ..StaffFilter::default() }.matches(&coach));
        assert!(!StaffFilter { unemployed: true, ..StaffFilter::default() }.matches(&coach));
        let by = |year| StaffFilter {
            contract_expires_by: Some(FmDate { year, month: 1, day: 1 }),
            ..StaffFilter::default()
        };
        assert!(!by(2027).matches(&coach) && by(2028).matches(&coach));
        // A club by its UID: that club's staff only, as its Staff tab lists them.
        coach.club_uid = Some(1306);
        let at = |uid| StaffFilter { club_uid: Some(uid), ..StaffFilter::default() };
        assert!(at(1306).matches(&coach) && !at(602).matches(&coach));

        // Without a contract: no club and no end, so only the unemployed filter takes him.
        let free = staff("Ten Hag", None, 150, None, None);
        assert!(StaffFilter { unemployed: true, ..StaffFilter::default() }.matches(&free));
        assert!(!by(2030).matches(&free));
        assert!(!at(1306).matches(&free));
        assert!(!StaffFilter { min_age: Some(30), ..StaffFilter::default() }.matches(&free));
        assert!(!StaffFilter { nation: Some("türk".to_owned()), ..StaffFilter::default() }.matches(&free));
    }

    #[test]
    fn secondary_nation() {
        let other = player("Other", None, 100, None, 1);
        let mut player = player("Arda", Some(19), 140, Some("Fenerbahçe"), 18);
        player.secondary_nations = vec!["Nederland".to_owned(), "Côte d'Ivoire".to_owned()];
        let by = |nation: &str, nation_secondary: bool| PlayerFilter {
            nation: Some(nation.to_owned()),
            nation_secondary,
            ..PlayerFilter::default()
        };
        // A secondary nationality matches only while the filter asks for it, accents and case ignored either way.
        assert!(!by("nederland", false).matches(&player) && by("nederland", true).matches(&player));
        assert!(!by("ivoire", false).matches(&player) && by("ivoire", true).matches(&player));
        // The primary nationality matches either way, folded as it does now.
        assert!(by("turkiye", false).matches(&player) && by("turkiye", true).matches(&player));
        // With no nation asked for, the flag changes nothing.
        let only_secondary = PlayerFilter { nation_secondary: true, ..PlayerFilter::default() };
        assert!(only_secondary.matches(&player) && only_secondary.matches(&other));
        // The other filters still hold over a secondary match.
        let listed = PlayerFilter { nation_secondary: true, free_agents: true, ..by("nederland", true) };
        assert!(!listed.matches(&player));
    }

    #[test]
    fn secondary_nations_are_asked_for_only_with_a_nation() {
        let filter = |nation: Option<&str>, nation_secondary: bool| PlayerFilter {
            nation: nation.map(str::to_owned),
            nation_secondary,
            ..PlayerFilter::default()
        };
        assert!(filter(Some("Poland"), true).asks_secondary_nation());
        assert!(!filter(Some("Poland"), false).asks_secondary_nation());
        // Blank is no nation: the read would not change what the filter matches.
        assert!(!filter(None, true).asks_secondary_nation());
        assert!(!filter(Some("   "), true).asks_secondary_nation());
        // A missing flag in an older message means no secondary nationalities, and the flag does not ask without one.
        let sent: PlayerListFilter = serde_json::from_str(r#"{"nation":"Poland"}"#).unwrap();
        assert!(!sent.player.nation_secondary && !sent.player.asks_secondary_nation());
        let sent: PlayerListFilter = serde_json::from_str(r#"{"nation":"Poland","nationSecondary":true}"#).unwrap();
        assert!(sent.player.nation_secondary && sent.player.asks_secondary_nation());
    }

    #[test]
    fn attribute_bounds_and_listings() {
        let mut striker = player("Arda", Some(19), 140, Some("Fenerbahçe"), 18);
        striker.attributes[PLAYER_ATTRIBUTES["finishing"]] = 17;
        striker.attributes[PLAYER_ATTRIBUTES["injury_proneness"]] = 4;
        let with = |attributes| PlayerFilter { attributes, ..PlayerFilter::default() };
        assert!(with(vec![bound("finishing", Some(15), None)]).matches(&striker));
        assert!(
            with(vec![bound("finishing", Some(15), None), bound("injury_proneness", None, Some(5))]).matches(&striker)
        );
        assert!(!with(vec![bound("finishing", Some(18), None)]).matches(&striker));
        assert!(!with(vec![bound("injury_proneness", None, Some(3))]).matches(&striker));
        // A key players do not have, or an attribute the layout does not place, matches no one.
        assert!(!with(vec![bound("tactical", None, None)]).matches(&striker));
        striker.attributes[PLAYER_ATTRIBUTES["flair"]] = 0;
        assert!(!with(vec![bound("flair", None, Some(20))]).matches(&striker));

        assert!(!PlayerFilter { transfer_listed: true, ..PlayerFilter::default() }.matches(&striker));
        striker.transfer_listed = true;
        assert!(PlayerFilter { transfer_listed: true, ..PlayerFilter::default() }.matches(&striker));
        assert!(!PlayerFilter { loan_listed: true, ..PlayerFilter::default() }.matches(&striker));
    }

    #[test]
    fn filters_combine() {
        let striker = player("Arda", Some(19), 140, Some("Fenerbahçe"), 18);
        let filter = PlayerFilter {
            position: Some("st".to_owned()),
            max_age: Some(21),
            min_current_ability: Some(120),
            nation: Some("turkiye".to_owned()),
            club: Some("fenerbahce".to_owned()),
            contract_expires_by: Some(FmDate { year: 2027, month: 12, day: 31 }),
            ..PlayerFilter::default()
        };
        assert!(filter.matches(&striker));
        assert!(!PlayerFilter { position: Some("gk".to_owned()), ..PlayerFilter::default() }.matches(&striker));
        assert!(!PlayerFilter { free_agents: true, ..PlayerFilter::default() }.matches(&striker));
        assert!(!PlayerFilter { min_age: Some(20), ..PlayerFilter::default() }.matches(&striker));
        let no_age = player("Unknown", None, 100, None, 1);
        assert!(!PlayerFilter { max_age: Some(30), ..PlayerFilter::default() }.matches(&no_age));
        assert!(PlayerFilter { free_agents: true, ..PlayerFilter::default() }.matches(&no_age));
    }

    #[test]
    fn value_bounds_match_only_known_values_in_range() {
        let mut player = player("A", None, 100, None, 1);
        let filters = [
            PlayerListFilter::default(),
            PlayerListFilter { min_value: Some(1_000), ..PlayerListFilter::default() },
            PlayerListFilter { max_value: Some(2_000), ..PlayerListFilter::default() },
            PlayerListFilter { min_value: Some(1_000), max_value: Some(2_000), ..PlayerListFilter::default() },
        ];
        for (value, expected) in [
            (Some(0), [true, false, true, false]),
            (Some(1_000), [true, true, true, true]),
            (Some(2_000), [true, true, true, true]),
            (Some(2_001), [true, true, false, false]),
            (Some(crate::scouting::NOT_FOR_SALE), [true, false, false, false]),
            (Some(-1), [true, false, false, false]),
            (None, [true, false, false, false]),
        ] {
            player.transfer_value = value;
            for (filter, matches) in filters.iter().zip(expected) {
                assert_eq!(filter.matches(&player), matches, "{value:?} with {filter:?}");
            }
        }
    }

    #[test]
    fn list_filter_reads_value_bounds_alongside_existing_fields() {
        let filter: PlayerListFilter =
            serde_json::from_str(r#"{"position":"st","minValue":0,"maxValue":2000}"#).unwrap();
        let mut striker = player("A", None, 100, None, 18);
        striker.transfer_value = Some(0);
        assert_eq!((filter.min_value, filter.max_value), (Some(0), Some(2_000)));
        assert!(filter.matches(&striker));
        striker.position_ratings[POSITIONS.iter().position(|&key| key == "st").unwrap()] = 1;
        assert!(!filter.matches(&striker));
    }

    #[test]
    fn sorting_by_value_puts_not_for_sale_and_never_valued_players_last() {
        let with_value = |name, value| {
            let mut row = player(name, None, 100, None, 1);
            row.transfer_value = Some(value);
            row
        };
        let cheap = with_value("Cheap", 0);
        let expensive = with_value("Expensive", 2_000);
        let not_for_sale = with_value("Not for sale", crate::scouting::NOT_FOR_SALE);
        let never_valued = with_value("Never valued", -1);
        for (ascending, expected) in [
            (false, ["Expensive", "Cheap", "Not for sale", "Never valued"]),
            (true, ["Cheap", "Expensive", "Not for sale", "Never valued"]),
        ] {
            let mut list = [&not_for_sale, &cheap, &never_valued, &expensive];
            sort_players(&mut list, PlayerOrder { by: PlayerSort::Value, ascending });
            assert_eq!(list.map(|p| p.name.as_str()), expected);
        }
    }

    #[test]
    fn sorting_puts_unknowns_last() {
        let a = player("A", Some(30), 100, Some("X"), 1);
        let b = player("B", None, 120, Some("Y"), 1);
        let c = player("C", Some(20), 110, None, 1);
        let mut list = vec![&a, &b, &c];
        sort_players(&mut list, PlayerOrder { by: PlayerSort::Age, ascending: true });
        assert_eq!(list.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["C", "A", "B"]);
        sort_players(&mut list, PlayerOrder { by: PlayerSort::Age, ascending: false });
        assert_eq!(list.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["A", "C", "B"]);
        sort_players(&mut list, PlayerOrder { by: PlayerSort::CurrentAbility, ascending: false });
        assert_eq!(list.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["B", "C", "A"]);
    }

    #[test]
    fn staff_sorting() {
        let mut human = staff("Zeki", Some(40), 120, Some("Arsenal"), Some(16));
        human.is_human = true;
        let free = staff("Ünal", None, 160, None, None);
        let coach = staff("Ali", Some(55), 140, Some("Beşiktaş"), Some(2));
        let mut list = vec![&human, &free, &coach];
        let by = |by, ascending| StaffOrder { by, ascending };
        let names = |list: &[&StaffSummary]| list.iter().map(|s| s.name.clone()).collect::<Vec<_>>();
        sort_staff(&mut list, by(StaffSort::Name, true));
        assert_eq!(names(&list), ["Ali", "Ünal", "Zeki"]);
        sort_staff(&mut list, by(StaffSort::CurrentAbility, false));
        assert_eq!(names(&list), ["Ünal", "Ali", "Zeki"]);
        // No age and no club go last, whichever way.
        sort_staff(&mut list, by(StaffSort::Age, false));
        assert_eq!(names(&list), ["Ali", "Zeki", "Ünal"]);
        sort_staff(&mut list, by(StaffSort::Club, true));
        assert_eq!(names(&list), ["Zeki", "Ali", "Ünal"]);
        sort_staff(&mut list, by(StaffSort::Club, false));
        assert_eq!(names(&list), ["Ali", "Zeki", "Ünal"]);
    }

    #[test]
    fn text_sorts_ignore_accents_and_keep_ties_in_order() {
        let ozil = player("Özil", Some(30), 150, Some("Fenerbahçe"), 1);
        let pele = player("pelé", Some(30), 160, Some("Santos"), 1);
        let zico = player("Zico", Some(30), 140, Some("Flamengo"), 1);
        let mut list = vec![&zico, &pele, &ozil];
        sort_players(&mut list, PlayerOrder { by: PlayerSort::Name, ascending: true });
        assert_eq!(list.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Özil", "pelé", "Zico"]);
        sort_players(&mut list, PlayerOrder { by: PlayerSort::Club, ascending: true });
        assert_eq!(list.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Özil", "Zico", "pelé"]);
        // Same age: the incoming order (here by club) decides.
        sort_players(&mut list, PlayerOrder { by: PlayerSort::Age, ascending: true });
        assert_eq!(list.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Özil", "Zico", "pelé"]);
    }

    #[test]
    fn staff_without_a_contract_match_the_jobs_they_are_fit_for() {
        let with = |value: u8| StaffSummary {
            uid: 1,
            name: "Free".to_owned(),
            full_name: None,
            date_of_birth: None,
            age: Some(45),
            nation: None,
            nation_uid: None,
            nation_address: 0,
            club: None,
            club_uid: None,
            job: None,
            current_ability: 100,
            potential_ability: 100,
            is_human: false,
            attributes: vec![value; attribute_keys(crate::STAFF_ATTRIBUTE_GROUPS).count()],
            contract_expires: None,
            woman: Some(false),
            address: 0,
            shift: 0,
        };
        let scouts = StaffFilter { job: Some(14), unemployed: true, ..StaffFilter::default() };
        assert!(scouts.matches(&with(14)));
        assert!(!scouts.matches(&with(8)), "not good enough");
        assert!(!StaffFilter { job: Some(16), ..scouts.clone() }.matches(&with(20)), "a job the advice does not weigh");
    }

    #[test]
    fn the_wider_filters_match_what_they_ask() {
        let mut p = player("A", Some(24), 120, Some("Persija"), 18);
        p.potential_ability = 145;
        p.facts.height = 187;
        p.positions = vec!["st", "amc"];
        p.nation = Some("Indonesia".to_owned());
        p.nation_uid = Some(113);
        let is = |filter: PlayerFilter| filter.matches(&p);
        let none = PlayerFilter::default;
        assert!(is(PlayerFilter { min_height: Some(185), min_growth: Some(20), min_positions: Some(2), ..none() }));
        assert!(!is(PlayerFilter { max_height: Some(180), ..none() }));
        assert!(!is(PlayerFilter { min_growth: Some(26), ..none() }));
        assert!(!is(PlayerFilter { min_positions: Some(3), ..none() }));
        // Nations parted by commas: any of them, and none of those left out.
        assert!(is(PlayerFilter { nation: Some("Brazil, Indonesia".to_owned()), ..none() }));
        assert!(!is(PlayerFilter { nation: Some("Brazil, Japan".to_owned()), ..none() }));
        assert!(is(PlayerFilter { nation: Some(" , ".to_owned()), ..none() }));
        assert!(!is(PlayerFilter { exclude_nation: Some("Brazil, Indonesia".to_owned()), ..none() }));
        assert!(is(PlayerFilter { exclude_nation: Some("Brazil, ".to_owned()), ..none() }));
        // His standing with a club of nation 113; without one nobody has it.
        let standing = |standing, nation| PlayerFilter { standing: Some(standing), standing_nation: nation, ..none() };
        assert!(is(standing(Standing::Domestic, Some(113))));
        assert!(!is(standing(Standing::Foreign, Some(113))));
        assert!(!is(standing(Standing::Domestic, None)));
        assert!(!is(standing(Standing::TrainedInNation, Some(113))));
    }

    #[test]
    fn any_status_asked_for_is_enough_when_the_filter_says_so() {
        let mut p = player("A", Some(24), 120, Some("Persija"), 18);
        p.loan_listed = true;
        let filter = PlayerFilter { transfer_listed: true, loan_listed: true, ..PlayerFilter::default() };
        assert!(!filter.matches(&p), "every one, as the lists' other callers ask");
        assert!(PlayerFilter { any_status: true, ..filter.clone() }.matches(&p));
        assert!(!PlayerFilter { any_status: true, loan_listed: false, ..filter }.matches(&p));
        assert!(PlayerFilter { any_status: true, ..PlayerFilter::default() }.matches(&p), "none asked for");
    }

    #[test]
    fn a_player_is_kept_by_his_personality_and_foot() {
        let mut p = player("A", Some(24), 120, Some("Persija"), 18);
        assert_eq!(p.personality_type(), None, "not read");
        // Adaptability, ambition, loyalty, pressure, professionalism, sportsmanship, temperament, controversy.
        p.facts.personality = [10, 12, 15, 15, 15, 15, 15, 5];
        p.attributes[player_attribute("determination").unwrap()] = 15;
        assert_eq!(p.personality_type(), Some("modelCitizen"));
        p.facts.personality[4] = 18;
        p.facts.personality[5] = 10;
        assert_eq!(p.personality_type(), Some("professional"));
        let wanted = |key: &str| PlayerFilter { personalities: vec![key.to_owned()], ..PlayerFilter::default() };
        assert!(wanted("professional").matches(&p));
        assert!(!wanted("balanced").matches(&p));
        p.attributes[player_attribute("left_foot").unwrap()] = 20;
        assert!(p.prefers(Foot::Left) && !p.prefers(Foot::Right) && !p.prefers(Foot::Either));
        p.attributes[player_attribute("right_foot").unwrap()] = 16;
        assert!(p.prefers(Foot::Either));
    }
}
