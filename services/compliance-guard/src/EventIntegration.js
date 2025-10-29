const { getEventBus } = require('../../../shared/event-bus/src');
const winston = require('winston');

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.printf(({ timestamp, level, message }) => `${timestamp} [${level}] ${message}`)
  ),
  transports: [new winston.transports.Console()]
});

class EventIntegration {
  constructor(complianceEngine, contentFilter, policyValidator) {
    this.complianceEngine = complianceEngine;
    this.contentFilter = contentFilter;
    this.policyValidator = policyValidator;
    this.eventBus = getEventBus({ type: process.env.EVENT_BUS_TYPE || 'memory' });
    this.subscriptions = new Map();
  }

  async initialize() {
    try {
      if (this.eventBus && typeof this.eventBus.connect === 'function') {
        await this.eventBus.connect();
      }
      await this.subscribeToEvents();
      logger.info('Compliance event integration initialized');
    } catch (e) {
      logger.warn(`Compliance event integration running in standalone mode: ${e.message}`);
    }
  }

  async subscribeToEvents() {
    await this.subscribe('catalog.product.created', this.handleProductCreated.bind(this));
    await this.subscribe('catalog.product.updated', this.handleProductUpdated.bind(this));
    await this.subscribe('catalog.content.changed', this.handleContentChanged.bind(this));
  }

  async subscribe(topic, handler) {
    if (!this.eventBus || typeof this.eventBus.subscribe !== 'function') return null;
    const wrapped = async (event) => handler(event && event.data ? event.data : event);
    const id = await this.eventBus.subscribe(topic, wrapped);
    this.subscriptions.set(topic, id);
    return id;
  }

  async publish(topic, data) {
    if (!this.eventBus) return false;
    return this.eventBus.publish(topic, data);
  }

  // Handlers
  async handleProductCreated(evt) {
    try {
      // Basic path: run compliance check and publish result
      const result = await this.complianceEngine.validateProduct(evt.product || evt.productData || {});
      await this.publish('compliance.product_validated', {
        productId: evt.productId,
        results: result
      });
    } catch (e) {
      logger.error(`Compliance check (created) failed: ${e.message}`);
    }
  }

  async handleProductUpdated(evt) {
    try {
      const result = await this.complianceEngine.validateProduct(evt.product || evt.productData || {});
      await this.publish('compliance.product_revalidated', {
        productId: evt.productId,
        results: result
      });
    } catch (e) {
      logger.error(`Compliance check (updated) failed: ${e.message}`);
    }
  }

  async handleContentChanged(evt) {
    try {
      const result = await this.complianceEngine.validateProduct(evt.product || {});
      await this.publish('compliance.content_revalidated', {
        productId: evt.productId,
        results: result
      });
    } catch (e) {
      logger.error(`Compliance check (content) failed: ${e.message}`);
    }
  }
}

module.exports = EventIntegration;

