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
  constructor() {
    this.eventBus = getEventBus({ type: process.env.EVENT_BUS_TYPE || 'memory' });
    this.serviceName = 'order-intake';

    this.topics = {
      orderReceived: 'order.received',
      orderUpdated: 'order.updated',
      fraudAlert: 'fraud.alert',
      fulfillmentTrigger: 'fulfillment.trigger',
      processingFailed: 'order.processing.failed',
      batchProcessed: 'order.batch.processed',
      // subscriptions
      fulfillmentCompleted: 'fulfillment.completed',
      fulfillmentFailed: 'fulfillment.failed',
      listingUpdated: 'listing.updated',
      pricingUpdated: 'pricing.updated'
    };
  }

  async connect() {
    try {
      if (this.eventBus && typeof this.eventBus.connect === 'function') {
        await this.eventBus.connect();
      }
      // Attach subscriptions
      await this._setupSubscriptions();
      return true;
    } catch (e) {
      logger.warn(`Event bus connect issue: ${e.message}`);
      return false;
    }
  }

  async _setupSubscriptions() {
    const wrap = (handler) => async (event) => {
      const data = event && event.data ? event.data : event;
      return handler(data);
    };
    await this.eventBus.subscribe(this.topics.fulfillmentCompleted, wrap(async (data) => this._handleFulfillmentCompleted(data)));
    await this.eventBus.subscribe(this.topics.fulfillmentFailed, wrap(async (data) => this._handleFulfillmentFailed(data)));
    await this.eventBus.subscribe(this.topics.listingUpdated, wrap(async (data) => this._handleListingUpdated(data)));
    await this.eventBus.subscribe(this.topics.pricingUpdated, wrap(async (data) => this._handlePricingUpdated(data)));
  }

  // Publish helpers (payloads should match shared schemas)
  async publishOrderReceived(payload) {
    return this._publish(this.topics.orderReceived, payload);
  }
  async publishOrderUpdated(payload) {
    return this._publish(this.topics.orderUpdated, payload);
  }
  async publishFraudAlert(payload) {
    return this._publish(this.topics.fraudAlert, payload);
  }
  async publishFulfillmentTrigger(payload) {
    return this._publish(this.topics.fulfillmentTrigger, payload);
  }
  async publishOrderProcessingFailed(payload) {
    return this._publish(this.topics.processingFailed, payload);
  }
  async publishBatchProcessed(payload) {
    return this._publish(this.topics.batchProcessed, payload);
  }

  async _publish(topic, data) {
    try {
      await this.eventBus.publish(topic, data);
      return true;
    } catch (e) {
      logger.error(`Failed to publish ${topic}: ${e.message}`);
      return false;
    }
  }

  // Handlers (no-ops for now; extend as needed)
  async _handleFulfillmentCompleted(data) { logger.info(`Fulfillment completed: ${data?.orderNumber || ''}`); }
  async _handleFulfillmentFailed(data) { logger.warn(`Fulfillment failed: ${data?.orderNumber || ''}`); }
  async _handleListingUpdated(data) { logger.info(`Listing updated: ${data?.listingId || ''}`); }
  async _handlePricingUpdated(data) { logger.info(`Pricing updated: ${data?.productId || ''}`); }
}

module.exports = EventIntegration;

