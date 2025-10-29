const { getEventBus } = require('../../../shared/event-bus');
const winston = require('winston');

// Configure logger
const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.printf(({ timestamp, level, message }) => {
            return `${timestamp} [${level}] ${message}`;
        })
    ),
    transports: [
        new winston.transports.Console()
    ]
});

class EventIntegration {
    constructor() {
        this.eventBus = getEventBus({ type: process.env.EVENT_BUS_TYPE || 'memory' });
        this.serviceName = 'fulfillment-engine';
        
        // Event types that this service publishes
        this.eventTypes = {
            FULFILLMENT_PROCESSING_STARTED: 'fulfillment.processing.started',
            FULFILLMENT_COMPLETED: 'fulfillment.completed',
            FULFILLMENT_PARTIAL: 'fulfillment.partial',
            FULFILLMENT_FAILED: 'fulfillment.failed',
            INVENTORY_ALERT: 'inventory.alert',
            TRACKING_UPDATED: 'tracking.updated',
            PURCHASE_COMPLETED: 'purchase.completed',
            PURCHASE_FAILED: 'purchase.failed',
            STOCK_LOW: 'inventory.stock.low',
            STOCK_OUT: 'inventory.stock.out',
            RESTOCK_TRIGGERED: 'inventory.restock.triggered'
        };
        
        // Event types that this service subscribes to
        this.subscriptions = {
            FULFILLMENT_TRIGGER: 'fulfillment.trigger',
            INVENTORY_UPDATE: 'inventory.update',
            ORDER_RECEIVED: 'order.received',
            ORDER_UPDATED: 'order.updated',
            PRICING_UPDATED: 'pricing.updated',
            LISTING_UPDATED: 'listing.updated'
        };
        
        // Event handlers storage
        this.eventHandlers = new Map();
        
        this._setupEventHandlers();
    }
    
    async initialize() {
        try {
            await this._subscribeToEvents();
            logger.info('✅ Fulfillment Event Integration initialized');
        } catch (error) {
            logger.error('❌ Fulfillment Event Integration initialization failed:', error.message);
            throw error;
        }
    }
    
    _setupEventHandlers() {
        // Handle fulfillment trigger events from order-intake
        this.eventBus.subscribe(this.subscriptions.FULFILLMENT_TRIGGER, async (event) => { const eventData = event && event.data ? event.data : event;
            try {
                logger.info(`🚀 Received fulfillment trigger: ${eventData.orderNumber}`);
                await this._handleFulfillmentTrigger(eventData);
            } catch (error) {
                logger.error('Failed to handle fulfillment trigger:', error.message);
            }
        });
        
        // Handle inventory updates
        this.eventBus.subscribe(this.subscriptions.INVENTORY_UPDATE, async (event) => { const eventData = event && event.data ? event.data : event;
            try {
                logger.info(`📦 Received inventory update: ${eventData.productId}`);
                await this._handleInventoryUpdate(eventData);
            } catch (error) {
                logger.error('Failed to handle inventory update:', error.message);
            }
        });
        
        // Handle order updates
        this.eventBus.subscribe(this.subscriptions.ORDER_UPDATED, async (event) => { const eventData = event && event.data ? event.data : event;
            try {
                logger.info(`📝 Received order update: ${eventData.orderNumber}`);
                await this._handleOrderUpdate(eventData);
            } catch (error) {
                logger.error('Failed to handle order update:', error.message);
            }
        });
        
        // Handle pricing updates
        this.eventBus.subscribe(this.subscriptions.PRICING_UPDATED, async (event) => { const eventData = event && event.data ? event.data : event;
            try {
                logger.info(`💰 Received pricing update: ${eventData.productId}`);
                await this._handlePricingUpdate(eventData);
            } catch (error) {
                logger.error('Failed to handle pricing update:', error.message);
            }
        });
        
        // Handle listing updates
        this.eventBus.subscribe(this.subscriptions.LISTING_UPDATED, async (event) => { const eventData = event && event.data ? event.data : event;
            try {
                logger.info(`📋 Received listing update: ${eventData.listingId}`);
                await this._handleListingUpdate(eventData);
            } catch (error) {
                logger.error('Failed to handle listing update:', error.message);
            }
        });
    }
    
