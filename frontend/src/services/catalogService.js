import { catalogClient, withErrorBoundary } from './httpClient'

export const enqueueScrapeJob = async ({ url, priority = 5, source = 'manual' }) =>
  withErrorBoundary(
    async () => {
      const { data } = await catalogClient.post('/scrape/product', { url, priority, source })
      return data
    },
    { success: false },
  )

export const triggerSampleScrape = async () =>
  withErrorBoundary(
    async () => {
      const { data } = await catalogClient.post('/test/scrape')
      return data
    },
    { success: false },
  )

export const fetchScraperQueueStats = async () =>
  withErrorBoundary(async () => {
    const { data } = await catalogClient.get('/queue')
    return data
  })
