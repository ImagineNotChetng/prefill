use two_file_change::validate_name;

#[test]
fn short_name_is_accepted() {
    assert!(validate_name("short").is_ok());
}
