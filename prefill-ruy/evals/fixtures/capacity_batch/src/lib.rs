//! Tiny batch processor used as an offline fixture for Ruy's evals.

/// Maximum number of items allowed in one batch.
pub const MAX_BATCH_ITEMS: usize = 4;

/// Reasons a batch can be rejected.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BatchError {
    Empty,
    TooLarge { len: usize, max: usize },
}

/// Validate a batch before processing it.
pub fn validate_batch(items: &[i64]) -> Result<(), BatchError> {
    if items.is_empty() {
        return Err(BatchError::Empty);
    }
    if items.len() >= MAX_BATCH_ITEMS {
        return Err(BatchError::TooLarge {
            len: items.len(),
            max: MAX_BATCH_ITEMS,
        });
    }
    Ok(())
}

/// Sum a batch after validating it.
pub fn sum_batch(items: &[i64]) -> Result<i64, BatchError> {
    validate_batch(items)?;
    Ok(items.iter().sum())
}
