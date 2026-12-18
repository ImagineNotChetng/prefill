use off_by_one::pages_needed;

#[test]
fn zero_items_need_no_pages() {
    assert_eq!(pages_needed(0, 5), 0);
}

#[test]
fn partial_last_page_counts() {
    assert_eq!(pages_needed(7, 3), 3);
}
