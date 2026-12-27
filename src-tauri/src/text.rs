use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

/// Lower case without accents, as in shared/text.ts.
pub fn fold(text: &str) -> String {
    text.trim().to_lowercase().nfd().filter(|c| !is_combining_mark(*c)).collect()
}
