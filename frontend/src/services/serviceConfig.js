const defaultTo = (value, fallback) => (value && value.trim().length ? value : fallback);

export const SERVICE_URLS = {
  analytics: defaultTo(import.meta.env.VITE_ANALYTICS_API_URL, 'http://localhost:9004'),
  orderIntake: defaultTo(import.meta.env.VITE_ORDER_INTAKE_API_URL, 'http://localhost:9002'),
  fulfillment: defaultTo(import.meta.env.VITE_FULFILLMENT_ENGINE_URL, 'http://localhost:9003'),
  inventory: defaultTo(import.meta.env.VITE_INVENTORY_SYNC_URL, 'http://localhost:9005'),
  pricing: defaultTo(import.meta.env.VITE_PRICING_ML_URL, 'http://localhost:9006'),
  compliance: defaultTo(import.meta.env.VITE_COMPLIANCE_GUARD_URL, 'http://localhost:9007'),
  listingOrchestrator: defaultTo(import.meta.env.VITE_LISTING_ORCHESTRATOR_URL, 'http://localhost:9008'),
  catalogScraper: defaultTo(import.meta.env.VITE_CATALOG_SCRAPER_URL, 'http://localhost:9001'),
};

export const SERVICE_HEALTH_TARGETS = [
  {
    id: 'catalog-scraper',
    name: 'Catalog Scraper',
    description: 'AliExpress product ingestion layer',
    baseUrl: SERVICE_URLS.catalogScraper,
    port: 9001,
  },
  {
    id: 'order-intake',
    name: 'Order Intake',
    description: 'Daraz monitoring & fraud detection',
    baseUrl: SERVICE_URLS.orderIntake,
    port: 9002,
  },
  {
    id: 'fulfillment-engine',
    name: 'Fulfillment Engine',
    description: 'Automated purchasing & logistics',
    baseUrl: SERVICE_URLS.fulfillment,
    port: 9003,
  },
  {
    id: 'analytics-api',
    name: 'Analytics API',
    description: 'Profitability & BI insights',
    baseUrl: SERVICE_URLS.analytics,
    port: 9004,
  },
  {
    id: 'inventory-sync',
    name: 'Inventory Sync',
    description: 'Stock reconciliation & synchronization',
    baseUrl: SERVICE_URLS.inventory,
    port: 9005,
  },
  {
    id: 'pricing-ml',
    name: 'Pricing ML',
    description: 'Real-time margin optimization',
    baseUrl: SERVICE_URLS.pricing,
    port: 9006,
  },
  {
    id: 'compliance-guard',
    name: 'Compliance Guard',
    description: 'Policy enforcement & content scanning',
    baseUrl: SERVICE_URLS.compliance,
    port: 9007,
  },
  {
    id: 'listing-orchestrator',
    name: 'Listing Orchestrator',
    description: 'Automated listing creation and QA',
    baseUrl: SERVICE_URLS.listingOrchestrator,
    port: 9008,
  },
];
