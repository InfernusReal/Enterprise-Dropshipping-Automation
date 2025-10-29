import { pricingClient, withErrorBoundary } from './httpClient'

export const getPricingRecommendation = async ({
  productId,
  sourcePrice,
  category,
  competitorPrices = [],
  demandScore = 0.5,
  urgency = 'normal',
  strategyOverride,
}) =>
  withErrorBoundary(async () => {
    const payload = {
      product_id: productId,
      source_price: sourcePrice,
      category,
      competitor_prices: competitorPrices,
      demand_score: demandScore,
      urgency,
    }

    if (strategyOverride) {
      payload.strategy_override = strategyOverride
    }

    const { data } = await pricingClient.post('/price/recommend', payload)
    return data
  })

