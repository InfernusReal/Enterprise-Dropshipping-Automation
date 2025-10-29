const EventEmitter = require('events');
const { v4: uuidv4 } = require('uuid');
const Joi = require('joi');

/**
 * In-Memory Event Bus for local development
 * Provides pub/sub messaging with persistence and replay capabilities
 */
class InMemoryEventBus extends EventEmitter {
  constructor(options = {}) {
    super();
    this.events = new Map(); // Store all events for replay
    this.subscriptions = new Map(); // Track subscriptions
    this.deadLetterQueue = [];
    this.maxRetries = options.maxRetries || 3;
    this.retryDelay = options.retryDelay || 1000;
    this.persistEvents = options.persistEvents !== false;
    this.maxStoredEvents = options.maxStoredEvents || 10000;
  }

  /**
   * Publish event to topic
   */
  async publish(topic, data, options = {}) {
    const event = {
      id: uuidv4(),
      topic,
      data,
      timestamp: new Date().toISOString(),
      correlationId: options.correlationId || uuidv4(),
      metadata: options.metadata || {},
      retryCount: 0
    };

    // Store event for replay if enabled
    if (this.persistEvents) {
      this.events.set(event.id, event);
      this.cleanupOldEvents();
    }

    // Emit to subscribers
    this.emit(topic, event);
    this.emit('*', event); // Global listener

    return event.id;
  }

  /**
   * Subscribe to topic with handler
   */
  subscribe(topic, handler, options = {}) {
    const subscriptionId = uuidv4();
    const wrappedHandler = this.createWrappedHandler(handler, options, subscriptionId);
    
    this.on(topic, wrappedHandler);
    
    // Track subscription
    this.subscriptions.set(subscriptionId, {
      topic,
      handler: wrappedHandler,
      originalHandler: handler,
      options,
      subscribedAt: new Date().toISOString()
    });

    return subscriptionId;
  }

  /**
   * Create wrapped handler with retry logic and error handling
   */
  createWrappedHandler(handler, options, subscriptionId) {
    return async (event) => {
      try {
        await handler(event);
      } catch (error) {
        console.error(`Error in subscription ${subscriptionId}:`, error);
        
        // Retry logic
        if (event.retryCount < this.maxRetries) {
          event.retryCount++;
          
          setTimeout(() => {
            this.emit(event.topic, event);
          }, this.retryDelay * event.retryCount);
        } else {
          // Send to dead letter queue
          this.deadLetterQueue.push({
            ...event,
            error: error.message,
            failedAt: new Date().toISOString(),
            subscriptionId
          });
          
          this.emit('deadLetter', {
            event,
            error,
            subscriptionId
          });
        }
      }
    };
  }

  /**
   * Unsubscribe from topic
   */
  unsubscribe(subscriptionId) {
    const subscription = this.subscriptions.get(subscriptionId);
    if (subscription) {
      this.removeListener(subscription.topic, subscription.handler);
      this.subscriptions.delete(subscriptionId);
      return true;
    }
    return false;
  }

  /**
   * Get all events for a topic (for replay)
   */
  getEvents(topic, options = {}) {
    const events = Array.from(this.events.values())
      .filter(event => !topic || event.topic === topic)
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

    if (options.since) {
      const sinceDate = new Date(options.since);
      return events.filter(event => new Date(event.timestamp) >= sinceDate);
    }

    if (options.limit) {
      return events.slice(-options.limit);
    }

    return events;
  }

  /**
   * Replay events to subscriber
   */
  async replayEvents(topic, handler, options = {}) {
    const events = this.getEvents(topic, options);
    
    for (const event of events) {
      try {
        await handler(event);
      } catch (error) {
        console.error(`Error replaying event ${event.id}:`, error);
        if (!options.continueOnError) {
          throw error;
        }
      }
    }
    
    return events.length;
  }

  /**
   * Get dead letter queue
   */
  getDeadLetterQueue() {
    return [...this.deadLetterQueue];
  }

  /**
   * Retry dead letter event
   */
  async retryDeadLetter(index) {
    const deadEvent = this.deadLetterQueue[index];
    if (deadEvent) {
      deadEvent.retryCount = 0;
      delete deadEvent.error;
      delete deadEvent.failedAt;
      
      this.deadLetterQueue.splice(index, 1);
      this.emit(deadEvent.topic, deadEvent);
      
      return true;
    }
    return false;
  }

  /**
   * Clean up old events to prevent memory leaks
   */
  cleanupOldEvents() {
    if (this.events.size > this.maxStoredEvents) {
      const eventsArray = Array.from(this.events.entries())
        .sort((a, b) => new Date(a[1].timestamp) - new Date(b[1].timestamp));
      
      const toDelete = eventsArray.slice(0, eventsArray.length - this.maxStoredEvents);
      toDelete.forEach(([id]) => this.events.delete(id));
    }
  }

  /**
   * Get statistics
   */
  getStats() {
    return {
      totalEvents: this.events.size,
      activeSubscriptions: this.subscriptions.size,
      deadLetterCount: this.deadLetterQueue.length,
      topics: [...new Set(Array.from(this.events.values()).map(e => e.topic))]
    };
  }
}

module.exports = InMemoryEventBus;