import axios from 'axios'
import { SERVICE_URLS } from './serviceConfig'

const createClient = (baseURL) =>
  axios.create({
    baseURL,
    timeout: 10000,
    headers: {
      'Content-Type': 'application/json',
    },
  })

export const analyticsClient = createClient(SERVICE_URLS.analytics)
export const orderIntakeClient = createClient(SERVICE_URLS.orderIntake)
export const inventoryClient = createClient(SERVICE_URLS.inventory)
export const fulfillmentClient = createClient(SERVICE_URLS.fulfillment)
export const pricingClient = createClient(SERVICE_URLS.pricing)
export const complianceClient = createClient(SERVICE_URLS.compliance)
export const listingClient = createClient(SERVICE_URLS.listingOrchestrator)
export const catalogClient = createClient(SERVICE_URLS.catalogScraper)

export const withErrorBoundary = async (promiseFn, fallback = null) => {
  try {
    return await promiseFn()
  } catch (error) {
    console.error('[API] request failed', error)
    return fallback
  }
}
