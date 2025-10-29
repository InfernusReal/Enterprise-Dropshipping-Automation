const winston = require('winston');
const { getEventBus } = require('../../../shared/event-bus/src');

// Configure logger
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.printf(({ timestamp, level, message }) => `${timestamp} [${level}] ${message}`)
  ),
  transports: [new winston.transports.Console()]
});

class EventIntegration {
  constructor(options = {}) {
    this.eventBus = getEventBus({ type: options.eventBusType || process.env.EVENT_BUS_TYPE || 'memory' });
    this.connected = false;
    this.subscriptions = new Map(); // eventType -> subscriptionId
    this.serviceId = 'listing-orchestrator';

    this.retryConfig = {
      maxRetries: 3,
      backoffMultiplier: 2,
      initialDelay: 1000
    };
  }

  async initialize() { return this.connect(); }

  async connect() {
    try {
      logger.info('Initializing Event Integration');
      if (this.eventBus && typeof this.eventBus.connect === 'function') {
        await this.eventBus.connect();
      }
      this.connected = true;
      await this._setupSubscriptions();
      logger.info('Event Integration initialized successfully');
    } catch (error) {
      this.connected = false;
      logger.warn(`Event bus not available, running in standalone mode: ${error.message}`);
    }
  }

  isConnected() { return this.connected; }

  async publishEvent(eventType, eventData) {
    try {
      if (this.eventBus) {
        await this._publishWithRetry(eventType, eventData);
        logger.info(`Event published: ${eventType}`);
      } else {
        logger.info(`Event logged (no bus): ${eventType}`);
        this._logEvent({ type: eventType, data: eventData, timestamp: new Date().toISOString() });
      }
      return true;
    } catch (error) {
      logger.error(`Failed to publish event ${eventType}: ${error.message}`);
      return false;
    }
  }

  async subscribeToEvent(eventType, handler, options = {}) {
    try {
      if (this.eventBus && typeof this.eventBus.subscribe === 'function') {
        const subscriptionId = await this.eventBus.subscribe(eventType, async (event) => handler(event.data), options);
        this.subscriptions.set(eventType, subscriptionId);
        logger.info(`Subscribed to event: ${eventType}`);
      } else {
        this.subscriptions.set(eventType, null);
        logger.info(`Subscription registered (no bus): ${eventType}`);
      }
      return true;
    } catch (error) {
      logger.error(`Failed to subscribe to ${eventType}: ${error.message}`);
      return false;
    }
  }

  async unsubscribeFromEvent(eventType) {
    try {
      const subscriptionId = this.subscriptions.get(eventType);
      if (subscriptionId && this.eventBus && typeof this.eventBus.unsubscribe === 'function') {
        await this.eventBus.unsubscribe(subscriptionId);
      }
      this.subscriptions.delete(eventType);
      logger.info(`Unsubscribed from event: ${eventType}`);
      return true;
    } catch (error) {
      logger.error(`Failed to unsubscribe from ${eventType}: ${error.message}`);
      return false;
    }
  }

  async publishProductAnalyzed(productId, source, analysis, metadata = {}) {
    return this.publishEvent('product.analyzed', {
      productId, source, analysis, metadata, timestamp: new Date().toISOString()
    });
  }

  async publishListingGenerated(payload) { return this.publishEvent('listing.generated', payload); }
  async publishListingOptimized(payload) { return this.publishEvent('listing.optimized', payload); }
  async publishContentEnhanced(payload) { return this.publishEvent('content.enhanced', payload); }
  async publishPriceOptimized(payload) { return this.publishEvent('price.optimized', payload); }

  async _setupSubscriptions() {
    const subs = [
      { event: 'product.updated', handler: this.handleProductUpdated.bind(this) },
      { event: 'price.alert', handler: this.handlePriceAlert.bind(this) },
      { event: 'compliance.alert', handler: this.handleComplianceAlert.bind(this) }
    ];
    for (const s of subs) await this.subscribeToEvent(s.event, s.handler);
  }

  async _publishWithRetry(topic, data) {
    let lastError;
    for (let attempt = 1; attempt <= this.retryConfig.maxRetries; attempt++) {
      try {
        await this.eventBus.publish(topic, data);
        return;
      } catch (error) {
        lastError = error;
        logger.warn(`Event publish attempt ${attempt} failed: ${error.message}`);
        if (attempt < this.retryConfig.maxRetries) {
          const delay = this.retryConfig.initialDelay * Math.pow(this.retryConfig.backoffMultiplier, attempt - 1);
          await this._sleep(delay);
        }
      }
    }
    throw lastError;
  }

  _logEvent(event) {
    logger.info(`Event Log: ${JSON.stringify({
      id: event.id,
      type: event.type,
      source: this.serviceId,
      timestamp: event.timestamp,
      dataKeys: event.data ? Object.keys(event.data) : []
    })}`);
  }

  _sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

  async cleanup() {
    try {
      logger.info('Cleaning up Event Integration');
      for (const eventType of this.subscriptions.keys()) {
        await this.unsubscribeFromEvent(eventType);
      }
      this.connected = false;
      logger.info('Event Integration cleanup completed');
    } catch (error) {
      logger.error('Event Integration cleanup failed:', error.message);
    }
  }

  getHealthStatus() {
    return {
      connected: this.connected,
      subscriptions: this.subscriptions.size,
      serviceId: this.serviceId,
      eventBusAvailable: !!this.eventBus,
      lastCheck: new Date().toISOString()
    };
  }
}

module.exports = EventIntegration;
