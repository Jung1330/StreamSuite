use std::sync::OnceLock;

use regex::Regex;

use crate::models::{Campaign, LoyaltyCard};

struct CampaignPatterns {
    min_basket: Regex,
    second_item_discount: Regex,
    multi_buy: Regex,
    points_back: Regex,
    price_tl: Regex,
}

impl CampaignPatterns {
    fn compile() -> Result<Self, regex::Error> {
        Ok(Self {
            min_basket: Regex::new(
                r"(?P<threshold>\d+(?:[.,]\d{1,2})?)\s*(?:tl|₺)?\s*(?:(?:ve\s*)?(?:üzeri|üstü)\s*(?:alışveriş(?:te|lerde|e)?|sepet(?:te|lerde)?)?|sepet(?:te|lerde))\s*.*?(?P<price>\d+(?:[.,]\d{1,2})?)\s*(?:tl|₺)",
            )?,
            second_item_discount: Regex::new(
                r"(?:2\.|ikinci)\s*(?:ürüne|üründe|ürün(?:de|e)?)\s*(?:%\s*(?P<percent_before>\d{1,3})|(?P<percent_after>\d{1,3})\s*%)",
            )?,
            multi_buy: Regex::new(r"(?P<buy>\d+)\s*al\s*(?P<pay>\d+)\s*öde")?,
            points_back: Regex::new(
                r"(?P<amount>\d+(?:[.,]\d{1,2})?)\s*(?:tl|₺)?\s*(?:money\s*puan|hediye\s*puan|puan|bakiye)",
            )?,
            price_tl: Regex::new(r"(?P<price>\d+(?:[.,]\d{1,2})?)\s*(?:tl|₺)")?,
        })
    }
}

fn patterns() -> Option<&'static CampaignPatterns> {
    static PATTERNS: OnceLock<Option<CampaignPatterns>> = OnceLock::new();
    PATTERNS
        .get_or_init(|| match CampaignPatterns::compile() {
            Ok(compiled) => Some(compiled),
            Err(err) => {
                tracing::error!(error = %err, "Failed to compile campaign parser regex patterns");
                None
            }
        })
        .as_ref()
}

/// Lowercases Turkish text accurately (`İ` -> `i`, `I` -> `ı`) without combining dot artifacts.
pub fn turkish_lowercase(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            'İ' => out.push('i'),
            'I' => out.push('ı'),
            'Ç' => out.push('ç'),
            'Ğ' => out.push('ğ'),
            'Ö' => out.push('ö'),
            'Ş' => out.push('ş'),
            'Ü' => out.push('ü'),
            other => {
                for lc in other.to_lowercase() {
                    out.push(lc);
                }
            }
        }
    }
    out
}

/// Normalizes a search query string for cache keys and case-insensitive matching.
pub fn normalize_query(raw: &str) -> String {
    turkish_lowercase(raw)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn parse_turkish_f64(raw: &str) -> Option<f64> {
    let cleaned = raw.trim().replace(',', ".");
    let parsed = cleaned.parse::<f64>().ok()?;
    if parsed.is_finite() {
        Some(parsed)
    } else {
        None
    }
}

fn detect_loyalty_card(lower_text: &str) -> Option<LoyaltyCard> {
    if lower_text.contains("migros money")
        || lower_text.contains("money gold")
        || lower_text.contains("money kart")
        || lower_text.contains("money ile")
        || lower_text.contains("money puan")
        || lower_text.split_whitespace().any(|w| w == "money")
    {
        return Some(LoyaltyCard::MigrosMoney);
    }

    if lower_text.contains("carrefoursa kart")
        || lower_text.contains("carrefoursa üni kart")
        || lower_text.contains("carrefoursa uni kart")
        || lower_text.contains("carrefour kart")
        || lower_text.contains("üni kart")
        || lower_text.contains("uni kart")
        || lower_text.contains("carrefoursa ile")
    {
        return Some(LoyaltyCard::CarrefourSaKart);
    }

    if lower_text.contains("a101 plus") || lower_text.contains("a101plus") {
        return Some(LoyaltyCard::A101Plus);
    }

    None
}

/// Parses a Turkish supermarket promotion string into a structured [`Campaign`].
pub fn parse_campaign(text: &str) -> Campaign {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Campaign::Other(String::new());
    }

    let Some(re) = patterns() else {
        return Campaign::Other(trimmed.to_string());
    };

    let lower = turkish_lowercase(trimmed);
    let detected_card = detect_loyalty_card(&lower);

    // 1. Minimum basket promotions (must be evaluated before generic loyalty price)
    if let Some(caps) = re.min_basket.captures(&lower) {
        if let (Some(threshold), Some(promo_price)) = (
            caps.name("threshold").and_then(|m| parse_turkish_f64(m.as_str())),
            caps.name("price").and_then(|m| parse_turkish_f64(m.as_str())),
        ) {
            return Campaign::MinBasket {
                threshold,
                promo_price,
                required_card: detected_card,
            };
        }
    }

    // 2. Second item percentage discount (e.g. "CarrefourSA Kart ile 2. ürüne %50 indirim")
    if let Some(caps) = re.second_item_discount.captures(&lower) {
        let percent_raw = caps
            .name("percent_before")
            .or_else(|| caps.name("percent_after"))
            .map(|m| m.as_str());

        if let Some(percent) = percent_raw.and_then(|raw| raw.parse::<u8>().ok()) {
            if percent > 0 && percent <= 100 {
                return Campaign::SecondItemDiscount {
                    percent,
                    required_card: detected_card,
                };
            }
        }
    }

    // 3. Multi-buy offers (e.g. "2 Al 1 Öde", "Money ile 3 Al 2 Öde")
    if let Some(caps) = re.multi_buy.captures(&lower) {
        if let (Some(buy), Some(pay)) = (
            caps.name("buy").and_then(|m| m.as_str().parse::<u8>().ok()),
            caps.name("pay").and_then(|m| m.as_str().parse::<u8>().ok()),
        ) {
            if buy > 0 && pay < buy {
                return Campaign::MultiBuy {
                    buy,
                    pay,
                    required_card: detected_card,
                };
            }
        }
    }

    // 4. Loyalty points / balance cashback (must precede generic TL price match)
    if let Some(caps) = re.points_back.captures(&lower) {
        if let (Some(card), Some(amount_tl)) = (
            detected_card.clone(),
            caps.name("amount").and_then(|m| parse_turkish_f64(m.as_str())),
        ) {
            if amount_tl > 0.0 {
                return Campaign::PointsBack { card, amount_tl };
            }
        }
    }

    // 5. Loyalty-gated promotional price (e.g. "Money ile 24,90 TL", "CarrefourSA Kart ile 26,50 TL")
    if let Some(caps) = re.price_tl.captures(&lower) {
        if let Some(promo_price) = caps.name("price").and_then(|m| parse_turkish_f64(m.as_str())) {
            if let Some(card) = detected_card {
                return Campaign::LoyaltyPrice { card, promo_price };
            }
            return Campaign::DirectDiscount { promo_price };
        }
    }

    Campaign::Other(trimmed.to_string())
}

