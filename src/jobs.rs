//! Serialize application work without making the GPU probe block model listing.
use crate::Result;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

#[derive(Default)]
struct Running {
    primary: bool,
    probes: u8,
}

#[derive(Default)]
pub struct Jobs {
    active: Mutex<Running>,
    pub stop: AtomicBool,
    pub closing: AtomicBool,
}

impl Jobs {
    pub fn enter(&self, gpu: bool) -> Result<()> {
        let mut state = self.active.lock().map_err(|_| "busy")?;
        if self.closing.load(Ordering::Acquire) {
            return Err("cancelled");
        }
        if gpu {
            if state.probes >= 2 {
                return Err("busy");
            }
            state.probes += 1;
        } else {
            if state.primary {
                return Err("busy");
            }
            state.primary = true;
            self.stop.store(false, Ordering::Release);
        }
        Ok(())
    }
    pub fn leave(&self, gpu: bool) -> bool {
        let mut state = self.active.lock().unwrap_or_else(|e| e.into_inner());
        if gpu {
            state.probes -= 1
        } else {
            state.primary = false
        }
        self.closing.load(Ordering::Acquire) && !state.primary && state.probes == 0
    }
    pub fn close(&self) -> bool {
        let state = self.active.lock().unwrap_or_else(|e| e.into_inner());
        self.closing.store(true, Ordering::Release);
        self.stop.store(true, Ordering::Release);
        state.primary || state.probes != 0
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn primary_work_is_exclusive_and_shutdown_waits_for_probes() {
        let jobs = Jobs::default();
        jobs.enter(false).unwrap();
        assert_eq!(jobs.enter(false), Err("busy"));
        jobs.stop.store(true, Ordering::Release);
        jobs.enter(true).unwrap();
        jobs.enter(true).unwrap();
        assert!(jobs.stop.load(Ordering::Acquire));
        assert_eq!(jobs.enter(true), Err("busy"));
        assert!(!jobs.leave(true));
        assert!(!jobs.leave(false));
        jobs.enter(false).unwrap();
        assert!(!jobs.stop.load(Ordering::Acquire));
        assert!(jobs.close());
        assert!(jobs.stop.load(Ordering::Acquire));
        assert_eq!(jobs.enter(true), Err("cancelled"));
        assert!(!jobs.leave(false));
        assert!(jobs.leave(true));
        assert_eq!(jobs.enter(false), Err("cancelled"));
        assert!(!jobs.close());
    }
}
