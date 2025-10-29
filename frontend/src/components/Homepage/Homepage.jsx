import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  TrendingUp,
  DollarSign,
  Package,
  Users,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react'

import {
  fetchDashboardSnapshot,
  fetchPerformanceMetrics,
  fetchRealtimeDashboard,
} from '../../services/analyticsService'
import { createSampleOrder, fetchPendingOrders } from '../../services/orderService'
import { fetchServiceStatuses } from '../../services/healthService'
import {
  fetchScraperQueueStats,
  enqueueScrapeJob,
  triggerSampleScrape,
} from '../../services/catalogService'
import { validateProductCompliance } from '../../services/complianceService'
import { getPricingRecommendation } from '../../services/pricingService'
import { convertAliexpressToDaraz } from '../../services/listingService'
import { SERVICE_HEALTH_TARGETS } from '../../services/serviceConfig'
import {
  fallbackText,
  formatCurrency,
  formatDelta,
  formatDuration,
  formatNumber,
  formatPercent,
} from '../../utils/formatters'

const statusStyles = {
  SHIPPED: 'bg-emerald-100 text-emerald-600',
  DELIVERED: 'bg-emerald-100 text-emerald-600',
  PROCESSING: 'bg-amber-100 text-amber-600',
  PENDING: 'bg-sky-100 text-sky-600',
  PENDING_ROUTING: 'bg-sky-100 text-sky-600',
  APPROVED: 'bg-emerald-100 text-emerald-600',
  INVESTIGATING: 'bg-amber-100 text-amber-600',
  FRAUD: 'bg-rose-100 text-rose-600',
  DEFAULT: 'bg-gray-100 text-gray-600',
}

const QUICK_ACTIONS = [
  { id: 'add-product', label: 'Add Product' },
  { id: 'view-analytics', label: 'View Analytics' },
  { id: 'manage-orders', label: 'Manage Orders' },
  { id: 'service-logs', label: 'Service Logs' },
  { id: 'export-data', label: 'Export Data' },
  { id: 'system-settings', label: 'System Settings' },
  { id: 'launch-product', label: 'Launch Product Workflow' },
]

const mapOrderStatusStyle = (status) => {
  if (!status) return statusStyles.DEFAULT
  const normalised = status.toUpperCase()
  return statusStyles[normalised] || statusStyles.DEFAULT
}

const normaliseUptimeMs = (value) => {
  if (value === undefined || value === null) return null
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return null
  return numeric >= 1000 ? numeric : numeric * 1000
}

const resolveServicePort = (service) => {
  if (!service) return null
  if (service.port) return service.port
  try {
    const parsed = new URL(service.baseUrl)
    return parsed.port ? Number(parsed.port) : null
  } catch {
    return null
  }
}