    async _subscribeToEvents() {
        // No-op: handlers are registered in _setupEventHandlers()
        logger.info('Subscribed to all relevant events');
    }
    
    // Event publishing methods
    async publishFulfillmentProcessingStarted(fulfillmentData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.FULFILLMENT_PROCESSING_STARTED,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    fulfillmentId: fulfillmentData.id,
                    orderId: fulfillmentData.orderId,
                    orderNumber: fulfillmentData.orderNumber,
                    productCount: fulfillmentData.products.length,
                    estimatedDelivery: fulfillmentData.estimatedDelivery,
                    priority: fulfillmentData.priority,
                    totalValue: fulfillmentData.totalValue
                }
            };
            
            await this.eventBus.publish(this.eventTypes.FULFILLMENT_PROCESSING_STARTED, eventData);
            logger.info(`📤 Published fulfillment processing started: ${fulfillmentData.orderNumber}`);
            
        } catch (error) {
            logger.error('Failed to publish fulfillment processing started:', error.message);
            throw error;
        }
    }
    
    async publishFulfillmentCompleted(completionData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.FULFILLMENT_COMPLETED,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    fulfillmentId: completionData.fulfillmentId,
                    orderNumber: completionData.orderNumber,
                    trackingNumbers: completionData.trackingNumbers,
                    completedAt: completionData.completedAt,
                    processingTime: completionData.processingTime,
                    totalCost: completionData.totalCost
                }
            };
            
            await this.eventBus.publish(this.eventTypes.FULFILLMENT_COMPLETED, eventData);
            logger.info(`📤 Published fulfillment completed: ${completionData.orderNumber}`);
            
        } catch (error) {
            logger.error('Failed to publish fulfillment completed:', error.message);
            throw error;
        }
    }
    
    async publishFulfillmentPartial(partialData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.FULFILLMENT_PARTIAL,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    fulfillmentId: partialData.fulfillmentId,
                    orderNumber: partialData.orderNumber,
                    successfulItems: partialData.successfulItems,
                    failedItems: partialData.failedItems,
                    trackingNumbers: partialData.trackingNumbers,
                    requiresManualReview: true
                }
            };
            
            await this.eventBus.publish(this.eventTypes.FULFILLMENT_PARTIAL, eventData);
            logger.warning(`📤 Published partial fulfillment: ${partialData.orderNumber}`);
            
        } catch (error) {
            logger.error('Failed to publish partial fulfillment:', error.message);
            throw error;
        }
    }
    
    async publishFulfillmentFailed(failureData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.FULFILLMENT_FAILED,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    fulfillmentId: failureData.fulfillmentId,
                    orderNumber: failureData.orderNumber,
                    error: failureData.error,
                    finalFailure: failureData.finalFailure,
                    retryable: !failureData.finalFailure,
                    requiresManualIntervention: true
                }
            };
            
            await this.eventBus.publish(this.eventTypes.FULFILLMENT_FAILED, eventData);
            logger.error(`📤 Published fulfillment failed: ${failureData.orderNumber}`);
            
        } catch (error) {
            logger.error('Failed to publish fulfillment failed:', error.message);
            throw error;
        }
    }
    
    async publishInventoryAlert(alertData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.INVENTORY_ALERT,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    fulfillmentId: alertData.fulfillmentId,
                    orderNumber: alertData.orderNumber,
                    unavailableProducts: alertData.unavailableProducts,
                    alertType: 'inventory_unavailable',
                    requiresRestocking: true
                }
            };
            
            await this.eventBus.publish(this.eventTypes.INVENTORY_ALERT, eventData);
            logger.warning(`📤 Published inventory alert: ${alertData.orderNumber}`);
            
        } catch (error) {
            logger.error('Failed to publish inventory alert:', error.message);
            throw error;
        }
    }
    
    async publishTrackingUpdated(trackingData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.TRACKING_UPDATED,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    trackingNumber: trackingData.trackingNumber,
                    orderNumber: trackingData.orderNumber,
                    carrier: trackingData.carrier,
                    status: trackingData.status,
                    location: trackingData.location,
                    estimatedDelivery: trackingData.estimatedDelivery
                }
            };
            
            await this.eventBus.publish(this.eventTypes.TRACKING_UPDATED, eventData);
            logger.info(`📤 Published tracking updated: ${trackingData.trackingNumber}`);
            
        } catch (error) {
            logger.error('Failed to publish tracking updated:', error.message);
            throw error;
        }
    }
    
    async publishPurchaseCompleted(purchaseData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.PURCHASE_COMPLETED,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    orderNumber: purchaseData.orderNumber,
                    aliexpressOrderNumber: purchaseData.aliexpressOrderNumber,
                    trackingNumber: purchaseData.trackingNumber,
                    totalCost: purchaseData.totalCost,
                    estimatedDelivery: purchaseData.estimatedDelivery,
                    supplier: 'AliExpress'
                }
            };
            
            await this.eventBus.publish(this.eventTypes.PURCHASE_COMPLETED, eventData);
            logger.info(`📤 Published purchase completed: ${purchaseData.orderNumber}`);
            
        } catch (error) {
            logger.error('Failed to publish purchase completed:', error.message);
            throw error;
        }
    }
    
    async publishPurchaseFailed(failureData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.PURCHASE_FAILED,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    orderNumber: failureData.orderNumber,
                    productName: failureData.productName,
                    error: failureData.error,
                    retryable: failureData.retryable,
                    requiresManualIntervention: true
                }
            };
            
            await this.eventBus.publish(this.eventTypes.PURCHASE_FAILED, eventData);
            logger.error(`📤 Published purchase failed: ${failureData.orderNumber}`);
            
        } catch (error) {
            logger.error('Failed to publish purchase failed:', error.message);
            throw error;
        }
    }
    
    async publishStockLow(stockData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.STOCK_LOW,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    productId: stockData.productId,
                    productName: stockData.productName,
                    productSku: stockData.productSku,
                    currentStock: stockData.currentStock,
                    threshold: stockData.threshold,
                    requiresRestock: true
                }
            };
            
            await this.eventBus.publish(this.eventTypes.STOCK_LOW, eventData);
            logger.warning(`📤 Published low stock alert: ${stockData.productName}`);
            
        } catch (error) {
            logger.error('Failed to publish low stock alert:', error.message);
            throw error;
        }
    }
    
    async publishStockOut(stockData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.STOCK_OUT,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    productId: stockData.productId,
                    productName: stockData.productName,
                    productSku: stockData.productSku,
                    listingIds: stockData.listingIds,
                    requiresImmediateAction: true
                }
            };
            
            await this.eventBus.publish(this.eventTypes.STOCK_OUT, eventData);
            logger.error(`📤 Published out of stock alert: ${stockData.productName}`);
            
        } catch (error) {
            logger.error('Failed to publish out of stock alert:', error.message);
            throw error;
        }
    }
    
    async publishRestockTriggered(restockData) {
        try {
            const eventData = {
                eventId: this._generateEventId(),
                eventType: this.eventTypes.RESTOCK_TRIGGERED,
                timestamp: new Date().toISOString(),
                source: this.serviceName,
                data: {
                    productId: restockData.productId,
                    productName: restockData.productName,
                    requestedQuantity: restockData.requestedQuantity,
                    restockType: restockData.restockType,
                    estimatedArrival: restockData.estimatedArrival
                }
            };
            
            await this.eventBus.publish(this.eventTypes.RESTOCK_TRIGGERED, eventData);
            logger.info(`📤 Published restock triggered: ${restockData.productName}`);
            
        } catch (error) {
            logger.error('Failed to publish restock triggered:', error.message);
            throw error;
        }
    }
    
    // Event handlers for incoming events
    async _handleFulfillmentTrigger(eventData) {
        try {
            // Store the handler function for the fulfillment orchestrator to use
            if (this.eventHandlers.has('fulfillmentTrigger')) {
                const handler = this.eventHandlers.get('fulfillmentTrigger');
                await handler(eventData.data);
            }
        } catch (error) {
            logger.error('Failed to handle fulfillment trigger:', error.message);
        }
    }
    
    async _handleInventoryUpdate(eventData) {
        try {
            if (this.eventHandlers.has('inventoryUpdate')) {
                const handler = this.eventHandlers.get('inventoryUpdate');
                await handler(eventData.data);
            }
        } catch (error) {
            logger.error('Failed to handle inventory update:', error.message);
        }
    }
    
    async _handleOrderUpdate(eventData) {
        try {
            // Handle order status changes that might affect fulfillment
            const orderData = eventData.data;
            
            if (orderData.status === 'cancelled') {
                logger.info(`📋 Order cancelled: ${orderData.orderNumber} - checking for active fulfillments`);
                // Could trigger fulfillment cancellation
            }
            
        } catch (error) {
            logger.error('Failed to handle order update:', error.message);
        }
    }
    
    async _handlePricingUpdate(eventData) {
        try {
            // Handle pricing updates that might affect fulfillment costs
            logger.info(`💰 Pricing updated for product: ${eventData.data.productId}`);
            // Could trigger fulfillment cost recalculation
            
        } catch (error) {
            logger.error('Failed to handle pricing update:', error.message);
        }
    }
    
    async _handleListingUpdate(eventData) {
        try {
            // Handle listing updates that might affect inventory mapping
            logger.info(`📋 Listing updated: ${eventData.data.listingId}`);
            // Could trigger inventory synchronization
            
        } catch (error) {
            logger.error('Failed to handle listing update:', error.message);
        }
    }
    
    // Registration methods for external handlers
    onFulfillmentTrigger(handler) {
        this.eventHandlers.set('fulfillmentTrigger', handler);
    }
    
    onInventoryUpdate(handler) {
        this.eventHandlers.set('inventoryUpdate', handler);
    }
    
    onOrderUpdate(handler) {
        this.eventHandlers.set('orderUpdate', handler);
    }
    
    onPricingUpdate(handler) {
        this.eventHandlers.set('pricingUpdate', handler);
    }
    
    onListingUpdate(handler) {
        this.eventHandlers.set('listingUpdate', handler);
    }
    
    // Utility methods
    _generateEventId() {
        return `evt_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    }
    
    // Health check
    async getHealth() {
        return {
            connected: this.eventBus.isConnected(),
            subscribedEvents: Object.values(this.subscriptions),
            publishableEvents: Object.values(this.eventTypes),
            registeredHandlers: Array.from(this.eventHandlers.keys()),
            lastActivity: new Date().toISOString()
        };
    }
    
    // Event statistics
    async getEventStats() {
        return {
            serviceName: this.serviceName,
            totalEventTypes: Object.keys(this.eventTypes).length,
            totalSubscriptions: Object.keys(this.subscriptions).length,
            registeredHandlers: this.eventHandlers.size,
            connectionStatus: this.eventBus.isConnected() ? 'connected' : 'disconnected',
            lastActivity: new Date().toISOString()
        };
    }
    
    // Graceful shutdown
    async shutdown() {
        try {
            // Clear event handlers
            this.eventHandlers.clear();
            
            // Disconnect from event bus
            await this.eventBus.disconnect();
            
            logger.info('🔌 Fulfillment Event Integration disconnected');
            
        } catch (error) {
            logger.error('Failed to shutdown event integration:', error.message);
        }
    }
}

module.exports = EventIntegration;




