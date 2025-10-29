const amqp = require('amqplib');
const { v4: uuidv4 } = require('uuid');
const Joi = require('joi');

/**
 * Kafka/RabbitMQ Event Bus for production
 * Provides enterprise-grade messaging with persistence and clustering
 */
class KafkaEventBus {
  constructor(config = {}) {
    this.config = {
      host: config.host || process.env.RABBITMQ_HOST || 'localhost',
      port: config.port || process.env.RABBITMQ_PORT || 5672,
      username: config.username || process.env.RABBITMQ_USER || 'guest',
      password: config.password || process.env.RABBITMQ_PASS || 'guest',
      exchange: config.exchange || 'dropshipping-events',
      exchangeType: config.exchangeType || 'topic',
      durable: config.durable !== false,
      ...config
    };
    
    this.connection = null;
    this.channel = null;
    this.subscriptions = new Map();
    this.isConnected = false;
  }

  /**
   * Connect to RabbitMQ
   */
  async connect() {
    try {
      const connectionString = `amqp://${this.config.username}:${this.config.password}@${this.config.host}:${this.config.port}`;
      
      this.connection = await amqp.connect(connectionString);
      this.channel = await this.connection.createChannel();
      
      // Create exchange
      await this.channel.assertExchange(
        this.config.exchange, 
        this.config.exchangeType, 
        { durable: this.config.durable }
      );
      
      // Handle connection errors
      this.connection.on('error', (error) => {
        console.error('RabbitMQ connection error:', error);
        this.isConnected = false;
      });
      
      this.connection.on('close', () => {
        console.log('RabbitMQ connection closed');
        this.isConnected = false;
      });
      
      this.isConnected = true;
      console.log('Connected to RabbitMQ');
      
    } catch (error) {
      console.error('Failed to connect to RabbitMQ:', error);
      throw error;
    }
  }

  /**
   * Ensure connection is active
   */
  async ensureConnection() {
    if (!this.isConnected || !this.connection || !this.channel) {
      await this.connect();
    }
  }

  /**
   * Publish event to topic
   */
  async publish(topic, data, options = {}) {
    await this.ensureConnection();
    
    const event = {
      id: uuidv4(),
      topic,
      data,
      timestamp: new Date().toISOString(),
      correlationId: options.correlationId || uuidv4(),
      metadata: options.metadata || {}
    };

    const message = Buffer.from(JSON.stringify(event));
    
    const publishOptions = {
      persistent: options.persistent !== false,
      correlationId: event.correlationId,
      messageId: event.id,
      timestamp: Date.now(),
      headers: options.headers || {}
    };

    const success = this.channel.publish(
      this.config.exchange,
      topic,
      message,
      publishOptions
    );

    if (!success) {
      throw new Error('Failed to publish message - channel write buffer full');
    }

    return event.id;
  }

  /**
   * Subscribe to topic with handler
   */
  async subscribe(topic, handler, options = {}) {
    await this.ensureConnection();
    
    const subscriptionId = uuidv4();
    const queueName = options.queueName || `${topic}-${subscriptionId}`;
    
    // Create queue
    const queue = await this.channel.assertQueue(queueName, {
      durable: options.durable !== false,
      exclusive: options.exclusive || false,
      autoDelete: options.autoDelete || false
    });
    
    // Bind queue to exchange with routing key
    await this.channel.bindQueue(queue.queue, this.config.exchange, topic);
    
    // Set prefetch if specified
    if (options.prefetch) {
      await this.channel.prefetch(options.prefetch);
    }
    
    // Create consumer
    const consumer = await this.channel.consume(
      queue.queue,
      async (message) => {
        if (message) {
          try {
            const event = JSON.parse(message.content.toString());
            await handler(event);
            
            // Acknowledge message
            this.channel.ack(message);
            
          } catch (error) {
            console.error(`Error processing message:`, error);
            
            // Handle retry logic
            const retryCount = (message.properties.headers['x-retry-count'] || 0) + 1;
            const maxRetries = options.maxRetries || 3;
            
            if (retryCount <= maxRetries) {
              // Retry with delay
              setTimeout(() => {
                this.channel.publish(
                  this.config.exchange,
                  topic,
                  message.content,
                  {
                    ...message.properties,
                    headers: {
                      ...message.properties.headers,
                      'x-retry-count': retryCount
                    }
                  }
                );
              }, (options.retryDelay || 1000) * retryCount);
              
              this.channel.ack(message);
            } else {
              // Send to dead letter queue
              if (options.deadLetterExchange) {
                this.channel.publish(
                  options.deadLetterExchange,
                  `${topic}.failed`,
                  message.content,
                  {
                    ...message.properties,
                    headers: {
                      ...message.properties.headers,
                      'x-death-reason': error.message,
                      'x-failed-at': new Date().toISOString()
                    }
                  }
                );
              }
              
              this.channel.reject(message, false);
            }
          }
        }
      },
      {
        noAck: false
      }
    );
    
    // Track subscription
    this.subscriptions.set(subscriptionId, {
      topic,
      queueName: queue.queue,
      consumerTag: consumer.consumerTag,
      handler,
      options,
      subscribedAt: new Date().toISOString()
    });
    
    return subscriptionId;
  }

  /**
   * Unsubscribe from topic
   */
  async unsubscribe(subscriptionId) {
    const subscription = this.subscriptions.get(subscriptionId);
    if (subscription) {
      await this.channel.cancel(subscription.consumerTag);
      
      // Delete queue if exclusive
      if (subscription.options.exclusive) {
        await this.channel.deleteQueue(subscription.queueName);
      }
      
      this.subscriptions.delete(subscriptionId);
      return true;
    }
    return false;
  }

  /**
   * Create dead letter exchange and queue
   */
  async setupDeadLetterQueue(options = {}) {
    await this.ensureConnection();
    
    const dlExchange = options.exchange || `${this.config.exchange}-dlx`;
    const dlQueue = options.queue || `${this.config.exchange}-dlq`;
    
    // Create dead letter exchange
    await this.channel.assertExchange(dlExchange, 'topic', { durable: true });
    
    // Create dead letter queue
    await this.channel.assertQueue(dlQueue, { durable: true });
    
    // Bind dead letter queue to exchange
    await this.channel.bindQueue(dlQueue, dlExchange, '*.failed');
    
    return { exchange: dlExchange, queue: dlQueue };
  }

  /**
   * Get subscription statistics
   */
  getStats() {
    return {
      isConnected: this.isConnected,
      activeSubscriptions: this.subscriptions.size,
      subscriptions: Array.from(this.subscriptions.values()).map(sub => ({
        topic: sub.topic,
        queueName: sub.queueName,
        subscribedAt: sub.subscribedAt
      }))
    };
  }

  /**
   * Close connection
   */
  async close() {
    if (this.channel) {
      await this.channel.close();
    }
    if (this.connection) {
      await this.connection.close();
    }
    this.isConnected = false;
  }
}

module.exports = KafkaEventBus;