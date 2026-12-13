use std::fmt;

use serde::{Deserialize, Serialize};

use crate::parser::campaign::turkish_lowercase;

/// Loyalty / membership cards supported across Turkish grocery chains.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum LoyaltyCard {
    /// Migros Money & Money Gold
    #[serde(rename = "migros_money")]
    MigrosMoney,
    /// CarrefourSA Kart & CarrefourSA Üni Kart
    #[serde(rename = "carrefoursa_kart")]
    CarrefourSaKart,
    /// A101 Plus
    #[serde(rename = "a101_plus")]
    A101Plus,
    /// Any other loyalty card or membership program
    #[serde(rename = "other")]
    Other(String),
}

impl LoyaltyCard {
    /// Parses a single card token from a query parameter (e.g. `"migros_money"`, `"carrefoursa_kart"`).
    pub fn from_query_token(raw: &str) -> Option<Self> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return None;
        }

        let normalized = turkish_lowercase(trimmed)
            .replace(['-', ' '], "_")
            .replace("__", "_");

        match normalized.as_str() {
            "migros_money" | "money" | "money_gold" | "migros" | "migros_money_gold" => {
                Some(Self::MigrosMoney)
            }
            "carrefoursa_kart"
            | "carrefour_sa_kart"
            | "carrefoursa"
            | "carrefour_kart"
            | "carrefour"
            | "uni_kart"
            | "üni_kart"
            | "carrefoursa_uni_kart"
            | "carrefoursa_üni_kart" => Some(Self::CarrefourSaKart),
            "a101_plus" | "a101plus" | "a101" => Some(Self::A101Plus),
            _ => Some(Self::Other(normalized)),
        }
    }

    /// Parses a comma-separated list of loyalty cards from the `cards` query parameter.
    pub fn parse_query_list(raw: Option<&str>) -> Vec<Self> {
        let Some(value) = raw else {
            return Vec::new();
        };

        let mut cards = Vec::new();
        for token in value.split(',') {
            if let Some(card) = Self::from_query_token(token) {
                if !cards.contains(&card) {
                    cards.push(card);
                }
            }
        }
        cards
    }

    /// Human-readable display label in Turkish.
    pub fn display_name(&self) -> String {
        match self {
            Self::MigrosMoney => "Migros Money".to_string(),
            Self::CarrefourSaKart => "CarrefourSA Kart".to_string(),
            Self::A101Plus => "A101 Plus".to_string(),
            Self::Other(name) => name.clone(),
        }
    }
}

impl fmt::Display for LoyaltyCard {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.display_name())
    }
}

/// Structured campaign types parsed from supermarket promotion texts or API fields.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", content = "details", rename_all = "snake_case")]
pub enum Campaign {
    /// Direct shelf or online discount requiring no card or minimum basket.
    DirectDiscount { promo_price: f64 },
    /// Special promotional price unlocked by a loyalty card.
    LoyaltyPrice {
        card: LoyaltyCard,
        promo_price: f64,
    },
    /// Promotional price unlocked when basket total reaches `threshold`, optionally requiring a card.
    MinBasket {
        threshold: f64,
        promo_price: f64,
        required_card: Option<LoyaltyCard>,
    },
    /// Buy X pay Y promotion (e.g. 2 Al 1 Öde).
    MultiBuy {
        buy: u8,
        pay: u8,
        required_card: Option<LoyaltyCard>,
    },
    /// Percentage discount on the second item (e.g. 2. ürüne %50 indirim).
    SecondItemDiscount {
        percent: u8,
        required_card: Option<LoyaltyCard>,
    },
    /// Loyalty points / balance cashback in TL.
    PointsBack { card: LoyaltyCard, amount_tl: f64 },
    /// Fallback for unstructured or unrecognized campaign descriptions.
    Other(String),
}

impl Campaign {
    /// Calculates the per-unit effective price of this campaign if its conditions were satisfied.
    /// Returns `None` if the campaign does not yield a numeric discount below `regular_price`.
    pub fn discounted_unit_price(&self, regular_price: f64) -> Option<f64> {
        if !regular_price.is_finite() || regular_price < 0.0 {
            return None;
        }

        let candidate = match self {
            Campaign::DirectDiscount { promo_price }
            | Campaign::LoyaltyPrice { promo_price, .. }
            | Campaign::MinBasket { promo_price, .. } => {
                if promo_price.is_finite() && *promo_price >= 0.0 {
                    Some(*promo_price)
                } else {
                    None
                }
            }
            Campaign::MultiBuy { buy, pay, .. } => {
                if *buy > 0 && *pay < *buy {
                    Some(regular_price * f64::from(*pay) / f64::from(*buy))
                } else {
                    None
                }
            }
            Campaign::SecondItemDiscount { percent, .. } => {
                if *percent > 0 && *percent <= 100 {
                    let discount_ratio = f64::from(*percent) / 200.0;
                    Some(regular_price * (1.0 - discount_ratio))
                } else {
                    None
                }
            }
            Campaign::PointsBack { amount_tl, .. } => {
                if amount_tl.is_finite() && *amount_tl > 0.0 {
                    Some((regular_price - *amount_tl).max(0.0))
                } else {
                    None
                }
            }
            Campaign::Other(_) => None,
        }?;

        let rounded = round_tl(candidate);
        if rounded < round_tl(regular_price) {
            Some(rounded)
        } else {
            None
        }
    }

