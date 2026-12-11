//! Development speed: a player whose development the editor speeds up gets, on top of each rise of his current ability
//! that the game gives him, that rise again times his speed less one, up to his potential. The game then spreads the
//! new ability over his attributes itself, at his next step of development, as it does with its own. What a speed is
//! and how a rise is counted; the app's connection (`Connection` in lib.rs) reads and writes the game.
//!
//! Checked in FM27 (Steam 26797085, a save of July 2032): the game raises a player's ability and his attributes at the
//! same step, which comes about once a month for each player; four 15 to 17-year-olds given 15 more ability, their
//! attributes left alone, had their attributes raised to fit it at their next step, as far as the game's own players
//! fit theirs.

/// The speeds the editor offers: how many times what the game gives counts.
pub const SPEEDS: [u8; 4] = [2, 3, 5, 10];

/// The most current ability the game holds.
const MOST_ABILITY: i64 = 200;

/// A player whose development the editor speeds up.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sped {
    /// How many times the game's own rises count: one of `SPEEDS`.
    pub speed: u8,
    /// The ability his next rise is counted from: the most he has had since he was sped up, with what the editor added;
    /// none until he is read.
    pub base: Option<i64>,
}

impl Sped {
    pub fn new(speed: u8) -> Self {
        Self { speed, base: None }
    }

    /// The current ability to give him now that the game holds `now` and his potential is `potential`; none when there
    /// is nothing to add. A rise above the base gets the speed less one times as much on top, up to his potential and
    /// the most the game holds (never below what he has). A fall is the game's own: the base stays where it was, and he
    /// has to get back above it before a rise counts again. The first read only sets the base. The caller takes the base
    /// on to what it wrote with `written`; a write that failed leaves it, for the next read to try again.
    pub fn target(&mut self, now: i64, potential: i64) -> Option<i64> {
        let base = *self.base.get_or_insert(now);
        if now <= base {
            return None;
        }
        let rise = now - base;
        let most = potential.min(MOST_ABILITY).max(now);
        let to = (now + rise * (i64::from(self.speed) - 1)).min(most);
        if to == now {
            // At his potential: the rise counts as had.
            self.base = Some(now);
            return None;
        }
        Some(to)
    }

    /// The editor gave him `ability`: his next rise counts from it.
    pub fn written(&mut self, ability: i64) {
        self.base = Some(ability);
    }
}

/// Whether `speed` is one the editor offers; 1 is the game's own pace, which takes a player's speed away.
pub fn offered(speed: u8) -> bool {
    SPEEDS.contains(&speed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_read_only_sets_the_base() {
        let mut sped = Sped::new(5);
        assert_eq!(sped.target(80, 150), None);
        assert_eq!(sped.base, Some(80));
    }

    #[test]
    fn a_rise_gets_the_speed_less_one_times_as_much_on_top() {
        let mut sped = Sped { speed: 5, base: Some(80) };
        assert_eq!(sped.target(81, 150), Some(85));
        sped.written(85);
        assert_eq!(sped.target(85, 150), None);
        assert_eq!(sped.target(87, 150), Some(95));
        let mut sped = Sped { speed: 2, base: Some(100) };
        assert_eq!(sped.target(103, 150), Some(106));
    }

    #[test]
    fn a_rise_stops_at_the_potential_and_at_200() {
        let mut sped = Sped { speed: 10, base: Some(80) };
        assert_eq!(sped.target(82, 90), Some(90));
        let mut sped = Sped { speed: 10, base: Some(195) };
        assert_eq!(sped.target(197, 200), Some(200));
        // A potential above what the game holds (set by hand): 200 is the most.
        let mut sped = Sped { speed: 3, base: Some(150) };
        assert_eq!(sped.target(170, 220), Some(200));
    }

    #[test]
    fn nothing_is_added_at_or_above_the_potential() {
        // Reaching his potential, the rise counts as had.
        let mut sped = Sped { speed: 5, base: Some(88) };
        assert_eq!(sped.target(90, 90), None);
        assert_eq!(sped.base, Some(90));
        // A potential set below his ability, or one the game has not settled (negative): nothing is taken away.
        let mut sped = Sped { speed: 5, base: Some(120) };
        assert_eq!(sped.target(125, 110), None);
        let mut sped = Sped { speed: 5, base: Some(60) };
        assert_eq!(sped.target(61, -150), None);
    }

    #[test]
    fn a_fall_keeps_the_base_until_he_is_back_above_it() {
        let mut sped = Sped { speed: 5, base: Some(85) };
        assert_eq!(sped.target(83, 150), None);
        assert_eq!(sped.base, Some(85));
        assert_eq!(sped.target(85, 150), None);
        assert_eq!(sped.target(86, 150), Some(90));
    }

    #[test]
    fn a_failed_write_is_tried_again_from_the_same_base() {
        let mut sped = Sped { speed: 3, base: Some(70) };
        assert_eq!(sped.target(72, 150), Some(76));
        // Not written: the next read counts the rise again, with what came since.
        assert_eq!(sped.target(73, 150), Some(79));
    }

    #[test]
    fn only_the_listed_speeds_are_offered() {
        assert!(SPEEDS.iter().all(|&speed| offered(speed)));
        assert!(!offered(0) && !offered(1) && !offered(4) && !offered(11));
    }
}
