import { listingClient, withErrorBoundary } from './httpClient'

export const convertAliexpressToDaraz = async (payload) =>
  withErrorBoundary(async () => {
    const { data } = await listingClient.post('/convert/aliexpress-to-daraz', payload)
    return data
  })