    /// Checks whether a user with the given `basket_total` and `user_cards` currently qualifies.
    pub fn is_eligible(&self, basket_total: f64, user_cards: &[LoyaltyCard]) -> bool {
        match self {
            Campaign::DirectDiscount { .. } => true,
            Campaign::LoyaltyPrice { card, .. } | Campaign::PointsBack { card, .. } => {
                user_cards.contains(card)
            }
            Campaign::MinBasket {
                threshold,
                required_card,
                ..
            } => {
                let basket_ok = basket_total + f64::EPSILON >= *threshold;
                let card_ok = required_card
                    .as_ref()
                    .is_none_or(|card| user_cards.contains(card));
                basket_ok && card_ok
            }
            Campaign::MultiBuy { required_card, .. }
            | Campaign::SecondItemDiscount { required_card, .. } => required_card
                .as_ref()
                .is_none_or(|card| user_cards.contains(card)),
            Campaign::Other(_) => false,
        }
    }
}

/// Price evaluation summary for a product given a user's basket total and loyalty cards.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PriceBreakdown {
    pub regular_price: f64,
    pub effective_price: f64,
    pub applied_campaign: Option<Campaign>,
    pub potential_best_price: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub potential_campaign: Option<Campaign>,
}

/// Normalized unit price (per 100g, per 1L, or per 1 item).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UnitPrice {
    pub parsed_quantity: f64,
    pub parsed_unit: String,
    pub reference_unit: String,
    pub price_per_reference: f64,
}

/// Raw product entry returned by a market adapter and cached per normalized query.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProductResult {
    pub id: String,
    pub market: String,
    pub name: String,
    pub brand: Option<String>,
    pub regular_price: f64,
    pub campaigns: Vec<Campaign>,
    pub raw_campaign_texts: Vec<String>,
    pub url: Option<String>,
    pub image_url: Option<String>,
    pub in_stock: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

impl ProductResult {
    /// Computes the user's effective price, applied campaign, and best potential price.
    pub fn best_price_for_user(
        &self,
        basket_total: f64,
        user_cards: &[LoyaltyCard],
    ) -> PriceBreakdown {
        let regular = round_tl(self.regular_price.max(0.0));
        let mut effective_price = regular;
        let mut applied_campaign: Option<Campaign> = None;

        let mut potential_best_price = regular;
        let mut potential_campaign: Option<Campaign> = None;

        for campaign in &self.campaigns {
            let Some(candidate_price) = campaign.discounted_unit_price(regular) else {
                continue;
            };

            if candidate_price < potential_best_price {
                potential_best_price = candidate_price;
                potential_campaign = Some(campaign.clone());
            }

            if campaign.is_eligible(basket_total, user_cards) && candidate_price < effective_price {
                effective_price = candidate_price;
                applied_campaign = Some(campaign.clone());
            }
        }

        // Only include `potential_campaign` when there is a better deal than what is already applied.
        let unlocked_potential_campaign = if potential_best_price < effective_price {
            potential_campaign
        } else {
            None
        };

        PriceBreakdown {
            regular_price: regular,
            effective_price,
            applied_campaign,
            potential_best_price,
            potential_campaign: unlocked_potential_campaign,
        }
    }
}

/// Product enriched with dynamic user-specific pricing and normalized unit pricing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EvaluatedProduct {
    #[serde(flatten)]
    pub product: ProductResult,
    pub price_breakdown: PriceBreakdown,
    pub unit_price: Option<UnitPrice>,
}

/// Record of a market adapter that failed or timed out during search aggregation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FailedMarket {
    pub market: String,
    pub reason: String,
}

/// Cached payload stored in `moka` keyed exclusively by normalized query `q`.
#[derive(Debug, Clone)]
pub struct CachedSearchEntry {
    pub products: Vec<ProductResult>,
    pub failed_markets: Vec<FailedMarket>,
}

