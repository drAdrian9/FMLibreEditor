//! Changing a club's sponsorship deals, and the items of its income and expenditure.
//!
//! The deals are the ones `sponsorship.rs` reads, changed in place: what a deal pays per season and in all, the day it
//! ends, and its kind. The game pays the season's sponsorship money from them at the start of the season, so a change
//! counts from the next one on. A deal is not added or taken out: the game's list has no room for one.
//!
//! The income and expenditure are the game's record of money that came and went (`FINANCE_ITEMS`): a change of an item
//! shows on the game's Finances pages, and by itself leaves the club's money as it is. Asked to, the change comes into
//! the balance too, as if the money had come or gone. An item of this month is part of this season's as well, so this
//! season's follows it.

use fmlibre_mem::is_user_pointer;

use crate::clubs::{ClubSummary, FINANCE_BLOCK, FINANCE_ITEMS, FINANCE_PERIODS, finance_record};
use crate::date::FmDate;
use crate::edit::Kind;
use crate::session::Session;
use crate::sponsorship::kind_name;
use crate::transfer::{MoveError, Patch, Patches};

/// The most an amount is set to, in pounds, as the club's other money.
pub const MOST_MONEY: i64 = 2_000_000_000;

/// The periods whose items go together: this month's are part of this season's.
const THIS_MONTH: &str = "thisMonth";
const THIS_SEASON: &str = "thisSeason";

/// What of a sponsorship deal a change sets.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DealField {
    /// Pounds each season, and pounds in all.
    PerSeason,
    Total,
    /// The day it ends, as a number like 20340612.
    End,
    /// The game's number for the kind: one of those its Sponsorship screen names.
    Kind,
}

/// Which deal of a club, told apart by what it read as when it was shown: its place in the list, kind and total.
#[derive(Debug, Clone, Copy)]
pub struct DealAt {
    pub index: usize,
    pub kind: u8,
    pub total: u32,
}

/// One value changed, or to be changed: what it was, what it is, and the writes.
#[derive(Debug, Clone)]
pub struct MoneyChange {
    pub old: i64,
    pub new: i64,
    patches: Vec<Patch>,
}

