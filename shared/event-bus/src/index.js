const InMemoryEventBus = require('./InMemoryEventBus');
const KafkaEventBus = require('./KafkaEventBus');
const { validateEvent, getEventTopics, getEventSchema } = require('./EventSchemas');

/**
 * Event Bus Factory - Creates appropriate event bus based on environment
 */
class EventBusFactory {
  static create(options = {}) {
    const environment = options.environment || process.env.NODE_ENV || 'development';
    const busType = options.type || process.env.EVENT_BUS_TYPE || 'auto';
    
    console.log('🚀 EVENT BUS FACTORY: Creating event bus...');
    console.log(`📊 Environment: ${environment}`);
    console.log(`⚡ Bus Type: ${busType}`);
    
    if (busType === 'memory' || (busType === 'auto' && environment === 'development')) {
      console.log('🧠 Using InMemoryEventBus for development');
      return new InMemoryEventBus(options);
    } else if (busType === 'kafka' || busType === 'rabbitmq' || (busType === 'auto' && environment === 'production')) {
      console.log('🌐 Using KafkaEventBus for production');
      return new KafkaEventBus(options);
    } else {
      throw new Error(`Unsupported event bus type: ${busType}`);
    }
  }
}

/**
 * Enhanced Event Bus with validation and logging
 */
class EnhancedEventBus {
  constructor(eventBus, options = {}) {
    this.eventBus = eventBus;
    this.validateEvents = options.validateEvents !== false;
    this.logEvents = options.logEvents !== false;
    this.logger = options.logger || console;
  }

  async publish(topic, data, options = {}) {
    // Validate event data
    if (this.validateEvents) {
      const { error } = validateEvent(topic, data);
      if (error) {
        throw new Error(`Event validation failed for topic '${topic}': ${error.message}`);
      }
    }

    // Log event
    if (this.logEvents) {
      this.logger.info(`Publishing event: ${topic}`, {
        topic,
        correlationId: options.correlationId,
        metadata: options.metadata
      });
    }

    return this.eventBus.publish(topic, data, options);
  }

  async subscribe(topic, handler, options = {}) {
    // Wrap handler with validation and logging
    const wrappedHandler = async (event) => {
      if (this.logEvents) {
        this.logger.info(`Received event: ${event.topic}`, {
          eventId: event.id,
          correlationId: event.correlationId,
          timestamp: event.timestamp
        });
      }

      // Validate event data
      if (this.validateEvents) {
        const { error } = validateEvent(event.topic, event.data);
        if (error) {
          this.logger.error(`Invalid event data for topic '${event.topic}':`, error.message);
          throw error;
        }
      }

      return handler(event);
    };

    return this.eventBus.subscribe(topic, wrappedHandler, options);
  }

  async unsubscribe(subscriptionId) {
    return this.eventBus.unsubscribe(subscriptionId);
  }

  // Delegate other methods to underlying event bus
  async connect() {
    if (this.eventBus.connect) {
      return this.eventBus.connect();
    }
  }

  async close() {
    if (this.eventBus.close) {
      return this.eventBus.close();
    }
  }

  getStats() {
    return this.eventBus.getStats();
  }

  getEvents(topic, options) {
    if (this.eventBus.getEvents) {
      return this.eventBus.getEvents(topic, options);
    }
    return [];
  }

  async replayEvents(topic, handler, options) {
    if (this.eventBus.replayEvents) {
      return this.eventBus.replayEvents(topic, handler, options);
    }
    throw new Error('Event replay not supported by this event bus');
  }

  getDeadLetterQueue() {
    if (this.eventBus.getDeadLetterQueue) {
      return this.eventBus.getDeadLetterQueue();
    }
    return [];
  }
}

/**
 * Global event bus instance
 */
let globalEventBus = null;

/**
 * Get or create global event bus instance
 */
function getEventBus(options = {}) {
  if (!globalEventBus) {
    console.log('🔥 CREATING GLOBAL EVENT BUS INSTANCE!');
    const rawEventBus = EventBusFactory.create(options);
    globalEventBus = new EnhancedEventBus(rawEventBus, options);
    console.log('✅ GLOBAL EVENT BUS READY FOR ACTION!');
  }
  return globalEventBus;
}

/**
 * Reset global event bus (for testing)
 */
function resetEventBus() {
  console.log('🔄 RESETTING EVENT BUS');
  globalEventBus = null;
}

// 🚀 INITIALIZE THE EVENT BUS ON STARTUP
console.log('🎉 EVENT BUS SERVICE STARTING UP...');
console.log('⚡ Initializing global event bus...');
const eventBus = getEventBus();
console.log('🔥 EVENT BUS IS LIVE AND READY FOR AUTOMATION DOMINATION!');
console.log('📡 Listening for events on all channels...');
console.log('💎 Enterprise-grade messaging system ACTIVATED!');

module.exports = {
  InMemoryEventBus,
  KafkaEventBus,
  EnhancedEventBus,
  EventBusFactory,
  getEventBus,
  resetEventBus,
  validateEvent,
  getEventTopics,
  getEventSchema
};