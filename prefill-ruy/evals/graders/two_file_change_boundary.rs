//! Hidden grader for the `two_file_change` name-validation fixture.

use two_file_change::{MAX_NAME_LEN, validate_name};

#[test]
fn limit_was_raised_to_twelve() {
    assert_eq!(MAX_NAME_LEN, 12);
}

#[test]
fn boundary_names_are_accepted() {
    assert!(validate_name("short").is_ok());
    assert!(validate_name("twelve-chars").is_ok());
    assert!(validate_name("  twelve-chars  ").is_ok());
}

#[test]
fn names_over_limit_after_trimming_are_rejected() {
    assert!(validate_name("thirteenchars").is_err());
    assert!(validate_name("  thirteenchars  ").is_err());
    assert!(validate_name("a-really-long-display-name").is_err());
}
