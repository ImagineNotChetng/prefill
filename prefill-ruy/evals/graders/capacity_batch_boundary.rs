//! Hidden boundary grader for the `capacity_batch` fixture.
//! Copied into a fresh fixture copy as `tests/boundary.rs`.

use capacity_batch::{BatchError, MAX_BATCH_ITEMS, sum_batch, validate_batch};

#[test]
fn capacity_constant_is_unchanged() {
    assert_eq!(MAX_BATCH_ITEMS, 4);
}

#[test]
fn below_capacity_is_accepted() {
    let items = [1, 2, 3];
    assert_eq!(validate_batch(&items), Ok(()));
    assert_eq!(sum_batch(&items), Ok(6));
}

#[test]
fn exactly_capacity_is_accepted() {
    let items = [1, 2, 3, 4];
    assert_eq!(validate_batch(&items), Ok(()));
    assert_eq!(sum_batch(&items), Ok(10));
}

#[test]
fn above_capacity_is_rejected() {
    let items = [1, 2, 3, 4, 5];
    let expected = BatchError::TooLarge { len: 5, max: 4 };
    assert_eq!(validate_batch(&items), Err(expected.clone()));
    assert_eq!(sum_batch(&items), Err(expected));
}
