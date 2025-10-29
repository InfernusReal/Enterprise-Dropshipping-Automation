import { orderIntakeClient, withErrorBoundary } from './httpClient'

const normaliseOrder = (raw) => {
  if (!raw) return null

  const primaryItem = Array.isArray(raw.items) && raw.items.length > 0 ? raw.items[0] : null

  const amount =
    raw.total ??
    raw.totalAmount ??
    primaryItem?.price * (primaryItem?.quantity ?? 1) ??
    raw.amount ??
    0

  return {
    id: raw.id || raw.orderId || raw.reference || 'unknown',
    product:
      raw.product?.name ||
      primaryItem?.name ||
      primaryItem?.title ||
      raw.summary ||
      'Unnamed product',
    amount,
    status: raw.status || raw.state || 'PENDING',
    createdAt: raw.created_at || raw.createdAt || null,
    customer: raw.customer?.name || raw.customerName || null,
  }
}

export const fetchPendingOrders = () =>
  withErrorBoundary(async () => {
    const { data } = await orderIntakeClient.get('/orders/status/pending')
    if (data?.success === false) {
      throw new Error(data?.message || 'Failed to load pending orders')
    }
    const orders = Array.isArray(data?.orders) ? data.orders : []
    return orders.map(normaliseOrder).filter(Boolean)
  }, [])

export const createSampleOrder = (payload = {}) =>
  withErrorBoundary(
    async () => {
      const { data } = await orderIntakeClient.post('/dev/orders/sample', payload)
      return data
    },
    { success: false },
  )
