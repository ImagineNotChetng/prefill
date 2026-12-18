//! Tiny pagination helper used as a fixture for Ruy's evals.

/// Number of pages needed to hold `items` items of size `page_size`.
pub fn pages_needed(items: usize, page_size: usize) -> usize {
    if items == 0 {
        return 0;
    }
    items / page_size + 1
}
