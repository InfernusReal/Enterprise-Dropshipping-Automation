const winston = require('winston');
const moment = require('moment');
const crypto = require('crypto');
const { OrderRepository, TrackingRepository, MetricsRepository } = require('../../../shared/json-store/src');
const AliExpressPurchaser = require('./AliExpressPurchaser');
const InventoryManager = require('./InventoryManager');
const OrderTracker = require('./OrderTracker');
const EventIntegration = require('./EventIntegration');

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

class FulfillmentOrchestrator {
    constructor(jsonStore) {
        this.jsonStore = jsonStore;
        this.aliExpressPurchaser = null;
        this.inventoryManager = null;
        this.orderTracker = null;
        this.eventIntegration = null;
        
        // Configuration
        this.config = {
            maxConcurrentOrders: parseInt(process.env.MAX_CONCURRENT_ORDERS) || 5,
            retryAttempts: parseInt(process.env.FULFILLMENT_RETRY_ATTEMPTS) || 3,
            retryDelay: parseInt(process.env.FULFILLMENT_RETRY_DELAY) || 30000,
            timeoutDuration: parseInt(process.env.FULFILLMENT_TIMEOUT) || 300000, // 5 minutes
            emergencyStopEnabled: false
        };
        
        // State management
        this.activeFulfillments = new Map();
        this.fulfillmentQueue = [];
        this.processing = false;
        
        // Statistics
        this.stats = {
            totalFulfillments: 0,
            successfulFulfillments: 0,
            failedFulfillments: 0,
            averageProcessingTime: 0,
            currentLoad: 0,
            lastProcessed: null
        };
        
        // Initialize repositories
        this.fulfillmentRepo = new OrderRepository(); // For fulfillment orders
        this.fulfillmentLogRepo = new MetricsRepository(); // For fulfillment logs
        this.fulfillmentQueueRepo = new MetricsRepository(); // For fulfillment queue
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Fulfillment Orchestrator');
            
            // Initialize dependent services
            this.aliExpressPurchaser = new AliExpressPurchaser();
            this.inventoryManager = new InventoryManager(this.jsonStore);
            this.orderTracker = new OrderTracker(this.jsonStore);
            this.eventIntegration = new EventIntegration();
            
            await this.aliExpressPurchaser.initialize();
            await this.inventoryManager.initialize();
            await this.orderTracker.initialize();
            await this.eventIntegration.initialize();
            
            // Load pending fulfillments from storage
            await this._loadPendingFulfillments();
            
            // Start processing queue
            this._startProcessing();
            
            logger.info('✅ Fulfillment Orchestrator initialized successfully');
            
        } catch (error) {
            logger.error('❌ Fulfillment Orchestrator initialization failed:', error.message);
            throw error;
        }
    }
    
    async processFulfillmentRequest(request) {
        try {
            const fulfillmentId = this._generateFulfillmentId();
            
            logger.info(`📋 Processing fulfillment request: ${fulfillmentId} for order ${request.orderNumber}`);
            
            // Validate request
            const validation = this._validateFulfillmentRequest(request);
            if (!validation.isValid) {
                throw new Error(`Invalid fulfillment request: ${validation.errors.join(', ')}`);
            }
            
            // Check inventory availability
            const availabilityCheck = await this.inventoryManager.checkProductAvailability(request.products);
            if (!availabilityCheck.allAvailable) {
                logger.warning(`⚠️ Inventory check failed for fulfillment ${fulfillmentId}`);
                return await this._handleInventoryUnavailable(fulfillmentId, request, availabilityCheck);
            }
            
            // Create fulfillment record
            const fulfillment = {
                id: fulfillmentId,
                orderId: request.orderId,
                orderNumber: request.orderNumber,
                status: 'pending',
                priority: request.priority || 'normal',
                products: request.products,
                shippingAddress: request.shippingAddress,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                attempts: 0,
                maxAttempts: this.config.retryAttempts,
                estimatedDelivery: this._calculateEstimatedDelivery(request.products),
                totalValue: this._calculateTotalValue(request.products)
            };
            
            // Save fulfillment
            await this.fulfillmentRepo.create(fulfillment);
            
            // Add to processing queue
            await this._addToQueue(fulfillment);
            
            // Log fulfillment creation
            await this._logFulfillmentEvent(fulfillmentId, 'created', 'Fulfillment request created and queued');
            
            // Update stats
            this.stats.totalFulfillments++;
            
            return {
                fulfillmentId: fulfillmentId,
                status: 'pending',
                estimatedDelivery: fulfillment.estimatedDelivery,
                queuePosition: this.fulfillmentQueue.length
            };
            
        } catch (error) {
            logger.error('❌ Fulfillment request processing failed:', error.message);
            throw error;
        }
    }
    
    async _addToQueue(fulfillment) {
        try {
            // Determine queue position based on priority
            const priorityOrder = { 'urgent': 0, 'high': 1, 'normal': 2, 'low': 3 };
            const priority = priorityOrder[fulfillment.priority] || 2;
            
            // Insert at appropriate position
            let insertIndex = this.fulfillmentQueue.length;
            for (let i = 0; i < this.fulfillmentQueue.length; i++) {
                const queueItemPriority = priorityOrder[this.fulfillmentQueue[i].priority] || 2;
                if (priority < queueItemPriority) {
                    insertIndex = i;
                    break;
                }
            }
            
            this.fulfillmentQueue.splice(insertIndex, 0, fulfillment);
            
            // Persist queue state
            await this.fulfillmentQueueRepo.create({
                id: fulfillment.id,
                fulfillmentId: fulfillment.id,
                priority: fulfillment.priority,
                queuedAt: new Date().toISOString(),
                position: insertIndex
            });
            
            logger.info(`📥 Added fulfillment ${fulfillment.id} to queue at position ${insertIndex}`);
            
        } catch (error) {
            logger.error('Failed to add fulfillment to queue:', error.message);
            throw error;
        }
    }
    
    _startProcessing() {
        if (this.processing) return;
        
        this.processing = true;
        this._processQueue();
        
        // Set up periodic queue processing
        setInterval(() => {
            if (!this.config.emergencyStopEnabled) {
                this._processQueue();
            }
        }, 5000); // Check queue every 5 seconds
    }
    
    async _processQueue() {
        try {
            // Check if we can process more orders
            if (this.activeFulfillments.size >= this.config.maxConcurrentOrders) {
                return;
            }
            
            // Get next fulfillment from queue
            if (this.fulfillmentQueue.length === 0) {
                return;
            }
            
            const fulfillment = this.fulfillmentQueue.shift();
            
            // Remove from queue storage
            await this.fulfillmentQueueRepo.delete(fulfillment.id);
            
            // Start processing fulfillment
            this._processFulfillment(fulfillment);
            
        } catch (error) {
            logger.error('Queue processing error:', error.message);
        }
    }
    
    async _processFulfillment(fulfillment) {
        const startTime = Date.now();
        
        try {
            logger.info(`⚡ Starting fulfillment processing: ${fulfillment.id}`);
            
            // Add to active fulfillments
            this.activeFulfillments.set(fulfillment.id, {
                ...fulfillment,
                startTime: startTime,
                status: 'processing'
            });
            
            // Update fulfillment status
            await this.fulfillmentRepo.update(fulfillment.id, {
                status: 'processing',
                processingStartedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            });
            
            // Log processing start
            await this._logFulfillmentEvent(fulfillment.id, 'processing_started', 'Fulfillment processing started');
            
            // Send processing started event
            await this.eventIntegration.publishFulfillmentProcessingStarted(fulfillment);
            
            // Process each product
            const purchaseResults = [];
            for (const product of fulfillment.products) {
                try {
                    const purchaseResult = await this.aliExpressPurchaser.purchaseProduct({
                        product: product,
                        shippingAddress: fulfillment.shippingAddress,
                        orderReference: fulfillment.orderNumber
                    });
                    
                    purchaseResults.push({
                        product: product,
                        success: true,
                        result: purchaseResult
                    });
                    
                    // Update inventory
                    await this.inventoryManager.reserveStock(product.sku, product.quantity);
                    
                } catch (productError) {
                    logger.error(`Product purchase failed for ${product.name}:`, productError.message);
                    purchaseResults.push({
                        product: product,
                        success: false,
                        error: productError.message
                    });
                }
            }
            
            // Analyze results
            const successfulPurchases = purchaseResults.filter(r => r.success);
            const failedPurchases = purchaseResults.filter(r => !r.success);
            
            if (successfulPurchases.length === 0) {
                // All purchases failed
                await this._handleFulfillmentFailure(fulfillment, 'All product purchases failed', purchaseResults);
            } else if (failedPurchases.length > 0) {
                // Partial success
                await this._handlePartialFulfillment(fulfillment, purchaseResults);
            } else {
                // Complete success
                await this._handleFulfillmentSuccess(fulfillment, purchaseResults);
            }
            
            // Calculate processing time
            const processingTime = Date.now() - startTime;
            this._updateProcessingStats(processingTime, true);
            
        } catch (error) {
            logger.error(`❌ Fulfillment processing failed for ${fulfillment.id}:`, error.message);
            await this._handleFulfillmentFailure(fulfillment, error.message);
            
            const processingTime = Date.now() - startTime;
            this._updateProcessingStats(processingTime, false);
        } finally {
            // Remove from active fulfillments
            this.activeFulfillments.delete(fulfillment.id);
            this.stats.currentLoad = this.activeFulfillments.size;
        }
    }
    
    async _handleFulfillmentSuccess(fulfillment, purchaseResults) {
        try {
            logger.info(`✅ Fulfillment completed successfully: ${fulfillment.id}`);
            
            // Extract tracking information
            const trackingNumbers = purchaseResults
                .filter(r => r.success && r.result.trackingNumber)
                .map(r => r.result.trackingNumber);
            
            // Update fulfillment status
            await this.fulfillmentRepo.update(fulfillment.id, {
                status: 'completed',
                completedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                purchaseResults: purchaseResults,
                trackingNumbers: trackingNumbers
            });
            
            // Create tracking records
            for (const trackingNumber of trackingNumbers) {
                await this.orderTracker.createTrackingRecord({
                    fulfillmentId: fulfillment.id,
                    orderNumber: fulfillment.orderNumber,
                    trackingNumber: trackingNumber,
                    carrier: 'AliExpress',
                    status: 'processing'
                });
            }
            
            // Log success
            await this._logFulfillmentEvent(fulfillment.id, 'completed', 
                `Fulfillment completed successfully with ${trackingNumbers.length} tracking numbers`);
            
            // Send completion event
            await this.eventIntegration.publishFulfillmentCompleted({
                fulfillmentId: fulfillment.id,
                orderNumber: fulfillment.orderNumber,
                trackingNumbers: trackingNumbers,
                completedAt: new Date().toISOString()
            });
            
            // Update stats
            this.stats.successfulFulfillments++;
            this.stats.lastProcessed = new Date().toISOString();
            
        } catch (error) {
            logger.error('Failed to handle fulfillment success:', error.message);
        }
    }
    
    async _handlePartialFulfillment(fulfillment, purchaseResults) {
        try {
            logger.warning(`⚠️ Partial fulfillment for ${fulfillment.id}`);
            
            const successfulPurchases = purchaseResults.filter(r => r.success);
            const failedPurchases = purchaseResults.filter(r => !r.success);
            
            // Update fulfillment status
            await this.fulfillmentRepo.update(fulfillment.id, {
                status: 'partial',
                completedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                purchaseResults: purchaseResults,
                successfulItems: successfulPurchases.length,
                failedItems: failedPurchases.length
            });
            
            // Create tracking records for successful purchases
            const trackingNumbers = successfulPurchases
                .filter(r => r.result.trackingNumber)
                .map(r => r.result.trackingNumber);
                
            for (const trackingNumber of trackingNumbers) {
                await this.orderTracker.createTrackingRecord({
                    fulfillmentId: fulfillment.id,
                    orderNumber: fulfillment.orderNumber,
                    trackingNumber: trackingNumber,
                    carrier: 'AliExpress',
                    status: 'processing'
                });
            }
            
            // Log partial success
            await this._logFulfillmentEvent(fulfillment.id, 'partial', 
                `Partial fulfillment: ${successfulPurchases.length} successful, ${failedPurchases.length} failed`);
            
            // Send partial completion event
            await this.eventIntegration.publishFulfillmentPartial({
                fulfillmentId: fulfillment.id,
                orderNumber: fulfillment.orderNumber,
                successfulItems: successfulPurchases.length,
                failedItems: failedPurchases.length,
                trackingNumbers: trackingNumbers
            });
            
        } catch (error) {
            logger.error('Failed to handle partial fulfillment:', error.message);
        }
    }
    
    async _handleFulfillmentFailure(fulfillment, errorMessage, purchaseResults = []) {
        try {
            logger.error(`❌ Fulfillment failed for ${fulfillment.id}: ${errorMessage}`);
            
            // Check if we should retry
            const shouldRetry = fulfillment.attempts < fulfillment.maxAttempts && 
                               this._isRetryableError(errorMessage);
            
            if (shouldRetry) {
                // Schedule retry
                fulfillment.attempts++;
                fulfillment.lastError = errorMessage;
                fulfillment.nextRetryAt = new Date(Date.now() + this.config.retryDelay).toISOString();
                
                await this.fulfillmentRepo.update(fulfillment.id, {
                    status: 'retry_scheduled',
                    attempts: fulfillment.attempts,
                    lastError: errorMessage,
                    nextRetryAt: fulfillment.nextRetryAt,
                    updatedAt: new Date().toISOString()
                });
                
                // Add back to queue with delay
                setTimeout(() => {
                    this._addToQueue(fulfillment);
                }, this.config.retryDelay);
                
                await this._logFulfillmentEvent(fulfillment.id, 'retry_scheduled', 
                    `Retry scheduled (attempt ${fulfillment.attempts}/${fulfillment.maxAttempts}): ${errorMessage}`);
                
            } else {
                // Mark as failed
                await this.fulfillmentRepo.update(fulfillment.id, {
                    status: 'failed',
                    failedAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    finalError: errorMessage,
                    purchaseResults: purchaseResults
                });
                
                await this._logFulfillmentEvent(fulfillment.id, 'failed', 
                    `Fulfillment failed permanently: ${errorMessage}`);
                
                // Send failure event
                await this.eventIntegration.publishFulfillmentFailed({
                    fulfillmentId: fulfillment.id,
                    orderNumber: fulfillment.orderNumber,
                    error: errorMessage,
                    finalFailure: true
                });
                
                // Update stats
                this.stats.failedFulfillments++;
            }
            
        } catch (error) {
            logger.error('Failed to handle fulfillment failure:', error.message);
        }
    }
    
    async _handleInventoryUnavailable(fulfillmentId, request, availabilityCheck) {
        try {
            logger.warning(`📦 Inventory unavailable for fulfillment ${fulfillmentId}`);
            
            const fulfillment = {
                id: fulfillmentId,
                orderId: request.orderId,
                orderNumber: request.orderNumber,
                status: 'inventory_unavailable',
                priority: request.priority || 'normal',
                products: request.products,
                shippingAddress: request.shippingAddress,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                inventoryCheck: availabilityCheck
            };
            
            await this.fulfillmentRepo.create(fulfillment);
            
            // Log inventory issue
            await this._logFulfillmentEvent(fulfillmentId, 'inventory_unavailable', 
                'Fulfillment blocked due to inventory unavailability');
            
            // Send inventory alert event
            await this.eventIntegration.publishInventoryAlert({
                fulfillmentId: fulfillmentId,
                orderNumber: request.orderNumber,
                unavailableProducts: availabilityCheck.unavailableProducts
            });
            
            return {
                fulfillmentId: fulfillmentId,
                status: 'inventory_unavailable',
                unavailableProducts: availabilityCheck.unavailableProducts,
                estimatedRestockDate: availabilityCheck.estimatedRestockDate
            };
            
        } catch (error) {
            logger.error('Failed to handle inventory unavailable:', error.message);
            throw error;
        }
    }
    
    _validateFulfillmentRequest(request) {
        const errors = [];
        
        if (!request.orderId) errors.push('Missing order ID');
        if (!request.products || request.products.length === 0) errors.push('No products specified');
        if (!request.shippingAddress) errors.push('Missing shipping address');
        
        // Validate products
        if (request.products) {
            request.products.forEach((product, index) => {
                if (!product.name) errors.push(`Product ${index + 1}: Missing name`);
                if (!product.quantity || product.quantity <= 0) errors.push(`Product ${index + 1}: Invalid quantity`);
            });
        }
        
        return {
            isValid: errors.length === 0,
            errors: errors
        };
    }
    
    _calculateEstimatedDelivery(products) {
        // Base delivery time: 15-30 days for AliExpress
        const baseDays = 15;
        const maxDays = 30;
        
        // Add processing time based on number of products
        const processingDays = Math.min(products.length * 0.5, 5);
        
        // Calculate estimated delivery
        const estimatedDays = baseDays + processingDays;
        const maxEstimatedDays = maxDays + processingDays;
        
        return {
            minDays: Math.ceil(estimatedDays),
            maxDays: Math.ceil(maxEstimatedDays),
            estimated: moment().add(estimatedDays, 'days').toISOString(),
            estimatedMax: moment().add(maxEstimatedDays, 'days').toISOString()
        };
    }
    
    _calculateTotalValue(products) {
        return products.reduce((total, product) => {
            const price = parseFloat(product.price) || 0;
            const quantity = parseInt(product.quantity) || 0;
            return total + (price * quantity);
        }, 0);
    }
    
    _isRetryableError(errorMessage) {
        const retryableErrors = [
            'network error',
            'timeout',
            'rate limit',
            'temporary failure',
            'server error',
            'connection refused'
        ];
        
        return retryableErrors.some(error => 
            errorMessage.toLowerCase().includes(error)
        );
    }
    
    _updateProcessingStats(processingTime, success) {
        // Update average processing time
        const totalProcessed = this.stats.successfulFulfillments + this.stats.failedFulfillments;
        if (totalProcessed > 0) {
            this.stats.averageProcessingTime = 
                (this.stats.averageProcessingTime * (totalProcessed - 1) + processingTime) / totalProcessed;
        } else {
            this.stats.averageProcessingTime = processingTime;
        }
        
        this.stats.currentLoad = this.activeFulfillments.size;
    }
    
    async _logFulfillmentEvent(fulfillmentId, eventType, message) {
        try {
            await this.fulfillmentLogRepo.create({
                id: this._generateLogId(),
                fulfillmentId: fulfillmentId,
                eventType: eventType,
                message: message,
                timestamp: new Date().toISOString()
            });
        } catch (error) {
            logger.error('Failed to log fulfillment event:', error.message);
        }
    }
    
    async _loadPendingFulfillments() {
        try {
            // Load pending fulfillments from storage
            const pendingFulfillments = await this.fulfillmentRepo.find({
                status: { $in: ['pending', 'retry_scheduled'] }
            });
            
            // Add to queue
            for (const fulfillment of pendingFulfillments) {
                if (fulfillment.status === 'retry_scheduled' && 
                    new Date(fulfillment.nextRetryAt) > new Date()) {
                    // Schedule retry
                    const delay = new Date(fulfillment.nextRetryAt) - new Date();
                    setTimeout(() => {
                        this._addToQueue(fulfillment);
                    }, delay);
                } else {
                    // Add immediately
                    this._addToQueue(fulfillment);
                }
            }
            
            logger.info(`📋 Loaded ${pendingFulfillments.length} pending fulfillments`);
            
        } catch (error) {
            logger.error('Failed to load pending fulfillments:', error.message);
        }
    }
    
    // Public API methods
    async getFulfillmentStatus(fulfillmentId) {
        return await this.fulfillmentRepo.findOne({ id: fulfillmentId });
    }
    
    async getFulfillmentHistory(filters = {}, limit = 50) {
        const query = {};
        
        if (filters.status) query.status = filters.status;
        if (filters.startDate) query.createdAt = { $gte: filters.startDate };
        if (filters.endDate) {
            query.createdAt = query.createdAt || {};
            query.createdAt.$lte = filters.endDate;
        }
        
        return await this.fulfillmentRepo.find(query, {
            sort: { createdAt: -1 },
            limit: limit
        });
    }
    
    async getStats() {
        return {
            ...this.stats,
            queueLength: this.fulfillmentQueue.length,
            activeFulfillments: this.activeFulfillments.size,
            emergencyStopEnabled: this.config.emergencyStopEnabled
        };
    }
    
    async getHealth() {
        return {
            status: this.config.emergencyStopEnabled ? 'emergency_stop' : 'healthy',
            activeFulfillments: this.activeFulfillments.size,
            queueLength: this.fulfillmentQueue.length,
            stats: this.stats
        };
    }
    
    async emergencyStop() {
        logger.warning('🚨 Emergency stop activated');
        this.config.emergencyStopEnabled = true;
        
        // Clear the queue
        this.fulfillmentQueue = [];
        
        // Stop active fulfillments (they will complete their current task)
        for (const [id, fulfillment] of this.activeFulfillments) {
            logger.warning(`⏸️ Emergency stop - fulfillment ${id} will complete current task`);
        }
    }
    
    async resume() {
        logger.info('▶️ Resuming operations');
        this.config.emergencyStopEnabled = false;
        
        // Reload pending fulfillments
        await this._loadPendingFulfillments();
    }
    
    async shutdown() {
        try {
            logger.info('🛑 Shutting down Fulfillment Orchestrator');
            
            // Stop processing
            this.processing = false;
            
            // Wait for active fulfillments to complete (with timeout)
            const shutdownTimeout = 30000; // 30 seconds
            const startTime = Date.now();
            
            while (this.activeFulfillments.size > 0 && (Date.now() - startTime) < shutdownTimeout) {
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
            
            if (this.activeFulfillments.size > 0) {
                logger.warning(`⚠️ ${this.activeFulfillments.size} fulfillments still active during shutdown`);
            }
            
            // Cleanup dependent services
            if (this.aliExpressPurchaser) {
                await this.aliExpressPurchaser.shutdown();
            }
            
            if (this.orderTracker) {
                await this.orderTracker.shutdown();
            }
            
            if (this.eventIntegration) {
                await this.eventIntegration.shutdown();
            }
            
            logger.info('✅ Fulfillment Orchestrator shutdown complete');
            
        } catch (error) {
            logger.error('❌ Shutdown error:', error.message);
        }
    }
    
    _generateFulfillmentId() {
        return `ful_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    
    _generateLogId() {
        return `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
}

module.exports = FulfillmentOrchestrator;