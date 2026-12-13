//! What the player list filters by besides a row's own columns: height, personality, release clause and where a player
//! was trained. Height and personality come with the list; the clause and the trainings take reads of their own for every
//! player, so they are read when a filter first asks for them (see `Session::release_clause` and `Session::trained`).

use fmlibre_mem::is_user_pointer;
use serde::Deserialize;

use crate::clauses::RELEASE_CLAUSES;
use crate::details::{PERSONALITY, read_clauses};
use crate::filter::player_attribute;
use crate::players::PlayerSummary;
use crate::relations::Tie;
use crate::session::Session;

/// The first players the game makes have UIDs from here: the guess where its mark of them cannot be read.
const FIRST_NEWGEN_UID: u32 = 2_002_000_000;

#[derive(Debug, Clone, Default)]
pub struct PlayerFacts {
    /// Centimetres; 0 where it is not known.
    pub height: u16,
    /// 1–20 each, in [`PERSONALITY`] order; 0 where they were not read.
    pub personality: [u8; PERSONALITY.len()],
    /// The lowest release clause of his contract, in pounds; none without one, and until the clauses are read.
    pub release_clause: Option<i64>,
    /// The UIDs of the nations and the clubs he was trained in; empty until the trainings are read.
    pub trained_nations: Vec<u32>,
    pub trained_clubs: Vec<u32>,
}

/// Whom a filter keeps by his standing with a club: trained at it, trained in its nation, or of its nation or not.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Standing {
    TrainedAtClub,
    TrainedInNation,
    Domestic,
    Foreign,
}

/// The foot a player prefers: the better of the two, or either when he is strong with both.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Foot {
    Left,
    Right,
    Either,
}

/// The least both feet rate for a player to be strong with either.
const STRONG_FOOT: u8 = 15;

impl PlayerSummary {
    fn attribute(&self, key: &str) -> u8 {
        player_attribute(key).and_then(|at| self.attributes.get(at)).copied().unwrap_or(0)
    }

    /// Whether `foot` is the one he prefers.
    pub fn prefers(&self, foot: Foot) -> bool {
        let (left, right) = (self.attribute("left_foot"), self.attribute("right_foot"));
        match foot {
            Foot::Left => left > right,
            Foot::Right => right > left,
            Foot::Either => left >= STRONG_FOOT && right >= STRONG_FOOT,
        }
    }

    /// How much he can still grow, for a potential the game has settled: one it keeps as a range tells nothing.
    pub fn growth(&self) -> Option<i32> {
        (self.potential_ability > 0).then(|| i32::from(self.potential_ability) - i32::from(self.current_ability))
    }

    /// The personality type the game gives him, by its key: the rules of `personality.ts`, which the profile shows it
    /// by, tried in the same order. None where his values were not read.
    pub fn personality_type(&self) -> Option<&'static str> {
        let value = |key: &str| PERSONALITY.iter().position(|&name| name == key).map(|at| self.facts.personality[at]);
        let (a, lo, p) = (value("ambition")?, value("loyalty")?, value("pressure")?);
        let (pr, s, t) = (value("professionalism")?, value("sportsmanship")?, value("temperament")?);
        let (d, l) = (self.attribute("determination"), self.attribute("leadership"));
        if a == 0 || pr == 0 || d == 0 {
            return None;
        }
        let adult = self.age.is_some_and(|age| age >= 23);
        let newgen = self.made_by_game.unwrap_or(self.uid >= FIRST_NEWGEN_UID);
        let rules = [
            ("modelCitizen", d >= 15 && lo >= 15 && p >= 15 && pr >= 15 && s >= 15 && t >= 15 && a >= 12),
            ("perfectionist", d >= 14 && a >= 14 && pr >= 14 && t <= 9),
            ("temperamental", newgen && pr <= 10 && t <= 4),
            ("bornLeader", adult && l >= 19 && d >= 20),
            ("charismaticLeader", adult && l >= 19 && s >= 18 && t >= 18),
            ("leader", adult && l >= 19),
            ("modelProfessional", adult && pr >= 20),
            ("professional", pr >= 18),
            ("slack", newgen && d <= 9 && pr <= 1),
            ("casual", newgen && d <= 9 && pr <= 4),
            ("driven", d >= 18 && a >= 12),
            ("mercenary", newgen && a >= 16 && lo <= 3),
            ("fickle", newgen && a >= 16 && lo <= 6),
            ("veryAmbitious", a >= 20 && lo <= 9),
            ("ambitious", a >= 16 && lo <= 9),
            ("determined", d >= 18),
            ("unambitious", newgen && a <= 5 && lo >= 11),
            ("unsporting", newgen && s <= 1 && d >= 11),
            ("realist", newgen && s <= 4 && d >= 11),
            ("honest", s >= 20 && d <= 9),
            ("sporting", s >= 18 && d <= 9),
            ("easilyDiscouraged", newgen && d <= 1 && a <= 9),
            ("lowDetermination", newgen && d <= 5 && a <= 9),
            ("veryLoyal", lo >= 20 && a <= 7),
            ("loyal", lo >= 18 && a <= 7),
            ("spineless", newgen && d <= 9 && p <= 1),
            ("lowSelfBelief", newgen && d <= 9 && p <= 3),
            ("ironWilled", d >= 15 && p >= 20),
            ("resilient", d >= 15 && p >= 17),
            ("lightHearted", p >= 15 && s >= 15 && t >= 10),
            ("spirited", p >= 15 && pr >= 11 && t >= 10),
            ("resolute", d >= 15 && pr >= 15),
            ("jovial", p >= 15 && pr <= 10 && t >= 10),
            ("fairlyDetermined", d >= 15),
            ("fairlyProfessional", pr >= 15),
            ("fairlyAmbitious", a >= 15),
            ("fairlyLoyal", lo >= 15),
            ("fairlySporting", s >= 15),
        ];
        Some(rules.into_iter().find(|&(_, holds)| holds).map_or("balanced", |(key, _)| key))
    }
}

impl Session {
    /// The lowest release clause of the player's contract, in pounds; none without one. Only reads memory.
    pub fn release_clause(&self, player: &PlayerSummary) -> Option<i64> {
        let p = &self.layout.player;
        let contract = self.process.read_u64(player.address + p.at(p.contract, player.shift)).ok()?;
        if !is_user_pointer(contract) {
            return None;
        }
        read_clauses(&self.process, &self.layout, contract)
            .into_iter()
            .filter(|clause| RELEASE_CLAUSES.contains(&clause.kind))
            .filter_map(|clause| clause.amount.map(i64::from))
            .filter(|&amount| amount > 0)
            .min()
    }

    /// The UIDs of the nations and of the clubs the player was trained in. Only reads memory.
    pub fn trained(&self, player: &PlayerSummary) -> (Vec<u32>, Vec<u32>) {
        let ties = self.relations(player).unwrap_or_default();
        let of = |kind: Tie| ties.iter().filter(|tie| tie.tie == kind).map(|tie| tie.target_uid).collect();
        (of(Tie::TrainedInNation), of(Tie::TrainedAtClub))
    }
}
