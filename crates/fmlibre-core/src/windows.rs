//! The transfer windows of a nation, as its rules record holds them under `trwi` (docs/recon/fm27-loans.md): each a
//! first and a last day, a kind and the division levels it is for. Read so that a transfer arranged outside a window
//! can be made on the day the buying club's next window opens.

use fmlibre_mem::is_user_pointer;
use serde::Serialize;

use crate::date::{FmDate, month_length};
use crate::records::{Records, Traits, Typed, key, key_text};
use crate::rtti;
use crate::rules::{RuleError, season_year};
use crate::session::Session;

const TRANSFER_WINDOWS: u32 = key(b"trwi");
const FIXTURE_INDEX: u32 = key(b"fxri");
const LEVEL: u32 = key(b"levl");
const START: u32 = key(b"stdt");
const END: u32 = key(b"endt");
const DAY: u32 = key(b"dyom");
const MONTH: u32 = key(b"mont");
const YEAR: u32 = key(b"year");
const KIND: u32 = key(b"wnty");
const HIGHEST: u32 = key(b"hidl");
const LOWEST: u32 = key(b"lwdl");
const FROM_YEAR: u32 = key(b"styr");
const TO_YEAR: u32 = key(b"enyr");
const COMPETITION: u32 = key(b"comp");
const DATABASE_ID: u32 = key(b"DBID");
const UPDATE_DAY: u32 = key(b"updy");

/// The kind of window the game calls `normal`: the one transfers are made in (a window with no kind is one too).
const NORMAL: i64 = 1;

/// One of a nation's transfer windows for a competition: its first and last day as (month, day) and how many years
/// after the season's first year each falls in, and the seasons it is good for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Window {
    start: (i32, u8, u8),
    end: (i32, u8, u8),
    from_year: Option<i32>,
    to_year: Option<i32>,
}

/// Where the buying club's transfer windows stand on a day.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum WindowState {
    /// A window is open, until `until`.
    Open { until: FmDate },
    /// None is open; the next opens on `opens`.
    Closed { opens: FmDate },
    /// The editor could not tell: the club plays in no league whose nation's windows it can read.
    Unknown,
}

/// When a window is open, or opens next, as of `today`, of those `windows` of a nation whose seasons turn on `turn`.
fn window_state(windows: &[Window], today: FmDate, turn: Option<(u8, u8)>) -> WindowState {
    let season = season_year(today, turn);
    let day = |year: i32, (offset, month, day): (i32, u8, u8)| {
        let year = u16::try_from(year + offset).ok()?;
        let last = u8::try_from(month_length(year, month)).ok()?;
        Some(FmDate { year, month, day: day.min(last) })
    };
    let mut next: Option<FmDate> = None;
    for year in season - 1..=season + 1 {
        for window in windows {
            if window.from_year.is_some_and(|from| year < from) || window.to_year.is_some_and(|to| year > to) {
                continue;
            }
            let (Some(start), Some(end)) = (day(year, window.start), day(year, window.end)) else {
                continue;
            };
            if start <= today && today <= end {
                return WindowState::Open { until: end };
            }
            if start > today && next.is_none_or(|next| start < next) {
                next = Some(start);
            }
        }
    }
    next.map_or(WindowState::Unknown, |opens| WindowState::Closed { opens })
}

/// One entry of a record as the probe shows it: its key, the kind of its value and the value; a record's entries
/// inside it.
#[derive(Debug, Clone, Serialize)]
pub struct RawEntry {
    pub key: String,
    pub kind: String,
    pub value: Option<i64>,
    pub raw: u64,
    pub inner: Vec<RawEntry>,
}

/// What the probe shows of a competition's nation's windows: the competition's level, then each window's record.
#[derive(Debug, Clone, Serialize)]
pub struct RawWindows {
    pub level: Option<i64>,
    pub women: bool,
    pub windows: Vec<Vec<RawEntry>>,
}

