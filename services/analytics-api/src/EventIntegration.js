/**
 * 📊 ANALYTICS API EVENT INTEGRATION
 * 
 * Handles event bus integration for analytics and business intelligence.
 * Tracks all system activities to generate actionable insights.
 * 
 * KEY INTEGRATIONS:
 * - Order events → Revenue tracking
 * - Product events → Performance analysis
 * - Scraping events → Data quality metrics
 * - Sales events → Profit calculation
 */

const { getEventBus } = require('../../../shared/event-bus');
const winston = require('winston');

// Configure logger
const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.printf(({ timestamp, level, message }) => {
            return `${timestamp} [${level}] [analytics-api] ${message}`;
        })
    ),
    transports: [
        new winston.transports.Console()
    ]
});

class EventIntegration {
    constructor(analyticsEngine, profitTracker, performanceMonitor) {
        this.analyticsEngine = analyticsEngine;
        this.profitTracker = profitTracker;
        this.performanceMonitor = performanceMonitor;
        this.eventBus = getEventBus({ type: process.env.EVENT_BUS_TYPE || 'memory' });
        this.subscriptions = new Map();
        this.metrics = {
            eventsProcessed: 0,
            lastEventTime: null,
            errors: 0
        };
    }

    /**
     * Initialize event integrations
     */
    async initialize() {
        try {
            logger.info('🔌 Initializing Analytics Event Integration');
            
            // Subscribe to all relevant events
            await this.subscribeToEvents();
            
            logger.info('✅ Analytics event integration initialized successfully');
            
        } catch (error) {
            logger.error('❌ Failed to initialize analytics event integration:', error);
            throw error;
        }
    }

    /**
     * Subscribe to all relevant events
     */
    async subscribeToEvents() {
        try {
            // Order events for revenue tracking
            await this.subscribe('order.created', this.handleOrderCreated.bind(this));
            await this.subscribe('order.updated', this.handleOrderUpdated.bind(this));
            await this.subscribe('order.completed', this.handleOrderCompleted.bind(this));
            await this.subscribe('order.cancelled', this.handleOrderCancelled.bind(this));

            // Product events for performance analysis
            await this.subscribe('product.listed', this.handleProductListed.bind(this));
            await this.subscribe('product.updated', this.handleProductUpdated.bind(this));
            await this.subscribe('product.sold', this.handleProductSold.bind(this));
            await this.subscribe('product.viewed', this.handleProductViewed.bind(this));

            // Scraping events for data quality
            await this.subscribe('scraper.product.scraped', this.handleProductScraped.bind(this));
            await this.subscribe('scraper.error', this.handleScrapingError.bind(this));
            await this.subscribe('scraper.batch.completed', this.handleBatchCompleted.bind(this));

            // Inventory events
            await this.subscribe('inventory.updated', this.handleInventoryUpdated.bind(this));
            await this.subscribe('inventory.low_stock', this.handleLowStock.bind(this));

            // Fulfillment events
            await this.subscribe('fulfillment.started', this.handleFulfillmentStarted.bind(this));
            await this.subscribe('fulfillment.completed', this.handleFulfillmentCompleted.bind(this));
            await this.subscribe('fulfillment.failed', this.handleFulfillmentFailed.bind(this));

            logger.info('Event subscriptions setup complete');

        } catch (error) {
            logger.error('Failed to subscribe to events:', error);
            throw error;
        }
    }

    /**
     * Subscribe to a specific event
     */
    async subscribe(eventType, handler) {
        try {
            const subscription = await this.eventBus.subscribe(eventType, async (data) => {
                try {
                    this.metrics.eventsProcessed++;
                    this.metrics.lastEventTime = new Date();
                    
                    await handler(data);
                    
                } catch (error) {
                    this.metrics.errors++;
                    logger.error(`Error processing ${eventType} event:`, error);
                }
            });

            this.subscriptions.set(eventType, subscription);
            logger.debug(`Subscribed to ${eventType}`);

        } catch (error) {
            logger.error(`Failed to subscribe to ${eventType}:`, error);
            throw error;
        }
    }

