//! Appointing the head coach of a nation's team: someone takes the place of the one it has.
//!
//! A national team holds its head coach as a club's team does, at `[team] manager`. His contract with the federation is a
//! `db::FULL_CONTRACT` of its own, which his staff object reaches through the record of his other contracts
//! (`staff_contracts`, then `national_contract` in it), and whose owner, team and senior team are him and that team twice.
//! On a Steam save of 20 November 2031 (27.2.0) all 412 head coaches of senior teams were held so, with nothing else in
//! their records, and nothing else tied Gustavo Poyet to Indonesia's team. So the new one takes the contract over as it
//! is, with its wage: it names him as its owner, his record leads to it (the old one's record, where he has none), the
//! team holds him, and the old one is left with neither. Nothing new is made, and one undo writes it all back. A team
//! with no head coach has no contract to take over, and is refused.

use fmlibre_mem::is_user_pointer;

use crate::national::NationalTeamSummary;
use crate::session::Session;
use crate::staff::StaffSummary;
use crate::staff_move::MANAGER;
use crate::transfer::{MoveError, Patch, Patches};

/// The bytes of a record of other contracts: four pointers, the one to the contract with a federation among them.
const RECORD: usize = 0x20;

/// A head coach's appointment worked out, or made: what undoing it takes.
#[derive(Debug, Clone)]
pub struct CoachChange {
    /// The national team's UID, and which of the nation's teams: its place in the list, its kind and its age limit.
    pub team: u32,
    pub index: usize,
    pub kind: u8,
    pub age_limit: Option<u8>,
    /// The ids of the one who leaves and of the one who takes his place.
    pub old: u32,
    pub new: u32,
    patches: Vec<Patch>,
}

impl Session {
    /// Works out `new` taking the place of the head coach of `team`'s side of kind `kind` (0 is the senior team), on the
    /// contract he has with the federation. He keeps the club he works for, if any. Nothing is written.
    pub fn plan_national_coach(
        &self,
        team: &NationalTeamSummary,
        kind: u8,
        new: &StaffSummary,
    ) -> Result<CoachChange, MoveError> {
        let (process, layout) = (&self.process, &self.layout);
        let (s, c) = (&layout.staff, &layout.contract);
        let not_a_team = || MoveError::NotAClub { uid: team.uid };
        let d = layout.national.as_ref().and_then(|national| national.details.as_ref()).ok_or_else(not_a_team)?;
        let place = layout.team.manager.ok_or_else(not_a_team)?;
        let side = self.national_sides(team)?.into_iter().find(|side| side.kind == kind).ok_or_else(not_a_team)?;

        let held = process.read_u64(side.address + place)?;
        if !is_user_pointer(held) {
            return Err(MoveError::NoNationalCoach);
        }
        // Neither of them you: the human manager's staff object reads further on, and the game keeps more about him.
        if new.is_human || new.shift != 0 || crate::staff::person_shift(process, s, held) != 0 {
            return Err(MoveError::You);
        }
        let object = new.address;
        if process.read_u32(object + s.uid)? != new.uid {
            return Err(MoveError::Moved { uid: new.uid });
        }
        if held == object {
            return Err(MoveError::CoachesNation);
        }

        // The one who leaves: his record leads to his contract with this team, as its manager, and names him.
        let record = process.read_u64(held + d.staff_contracts)?;
        if !is_user_pointer(record) {
            return Err(MoveError::UnusualContract);
        }
        let word = |bytes: &[u8], at: u64| {
            u64::from_le_bytes(bytes[at as usize..at as usize + 8].try_into().expect("8 bytes"))
        };
        let slots = process.read_bytes(record, RECORD)?;
        let contract = word(&slots, d.national_contract);
        if !is_user_pointer(contract) || !self.is_full_contract(contract) {
            return Err(MoveError::UnusualContract);
        }
        let bytes = process.read_bytes(contract, c.end() as usize)?;
        if word(&bytes, c.owner) != held + s.identity()
            || word(&bytes, c.team) != side.address
            || word(&bytes, c.senior_team) != side.address
            || bytes[c.job as usize] != MANAGER
        {
            return Err(MoveError::UnusualContract);
        }

        let mut patches = Patches::default();
        let zero = 0u64.to_le_bytes();
        let his = process.read_u64(object + d.staff_contracts)?;
        let only = (0..RECORD as u64).step_by(8).all(|at| at == d.national_contract || word(&slots, at) == 0);
        patches.push(contract + c.owner, (held + s.identity()).to_le_bytes(), (object + s.identity()).to_le_bytes());
        if is_user_pointer(his) {
            // His own record takes the contract in, where it has none with a federation.
            let slot = his + d.national_contract;
            if process.read_u64(slot)? != 0 {
                return Err(MoveError::CoachesNation);
            }
            patches.push(slot, zero, contract.to_le_bytes());
            patches.push(record + d.national_contract, contract.to_le_bytes(), zero);
        } else if his == 0 && only {
            patches.push(object + d.staff_contracts, zero, record.to_le_bytes());
            patches.push(held + d.staff_contracts, record.to_le_bytes(), zero);
        } else {
            return Err(MoveError::UnusualContract);
        }
        patches.push(side.address + place, held.to_le_bytes(), object.to_le_bytes());
        Ok(CoachChange {
            team: team.uid,
            index: side.index,
            kind: side.kind,
            age_limit: side.age_limit,
            old: process.read_u32(held + s.uid)?,
            new: new.uid,
            patches: patches.0,
        })
    }

    /// Writes the appointment, each write over the bytes it expects, after checking them all.
    pub fn apply_national_coach(&self, plan: &CoachChange) -> Result<(), MoveError> {
        self.apply_patches(&plan.patches)
    }

    /// Gives the team its old head coach back, provided memory still holds everything the appointment wrote.
    pub fn undo_national_coach(&self, done: &CoachChange) -> Result<(), MoveError> {
        self.undo_patches(&done.patches)
    }
}