impl Session {
    /// The windows of the nation of the competition `uid`, raw, in the container of its men's teams and of its
    /// women's: for the probe's `windows`.
    pub fn raw_transfer_windows(&self, uid: u32) -> Result<Vec<RawWindows>, RuleError> {
        let layout = self.layout.rules.as_ref().ok_or(RuleError::NotInLayout)?;
        let competition = self.layout.competition.as_ref().ok_or(RuleError::NotInLayout)?;
        let national = self.layout.national.as_ref().ok_or(RuleError::NotInLayout)?;
        let nation_at = competition.nation.ok_or(RuleError::NotInLayout)?;
        let vtables = rtti::vtables(&self.process, &self.plugin, &layout.competition_class);
        let objects = rtti::objects(&self.process, &self.plugin, &vtables)?;
        let records = Records::of_game(&self.process, &self.plugin);
        for object in objects.into_values().flatten() {
            let word = |at: u64| self.process.read_u64(object + at).ok().filter(|&pointer| is_user_pointer(pointer));
            let Some(db) = word(layout.competition_db) else {
                continue;
            };
            if self.process.read_u64(db + layout.db_competition).ok() != Some(object) {
                continue;
            }
            if self.read_competition(db, competition).filter(|read| read.uid == uid).is_none() {
                continue;
            }
            let own = object + layout.competition_record;
            let level = records.number(own, LEVEL);
            let _ = records.number(own, FIXTURE_INDEX);
            let nation = self.process.read_u64(db + nation_at).ok().filter(|&nation| is_user_pointer(nation));
            let mut found = Vec::new();
            for (women, container_at) in [(false, national.nation_men), (true, national.nation_women)] {
                let container = nation.and_then(|nation| self.process.read_u64(nation + container_at).ok());
                let Some(container) = container.filter(|&container| is_user_pointer(container)) else {
                    continue;
                };
                let together = container + layout.container_rules;
                let windows = records.list(together, TRANSFER_WINDOWS).map(|list| records.records_of(&list));
                let windows = windows.unwrap_or_default().into_iter().map(|record| dump(&records, record, 2)).collect();
                found.push(RawWindows { level, women, windows });
            }
            return Ok(found);
        }
        Ok(Vec::new())
    }
}

impl Session {
    /// Where the transfer windows of the league `league` (a competition's UID; `women` for a women's league) stand today: open, closed until a day,
    /// or unknown. Only the windows of the kind the game calls normal count; a window the game moves with the
    /// league's fixtures is taken at the days the rules give it. Takes a pass over the competitions, a second or two.
    pub fn transfer_window(&self, league: u32, women: bool) -> Result<WindowState, RuleError> {
        let Some(today) = self.game_date() else {
            return Ok(WindowState::Unknown);
        };
        let layout = self.layout.rules.as_ref().ok_or(RuleError::NotInLayout)?;
        let competition = self.layout.competition.as_ref().ok_or(RuleError::NotInLayout)?;
        let national = self.layout.national.as_ref().ok_or(RuleError::NotInLayout)?;
        let nation_at = competition.nation.ok_or(RuleError::NotInLayout)?;
        let vtables = rtti::vtables(&self.process, &self.plugin, &layout.competition_class);
        let objects = rtti::objects(&self.process, &self.plugin, &vtables)?;
        let records = Records::of_game(&self.process, &self.plugin);
        for object in objects.into_values().flatten() {
            let word = |at: u64| self.process.read_u64(object + at).ok().filter(|&pointer| is_user_pointer(pointer));
            let Some(db) = word(layout.competition_db) else {
                continue;
            };
            if self.process.read_u64(db + layout.db_competition).ok() != Some(object) {
                continue;
            }
            if self.read_competition(db, competition).filter(|read| read.uid == league).is_none() {
                continue;
            }
            let level = records.number(object + layout.competition_record, LEVEL);
            let nation = self.process.read_u64(db + nation_at).ok().filter(|&nation| is_user_pointer(nation));
            let container_at = if women { national.nation_women } else { national.nation_men };
            let container = nation.and_then(|nation| self.process.read_u64(nation + container_at).ok());
            let Some(container) = container.filter(|&container| is_user_pointer(container)) else {
                return Ok(WindowState::Unknown);
            };
            let together = container + layout.container_rules;
            let turn = records.record(together, UPDATE_DAY).and_then(|day| {
                let part = |key: u32| records.number(day, key).and_then(|part| u8::try_from(part).ok());
                Some((part(MONTH)?, part(DAY)?))
            });
            let listed = records.list(together, TRANSFER_WINDOWS).map(|list| records.records_of(&list));
            let windows: Vec<Window> = listed
                .unwrap_or_default()
                .into_iter()
                .filter_map(|record| read_window(&records, record, league, level))
                .collect();
            return Ok(window_state(&windows, today, turn));
        }
        Ok(WindowState::Unknown)
    }
}

