import { complianceClient, withErrorBoundary } from './httpClient'

export const validateProductCompliance = async (product) =>
  withErrorBoundary(async () => {
    const { data } = await complianceClient.post('/validate/product', { product })
    return data
  })

