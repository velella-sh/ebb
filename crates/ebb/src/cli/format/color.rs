//! Ported from `src/cli/format/color.ts`.

use std::io::IsTerminal;

#[derive(Clone, Copy, Debug)]
pub struct Colors {
    enabled: bool,
}

macro_rules! colors {
    ($($name:ident $open:literal $close:literal),+) => {
        impl Colors {
            $(pub fn $name(self, text: &str) -> String {
                if self.enabled {
                    format!("\x1b[{}m{text}\x1b[{}m", $open, $close)
                } else {
                    text.to_owned()
                }
            })+
        }
    };
}
colors!(bold 1 22, dim 2 22, red 31 39, green 32 39, yellow 33 39, cyan 36 39, gray 90 39);

pub fn create_colors(enabled: bool) -> Colors {
    Colors { enabled }
}

pub fn is_color_supported(color: bool, no_color: bool) -> bool {
    if no_color {
        return false;
    }
    if color {
        return true;
    }
    if std::env::var_os("NO_COLOR").is_some_and(|value| !value.is_empty()) {
        return false;
    }
    if std::env::var_os("TERM").is_some_and(|value| value == "dumb") {
        return false;
    }
    std::io::stdout().is_terminal()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flags_and_escapes() {
        assert!(!is_color_supported(false, true));
        assert!(is_color_supported(true, false));
        assert!(create_colors(true).red("test").contains("\x1b[31m"));
        assert!(create_colors(true).green("test").contains("\x1b[32m"));
        assert_eq!(create_colors(false).red("test"), "test");
    }
}