/// A window of a nation's record, where it is a normal one for the competition `league` at the division level `level`.
fn read_window(records: &Records, record: u64, league: u32, level: Option<i64>) -> Option<Window> {
    if records.number(record, KIND).is_some_and(|kind| kind != NORMAL) {
        return None;
    }
    // For one competition, or for a run of division levels, or for every league of the nation.
    if let Some(competition) = records.record(record, COMPETITION) {
        let uid = records
            .number(competition, DATABASE_ID)
            .or_else(|| records.get(competition, COMPETITION).and_then(|value| competition_number(&value)))?;
        if uid != i64::from(league) {
            return None;
        }
    } else {
        let highest = records.number(record, HIGHEST);
        let lowest = records.number(record, LOWEST);
        if highest.is_some() || lowest.is_some() {
            let level = level?;
            if highest.is_some_and(|highest| level < highest) || lowest.is_some_and(|lowest| level > lowest) {
                return None;
            }
        }
    }
    let day = |key: u32| -> Option<(i32, u8, u8)> {
        let at = records.record(record, key)?;
        let part = |key: u32| records.number(at, key);
        let year = i32::try_from(part(YEAR).unwrap_or(2000)).ok()? - 2000;
        Some((year, u8::try_from(part(MONTH)?).ok()?, u8::try_from(part(DAY)?).ok()?))
    };
    let year = |key: u32| records.number(record, key).and_then(|year| i32::try_from(year).ok());
    Some(Window { start: day(START)?, end: day(END)?, from_year: year(FROM_YEAR), to_year: year(TO_YEAR) })
}

/// A competition's UID as a record names it: a number, or the UID in each half of a pair.
fn competition_number(value: &Typed) -> Option<i64> {
    let number = value.number()?;
    Some(if number > i64::from(u32::MAX) { number & i64::from(u32::MAX) } else { number })
}

fn dump(records: &Records, record: u64, depth: u32) -> Vec<RawEntry> {
    let Some(entries) = records.entries(record) else {
        return Vec::new();
    };
    entries
        .into_iter()
        .map(|(name, at)| {
            let typed = records.typed(at);
            let kind = typed.as_ref().map_or("?".to_owned(), |typed| format!("{:?}", typed.kind));
            let inner = match &typed {
                Some(typed) if typed.kind == Traits::Record && depth > 0 => dump(records, typed.raw, depth - 1),
                _ => Vec::new(),
            };
            RawEntry {
                key: key_text(name).unwrap_or_else(|| format!("{name:#x}")),
                kind,
                value: typed.as_ref().and_then(|typed| typed.number()),
                raw: typed.map_or(0, |typed| typed.raw),
                inner,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const INDONESIA: [Window; 2] = [
        Window { start: (1, 2, 1), end: (1, 3, 31), from_year: Some(2020), to_year: None },
        Window { start: (0, 8, 1), end: (0, 8, 31), from_year: Some(2020), to_year: None },
    ];

    fn date(n: i64) -> FmDate {
        FmDate::from_number(n).expect("a date")
    }

    #[test]
    fn a_closed_window_opens_on_its_next_first_day() {
        let turn = Some((6, 20));
        assert_eq!(window_state(&INDONESIA, date(20330105), turn), WindowState::Closed { opens: date(20330201) });
        assert_eq!(window_state(&INDONESIA, date(20330401), turn), WindowState::Closed { opens: date(20330801) });
        assert_eq!(window_state(&INDONESIA, date(20320915), turn), WindowState::Closed { opens: date(20330201) });
    }

    #[test]
    fn an_open_window_says_until_when() {
        let turn = Some((6, 20));
        assert_eq!(window_state(&INDONESIA, date(20330215), turn), WindowState::Open { until: date(20330331) });
        assert_eq!(window_state(&INDONESIA, date(20320801), turn), WindowState::Open { until: date(20320831) });
    }

    #[test]
    fn no_windows_is_unknown() {
        assert_eq!(window_state(&[], date(20330105), None), WindowState::Unknown);
    }
}
