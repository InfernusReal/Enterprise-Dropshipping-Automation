const Joi = require('joi');

/**
 * Event schemas for validation
 */
const EventSchemas = {
  // Catalog Events
  'catalog.updated': Joi.object({
    productId: Joi.string().required(),
    changes: Joi.object().required(),
    supplier: Joi.string().required(),
    timestamp: Joi.string().isoDate().required()
  }),

  'price.changed': Joi.object({
    productId: Joi.string().required(),
    oldPrice: Joi.number().required(),
    newPrice: Joi.number().required(),
    supplier: Joi.string().required(),
    changePercentage: Joi.number().required()
  }),

  'stock.changed': Joi.object({
    productId: Joi.string().required(),
    oldStock: Joi.number().required(),
    newStock: Joi.number().required(),
    supplier: Joi.string().required(),
    threshold: Joi.number().optional()
  }),

  'pricing.recommended': Joi.object({
    productId: Joi.string().required(),
    recommendedMarkup: Joi.number().required(),
    basePrice: Joi.number().required(),
    riskScore: Joi.number().min(0).max(1).required(),
    confidence: Joi.number().min(0).max(1).required()
  }),

  // Order Events
  'order.received': Joi.object({
    orderId: Joi.string().required(),
    darazOrderId: Joi.string().required(),
    productId: Joi.string().required(),
    customer: Joi.object({
      name: Joi.string().required(),
      address: Joi.string().required(),
      phone: Joi.string().required(),
      email: Joi.string().email().optional()
    }).required(),
    pricing: Joi.object({
      darazPrice: Joi.number().required(),
      expectedCost: Joi.number().optional(),
      expectedProfit: Joi.number().optional()
    }).required()
  }),

  'order.fulfilled': Joi.object({
    orderId: Joi.string().required(),
    aliexpressOrderId: Joi.string().required(),
    actualCost: Joi.number().required(),
    actualProfit: Joi.number().required(),
    trackingNumber: Joi.string().optional(),
    estimatedDelivery: Joi.string().isoDate().optional()
  }),

  'order.failed': Joi.object({
    orderId: Joi.string().required(),
    error: Joi.string().required(),
    retryable: Joi.boolean().default(true),
    failureReason: Joi.string().valid(
      'PAYMENT_FAILED',
      'OUT_OF_STOCK',
      'INVALID_ADDRESS',
      'SUPPLIER_ERROR',
      'SYSTEM_ERROR'
    ).required()
  }),

  // Fulfillment Events
  'fulfillment.started': Joi.object({
    orderId: Joi.string().required(),
    sessionId: Joi.string().required(),
    startedAt: Joi.string().isoDate().required()
  }),

  'fulfillment.payment_processed': Joi.object({
    orderId: Joi.string().required(),
    paymentMethod: Joi.string().required(),
    amount: Joi.number().required(),
    currency: Joi.string().default('USD')
  }),

  // Tracking Events
  'tracking.updated': Joi.object({
    orderId: Joi.string().required(),
    trackingNumber: Joi.string().required(),
    status: Joi.string().valid(
      'SHIPPED',
      'IN_TRANSIT',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'EXCEPTION'
    ).required(),
    location: Joi.string().optional(),
    timestamp: Joi.string().isoDate().required()
  }),

  // Inventory Events
  'inventory.low_stock': Joi.object({
    productId: Joi.string().required(),
    currentStock: Joi.number().required(),
    threshold: Joi.number().required(),
    supplier: Joi.string().required()
  }),

  'inventory.out_of_stock': Joi.object({
    productId: Joi.string().required(),
    supplier: Joi.string().required(),
    affectedListings: Joi.array().items(Joi.string()).required()
  }),

  // Listing Events
  'listing.created': Joi.object({
    listingId: Joi.string().required(),
    productId: Joi.string().required(),
    marketplace: Joi.string().default('daraz'),
    price: Joi.number().required(),
    status: Joi.string().default('active')
  }),

  'listing.updated': Joi.object({
    listingId: Joi.string().required(),
    changes: Joi.object().required(),
    reason: Joi.string().optional()
  }),

  'listing.paused': Joi.object({
    listingId: Joi.string().required(),
    reason: Joi.string().required(),
    pausedAt: Joi.string().isoDate().required()
  }),

  // Scraping/Intake Events
  'scraping.requested': Joi.object({
    type: Joi.string().valid('product', 'search').required(),
    target: Joi.string().required(),
    priority: Joi.number().min(1).max(10).default(5),
    options: Joi.object().optional(),
    source: Joi.string().default('api'),
    requestedBy: Joi.string().optional(),
    timestamp: Joi.string().isoDate().optional()
  }),

  'scraping.catalog_requested': Joi.object({
    batchSize: Joi.number().min(1).max(100).required(),
    priority: Joi.number().min(1).max(10).required(),
    requestedBy: Joi.string().required(),
    timestamp: Joi.string().isoDate().required()
  }),

  'scraping.search_completed': Joi.object({
    keyword: Joi.string().required(),
    foundProducts: Joi.number().min(0).required(),
    jobId: Joi.string().optional()
  }),

  'scraping.failed': Joi.object({
    jobId: Joi.string().required(),
    target: Joi.string().required(),
    error: Joi.string().required(),
    retries: Joi.number().min(0).required()
  }),

  // Product/Listing Intelligence Events (used by listing-orchestrator)
  'product.analyzed': Joi.object({
    productId: Joi.string().required(),
    source: Joi.string().required(),
    analysis: Joi.object().required(),
    metadata: Joi.object().optional(),
    timestamp: Joi.string().isoDate().required()
  }),

  'listing.generated': Joi.object({
    listing: Joi.object().required(),
    targetPlatform: Joi.string().default('daraz'),
    sourceUrl: Joi.string().uri().optional(),
    sourceProduct: Joi.string().optional(),
    analysis: Joi.object().optional(),
    compliance: Joi.object().optional(),
    correlationId: Joi.string().optional()
  }),

  'listing.optimized': Joi.object({
    listingId: Joi.string().optional(),
    optimizations: Joi.object().required(),
    score: Joi.number().min(0).max(1).optional(),
    previousVersion: Joi.object().optional(),
    improvements: Joi.array().items(Joi.object()).optional(),
    timestamp: Joi.string().isoDate().optional()
  }),

  'content.enhanced': Joi.object({
    contentId: Joi.string().optional(),
    contentType: Joi.string().valid('title', 'description', 'metadata').required(),
    enhancement: Joi.object().required(),
    originalContent: Joi.string().optional(),
    qualityScore: Joi.number().min(0).max(1).optional(),
    timestamp: Joi.string().isoDate().optional()
  }),

  'price.optimized': Joi.object({
    productId: Joi.string().required(),
    pricingStrategy: Joi.string().required(),
    newPrice: Joi.number().required(),
    oldPrice: Joi.number().optional(),
    profitMargin: Joi.number().optional(),
    competitorData: Joi.object().optional(),
    timestamp: Joi.string().isoDate().optional()
  }),

  // Alerts used by orchestrator subscriptions
  'product.updated': Joi.object({
    productId: Joi.string().required(),
    requiresReanalysis: Joi.boolean().optional(),
    updateListings: Joi.boolean().optional(),
    changes: Joi.object().optional()
  }),

  'price.alert': Joi.object({
    productId: Joi.string().required(),
    priceChange: Joi.object({
      old: Joi.number().required(),
      new: Joi.number().required(),
      percentage: Joi.number().required()
    }).required()
  }),

  'compliance.alert': Joi.object({
    listingId: Joi.string().optional(),
    violations: Joi.array().items(Joi.string()).required(),
    platform: Joi.string().default('daraz')
  }),

  // Analytics Events
  'analytics.profit_calculated': Joi.object({
    orderId: Joi.string().required(),
    revenue: Joi.number().required(),
    cost: Joi.number().required(),
    profit: Joi.number().required(),
    margin: Joi.number().required()
  }),

  'analytics.threshold_breach': Joi.object({
    metric: Joi.string().required(),
    threshold: Joi.number().required(),
    currentValue: Joi.number().required(),
    severity: Joi.string().valid('low', 'medium', 'high', 'critical').required()
  }),

  // System Events
  'system.health_check': Joi.object({
    service: Joi.string().required(),
    status: Joi.string().valid('healthy', 'degraded', 'unhealthy').required(),
    metrics: Joi.object().optional(),
    timestamp: Joi.string().isoDate().required()
  }),

  'system.error': Joi.object({
    service: Joi.string().required(),
    error: Joi.string().required(),
    stack: Joi.string().optional(),
    context: Joi.object().optional(),
    severity: Joi.string().valid('low', 'medium', 'high', 'critical').required()
  })
};

/**
 * Validate event data against schema
 */
function validateEvent(topic, data) {
  const schema = EventSchemas[topic];
  if (!schema) {
    return { error: new Error(`No schema defined for topic: ${topic}`) };
  }
  
  return schema.validate(data, { abortEarly: false });
}

/**
 * Get all available event topics
 */
function getEventTopics() {
  return Object.keys(EventSchemas);
}

/**
 * Get schema for a specific topic
 */
function getEventSchema(topic) {
  return EventSchemas[topic];
}

module.exports = {
  EventSchemas,
  validateEvent,
  getEventTopics,
  getEventSchema
};
