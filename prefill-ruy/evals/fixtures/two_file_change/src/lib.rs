//! Tiny name-validation crate used as a two-file fixture for Ruy's evals.

pub mod limits;

pub use limits::MAX_NAME_LEN;

/// Validate a display name. Surrounding whitespace should be ignored.
pub fn validate_name(name: &str) -> Result<(), String> {
    if name.len() > MAX_NAME_LEN {
        return Err(format!("name must be at most {MAX_NAME_LEN} characters"));
    }
    Ok(())
}