/// Parses a slice of raw Turkish campaign texts into structured [`Campaign`] values.
pub fn parse_campaigns(texts: &[String]) -> Vec<Campaign> {
    texts
        .iter()
        .filter(|t| !t.trim().is_empty())
        .map(|t| parse_campaign(t))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn regex_patterns_compile_cleanly() {
        assert!(patterns().is_some());
    }

    #[test]
    fn parses_money_loyalty_price() {
        let parsed = parse_campaign("Money ile 24,90 TL");
        assert_eq!(
            parsed,
            Campaign::LoyaltyPrice {
                card: LoyaltyCard::MigrosMoney,
                promo_price: 24.90,
            }
        );
    }

    #[test]
    fn parses_carrefoursa_kart_loyalty_price() {
        let parsed = parse_campaign("CarrefourSA Kart ile 26,50 TL");
        assert_eq!(
            parsed,
            Campaign::LoyaltyPrice {
                card: LoyaltyCard::CarrefourSaKart,
                promo_price: 26.50,
            }
        );
    }

    #[test]
    fn parses_money_min_basket_campaign() {
        let parsed = parse_campaign("Money ile 25 TL ve üzeri alışverişte 19,90 TL");
        assert_eq!(
            parsed,
            Campaign::MinBasket {
                threshold: 25.0,
                promo_price: 19.90,
                required_card: Some(LoyaltyCard::MigrosMoney),
            }
        );
    }

    #[test]
    fn parses_carrefoursa_second_item_discount() {
        let parsed = parse_campaign("CarrefourSA Kart ile 2. ürüne %50 indirim");
        assert_eq!(
            parsed,
            Campaign::SecondItemDiscount {
                percent: 50,
                required_card: Some(LoyaltyCard::CarrefourSaKart),
            }
        );
    }

    #[test]
    fn parses_two_for_one_multibuy() {
        let parsed = parse_campaign("2 Al 1 Öde");
        assert_eq!(
            parsed,
            Campaign::MultiBuy {
                buy: 2,
                pay: 1,
                required_card: None,
            }
        );
    }

    #[test]
    fn parses_additional_turkish_market_campaigns() {
        assert_eq!(
            parse_campaign("A101 Plus ile 22,50 TL"),
            Campaign::LoyaltyPrice {
                card: LoyaltyCard::A101Plus,
                promo_price: 22.50,
            }
        );

        assert_eq!(
            parse_campaign("25 TL ve üzeri alışverişte 18,95 TL"),
            Campaign::MinBasket {
                threshold: 25.0,
                promo_price: 18.95,
                required_card: None,
            }
        );

        assert_eq!(
            parse_campaign("Money ile 5 TL Money Puan"),
            Campaign::PointsBack {
                card: LoyaltyCard::MigrosMoney,
                amount_tl: 5.0,
            }
        );

        assert_eq!(
            parse_campaign("A101 Plus ile 7,50 TL bakiye"),
            Campaign::PointsBack {
                card: LoyaltyCard::A101Plus,
                amount_tl: 7.50,
            }
        );

        assert_eq!(
            parse_campaign("Money ile 50 TL Sepette 74,95 TL"),
            Campaign::MinBasket {
                threshold: 50.0,
                promo_price: 74.95,
                required_card: Some(LoyaltyCard::MigrosMoney),
            }
        );

        assert_eq!(
            parse_campaign("Money ile Sepette 79,90 TL"),
            Campaign::LoyaltyPrice {
                card: LoyaltyCard::MigrosMoney,
                promo_price: 79.90,
            }
        );

        assert_eq!(
            parse_campaign("İndirimli Fırsat 27,90 TL"),
            Campaign::DirectDiscount { promo_price: 27.90 }
        );

        assert_eq!(
            parse_campaign("Sürpriz hediye çeki"),
            Campaign::Other("Sürpriz hediye çeki".to_string())
        );
    }

    #[test]
    fn normalizes_turkish_queries_consistently() {
        assert_eq!(normalize_query("  ÜLKER   PROBİS  "), "ülker probis");
        assert_eq!(normalize_query("ISPANAK"), "ıspanak");
    }
}
