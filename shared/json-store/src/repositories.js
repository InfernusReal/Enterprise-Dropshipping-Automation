const JsonStore = require('./JsonStore');
const Joi = require('joi');
const path = require('path');

// Resolve repository data paths relative to repo root
const ROOT_DIR = path.resolve(__dirname, '../../..');
const dataPath = (rel) => path.join(ROOT_DIR, rel);

/**
 * Repository base class for typed JSON operations
 */
class BaseRepository {
  constructor(filePath, schema, options = {}) {
    this.store = new JsonStore(filePath, schema, options);
    this.schema = schema;
  }

  async read() {
    return this.store.read();
  }

  async write(data) {
    return this.store.write(data);
  }

  async update(updateFn) {
    return this.store.update(updateFn);
  }

  async append(arrayPath, item) {
    return this.store.append(arrayPath, item);
  }

  async getHistory() {
    return this.store.getHistory();
  }

  async restore(backupFile) {
    return this.store.restore(backupFile);
  }
}

/**
 * Catalog Repository for product data
 */
class CatalogRepository extends BaseRepository {
  constructor() {
    const schema = Joi.object({
      version: Joi.string().required(),
      lastUpdated: Joi.string().isoDate().required(),
      metadata: Joi.object({
        totalProducts: Joi.number().default(0),
        lastScrapeTimestamp: Joi.string().isoDate().allow(null),
        dataIntegrity: Joi.string().default('verified')
      }),
      products: Joi.array().items(Joi.object({
        id: Joi.string().required(),
        name: Joi.string().required(),
        price: Joi.number().required(),
        stock: Joi.number().default(0),
        supplier: Joi.string().required(),
        url: Joi.string().uri().required(),
        sku: Joi.string().required(),
        pricing: Joi.object({
          recommendedMarkup: Joi.number(),
          riskScore: Joi.number(),
          lastUpdated: Joi.string().isoDate()
        }).optional(),
        _timestamp: Joi.string().isoDate(),
        _id: Joi.string().uuid()
      })),
      categories: Joi.array().default([]),
      suppliers: Joi.array().default([])
    });

    super(dataPath('data/catalog.json'), schema, {
      encryption: true,
      backupDir: dataPath('data/backups/catalog')
    });
  }

  async addProduct(product) {
    return this.append('products', product);
  }

  async updateProductPricing(productId, pricing) {
    return this.update(data => {
      const product = data.products.find(p => p.id === productId);
      if (product) {
        product.pricing = {
          ...pricing,
          lastUpdated: new Date().toISOString()
        };
      }
      return data;
    });
  }

  async getProductsBySupplier(supplier) {
    const data = await this.read();
    return data?.products?.filter(p => p.supplier === supplier) || [];
  }
}

/**
 * Orders Repository for order processing
 */
class OrderRepository extends BaseRepository {
  constructor() {
    const schema = Joi.object({
      version: Joi.string().required(),
      lastUpdated: Joi.string().isoDate().required(),
      metadata: Joi.object({
        totalOrders: Joi.number().default(0),
        pendingOrders: Joi.number().default(0),
        fulfilledOrders: Joi.number().default(0),
        dataIntegrity: Joi.string().default('verified')
      }),
      orders: Joi.array().items(Joi.object({
        id: Joi.string().required(),
        darazOrderId: Joi.string().required(),
        productId: Joi.string().required(),
        customer: Joi.object({
          name: Joi.string().required(),
          address: Joi.string().required(),
          phone: Joi.string().required(),
          email: Joi.string().email().optional()
        }),
        pricing: Joi.object({
          darazPrice: Joi.number().required(),
          aliexpressPrice: Joi.number().optional(),
          profit: Joi.number().optional()
        }),
        status: Joi.string().valid('PENDING_ROUTING', 'REQUIRES_REVIEW', 'READY_TO_FULFILL', 'FULFILLED', 'FAILED').required(),
        fulfillmentEvents: Joi.array().default([]),
        _timestamp: Joi.string().isoDate(),
        _id: Joi.string().uuid()
      })),
      statusHistory: Joi.array().default([])
    });

    super(dataPath('data/orders.json'), schema, {
      encryption: true,
      backupDir: dataPath('data/backups/orders')
    });
  }

  async addOrder(order) {
    return this.append('orders', {
      ...order,
      status: 'PENDING_ROUTING',
      fulfillmentEvents: []
    });
  }

  async updateOrderStatus(orderId, status, event = null) {
    return this.update(data => {
      const order = data.orders.find(o => o.id === orderId);
      if (order) {
        order.status = status;
        if (event) {
          order.fulfillmentEvents.push({
            ...event,
            timestamp: new Date().toISOString()
          });
        }
        
        // Update metadata counts
        const statusCounts = data.orders.reduce((acc, o) => {
          acc[o.status] = (acc[o.status] || 0) + 1;
          return acc;
        }, {});
        
        data.metadata.pendingOrders = (statusCounts.PENDING_ROUTING || 0) + (statusCounts.REQUIRES_REVIEW || 0) + (statusCounts.READY_TO_FULFILL || 0);
        data.metadata.fulfilledOrders = statusCounts.FULFILLED || 0;
      }
      return data;
    });
  }

  async getOrdersByStatus(status) {
    const data = await this.read();
    return data?.orders?.filter(o => o.status === status) || [];
  }
}

/**
 * Inventory Repository for stock management
 */
class InventoryRepository extends BaseRepository {
  constructor() {
    const schema = Joi.object({
      version: Joi.string().required(),
      lastUpdated: Joi.string().isoDate().required(),
      metadata: Joi.object({
        totalSKUs: Joi.number().default(0),
        outOfStock: Joi.number().default(0),
        lowStock: Joi.number().default(0),
        dataIntegrity: Joi.string().default('verified')
      }),
      inventory: Joi.array().default([]),
      stockAlerts: Joi.array().default([])
    });

    super(dataPath('data/inventory.json'), schema, {
      encryption: true,
      backupDir: dataPath('data/backups/inventory')
    });
  }
}

/**
 * Tracking Repository for shipment data
 */
class TrackingRepository extends BaseRepository {
  constructor() {
    const schema = Joi.object({
      version: Joi.string().required(),
      lastUpdated: Joi.string().isoDate().required(),
      metadata: Joi.object({
        totalShipments: Joi.number().default(0),
        inTransit: Joi.number().default(0),
        delivered: Joi.number().default(0),
        dataIntegrity: Joi.string().default('verified')
      }),
      tracking: Joi.array().default([]),
      deliveryUpdates: Joi.array().default([])
    });

    super(dataPath('data/tracking.json'), schema, {
      encryption: true,
      backupDir: dataPath('data/backups/tracking')
    });
  }
}

/**
 * Metrics Repository for analytics
 */
class MetricsRepository extends BaseRepository {
  constructor() {
    const schema = Joi.object({
      version: Joi.string().required(),
      lastUpdated: Joi.string().isoDate().required(),
      metadata: Joi.object({
        totalRevenue: Joi.number().default(0),
        totalProfit: Joi.number().default(0),
        conversionRate: Joi.number().default(0),
        dataIntegrity: Joi.string().default('verified')
      }),
      dailyMetrics: Joi.array().default([]),
      profitAnalysis: Joi.array().default([])
    });

    super(dataPath('data/metrics.json'), schema, {
      encryption: true,
      backupDir: dataPath('data/backups/metrics')
    });
  }
}

module.exports = {
  JsonStore,
  BaseRepository,
  CatalogRepository,
  OrderRepository,
  InventoryRepository,
  TrackingRepository,
  MetricsRepository
};