    /**
     * CONVENIENCE EVENT WRAPPER METHODS
     * These methods provide a simpler interface for the analytics API
     */
    onOrderReceived(handler) {
        return this.subscribe('orderReceived', handler);
    }

    onFulfillmentCompleted(handler) {
        return this.subscribe('fulfillmentCompleted', handler);
    }

    onProductListed(handler) {
        return this.subscribe('productListed', handler);
    }

    onPriceUpdated(handler) {
        return this.subscribe('priceUpdated', handler);
    }

    onInventoryChanged(handler) {
        return this.subscribe('inventoryChanged', handler);
    }

    onOrderFailed(handler) {
        return this.subscribe('orderFailed', handler);
    }

    onFulfillmentFailed(handler) {
        return this.subscribe('fulfillmentFailed', handler);
    }

    onInventoryUpdate(handler) {
        return this.subscribe('inventoryUpdate', handler);
    }

    onProductUpdate(handler) {
        return this.subscribe('productUpdate', handler);
    }

    onCatalogUpdate(handler) {
        return this.subscribe('catalogUpdate', handler);
    }

    /**
     * ORDER EVENT HANDLERS
     */

    async handleOrderCreated(data) {
        try {
            logger.debug('📝 Processing order created event', { orderId: data.orderId });
            
            // Track order creation metrics
            await this.analyticsEngine.recordEvent('order_created', {
                orderId: data.orderId,
                customerId: data.customerId,
                totalAmount: data.totalAmount,
                source: data.source,
                timestamp: new Date()
            });

            // Update revenue projections
            if (this.profitTracker) {
                await this.profitTracker.projectRevenue(data);
            }

        } catch (error) {
            logger.error('Failed to handle order created event:', error);
        }
    }

    async handleOrderCompleted(data) {
        try {
            logger.debug('✅ Processing order completed event', { orderId: data.orderId });
            
            // Record actual revenue
            await this.analyticsEngine.recordRevenue({
                orderId: data.orderId,
                amount: data.totalAmount,
                profit: data.profit,
                completedAt: new Date()
            });

            // Update profit tracking
            if (this.profitTracker) {
                await this.profitTracker.recordProfit(data);
            }

        } catch (error) {
            logger.error('Failed to handle order completed event:', error);
        }
    }

    async handleOrderUpdated(data) {
        try {
            logger.debug('🔄 Processing order updated event', { orderId: data.orderId });
            
            await this.analyticsEngine.updateOrderMetrics(data);

        } catch (error) {
            logger.error('Failed to handle order updated event:', error);
        }
    }

    async handleOrderCancelled(data) {
        try {
            logger.debug('❌ Processing order cancelled event', { orderId: data.orderId });
            
            await this.analyticsEngine.recordCancellation({
                orderId: data.orderId,
                reason: data.reason,
                lostRevenue: data.totalAmount,
                cancelledAt: new Date()
            });

        } catch (error) {
            logger.error('Failed to handle order cancelled event:', error);
        }
    }

    /**
     * PRODUCT EVENT HANDLERS
     */

    async handleProductListed(data) {
        try {
            logger.debug('📋 Processing product listed event', { productId: data.productId });
            
            await this.analyticsEngine.recordProductActivity('listed', data);
            
            // Track listing performance
            if (this.performanceMonitor) {
                await this.performanceMonitor.trackListing(data);
            }

        } catch (error) {
            logger.error('Failed to handle product listed event:', error);
        }
    }

    async handleProductSold(data) {
        try {
            logger.debug('💰 Processing product sold event', { productId: data.productId });
            
            await this.analyticsEngine.recordSale(data);
            
            // Update product performance metrics
            if (this.performanceMonitor) {
                await this.performanceMonitor.recordSale(data);
            }

        } catch (error) {
            logger.error('Failed to handle product sold event:', error);
        }
    }

    async handleProductViewed(data) {
        try {
            logger.debug('👀 Processing product viewed event', { productId: data.productId });
            
            await this.analyticsEngine.recordView(data);

        } catch (error) {
            logger.error('Failed to handle product viewed event:', error);
        }
    }