impl Session {
    /// Works out setting `fields` of the deal `at` of `club`, one change for each that differs. Nothing is written.
    pub fn plan_sponsorship(
        &self,
        club: &ClubSummary,
        at: DealAt,
        fields: &[(DealField, i64)],
    ) -> Result<Vec<(DealField, MoneyChange)>, MoveError> {
        // Read as the app shows them, which checks the list and every entry in it, on the builds checked.
        let deals = self.checked_sponsorships(club).map_err(|_| MoveError::DealChanged)?;
        let deal = deals.get(at.index).filter(|d| d.kind == at.kind && d.total == at.total);
        let (Some(deal), Some(s)) = (deal, self.layout.sponsorship.as_ref()) else {
            return Err(MoveError::DealChanged);
        };
        let process = &self.process;
        let record = process.read_u64(club.address + s.club_list)?;
        let entry = process.read_u64(process.read_u64(record)? + 8 * at.index as u64)?;
        if !is_user_pointer(entry) {
            return Err(MoveError::DealChanged);
        }
        let mut changes = Vec::new();
        for &(field, value) in fields {
            let range = |field: &'static str, max: i64| {
                if (0..=max).contains(&value) {
                    Ok(())
                } else {
                    Err(MoveError::OutOfRange { field, value, min: 0, max })
                }
            };
            let (offset, kind) = match field {
                DealField::PerSeason => (s.per_season, Kind::U32),
                DealField::Total => (s.total, Kind::U32),
                DealField::End => (s.end, Kind::Date),
                DealField::Kind => (s.kind, Kind::U8),
            };
            match field {
                DealField::PerSeason => range("sponsorship.perSeason", MOST_MONEY)?,
                DealField::Total => range("sponsorship.total", MOST_MONEY)?,
                DealField::End => {
                    let end = FmDate::from_number(value).ok_or(MoveError::DealEnd)?;
                    if deal.start.is_some_and(|start| end <= start) || end.year > 2200 {
                        return Err(MoveError::DealEnd);
                    }
                }
                DealField::Kind => {
                    let named = u8::try_from(value).ok().and_then(kind_name);
                    named.ok_or(MoveError::OutOfRange { field: "sponsorship.kind", value, min: 1, max: 23 })?;
                }
            }
            let before = process.read_bytes(entry + offset, if kind == Kind::U8 { 1 } else { 4 })?;
            let old = kind.decode(&before);
            if old == value {
                continue;
            }
            let mut patches = Patches::default();
            let after = kind.encode(value, &before);
            patches.push(entry + offset, before, after);
            changes.push((field, MoneyChange { old, new: value, patches: patches.0 }));
        }
        Ok(changes)
    }

    /// Works out setting the item `key` of the club's income or expenditure over `period` (see [`FINANCE_PERIODS`]) to
    /// `value` pounds; none where it is that already. Tax, which the game keeps in four places, is set by the first. An
    /// item of this month takes this season's with it, and with `balance` the club's balance takes the difference.
    pub fn plan_finance_item(
        &self,
        club: &ClubSummary,
        period: &str,
        key: &str,
        value: i64,
        balance: bool,
    ) -> Result<Option<MoneyChange>, MoveError> {
        if !(-MOST_MONEY..=MOST_MONEY).contains(&value) {
            return Err(MoveError::OutOfRange { field: "finances", value, min: -MOST_MONEY, max: MOST_MONEY });
        }
        // Read as the profile shows it, which tells a club with the full record from one without.
        let shown = self.club_details(club).ok().flatten().is_some_and(|details| !details.finance_periods.is_empty());
        let place = FINANCE_PERIODS.iter().position(|&name| name == period);
        let item = FINANCE_ITEMS.iter().find(|&&(name, ..)| name == key);
        let record = finance_record(&self.process, &self.layout, club.address);
        let (true, Some(place), Some(&(_, income, offsets)), Some(record), Some(periods)) =
            (shown, place, item, record, self.layout.club_finance.periods)
        else {
            return Err(MoveError::NoFinances { uid: club.uid });
        };
        let block = record + periods[place];
        let bytes = self.process.read_bytes(block, FINANCE_BLOCK)?;
        let at = |offset: u64| Kind::I32.decode(&bytes[offset as usize..offset as usize + 4]);
        let old: i64 = offsets.iter().map(|&offset| at(offset)).sum();
        if old == value {
            return Ok(None);
        }
        let difference = value - old;
        let mut patches = Patches::default();
        let mut add = |address: u64, amount: i64| -> Result<(), MoveError> {
            let before = self.process.read_bytes(address, 4)?;
            let after = Kind::I32.decode(&before) + amount;
            if i32::try_from(after).is_err() {
                return Err(MoveError::OutOfRange { field: "finances", value, min: -MOST_MONEY, max: MOST_MONEY });
            }
            let after = Kind::I32.encode(after, &before);
            patches.push(address, before, after);
            Ok(())
        };
        add(block + offsets[0], difference)?;
        if period == THIS_MONTH
            && let Some(season) = FINANCE_PERIODS.iter().position(|&name| name == THIS_SEASON)
        {
            add(record + periods[season] + offsets[0], difference)?;
        }
        if balance {
            add(record + self.layout.club_finance.balance, if income { difference } else { -difference })?;
        }
        Ok(Some(MoneyChange { old, new: value, patches: patches.0 }))
    }

    /// Writes the changes together, each over the bytes it expects, after checking them all.
    pub fn apply_money_changes(&self, changes: &[&MoneyChange]) -> Result<(), MoveError> {
        self.apply_patches(&changes.iter().flat_map(|change| change.patches.iter().cloned()).collect::<Vec<_>>())
    }

    /// Puts the old value back, provided the game still holds the one written.
    pub fn undo_money_change(&self, done: &MoneyChange) -> Result<(), MoveError> {
        self.undo_patches(&done.patches)
    }
}
