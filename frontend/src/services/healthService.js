import axios from 'axios'
import { SERVICE_HEALTH_TARGETS } from './serviceConfig'

const HEALTH_TIMEOUT = 5000

const checkServiceHealth = async (service) => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), HEALTH_TIMEOUT)

  try {
    const { data } = await axios.get(new URL('/health', service.baseUrl).toString(), {
      timeout: HEALTH_TIMEOUT,
      signal: controller.signal,
    })

    return {
      ...service,
      healthy: true,
      status: data?.status || 'healthy',
      uptime: data?.uptime ?? null,
      lastChecked: new Date().toISOString(),
    }
  } catch (error) {
    return {
      ...service,
      healthy: false,
      status: 'offline',
      uptime: null,
      lastChecked: new Date().toISOString(),
      error: error.message ?? 'Unable to connect',
    }
  } finally {
    clearTimeout(timeout)
  }
}

export const fetchServiceStatuses = async () => {
  const results = await Promise.allSettled(SERVICE_HEALTH_TARGETS.map(checkServiceHealth))
  return results.map((result, index) =>
    result.status === 'fulfilled' ? result.value : { ...SERVICE_HEALTH_TARGETS[index], healthy: false },
  )
}