const Homepage = () => {
  const [dashboard, setDashboard] = useState(null)
  const [realtime, setRealtime] = useState(null)
  const [performance, setPerformance] = useState(null)
  const [orders, setOrders] = useState([])
  const [serviceStatuses, setServiceStatuses] = useState([])
  const [scraperStats, setScraperStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [lastUpdated, setLastUpdated] = useState(null)

  const [isWorkflowModalOpen, setWorkflowModalOpen] = useState(false)
  const [workflowForm, setWorkflowForm] = useState({ url: '', priority: 5 })
  const [workflowStatus, setWorkflowStatus] = useState(null)
  const [isSubmittingWorkflow, setSubmittingWorkflow] = useState(false)

  const launchFormTemplate = useMemo(
    () => ({
      sku: '',
      title: '',
      category: '',
      platform: 'daraz',
      cost: '',
      targetMargin: 0.4,
      useManualPrice: false,
      manualPrice: '',
      autoPublish: true,
      aliexpressUrl: '',
      currency: 'PKR',
      description: '',
      keywords: '',
    }),
    [],
  )

  const [isLaunchModalOpen, setLaunchModalOpen] = useState(false)
  const [launchForm, setLaunchForm] = useState(() => ({ ...launchFormTemplate }))
  const [launchStatus, setLaunchStatus] = useState([])
  const [isSubmittingLaunch, setSubmittingLaunch] = useState(false)
  const [launchResult, setLaunchResult] = useState(null)

  const [toast, setToast] = useState(null)

  const isMounted = useRef(false)

  const pushToast = useCallback((message, type = 'success') => {
    setToast({ message, type })
  }, [])

  useEffect(() => {
    if (!toast) return
    const timeout = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(timeout)
  }, [toast])

  const resetLaunchState = useCallback(() => {
    setLaunchForm({ ...launchFormTemplate })
    setLaunchStatus([])
    setLaunchResult(null)
    setSubmittingLaunch(false)
  }, [launchFormTemplate])

  const handleLaunchFormChange = useCallback((patch) => {
    setLaunchForm((previous) => ({ ...previous, ...patch }))
  }, [])

  const updateLaunchStep = useCallback((id, updates) => {
    setLaunchStatus((previous) => {
      const existingIndex = previous.findIndex((step) => step.id === id)
      if (existingIndex === -1) {
        return [...previous, { id, ...updates }]
      }
      const next = [...previous]
      next[existingIndex] = { ...next[existingIndex], ...updates }
      return next
    })
  }, [])

  const handleLaunchClose = useCallback(() => {
    setLaunchModalOpen(false)
  }, [])

  const handleLaunchOpen = useCallback(() => {
    resetLaunchState()
    setLaunchModalOpen(true)
  }, [resetLaunchState])
  const handleLaunchSubmit = async (event) => {
    event.preventDefault()
    setSubmittingLaunch(true)
    setLaunchStatus([])
    setLaunchResult(null)

    if (!launchForm.sku || !launchForm.title || !launchForm.category) {
      pushToast('Please provide SKU, title, and category before launching.', 'error')
      setSubmittingLaunch(false)
      return
    }

    const costValue = Number(launchForm.cost)
    if (!Number.isFinite(costValue) || costValue <= 0) {
      pushToast('Enter a valid source cost to continue.', 'error')
      setSubmittingLaunch(false)
      return
    }

    try {
      updateLaunchStep('compliance', {
        label: 'Compliance Review',
        status: 'running',
      })

      const keywords =
        launchForm.keywords && launchForm.keywords.trim().length
          ? launchForm.keywords.split(',').map((keyword) => keyword.trim()).filter(Boolean)
          : (launchForm.title || '')
              .split(' ')
              .map((word) => word.trim())
              .filter(Boolean)

      const compliancePayload = {
        id: launchForm.sku,
        sku: launchForm.sku,
        title: launchForm.title,
        name: launchForm.title,
        category: launchForm.category,
        platform: launchForm.platform,
        description: launchForm.description,
        keywords,
      }

      const complianceResponse = await validateProductCompliance(compliancePayload)
      if (!complianceResponse) {
        throw new Error('Compliance guard did not respond')
      }

      const complianceValid = complianceResponse?.overall?.valid !== false
      if (!complianceValid) {
        const aggregateIssues = [
          ...(complianceResponse?.overall?.issues ?? []),
          ...(complianceResponse?.policy?.issues ?? []),
          ...(complianceResponse?.content?.issues ?? []),
        ]

        const issueSummary =
          aggregateIssues
            .map((issue) => issue?.message)
            .filter(Boolean)
            .slice(0, 3)
            .join('; ') || 'Policy violations detected'

        updateLaunchStep('compliance', {
          label: 'Compliance Review',
          status: 'error',
          message: issueSummary,
        })

        pushToast('Product failed compliance checks.', 'error')
        setSubmittingLaunch(false)
        return
      }

      updateLaunchStep('compliance', {
        label: 'Compliance Review',
        status: 'success',
        message: `Score ${Math.round(complianceResponse?.overall?.score ?? 100)} / 100`,
      })

      let finalPrice = Number(launchForm.manualPrice)
      let pricingDetails = null

      if (launchForm.useManualPrice) {
        if (!Number.isFinite(finalPrice) || finalPrice <= 0) {
          updateLaunchStep('pricing', {
            label: 'Pricing',
            status: 'error',
            message: 'Enter a valid manual price',
          })
          pushToast('Enter a valid manual price.', 'error')
          setSubmittingLaunch(false)
          return
        }

        pricingDetails = {
          recommended_price: finalPrice,
          strategy: 'manual',
          margin_percentage: ((finalPrice - costValue) / costValue) * 100,
          confidence_score: 1,
        }

        updateLaunchStep('pricing', {
          label: 'Pricing',
          status: 'success',
          message: `Manual price set to ${formatCurrency(
            finalPrice,
            launchForm.currency || 'USD',
          )} (${formatPercent(pricingDetails.margin_percentage)})`,
        })
      } else {
        updateLaunchStep('pricing', {
          label: 'Pricing Optimization',
          status: 'running',
        })

        const pricingResponse = await getPricingRecommendation({
          productId: launchForm.sku,
          sourcePrice: costValue,
          category: launchForm.category || 'general',
          demandScore: 0.6,
          urgency: 'normal',
        })

        if (!pricingResponse?.recommended_price) {
          throw new Error('Pricing recommendation unavailable')
        }

        pricingDetails = pricingResponse
        finalPrice = pricingResponse.recommended_price

        const marginLabel = pricingResponse.margin_percentage
          ? formatPercent(pricingResponse.margin_percentage)
          : 'custom'

        updateLaunchStep('pricing', {
          label: 'Pricing Optimization',
          status: 'success',
          message: `Recommended ${formatCurrency(finalPrice, launchForm.currency || 'USD')} (${marginLabel})`,
        })
      }

      const desiredMargin = Number(launchForm.targetMargin)
      const computedMargin =
        Number.isFinite(costValue) && costValue > 0 && Number.isFinite(finalPrice) && finalPrice > 0
          ? (finalPrice - costValue) / costValue
          : desiredMargin

      const marginForListing = Number.isFinite(computedMargin) ? computedMargin : 0.25

      updateLaunchStep('listing', {
        label: 'Listing Generation',
        status: 'running',
      })

      const listingPayload = {
        aliexpressUrl: launchForm.aliexpressUrl || undefined,
        aliexpressProduct: {
          id: launchForm.sku,
          sku: launchForm.sku,
          title: launchForm.title,
          name: launchForm.title,
          originalTitle: launchForm.title,
          originalPrice: costValue,
          originalCurrency: launchForm.currency || 'USD',
          price: costValue,
          currency: launchForm.currency || 'USD',
          category: launchForm.category,
          description: launchForm.description,
          originalDescription: launchForm.description,
          keywords,
          features: [],
          images: [],
          specifications: {},
        },
        preferences: {
          autoPublish: launchForm.autoPublish,
          targetPrice: finalPrice,
          manualPrice: launchForm.useManualPrice ? finalPrice : undefined,
        },
        targetMargin: Number.isFinite(marginForListing) ? marginForListing : 0.25,
        strategy: 'balanced',
      }

      const listingResponse = await convertAliexpressToDaraz(listingPayload)
      if (!listingResponse?.success) {
        throw new Error(listingResponse?.message || 'Listing generation failed')
      }

      updateLaunchStep('listing', {
        label: 'Listing Generation',
        status: 'success',
        message: `Listing ${listingResponse.listingId} ready for Daraz`,
      })

      setLaunchResult({
        finalPrice,
        pricingDetails,
        listing: listingResponse,
      })

      pushToast('Product launched pipeline completed. Monitoring services now active.')
    } catch (error) {
      console.error('[Pipeline] launch failed', error)
      setLaunchStatus((previous) =>
        previous.map((step) =>
          step.status === 'running'
            ? { ...step, status: 'error', message: error.message || 'Step failed' }
            : step,
        ),
      )

      updateLaunchStep('pipeline-error', {
        label: 'Launch Pipeline',
        status: 'error',
        message: error.message || 'Launch workflow failed',
      })

      pushToast(error.message || 'Failed to launch product workflow.', 'error')
    } finally {
      setSubmittingLaunch(false)
    }
  }
  const refreshServiceStatuses = useCallback(async () => {
    const statusRes = await fetchServiceStatuses()
    if (!isMounted.current) return
    setServiceStatuses(statusRes || [])
    setLastUpdated(new Date().toISOString())
  }, [])

  const refreshScraperStats = useCallback(async () => {
    const stats = await fetchScraperQueueStats()
    if (!isMounted.current) return
    if (stats) {
      setScraperStats(stats)
    }
  }, [])

  const refreshOrders = useCallback(async () => {
    const pending = await fetchPendingOrders()
    if (!isMounted.current) return
    setOrders((pending || []).slice(0, 4))
  }, [])

  const loadDashboardData = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true)
      }
      setError(null)
      try {
        const [dashboardRes, realtimeRes, performanceRes, ordersRes, statusRes, queueRes] = await Promise.all([
          fetchDashboardSnapshot(),
          fetchRealtimeDashboard(),
          fetchPerformanceMetrics(),
          fetchPendingOrders(),
          fetchServiceStatuses(),
          fetchScraperQueueStats(),
        ])
        if (!isMounted.current) return
        setDashboard(dashboardRes)
        setRealtime(realtimeRes)
        setPerformance(performanceRes)
        setOrders((ordersRes || []).slice(0, 4))
        setServiceStatuses(statusRes || [])
        if (queueRes) setScraperStats(queueRes)
        setLastUpdated(new Date().toISOString())
      } catch (err) {
        if (!isMounted.current) return
        console.error('[Dashboard] data load failed', err)
        setError(err)
      } finally {
        if (!isMounted.current) return
        if (!silent) {
          setLoading(false)
        }
      }
    },
    [],
  )

  useEffect(() => {
    isMounted.current = true
    loadDashboardData()
    const interval = setInterval(() => loadDashboardData(true), 60_000)
    return () => {
      isMounted.current = false
      clearInterval(interval)
    }
  }, [loadDashboardData])

  const handleWorkflowSubmit = async (event) => {
    event.preventDefault()
    if (!workflowForm.url.trim()) {
      setWorkflowStatus({ type: 'error', message: 'Please enter a valid AliExpress product URL.' })
      return
    }
    setSubmittingWorkflow(true)
    setWorkflowStatus(null)
    const payload = {
      url: workflowForm.url.trim(),
      priority: Number(workflowForm.priority) || 5,
      source: 'manual',
    }
    const response = await enqueueScrapeJob(payload)
    if (response && response.success !== false) {
      setWorkflowStatus({
        type: 'success',
        message: response.message || `Scrape job queued (ID: ${response.jobId})`,
      })
      setWorkflowForm({ url: '', priority: 5 })
      await refreshScraperStats()
      pushToast('Product scrape workflow queued')
    } else {
      setWorkflowStatus({
        type: 'error',
        message: response?.error || 'Failed to queue scraping job. Check the logs for details.',
      })
    }
    setSubmittingWorkflow(false)
  }

  const handleQuickAction = async (actionId) => {
    switch (actionId) {
      case 'add-product': {
        const response = await triggerSampleScrape()
        if (response && response.success !== false) {
          pushToast(response.message || 'Sample product queued for scraping')
          await refreshScraperStats()
          await loadDashboardData(true)
        } else {
          pushToast('Failed to queue sample product scrape', 'error')
        }
        break
      }
      case 'view-analytics': {
        await loadDashboardData(true)
        pushToast('Analytics refreshed from live services')
        break
      }
      case 'manage-orders': {
        const response = await createSampleOrder({
          customerName: 'Automation QA',
          customerPhone: '+92-300-1234567',
          address: '45 Automation Street, Karachi, Pakistan',
          amount: 3499,
          products: [
            {
              name: 'AI Automation Gadget',
              sku: 'AI-GADGET-001',
              price: '3499',
              quantity: 1,
            },
          ],
        })
        if (response?.success) {
          pushToast('Sample Daraz order ingested')
          await refreshOrders()
          await loadDashboardData(true)
        } else if (response?.result?.reason === 'fraud_alert') {
          pushToast('Order flagged by fraud detector – review required', 'warning')
          await refreshOrders()
        } else {
          pushToast('Failed to create sample order', 'error')
        }
        break
      }
      case 'service-logs': {
        await refreshServiceStatuses()
        pushToast('Service health refreshed')
        break
      }
      case 'export-data': {
        handleExportData()
        break
      }
      case 'system-settings': {
        window.open('/SYSTEM_STATUS.md', '_blank', 'noopener,noreferrer')
        pushToast('Opening system status documentation')
        break
      }
      case 'launch-product': {
        handleLaunchOpen()
        break
      }
      default:
        break
    }
  }

  const handleExportData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      dashboard,
      realtime,
      performance,
      orders,
      services: serviceStatuses,
      scraper: scraperStats,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `ia-labs-dashboard-${Date.now()}.json`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    pushToast('Dashboard snapshot exported')
  }

  const handleRefresh = () => {
    loadDashboardData()
  }

  const performanceOverview = performance?.overview ?? null
  const realtimeMetrics = realtime?.metrics ?? realtime ?? {}
  const overviewSummary = dashboard?.overview?.summary ?? {}
  const profitSummary = dashboard?.profits?.summary ?? {}
  const productMetrics = dashboard?.overview?.products ?? {}
  const customerSegments = dashboard?.overview?.sales?.customerSegments ?? {}
  const highlightCards = useMemo(() => {
    const revenueValue =
      realtimeMetrics?.revenue?.current ??
      profitSummary?.totalRevenue ??
      overviewSummary?.totalRevenue ??
      0
    const ordersValue =
      realtimeMetrics?.orders?.current ??
      overviewSummary?.totalOrders ??
      profitSummary?.orderCount ??
      0
    const productsValue =
      productMetrics?.activeProducts ??
      productMetrics?.totalProducts ??
      0
    const customersValue =
      customerSegments?.totalCustomers ??
      overviewSummary?.totalCustomers ??
      0

    const revenueDelta = formatDelta(
      realtimeMetrics?.revenue?.growth ??
        dashboard?.profits?.trends?.growthRates?.revenue ??
        0,
    )
    const orderDelta = formatDelta(
      realtimeMetrics?.orders?.growth ??
        dashboard?.overview?.summary?.orderGrowth ??
        0,
    )
    const productDelta = formatDelta(productMetrics?.growthRate ?? 0)
    const customerDelta = formatDelta(customerSegments?.growthRate ?? 0)

    return [
      {
        title: 'Revenue (30d)',
        value: formatCurrency(revenueValue),
        delta: revenueDelta,
        icon: DollarSign,
      },
      {
        title: 'Orders Processed',
        value: formatNumber(ordersValue),
        delta: orderDelta,
        icon: Package,
      },
      {
        title: 'Active Listings',
        value: formatNumber(productsValue),
        delta: productDelta,
        icon: TrendingUp,
      },
      {
        title: 'Active Customers',
        value: formatNumber(customersValue),
        delta: customerDelta,
        icon: Users,
      },
    ]
  }, [customerSegments, dashboard, overviewSummary, productMetrics, profitSummary, realtimeMetrics])

  const metricsPills = useMemo(() => {
    const avgResponse = performanceOverview?.avgResponseTime ?? 0
    const alertCount = Array.isArray(performance?.alerts) ? performance.alerts.length : 0
    const uptimeMs = normaliseUptimeMs(performanceOverview?.uptime)
    const formattedUptime = uptimeMs ? formatDuration(uptimeMs) : '—'

    const pills = [
      {
        label: 'Uptime',
        value: formattedUptime,
      },
      {
        label: 'Requests (24h)',
        value: formatNumber(performanceOverview?.requestCount ?? 0),
      },
      {
        label: 'Error Rate',
        value: formatPercent(performanceOverview?.errorRate ?? 0),
      },
      {
        label: 'Avg Response',
        value: `${Math.round(avgResponse)} ms`,
      },
      {
        label: 'Active Alerts',
        value: formatNumber(alertCount),
      },
    ]

    if (scraperStats) {
      pills.push({
        label: 'Scrape Queue',
        value: `${formatNumber(scraperStats.queuedJobs ?? 0)} queued`,
      })
    }

    return pills
  }, [performance, performanceOverview, scraperStats])

  const servicesToDisplay = useMemo(() => {
    if (serviceStatuses.length > 0) {
      return serviceStatuses
    }
    return SERVICE_HEALTH_TARGETS.map((service) => ({
      ...service,
      healthy: false,
      status: 'unknown',
      uptime: null,
    }))
  }, [serviceStatuses])

  const healthyCount = servicesToDisplay.filter((svc) => svc.healthy).length
  const healthLabel =
    healthyCount === servicesToDisplay.length
      ? 'Operational'
      : healthyCount === 0
        ? 'Offline'
        : 'Degraded'
  const healthBadgeClass =
    healthyCount === servicesToDisplay.length
      ? 'bg-emerald-500'
      : healthyCount === 0
        ? 'bg-rose-500'
        : 'bg-amber-500'

  const displayedOrders = orders.length ? orders : []
  return (
    <div className='space-y-12'>
      <section className='grid gap-6 rounded-[28px] border border-[var(--border-soft)] bg-white/90 p-8 shadow-[0_28px_80px_rgba(15,15,15,0.1)] lg:grid-cols-[1.25fr_0.75fr]'>
        <div className='space-y-6'>
          <p className='text-xs uppercase tracking-[0.45em] text-[var(--text-secondary)]'>IA Labs Command</p>
          <h1 className='text-4xl font-semibold leading-tight lg:text-5xl'>Enterprise Dropshipping Automation Dashboard</h1>
          <p className='max-w-xl text-[var(--text-secondary)]'>Monitor operations, track revenue, and orchestrate the entire fulfillment pipeline from a single minimal control surface.</p>
          <div className='flex flex-wrap gap-3'>
            <button
              onClick={() => {
                setWorkflowStatus(null)
                setWorkflowModalOpen(true)
              }}
              className='hover-lift inline-flex items-center gap-2 rounded-full bg-black px-5 py-2.5 text-sm font-semibold text-white transition-transform'
            >
              Launch Workflow
            </button>
            <button
              onClick={() => window.open('http://localhost:9004/health', '_blank', 'noopener,noreferrer')}
              className='inline-flex items-center gap-2 rounded-full border border-[var(--border-soft)] px-5 py-2.5 text-sm font-semibold text-white transition hover:border-black hover:text-white'
            >
              View APIs
            </button>
            <button
              onClick={handleLaunchOpen}
              className='inline-flex items-center gap-2 rounded-full border border-[var(--border-soft)] px-5 py-2.5 text-sm font-semibold text-white transition hover:border-black hover:text-white'
            >
              Product Launch Workflow
            </button>
          </div>
          <p className='text-xs text-[var(--text-secondary)]'>
            {lastUpdated ? `Last synced ${new Date(lastUpdated).toLocaleTimeString()}` : 'Awaiting initial sync…'}
            {error && <span className='ml-2 text-rose-500'>({error.message})</span>}
          </p>
        </div>

        <div className='grid gap-4 rounded-[24px] border border-[var(--border-soft)] bg-white p-6 shadow-sm'>
          <div className='flex items-center justify-between text-sm text-[var(--text-secondary)]'>
            <span>System Health</span>
            <div className='flex items-center gap-2'>
              <span className={`inline-flex h-2 w-2 rounded-full ${healthBadgeClass}`} />
              <span className='font-medium text-[var(--text-primary)]'>{healthLabel}</span>
            </div>
          </div>

          <div className='grid gap-3 text-sm text-[var(--text-secondary)] md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2'>
            {metricsPills.map((metric) => (
              <MetricPill key={metric.label} label={metric.label} value={metric.value} />
            ))}
          </div>
        </div>
      </section>

      <section className='grid gap-5 md:grid-cols-2 xl:grid-cols-4'>
        {highlightCards.map(({ title, value, delta, icon: Icon }) => (
          <div
            key={title}
            className='glass-card hover-lift group flex flex-col rounded-[22px] p-6 transition'
          >
            <div className='flex items-center justify-between'>
              <div className='rounded-full border border-[var(--border-soft)] bg-white p-3'>
                <Icon className='h-[18px] w-[18px]' />
              </div>
              <span
                className={`flex items-center gap-1 text-sm ${delta.negative ? 'text-rose-500' : 'text-emerald-600'}`}
              >
                {delta.negative ? <ArrowDownRight className='h-[16px] w-[16px]' /> : <ArrowUpRight className='h-[16px] w-[16px]' />}
                {delta.label}
              </span>
            </div>
            <div className='mt-6 text-3xl font-semibold'>{value}</div>
            <p className='mt-2 text-sm text-[var(--text-secondary)]'>{title}</p>
          </div>
        ))}
      </section>

      <section className='grid gap-8 lg:grid-cols-[1.1fr_0.9fr]'>
        <div className='glass-card rounded-[26px] p-6'>
          <div className='mb-6 flex items-center justify-between'>
            <h2 className='text-lg font-semibold'>Microservices Status</h2>
            <button
              onClick={handleRefresh}
              disabled={loading}
              className='rounded-full border border-[var(--border-soft)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-black hover:text-black disabled:cursor-not-allowed disabled:opacity-60'
            >
              Refresh
            </button>
          </div>

          <div className='space-y-3'>
            {servicesToDisplay.map((service) => {
              const uptimeMs = normaliseUptimeMs(service.uptime)
              const displayPort = resolveServicePort(service)

              return (
                <div
                  key={service.id}
                  className='flex items-center justify-between rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-sm shadow-sm'
                >
                  <div className='flex items-center gap-3'>
                    <span className={`inline-flex h-2 w-2 rounded-full ${service.healthy ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                    <div>
                      <p className='font-medium text-[var(--text-primary)]'>{service.name}</p>
                      <p className='text-xs text-[var(--text-secondary)]'>
                        Port {displayPort ?? '—'} · {fallbackText(service.description)}
                      </p>
                    </div>
                  </div>
                  <div className='text-right text-xs text-[var(--text-secondary)]'>
                    <p className={`font-medium ${service.healthy ? 'text-emerald-600' : 'text-rose-500'}`}>
                      {service.status ?? 'unknown'}
                    </p>
                    <p>Uptime {uptimeMs ? formatDuration(uptimeMs) : '—'}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className='glass-card rounded-[26px] p-6'>
          <div className='mb-6 flex items-center justify-between'>
            <h2 className='text-lg font-semibold'>Recent Orders</h2>
            <button
              onClick={refreshOrders}
              className='text-xs font-semibold text-[var(--text-secondary)] transition hover:text-black'
            >
              Refresh list
            </button>
          </div>

          <div className='space-y-4'>
            {displayedOrders.length === 0 && (
              <div className='rounded-[18px] border border-dashed border-[var(--border-soft)] bg-white px-4 py-6 text-center text-sm text-[var(--text-secondary)]'>
                No pending orders detected.
              </div>
            )}

            {displayedOrders.map((order) => (
              <div
                key={order.id}
                className='flex items-center justify-between rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-sm shadow-sm'
              >
                <div>
                  <p className='font-medium'>{order.id}</p>
                  <p className='text-xs text-[var(--text-secondary)]'>{order.product}</p>
                </div>
                <div className='text-right'>
                  <p className='font-semibold'>{formatCurrency(order.amount)}</p>
                  <span className={`mt-2 inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${mapOrderStatusStyle(order.status)}`}>
                    {order.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className='glass-card rounded-[26px] p-6'>
        <div className='mb-6 flex items-center justify-between'>
          <h2 className='text-lg font-semibold'>Quick Actions</h2>
          <p className='text-xs text-[var(--text-secondary)]'>Automate your next moves</p>
        </div>
        <div className='grid gap-3 md:grid-cols-3 lg:grid-cols-6'>
          {QUICK_ACTIONS.map((action) => (
            <button
              key={action.id}
              onClick={() => handleQuickAction(action.id)}
              className='hover-lift rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-sm font-semibold text-[var(--text-primary)] transition'
            >
              {action.label}
            </button>
          ))}
        </div>
      </section>

      {isWorkflowModalOpen && (
        <WorkflowModal
          isSubmitting={isSubmittingWorkflow}
          formState={workflowForm}
          onClose={() => setWorkflowModalOpen(false)}
          onSubmit={handleWorkflowSubmit}
          onChange={(updated) => setWorkflowForm(updated)}
          status={workflowStatus}
        />
      )}

      {isLaunchModalOpen && (
        <ProductLaunchModal
          isSubmitting={isSubmittingLaunch}
          formState={launchForm}
          status={launchStatus}
          result={launchResult}
          onClose={() => {
            handleLaunchClose()
            resetLaunchState()
          }}
          onSubmit={handleLaunchSubmit}
          onChange={handleLaunchFormChange}
        />
      )}

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  )
}
const MetricPill = ({ label, value }) => (
  <div className='flex items-center justify-between rounded-full border border-[var(--border-soft)] bg-white px-4 py-2'>
    <span className='text-[0.7rem] uppercase tracking-widest text-[var(--text-secondary)]'>{label}</span>
    <span className='text-[0.85rem] font-semibold text-[#0f0f0f]'>{value}</span>
  </div>
)

const WorkflowModal = ({ isSubmitting, formState, onClose, onSubmit, onChange, status }) => {
  return (
    <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4'>
      <div className='w-full max-w-xl rounded-[26px] bg-white p-6 shadow-[0_40px_120px_rgba(15,15,15,0.2)]'>
        <div className='flex items-center justify-between'>
          <div>
            <h3 className='text-lg font-semibold text-[#0f0f0f]'>Queue AliExpress Scrape</h3>
            <p className='text-sm text-[var(--text-secondary)]'>Drop a product URL and the catalog service will pick it up immediately.</p>
          </div>
          <button onClick={onClose} className='rounded-full border border-black/10 px-2 py-1 text-sm text-[var(--text-secondary)] hover:bg-black hover:text-white'>
            Close
          </button>
        </div>

        <form className='mt-6 space-y-4' onSubmit={onSubmit}>
          <div>
            <label className='text-xs font-semibold uppercase tracking-widest text-[var(--text-secondary)]'>AliExpress Product URL</label>
            <input
              type='url'
              required
              value={formState.url}
              onChange={(event) => onChange({ ...formState, url: event.target.value })}
              placeholder='https://www.aliexpress.com/item/...'
              className='mt-2 w-full rounded-[18px] border border-[var(--border-soft)] px-4 py-3 text-sm shadow-inner focus:border-black focus:outline-none'
            />
          </div>

          <div>
            <label className='text-xs font-semibold uppercase tracking-widest text-[var(--text-secondary)]'>Priority (1-10)</label>
            <input
              type='number'
              min={1}
              max={10}
              value={formState.priority}
              onChange={(event) => onChange({ ...formState, priority: event.target.value })}
              className='mt-2 w-full rounded-[18px] border border-[var(--border-soft)] px-4 py-3 text-sm shadow-inner focus:border-black focus:outline-none'
            />
          </div>

          {status && (
            <div
              className={`rounded-[16px] px-4 py-3 text-sm ${
                status.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'
              }`}
            >
              {status.message}
            </div>
          )}

          <div className='flex items-center justify-end gap-3 pt-2'>
            <button
              type='button'
              onClick={onClose}
              className='rounded-full border border-[var(--border-soft)] px-4 py-2 text-sm font-semibold text-[var(--text-secondary)] transition hover:border-black hover:text-black'
            >
              Cancel
            </button>
            <button
              type='submit'
              disabled={isSubmitting}
              className='inline-flex items-center gap-2 rounded-full bg-black px-5 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-60'
            >
              {isSubmitting ? 'Queuing…' : 'Queue Scrape'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

const stepTone = {
  running: 'bg-sky-100/40 text-sky-700 border-sky-200/70',
  success: 'bg-emerald-100/40 text-emerald-700 border-emerald-200/80',
  error: 'bg-rose-100/40 text-rose-600 border-rose-200/70',
  idle: 'bg-gray-100/40 text-gray-600 border-gray-200/70',
}

const ProductLaunchModal = ({ isSubmitting, formState, onClose, onSubmit, onChange, status, result }) => {
  const updateField = (field, value) => {
    onChange({ [field]: value })
  }

  const enableManualPrice = formState.useManualPrice

  return (
    <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4 py-6'>
      <div className='w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-[0_40px_120px_rgba(15,15,15,0.25)]'>
        <div className='border-b border-black/5 bg-white/70 px-8 py-6 backdrop-blur'>
          <div className='flex items-center justify-between gap-6'>
            <div className='space-y-2'>
              <span className='text-[0.65rem] uppercase tracking-[0.4em] text-[var(--text-secondary)]'>
                Launch Workflow
              </span>
              <h3 className='text-2xl font-semibold text-[#0f0f0f]'>Publish AliExpress SKU to Daraz</h3>
              <p className='max-w-lg text-sm text-[var(--text-secondary)]'>
                Clean input, let the system handle compliance, pricing, and listing—review highlights before we ship it.
              </p>
            </div>
            <button
              onClick={onClose}
              className='h-9 w-9 rounded-full border border-black/10 text-[var(--text-secondary)] transition hover:bg-black hover:text-white'
            >
              ✕
            </button>
          </div>
        </div>

        <form className='grid gap-8 bg-white/90 px-8 py-8 md:grid-cols-[1.2fr_0.8fr]' onSubmit={onSubmit}>
          <div className='space-y-6'>
            <section className='space-y-4'>
              <h4 className='text-sm font-semibold uppercase tracking-[0.35em] text-[var(--text-secondary)]'>
                Product
              </h4>

              <div className='grid gap-4 md:grid-cols-2'>
                <LabeledInput
                  label='SKU'
                  value={formState.sku}
                  onChange={(value) => updateField('sku', value)}
                  placeholder='ALI-1005006081763470'
                  required
                />
                <LabeledInput
                  label='Category'
                  value={formState.category}
                  onChange={(value) => updateField('category', value)}
                  placeholder='toys'
                  required
                />
                <LabeledInput
                  label='Title'
                  value={formState.title}
                  onChange={(value) => updateField('title', value)}
                  placeholder='MoYu HuaMeng YS3M Magnetic Speed Cube'
                  className='md:col-span-2'
                  required
                />
              </div>

              <LabeledInput
                label='AliExpress Product URL (optional)'
                value={formState.aliexpressUrl}
                onChange={(value) => updateField('aliexpressUrl', value)}
                placeholder='https://www.aliexpress.com/item/...'
              />

              <LabeledTextarea
                label='Short description'
                value={formState.description}
                onChange={(value) => updateField('description', value)}
                placeholder='Magnetic speed cube with hyper smooth turns...'
                rows={4}
              />

              <LabeledInput
                label='Keywords'
                value={formState.keywords}
                onChange={(value) => updateField('keywords', value)}
                placeholder='speed cube, magnetic cube, Moyu'
              />
            </section>

            <section className='space-y-4'>
              <div className='flex flex-wrap items-end gap-4'>
                <LabeledInput
                  label={`Source Cost (${formState.currency})`}
                  type='number'
                  min='0'
                  step='0.01'
                  value={formState.cost}
                  onChange={(value) => updateField('cost', value)}
                  placeholder='256.71'
                  required
                  className='flex-1'
                />
                <LabeledInput
                  label='Target margin'
                  type='number'
                  min='0.1'
                  max='2'
                  step='0.05'
                  value={formState.targetMargin}
                  onChange={(value) => updateField('targetMargin', value)}
                  placeholder='0.40'
                />
                <LabeledInput
                  label='Currency'
                  value={formState.currency}
                  onChange={(value) => updateField('currency', value.toUpperCase())}
                  className='w-28'
                />
              </div>

              <div className='rounded-2xl border border-black/5 bg-white/70 p-4'>
                <label className='flex items-center justify-between text-sm font-semibold text-[var(--text-secondary)]'>
                  <span>Manual price override</span>
                  <input
                    type='checkbox'
                    checked={formState.useManualPrice}
                    onChange={(event) => updateField('useManualPrice', event.target.checked)}
                    className='h-4 w-4 accent-black'
                  />
                </label>
                <input
                  type='number'
                  min='0'
                  step='0.01'
                  value={formState.manualPrice}
                  onChange={(event) => updateField('manualPrice', event.target.value)}
                  placeholder='450.00'
                  disabled={!enableManualPrice}
                  className='mt-3 w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm text-[var(--text-primary)] shadow-[0_1px_2px_rgba(15,15,15,0.04)] transition focus:border-black focus:outline-none disabled:bg-gray-100'
                />
              </div>

              <label className='flex items-center justify-between rounded-2xl border border-black/5 bg-white/70 px-4 py-3 text-sm text-[var(--text-secondary)]'>
                <span>Auto publish listing</span>
                <input
                  type='checkbox'
                  checked={formState.autoPublish}
                  onChange={(event) => updateField('autoPublish', event.target.checked)}
                  className='h-4 w-4 accent-black'
                />
              </label>
            </section>
          </div>

          <aside className='space-y-6'>
            <div className='rounded-3xl border border-black/5 bg-white/80 p-5 shadow-[0_4px_24px_rgba(15,15,15,0.08)] backdrop-blur'>
              <h4 className='mb-3 text-xs font-semibold uppercase tracking-[0.35em] text-[var(--text-secondary)]'>
                Workflow Progress
              </h4>
              <div className='space-y-3'>
                {(status?.length ? status : [{ label: 'Awaiting input', status: 'idle' }]).map((step, index) => {
                  const tone = stepTone[step.status] || stepTone.idle
                  return (
                    <div key={`${step.label}-${index}`} className={`rounded-2xl border px-4 py-3 text-sm ${tone}`}>
                      <div className='font-semibold tracking-wide text-[var(--text-primary)]'>
                        {step.label || 'Workflow step'}
                      </div>
                      {step.message && (
                        <div className='mt-1 text-xs text-[var(--text-secondary)]'>{step.message}</div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {result && (
              <div className='space-y-3 rounded-3xl border border-emerald-300/60 bg-emerald-50/60 p-5 text-sm text-emerald-950 shadow-[0_4px_24px_rgba(10,115,50,0.08)]'>
                <div className='text-xs font-semibold uppercase tracking-[0.35em] text-emerald-700/80'>
                  Summary
                </div>
                <div className='space-y-1'>
                  <div className='text-2xl font-semibold text-emerald-800'>
                    {formatCurrency(result.finalPrice, formState.currency || 'USD')}
                  </div>
                  <p className='text-xs text-emerald-900/80'>Price used for Daraz listing</p>
                </div>
                {result.pricingDetails?.strategy && (
                  <div className='flex items-center justify-between text-xs'>
                    <span className='uppercase tracking-widest text-emerald-700/70'>Strategy</span>
                    <span className='font-medium'>{result.pricingDetails.strategy}</span>
                  </div>
                )}
                <div className='flex items-center justify-between text-xs'>
                  <span className='uppercase tracking-widest text-emerald-700/70'>Margin</span>
                  <span className='font-medium'>
                    {formatPercent(
                      result.pricingDetails?.margin_percentage ??
                        ((result.finalPrice - Number(formState.cost || 0)) / Number(formState.cost || 1)) * 100,
                    )}
                  </span>
                </div>
                <div className='flex items-center justify-between text-xs'>
                  <span className='uppercase tracking-widest text-emerald-700/70'>Listing ID</span>
                  <span className='font-medium'>{result.listing?.listingId}</span>
                </div>
                <p className='text-xs leading-relaxed text-emerald-900/70'>
                  Order intake & fulfillment are watching this SKU—future Daraz orders route through AliExpress
                  automatically.
                </p>
              </div>
            )}

            <div className='flex items-center justify-end gap-3 pt-2'>
              <button
                type='button'
                onClick={onClose}
                className='rounded-full border border-black/10 px-4 py-2 text-sm font-medium text-[var(--text-secondary)] transition hover:border-black hover:text-black'
              >
                Cancel
              </button>
              <button
                type='submit'
                disabled={isSubmitting}
                className='inline-flex items-center gap-2 rounded-full bg-[#0f0f0f] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60'
              >
                {isSubmitting ? 'Launching…' : 'Run Workflow'}
              </button>
            </div>
          </aside>
        </form>
      </div>
    </div>
  )
}

const LabeledInput = ({ label, className = '', onChange, ...props }) => (
  <label className={`flex flex-col gap-2 text-sm text-[var(--text-secondary)] ${className}`}>
    <span className='uppercase tracking-[0.35em] text-[0.62rem]'>{label}</span>
    <input
      {...props}
      onChange={(event) => onChange?.(event.target.value)}
      className='w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 text-sm text-[var(--text-primary)] shadow-[0_1px_2px_rgba(15,15,15,0.04)] transition focus:border-black focus:outline-none focus:ring-2 focus:ring-black/10'
    />
  </label>
)

const LabeledTextarea = ({ label, className = '', onChange, ...props }) => (
  <label className={`flex flex-col gap-2 text-sm text-[var(--text-secondary)] ${className}`}>
    <span className='uppercase tracking-[0.35em] text-[0.62rem]'>{label}</span>
    <textarea
      {...props}
      onChange={(event) => onChange?.(event.target.value)}
      className='w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 text-sm text-[var(--text-primary)] shadow-[0_1px_2px_rgba(15,15,15,0.04)] transition focus:border-black focus:outline-none focus:ring-2 focus:ring-black/10'
    />
  </label>
)

const Toast = ({ toast, onDismiss }) => {
  if (!toast) return null

  const tone =
    toast.type === 'error' ? 'bg-rose-600' : toast.type === 'warning' ? 'bg-amber-500' : 'bg-emerald-600'

  return (
    <div className='fixed bottom-6 right-6 z-50 max-w-sm'>
      <div className={`flex items-center gap-3 rounded-full px-4 py-2 text-sm text-white shadow-lg ${tone}`}>
        <span>{toast.message}</span>
        <button onClick={onDismiss} className='rounded-full bg-white/20 px-2 py-1 text-xs uppercase tracking-widest'>
          Close
        </button>
      </div>
    </div>
  )
}

export default Homepage