    async handleProductUpdated(data) {
        try {
            logger.debug('🔄 Processing product updated event', { productId: data.productId });
            
            await this.analyticsEngine.recordProductActivity('updated', data);

        } catch (error) {
            logger.error('Failed to handle product updated event:', error);
        }
    }

    /**
     * SCRAPING EVENT HANDLERS
     */

    async handleProductScraped(data) {
        try {
            logger.debug('🕷️ Processing product scraped event', { productId: data.productId });
            
            await this.analyticsEngine.recordScrapingActivity(data);
            
            // Track data quality metrics
            if (this.performanceMonitor) {
                await this.performanceMonitor.trackDataQuality(data);
            }

        } catch (error) {
            logger.error('Failed to handle product scraped event:', error);
        }
    }

    async handleScrapingError(data) {
        try {
            logger.debug('⚠️ Processing scraping error event', { error: data.error });
            
            await this.analyticsEngine.recordError('scraping', data);

        } catch (error) {
            logger.error('Failed to handle scraping error event:', error);
        }
    }

    async handleBatchCompleted(data) {
        try {
            logger.debug('📊 Processing batch completed event', { batchId: data.batchId });
            
            await this.analyticsEngine.recordBatchMetrics(data);

        } catch (error) {
            logger.error('Failed to handle batch completed event:', error);
        }
    }

    /**
     * INVENTORY EVENT HANDLERS
     */

    async handleInventoryUpdated(data) {
        try {
            logger.debug('📦 Processing inventory updated event', { productId: data.productId });
            
            await this.analyticsEngine.recordInventoryChange(data);

        } catch (error) {
            logger.error('Failed to handle inventory updated event:', error);
        }
    }

    async handleLowStock(data) {
        try {
            logger.debug('⚠️ Processing low stock event', { productId: data.productId });
            
            await this.analyticsEngine.recordAlert('low_stock', data);

        } catch (error) {
            logger.error('Failed to handle low stock event:', error);
        }
    }

    /**
     * FULFILLMENT EVENT HANDLERS
     */

    async handleFulfillmentStarted(data) {
        try {
            logger.debug('🚀 Processing fulfillment started event', { orderId: data.orderId });
            
            await this.analyticsEngine.recordFulfillmentActivity('started', data);

        } catch (error) {
            logger.error('Failed to handle fulfillment started event:', error);
        }
    }

    async handleFulfillmentCompleted(data) {
        try {
            logger.debug('✅ Processing fulfillment completed event', { orderId: data.orderId });
            
            await this.analyticsEngine.recordFulfillmentActivity('completed', data);

        } catch (error) {
            logger.error('Failed to handle fulfillment completed event:', error);
        }
    }

    async handleFulfillmentFailed(data) {
        try {
            logger.debug('❌ Processing fulfillment failed event', { orderId: data.orderId });
            
            await this.analyticsEngine.recordFulfillmentActivity('failed', data);

        } catch (error) {
            logger.error('Failed to handle fulfillment failed event:', error);
        }
    }

    /**
     * Publish an analytics event
     */
    async publishEvent(eventType, data) {
        try {
            await this.eventBus.publish(eventType, {
                ...data,
                source: 'analytics-api',
                timestamp: new Date()
            });

            logger.debug(`Published ${eventType} event`);

        } catch (error) {
            logger.error(`Failed to publish ${eventType} event:`, error);
        }
    }

    /**
     * Get event processing metrics
     */
    getMetrics() {
        return {
            ...this.metrics,
            subscriptions: Array.from(this.subscriptions.keys())
        };
    }

    /**
     * Shutdown event integration
     */
    async shutdown() {
        try {
            logger.info('🔌 Shutting down Analytics Event Integration...');
            
            // Unsubscribe from all events
            for (const [eventType, subscription] of this.subscriptions) {
                try {
                    await this.eventBus.unsubscribe(eventType, subscription);
                    logger.debug(`Unsubscribed from ${eventType}`);
                } catch (error) {
                    logger.error(`Failed to unsubscribe from ${eventType}:`, error);
                }
            }

            this.subscriptions.clear();
            logger.info('✅ Analytics event integration shutdown complete');

        } catch (error) {
            logger.error('Failed to shutdown analytics event integration:', error);
        }
    }
}

module.exports = EventIntegration;