/// Unified HTTP response returned by `GET /api/v1/search`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnifiedSearchResponse {
    pub query: String,
    pub normalized_query: String,
    pub basket_total: f64,
    pub active_cards: Vec<LoyaltyCard>,
    pub cache_hit: bool,
    pub total_results: usize,
    pub results: Vec<EvaluatedProduct>,
    pub failed_markets: Vec<FailedMarket>,
}

/// Rounds a TL monetary value cleanly to 2 decimal places.
pub fn round_tl(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_product(regular_price: f64, campaigns: Vec<Campaign>) -> ProductResult {
        ProductResult {
            id: "test-1".to_string(),
            market: "Migros".to_string(),
            name: "Ülker Probis 10'lu 280g".to_string(),
            brand: Some("Ülker".to_string()),
            regular_price,
            campaigns,
            raw_campaign_texts: Vec::new(),
            url: None,
            image_url: None,
            in_stock: true,
            branch: None,
            updated_at: None,
        }
    }

    #[test]
    fn parses_comma_separated_loyalty_cards() {
        let cards = LoyaltyCard::parse_query_list(Some(
            "migros_money, carrefoursa_kart, a101_plus, migros_money, custom_club",
        ));
        assert_eq!(
            cards,
            vec![
                LoyaltyCard::MigrosMoney,
                LoyaltyCard::CarrefourSaKart,
                LoyaltyCard::A101Plus,
                LoyaltyCard::Other("custom_club".to_string()),
            ]
        );
    }

    #[test]
    fn computes_effective_and_potential_price_with_and_without_cards() {
        let product = sample_product(
            34.90,
            vec![
                Campaign::LoyaltyPrice {
                    card: LoyaltyCard::MigrosMoney,
                    promo_price: 24.90,
                },
                Campaign::MinBasket {
                    threshold: 25.0,
                    promo_price: 19.90,
                    required_card: Some(LoyaltyCard::MigrosMoney),
                },
            ],
        );

        // No card, 50 TL basket: pays regular, but potential is 19.90
        let without_card = product.best_price_for_user(50.0, &[]);
        assert_eq!(without_card.regular_price, 34.90);
        assert_eq!(without_card.effective_price, 34.90);
        assert!(without_card.applied_campaign.is_none());
        assert_eq!(without_card.potential_best_price, 19.90);
        assert!(without_card.potential_campaign.is_some());

        // Has Money card, basket 10 TL (< 25 TL): gets 24.90 LoyaltyPrice, potential still 19.90
        let low_basket = product.best_price_for_user(10.0, &[LoyaltyCard::MigrosMoney]);
        assert_eq!(low_basket.effective_price, 24.90);
        assert_eq!(
            low_basket.applied_campaign,
            Some(Campaign::LoyaltyPrice {
                card: LoyaltyCard::MigrosMoney,
                promo_price: 24.90,
            })
        );
        assert_eq!(low_basket.potential_best_price, 19.90);

        // Has Money card, basket 50 TL (>= 25 TL): gets 19.90 MinBasket
        let qualified = product.best_price_for_user(50.0, &[LoyaltyCard::MigrosMoney]);
        assert_eq!(qualified.effective_price, 19.90);
        assert_eq!(qualified.potential_best_price, 19.90);
        assert!(qualified.potential_campaign.is_none());
    }

    #[test]
    fn computes_multibuy_second_item_and_points_back() {
        let p_multibuy = sample_product(
            30.0,
            vec![Campaign::MultiBuy {
                buy: 2,
                pay: 1,
                required_card: None,
            }],
        );
        assert_eq!(p_multibuy.best_price_for_user(0.0, &[]).effective_price, 15.0);

        let p_second = sample_product(
            40.0,
            vec![Campaign::SecondItemDiscount {
                percent: 50,
                required_card: Some(LoyaltyCard::CarrefourSaKart),
            }],
        );
        let no_card = p_second.best_price_for_user(0.0, &[]);
        assert_eq!(no_card.effective_price, 40.0);
        assert_eq!(no_card.potential_best_price, 30.0);
        let with_card = p_second.best_price_for_user(0.0, &[LoyaltyCard::CarrefourSaKart]);
        assert_eq!(with_card.effective_price, 30.0);

        let p_points = sample_product(
            29.90,
            vec![Campaign::PointsBack {
                card: LoyaltyCard::A101Plus,
                amount_tl: 5.0,
            }],
        );
        let with_a101 = p_points.best_price_for_user(0.0, &[LoyaltyCard::A101Plus]);
        assert_eq!(with_a101.effective_price, 24.90);
    }
}
