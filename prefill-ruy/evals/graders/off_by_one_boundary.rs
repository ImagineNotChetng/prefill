//! Hidden grader for the `off_by_one` pagination fixture.

use off_by_one::pages_needed;

#[test]
fn exact_multiples_have_no_extra_page() {
    assert_eq!(pages_needed(4, 2), 2);
    assert_eq!(pages_needed(6, 3), 2);
    assert_eq!(pages_needed(12, 4), 3);
    assert_eq!(pages_needed(2, 2), 1);
}

#[test]
fn zero_and_partial_pages_still_correct() {
    assert_eq!(pages_needed(0, 5), 0);
    assert_eq!(pages_needed(1, 5), 1);
    assert_eq!(pages_needed(7, 3), 3);
    assert_eq!(pages_needed(10, 5), 2);
}
