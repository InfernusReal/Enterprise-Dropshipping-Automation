import { analyticsClient, withErrorBoundary } from './httpClient'

const extractPayload = (response) => {
  if (!response) return null
  if (response.success === false) {
    throw new Error(response.error || 'Analytics API responded with an error')
  }
  return response.data ?? response
}

export const fetchDashboardSnapshot = () =>
  withErrorBoundary(async () => {
    const { data } = await analyticsClient.get('/api/dashboard')
    return extractPayload(data)
  })

export const fetchRealtimeDashboard = () =>
  withErrorBoundary(async () => {
    const { data } = await analyticsClient.get('/api/dashboard/realtime')
    return extractPayload(data)
  })

export const fetchPerformanceMetrics = () =>
  withErrorBoundary(async () => {
    const { data } = await analyticsClient.get('/api/performance/metrics')
    return extractPayload(data)
  })
