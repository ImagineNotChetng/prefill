use capacity_batch::{BatchError, sum_batch, validate_batch};

#[test]
fn empty_batch_is_rejected() {
    assert_eq!(validate_batch(&[]), Err(BatchError::Empty));
}

#[test]
fn small_batch_is_accepted() {
    let items = [1, 2, 3];
    assert_eq!(validate_batch(&items), Ok(()));
    assert_eq!(sum_batch(&items), Ok(6));
}

#[test]
fn oversized_batch_is_rejected() {
    let items = [1, 2, 3, 4, 5];
    let expected = BatchError::TooLarge { len: 5, max: 4 };
    assert_eq!(validate_batch(&items), Err(expected.clone()));
    assert_eq!(sum_batch(&items), Err(expected));
}
