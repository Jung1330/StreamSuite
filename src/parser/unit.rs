use std::sync::OnceLock;

use regex::Regex;

use crate::models::{round_tl, UnitPrice};
use crate::parser::campaign::turkish_lowercase;

/// Normalized physical measurement extracted from a product title.
#[derive(Debug, Clone, PartialEq)]
pub enum ExtractedQuantity {
    /// Total weight in grams (normalized to `100g` reference unit).
    Grams(f64),
    /// Total volume in liters (normalized to `1L` reference unit).
    Liters(f64),
    /// Total item count (normalized to `1 adet` reference unit).
    Pieces(f64),
}

impl ExtractedQuantity {
    /// Calculates the normalized [`UnitPrice`] for a given product price in TL.
    pub fn to_unit_price(&self, effective_price: f64) -> Option<UnitPrice> {
        if !effective_price.is_finite() || effective_price < 0.0 {
            return None;
        }

        match *self {
            ExtractedQuantity::Grams(grams) if grams > 0.0 => {
                let per_100g = round_tl(effective_price / (grams / 100.0));
                let (parsed_quantity, parsed_unit) = if grams >= 1000.0 {
                    (round_tl(grams / 1000.0), "kg".to_string())
                } else {
                    (round_tl(grams), "g".to_string())
                };

                Some(UnitPrice {
                    parsed_quantity,
                    parsed_unit,
                    reference_unit: "100g".to_string(),
                    price_per_reference: per_100g,
                })
            }
            ExtractedQuantity::Liters(liters) if liters > 0.0 => {
                let per_liter = round_tl(effective_price / liters);
                let (parsed_quantity, parsed_unit) = if liters < 1.0 {
                    (round_tl(liters * 1000.0), "ml".to_string())
                } else {
                    (round_tl(liters), "L".to_string())
                };

                Some(UnitPrice {
                    parsed_quantity,
                    parsed_unit,
                    reference_unit: "1L".to_string(),
                    price_per_reference: per_liter,
                })
            }
            ExtractedQuantity::Pieces(count) if count > 0.0 => Some(UnitPrice {
                parsed_quantity: round_tl(count),
                parsed_unit: "adet".to_string(),
                reference_unit: "1 adet".to_string(),
                price_per_reference: round_tl(effective_price / count),
            }),
            _ => None,
        }
    }
}

struct UnitPatterns {
    multipack_weight: Regex,
    multipack_volume: Regex,
    weight: Regex,
    volume: Regex,
    pieces: Regex,
}

impl UnitPatterns {
    fn compile() -> Result<Self, regex::Error> {
        Ok(Self {
            multipack_weight: Regex::new(
                r"(?:^|[^\p{L}\d])(?P<count>\d+)\s*[x×]\s*(?P<val>\d+(?:[.,]\d+)?)\s*(?P<unit>kg|kilogram|gr|gram|g)(?:$|[^\p{L}])",
            )?,
            multipack_volume: Regex::new(
                r"(?:^|[^\p{L}\d])(?P<count>\d+)\s*[x×]\s*(?P<val>\d+(?:[.,]\d+)?)\s*(?P<unit>ml|cl|lt|litre|l)(?:$|[^\p{L}])",
            )?,
            weight: Regex::new(
                r"(?:^|[^\p{L}\d])(?P<val>\d+(?:[.,]\d+)?)\s*(?P<unit>kg|kilogram|gr|gram|g)(?:$|[^\p{L}])",
            )?,
            volume: Regex::new(
                r"(?:^|[^\p{L}\d])(?P<val>\d+(?:[.,]\d+)?)\s*(?P<unit>ml|cl|lt|litre|l)(?:$|[^\p{L}])",
            )?,
            pieces: Regex::new(
                r"(?:^|[^\p{L}\d])(?P<count>\d+)\s*(?:'\s*l[uüıi]|l[uüıi]|adet|paket)(?:$|[^\p{L}])",
            )?,
        })
    }
}

fn patterns() -> Option<&'static UnitPatterns> {
    static PATTERNS: OnceLock<Option<UnitPatterns>> = OnceLock::new();
    PATTERNS
        .get_or_init(|| match UnitPatterns::compile() {
            Ok(compiled) => Some(compiled),
            Err(err) => {
                tracing::error!(error = %err, "Failed to compile unit parser regex patterns");
                None
            }
        })
        .as_ref()
}

fn parse_decimal(raw: &str) -> Option<f64> {
    let val = raw.trim().replace(',', ".").parse::<f64>().ok()?;
    if val.is_finite() && val > 0.0 {
        Some(val)
    } else {
        None
    }
}

fn weight_to_grams(val: f64, unit: &str) -> f64 {
    match unit {
        "kg" | "kilogram" => val * 1000.0,
        _ => val,
    }
}

fn volume_to_liters(val: f64, unit: &str) -> f64 {
    match unit {
        "ml" => val / 1000.0,
        "cl" => val / 100.0,
        _ => val,
    }
}

