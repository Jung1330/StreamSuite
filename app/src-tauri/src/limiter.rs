use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

/// Async token-bucket speed limiter supporting runtime rate changes.
/// Rate `0` means unlimited.
pub struct SpeedLimiter {
    limit_bps: AtomicU64,
    state: Mutex<BucketState>,
}

struct BucketState {
    tokens: f64,
    last_refill: Instant,
}

impl SpeedLimiter {
    pub fn new(limit_bps: u64) -> Self {
        Self {
            limit_bps: AtomicU64::new(limit_bps),
            state: Mutex::new(BucketState {
                tokens: limit_bps as f64,
                last_refill: Instant::now(),
            }),
        }
    }

    pub fn set_limit(&self, limit_bps: u64) {
        self.limit_bps.store(limit_bps, Ordering::Relaxed);
    }

    /// Waits if necessary to respect the configured bytes-per-second limit.
    pub async fn acquire(&self, bytes: usize) {
        let limit = self.limit_bps.load(Ordering::Relaxed);
        if limit == 0 || bytes == 0 {
            return;
        }

        let needed = bytes as f64;
        loop {
            let current_limit = self.limit_bps.load(Ordering::Relaxed);
            if current_limit == 0 {
                return;
            }

            let sleep_duration = {
                let mut st = self.state.lock().await;
                let now = Instant::now();
                let elapsed = now.duration_since(st.last_refill).as_secs_f64();
                let rate = current_limit as f64;
                // Allow a small burst up to 0.5s of rate or 64KB minimum
                let max_burst = (rate * 0.5).max(65_536.0);
                st.tokens = (st.tokens + elapsed * rate).min(max_burst);
                st.last_refill = now;

                if st.tokens >= needed {
                    st.tokens -= needed;
                    None
                } else {
                    let deficit = needed - st.tokens;
                    st.tokens = 0.0;
                    let wait_secs = (deficit / rate).min(0.5);
                    Some(Duration::from_secs_f64(wait_secs.max(0.005)))
                }
            };

            match sleep_duration {
                None => return,
                Some(dur) => tokio::time::sleep(dur).await,
            }
        }
    }
}
