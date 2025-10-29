const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)

export const formatCurrency = (value, currency = 'USD') => {
  if (!isNumber(value)) return '—'
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(value)
}

export const formatNumber = (value) => {
  if (!isNumber(value)) return '—'
  return new Intl.NumberFormat('en-US').format(value)
}

export const formatPercent = (value) => {
  if (!isNumber(value)) return '—'
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`
}

export const formatDelta = (value) => {
  if (!isNumber(value)) return { label: '—', negative: false }
  return {
    label: formatPercent(value),
    negative: value < 0,
  }
}

export const fallbackText = (...texts) => texts.find((text) => text && text.length) || '—'

export const formatDuration = (milliseconds) => {
  if (!isNumber(milliseconds)) return '—'
  const totalSeconds = Math.floor(milliseconds / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)

  if (hours > 48) {
    const days = Math.floor(hours / 24)
    return `${days}d ${hours % 24}h`
  }

  if (hours >= 1) {
    return `${hours}h ${minutes}m`
  }

  return `${minutes}m`
}