/// Extracts weight, volume, or piece count from a Turkish product name (e.g. `"280g"`, `"1.5 L"`, `"10'lu"`).
pub fn parse_quantity(product_name: &str) -> Option<ExtractedQuantity> {
    let re = patterns()?;
    let lower = turkish_lowercase(product_name);

    // 1. Multipack weight (e.g. "3x75g", "5 x 36 gr")
    if let Some(caps) = re.multipack_weight.captures(&lower) {
        let count = caps.name("count").and_then(|m| parse_decimal(m.as_str()));
        let val = caps.name("val").and_then(|m| parse_decimal(m.as_str()));
        let unit = caps.name("unit").map(|m| m.as_str());
        if let (Some(c), Some(v), Some(u)) = (count, val, unit) {
            return Some(ExtractedQuantity::Grams(c * weight_to_grams(v, u)));
        }
    }

    // 2. Multipack volume (e.g. "6x250 ml", "4x1 L")
    if let Some(caps) = re.multipack_volume.captures(&lower) {
        let count = caps.name("count").and_then(|m| parse_decimal(m.as_str()));
        let val = caps.name("val").and_then(|m| parse_decimal(m.as_str()));
        let unit = caps.name("unit").map(|m| m.as_str());
        if let (Some(c), Some(v), Some(u)) = (count, val, unit) {
            return Some(ExtractedQuantity::Liters(c * volume_to_liters(v, u)));
        }
    }

    // 3. Single weight (e.g. "280g", "1 kg", "500 gr")
    if let Some(caps) = re.weight.captures(&lower) {
        let val = caps.name("val").and_then(|m| parse_decimal(m.as_str()));
        let unit = caps.name("unit").map(|m| m.as_str());
        if let (Some(v), Some(u)) = (val, unit) {
            return Some(ExtractedQuantity::Grams(weight_to_grams(v, u)));
        }
    }

    // 4. Single volume (e.g. "1.5 L", "1,5 lt", "200 ml")
    if let Some(caps) = re.volume.captures(&lower) {
        let val = caps.name("val").and_then(|m| parse_decimal(m.as_str()));
        let unit = caps.name("unit").map(|m| m.as_str());
        if let (Some(v), Some(u)) = (val, unit) {
            return Some(ExtractedQuantity::Liters(volume_to_liters(v, u)));
        }
    }

    // 5. Piece/pack count fallback (e.g. "10'lu", "16'lı", "30 Adet")
    if let Some(caps) = re.pieces.captures(&lower) {
        if let Some(count) = caps.name("count").and_then(|m| parse_decimal(m.as_str())) {
            return Some(ExtractedQuantity::Pieces(count));
        }
    }

    None
}

/// Convenience helper: parses unit info from `product_name` and calculates normalized price per 100g / 1L / 1 adet.
pub fn calculate_unit_price(product_name: &str, effective_price: f64) -> Option<UnitPrice> {
    parse_quantity(product_name)?.to_unit_price(effective_price)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unit_patterns_compile_cleanly() {
        assert!(patterns().is_some());
    }

    #[test]
    fn calculates_price_per_100g_from_grams_and_kilograms() {
        let probis = calculate_unit_price("Ülker Probis 10'lu 280g", 28.0);
        assert_eq!(
            probis,
            Some(UnitPrice {
                parsed_quantity: 280.0,
                parsed_unit: "g".to_string(),
                reference_unit: "100g".to_string(),
                price_per_reference: 10.0,
            })
        );

        let tea = calculate_unit_price("Çaykur Rize Turist Çayı 1 kg", 210.0);
        assert_eq!(
            tea,
            Some(UnitPrice {
                parsed_quantity: 1.0,
                parsed_unit: "kg".to_string(),
                reference_unit: "100g".to_string(),
                price_per_reference: 21.0,
            })
        );
    }

    #[test]
    fn calculates_price_per_liter_from_liters_and_milliliters() {
        let cola = calculate_unit_price("Coca-Cola Orijinal Tat 1.5 L", 45.0);
        assert_eq!(
            cola,
            Some(UnitPrice {
                parsed_quantity: 1.5,
                parsed_unit: "L".to_string(),
                reference_unit: "1L".to_string(),
                price_per_reference: 30.0,
            })
        );

        let ayran = calculate_unit_price("Sütaş Ayran 200 ml", 10.0);
        assert_eq!(
            ayran,
            Some(UnitPrice {
                parsed_quantity: 200.0,
                parsed_unit: "ml".to_string(),
                reference_unit: "1L".to_string(),
                price_per_reference: 50.0,
            })
        );

        let oil = calculate_unit_price("Komili Sızma Zeytinyağı 750 ml", 225.0);
        assert_eq!(
            oil,
            Some(UnitPrice {
                parsed_quantity: 750.0,
                parsed_unit: "ml".to_string(),
                reference_unit: "1L".to_string(),
                price_per_reference: 300.0,
            })
        );
    }

    #[test]
    fn calculates_multipack_and_piece_unit_prices() {
        let water_pack = calculate_unit_price("Erikli Su 6x1,5 L", 90.0);
        assert_eq!(
            water_pack,
            Some(UnitPrice {
                parsed_quantity: 9.0,
                parsed_unit: "L".to_string(),
                reference_unit: "1L".to_string(),
                price_per_reference: 10.0,
            })
        );

        let pack_only = calculate_unit_price("Ülker Probis 10'lu", 35.0);
        assert_eq!(
            pack_only,
            Some(UnitPrice {
                parsed_quantity: 10.0,
                parsed_unit: "adet".to_string(),
                reference_unit: "1 adet".to_string(),
                price_per_reference: 3.5,
            })
        );
    }
}
