const winston = require('winston');
const moment = require('moment');
const crypto = require('crypto');
const { OrderRepository, MetricsRepository } = require('../../../shared/json-store/src');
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

class OrderProcessor {
    constructor() {
        this.eventIntegration = new EventIntegration();
        
        // Processing configuration
        this.config = {
            batchSize: parseInt(process.env.ORDER_BATCH_SIZE) || 50,
            processingDelay: parseInt(process.env.ORDER_PROCESSING_DELAY) || 1000,
            retryAttempts: parseInt(process.env.ORDER_RETRY_ATTEMPTS) || 3,
            retryDelay: parseInt(process.env.ORDER_RETRY_DELAY) || 5000
        };
        
        // Processing stats
        this.stats = {
            totalProcessed: 0,
            successfullyProcessed: 0,
            failedProcessing: 0,
            duplicatesSkipped: 0,
            fraudAlerts: 0,
            fulfillmentTriggered: 0,
            lastProcessed: null
        };
        
        // Order status mapping
        this.statusMap = {
            'pending': 'new',
            'confirmed': 'confirmed',
            'processing': 'processing',
            'shipped': 'shipped',
            'delivered': 'delivered',
            'cancelled': 'cancelled',
            'returned': 'returned',
            'refunded': 'refunded'
        };
        
        // Initialize repositories
        this.ordersRepo = new OrderRepository();
        this.orderProcessingRepo = new MetricsRepository(); // For order processing metrics
        this.fraudAlertsRepo = new MetricsRepository(); // For fraud alerts
    }

    isReady() {
        return Boolean(this.ordersRepo && this.eventIntegration);
    }

    async processWebhookOrder(payload) {
        try {
            const orderPayload = this._buildOrderFromWebhook(payload);
            return await this.processOrder(orderPayload);
        } catch (error) {
            logger.error('dY"� Webhook order mapping failed:', error.message);
            throw error;
        }
    }

    _buildOrderFromWebhook(payload = {}) {
        const now = new Date();
        const orderNumber =
            payload.orderNumber ||
            payload.order_number ||
            payload.orderId ||
            payload.id ||
            `DRZ-${now.getTime()}`;

        const items = Array.isArray(payload.items)
            ? payload.items
            : Array.isArray(payload.products)
            ? payload.products
            : payload.product
            ? [payload.product]
            : [];

        const amountFromItems = items.reduce((total, item) => {
            const price = Number(item.price || item.unit_price || item.sale_price || 0);
            const qty = Number(item.quantity || item.qty || 1);
            return total + price * qty;
        }, 0);

        const amount =
            Number(
                payload.amount ??
                    payload.total ??
                    payload.totalAmount ??
                    payload.grand_total ??
                    payload.order_total ??
                    amountFromItems,
            ) || 0;

        const customerName =
            payload.customer?.name ||
            payload.buyer_name ||
            payload.recipient_name ||
            'Unknown Customer';
        const customerPhone =
            payload.customer?.phone ||
            payload.customer?.contact ||
            payload.buyer_phone ||
            payload.shipping?.phone ||
            '';
        const shippingAddress =
            payload.shipping?.address ||
            payload.customer?.address ||
            payload.delivery_address ||
            'Address not provided';

        const normalisedItems = items.length
            ? items.map((item) => ({
                  name: item.name || item.title || 'Unnamed product',
                  sku: item.sku || item.seller_sku || '',
                  price: String(item.price || item.unit_price || item.sale_price || amount),
                  quantity: Number(item.quantity || item.qty || 1),
              }))
            : [
                  {
                      name: payload.title || 'Unnamed product',
                      sku: payload.sku || '',
                      price: String(amount),
                      quantity: 1,
                  },
              ];

        return {
            id: orderNumber,
            orderNumber,
            orderDate: payload.orderDate || payload.created_at || payload.order_created_at || now.toISOString(),
            status: payload.status || payload.order_status || 'pending',
            amount,
            currency: payload.currency || 'PKR',
            customer: {
                info: [customerName, customerPhone].filter(Boolean).join(' / '),
                shippingAddress,
            },
            products: normalisedItems,
            shipping: {
                info: [payload.shipping?.method, payload.shipping?.contact].filter(Boolean).join(' / '),
                address: shippingAddress,
            },
            source: 'daraz',
            scrapedAt: now.toISOString(),
        };
    }
    
    async processOrderBatch(orders) {
        try {
            logger.info(`📦 Processing batch of ${orders.length} orders`);
            
            const results = {
                processed: 0,
                skipped: 0,
                failed: 0,
                fraudAlerts: 0,
                fulfillmentTriggers: 0
            };
            
            for (const order of orders) {
                try {
                    const result = await this.processOrder(order);
                    
                    if (result.status === 'processed') {
                        results.processed++;
                    } else if (result.status === 'skipped') {
                        results.skipped++;
                    } else if (result.status === 'fraud_alert') {
                        results.fraudAlerts++;
                    }
                    
                    if (result.fulfillmentTriggered) {
                        results.fulfillmentTriggers++;
                    }
                    
                    // Add processing delay to avoid overwhelming systems
                    if (this.config.processingDelay > 0) {
                        await this._delay(this.config.processingDelay);
                    }
                    
                } catch (error) {
                    results.failed++;
                    logger.error(`❌ Failed to process order ${order.id}:`, error.message);
                }
            }
            
            // Update stats
            this.stats.totalProcessed += orders.length;
            this.stats.successfullyProcessed += results.processed;
            this.stats.failedProcessing += results.failed;
            this.stats.duplicatesSkipped += results.skipped;
            this.stats.fraudAlerts += results.fraudAlerts;
            this.stats.fulfillmentTriggered += results.fulfillmentTriggers;
            this.stats.lastProcessed = new Date().toISOString();
            
            logger.info(`✅ Batch processing complete: ${results.processed} processed, ${results.skipped} skipped, ${results.failed} failed`);
            
            return results;
            
        } catch (error) {
            logger.error('❌ Order batch processing failed:', error.message);
            throw error;
        }
    }
    
    async processOrder(order) {
        try {
            logger.info(`🔄 Processing order: ${order.id}`);
            
            // Check if order already exists
            const existingOrder = await this.ordersRepo.findOne({ orderNumber: order.orderNumber });
            if (existingOrder) {
                logger.info(`⏭️ Order ${order.id} already exists, checking for updates`);
                return await this._handleExistingOrder(existingOrder, order);
            }
            
            // Validate order data
            const validation = this._validateOrder(order);
            if (!validation.isValid) {
                logger.warning(`⚠️ Order ${order.id} validation failed: ${validation.errors.join(', ')}`);
                return { status: 'failed', reason: 'validation_failed', errors: validation.errors };
            }
            
            // Normalize order data
            const normalizedOrder = this._normalizeOrder(order);
            
            // Fraud detection
            const fraudCheck = await this._performFraudCheck(normalizedOrder);
            if (fraudCheck.isFraud) {
                await this._handleFraudAlert(normalizedOrder, fraudCheck);
                return { status: 'fraud_alert', reason: fraudCheck.reason };
            }
            
            // Save order to database
            const savedOrder = await this.ordersRepo.create({
                ...normalizedOrder,
                id: this._generateOrderId(),
                processedAt: new Date().toISOString(),
                status: 'new',
                fulfillmentStatus: 'pending',
                source: 'daraz'
            });
            
            // Create processing record
            await this.orderProcessingRepo.create({
                id: this._generateProcessingId(),
                orderId: savedOrder.id,
                orderNumber: savedOrder.orderNumber,
                status: 'received',
                processingSteps: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            });
            
            // Trigger fulfillment process
            const fulfillmentTriggered = await this._triggerFulfillment(savedOrder);
            
            // Send order received event
            await this.eventIntegration.publishOrderReceived(savedOrder);
            
            logger.info(`✅ Successfully processed order: ${order.id}`);
            
            return {
                status: 'processed',
                orderId: savedOrder.id,
                fulfillmentTriggered: fulfillmentTriggered
            };
            
        } catch (error) {
            logger.error(`❌ Order processing failed for ${order.id}:`, error.message);
            
            // Log processing failure
            try {
                await this.orderProcessingRepo.create({
                    id: this._generateProcessingId(),
                    orderId: order.id,
                    orderNumber: order.orderNumber,
                    status: 'failed',
                    error: error.message,
                    createdAt: new Date().toISOString()
                });
            } catch (logError) {
                logger.error('Failed to log processing failure:', logError.message);
            }
            
            throw error;
        }
    }
    
    async _handleExistingOrder(existingOrder, newOrder) {
        try {
            // Check if order status has changed
            const oldStatus = existingOrder.status;
            const newStatus = this._normalizeStatus(newOrder.status);
            
            if (oldStatus !== newStatus) {
                logger.info(`📝 Order status updated: ${existingOrder.orderNumber} (${oldStatus} → ${newStatus})`);
                
                // Update order status
                await this.ordersRepo.update(existingOrder.id, {
                    status: newStatus,
                    updatedAt: new Date().toISOString()
                });
                
                // Update processing record
                await this._updateProcessingRecord(existingOrder.id, {
                    status: newStatus,
                    statusChangedAt: new Date().toISOString()
                });
                
                // Send order updated event
                await this.eventIntegration.publishOrderUpdated({
                    ...existingOrder,
                    status: newStatus
                });
                
                return { status: 'processed', orderId: existingOrder.id, action: 'updated' };
            }
            
            return { status: 'skipped', reason: 'no_changes', orderId: existingOrder.id };
            
        } catch (error) {
            logger.error('Failed to handle existing order:', error.message);
            throw error;
        }
    }
    
    _validateOrder(order) {
        const errors = [];
        
        // Required fields validation
        if (!order.orderNumber) errors.push('Missing order number');
        if (!order.amount || order.amount <= 0) errors.push('Invalid order amount');
        if (!order.products || order.products.length === 0) errors.push('No products in order');
        if (!order.customer) errors.push('Missing customer information');
        
        // Customer validation
        if (order.customer && !order.customer.shippingAddress) {
            errors.push('Missing shipping address');
        }
        
        // Product validation
        if (order.products) {
            order.products.forEach((product, index) => {
                if (!product.name) errors.push(`Product ${index + 1}: Missing name`);
                if (!product.quantity || product.quantity <= 0) errors.push(`Product ${index + 1}: Invalid quantity`);
            });
        }
        
        // Date validation
        if (order.orderDate) {
            const orderDate = moment(order.orderDate);
            if (!orderDate.isValid()) errors.push('Invalid order date');
            
            // Check if order is too old (older than 30 days)
            const daysSinceOrder = moment().diff(orderDate, 'days');
            if (daysSinceOrder > 30) {
                errors.push('Order is too old (>30 days)');
            }
        }
        
        return {
            isValid: errors.length === 0,
            errors: errors
        };
    }
    
    _normalizeOrder(order) {
        return {
            orderNumber: order.orderNumber.trim(),
            orderDate: moment(order.orderDate).toISOString(),
            status: this._normalizeStatus(order.status),
            amount: parseFloat(order.amount),
            currency: order.currency || 'PKR',
            customer: {
                info: order.customer.info ? order.customer.info.trim() : '',
                shippingAddress: order.customer.shippingAddress ? order.customer.shippingAddress.trim() : ''
            },
            products: order.products.map(product => ({
                name: product.name.trim(),
                sku: product.sku ? product.sku.trim() : '',
                price: product.price ? parseFloat(product.price.replace(/[^0-9.]/g, '')) : 0,
                quantity: parseInt(product.quantity) || 1
            })),
            shipping: {
                info: order.shipping && order.shipping.info ? order.shipping.info.trim() : '',
                address: order.shipping && order.shipping.address ? order.shipping.address.trim() : order.customer.shippingAddress
            },
            source: order.source || 'daraz',
            scrapedAt: order.scrapedAt || new Date().toISOString()
        };
    }
    
    _normalizeStatus(status) {
        const normalizedStatus = status.toLowerCase().trim();
        return this.statusMap[normalizedStatus] || normalizedStatus;
    }
    
    async _performFraudCheck(order) {
        try {
            // Basic fraud detection rules
            const fraudChecks = [];
            
            // Check for suspicious order amount
            if (order.amount > 50000) { // Orders above Rs. 50,000
                fraudChecks.push({
                    rule: 'high_amount',
                    severity: 'medium',
                    details: `High order amount: Rs. ${order.amount}`
                });
            }
            
            // Check for duplicate orders (same customer, similar amount, within 24 hours)
            const recentOrders = await this.ordersRepo.find({
                'customer.info': order.customer.info,
                orderDate: {
                    $gte: moment().subtract(24, 'hours').toISOString()
                }
            });
            
            const similarOrders = recentOrders.filter(o => 
                Math.abs(o.amount - order.amount) < 100
            );
            
            if (similarOrders.length > 0) {
                fraudChecks.push({
                    rule: 'duplicate_order',
                    severity: 'high',
                    details: `Similar order found within 24 hours`
                });
            }
            
            // Check for suspicious shipping address patterns
            const suspiciousPatterns = [
                /\b(test|testing|sample)\b/i,
                /\b(fake|fraud|scam)\b/i,
                /\b(xxx|yyy|zzz)\b/i
            ];
            
            const shippingAddress = order.shipping.address.toLowerCase();
            for (const pattern of suspiciousPatterns) {
                if (pattern.test(shippingAddress)) {
                    fraudChecks.push({
                        rule: 'suspicious_address',
                        severity: 'high',
                        details: 'Suspicious patterns in shipping address'
                    });
                    break;
                }
            }
            
            // Determine if order should be flagged
            const highSeverityChecks = fraudChecks.filter(check => check.severity === 'high');
            const isFraud = highSeverityChecks.length > 0;
            
            return {
                isFraud: isFraud,
                checks: fraudChecks,
                reason: isFraud ? highSeverityChecks.map(c => c.rule).join(', ') : null
            };
            
        } catch (error) {
            logger.error('Fraud check failed:', error.message);
            return { isFraud: false, checks: [], reason: null };
        }
    }
    
    async _handleFraudAlert(order, fraudCheck) {
        try {
            logger.warning(`🚨 Fraud alert for order ${order.orderNumber}: ${fraudCheck.reason}`);
            
            // Save fraud alert
            await this.fraudAlertsRepo.create({
                id: this._generateAlertId(),
                orderId: order.orderNumber,
                alertType: 'fraud_detection',
                severity: 'high',
                reason: fraudCheck.reason,
                checks: fraudCheck.checks,
                order: order,
                status: 'pending_review',
                createdAt: new Date().toISOString()
            });
            
            // Send fraud alert event
            await this.eventIntegration.publishFraudAlert({
                orderId: order.orderNumber,
                reason: fraudCheck.reason,
                severity: 'high'
            });
            
        } catch (error) {
            logger.error('Failed to handle fraud alert:', error.message);
        }
    }
    
    async _triggerFulfillment(order) {
        try {
            // Check if order requires fulfillment
            if (order.status === 'new' || order.status === 'confirmed') {
                logger.info(`🚀 Triggering fulfillment for order: ${order.orderNumber}`);
                
                // Send fulfillment trigger event
                await this.eventIntegration.publishFulfillmentTrigger({
                    orderId: order.id,
                    orderNumber: order.orderNumber,
                    products: order.products,
                    shippingAddress: order.shipping.address,
                    priority: this._calculateFulfillmentPriority(order)
                });
                
                return true;
            }
            
            return false;
            
        } catch (error) {
            logger.error('Failed to trigger fulfillment:', error.message);
            return false;
        }
    }
    
    _calculateFulfillmentPriority(order) {
        // Calculate priority based on order value and date
        let priority = 'normal';
        
        if (order.amount > 10000) {
            priority = 'high';
        } else if (order.amount > 5000) {
            priority = 'medium';
        }
        
        // Increase priority for older orders
        const daysSinceOrder = moment().diff(moment(order.orderDate), 'days');
        if (daysSinceOrder > 2) {
            priority = priority === 'normal' ? 'medium' : 'high';
        }
        
        return priority;
    }
    
    async _updateProcessingRecord(orderId, updateData) {
        try {
            const processingRecord = await this.orderProcessingRepo.findOne({ orderId: orderId });
            if (processingRecord) {
                await this.orderProcessingRepo.update(processingRecord.id, {
                    ...updateData,
                    updatedAt: new Date().toISOString()
                });
            }
        } catch (error) {
            logger.error('Failed to update processing record:', error.message);
        }
    }
    
    async getProcessingStats() {
        return this.stats;
    }
    
    async getOrderById(orderId) {
        return await this.ordersRepo.findOne({ id: orderId });
    }
    
    async getOrderByNumber(orderNumber) {
        return await this.ordersRepo.findOne({ orderNumber: orderNumber });
    }
    
    async getRecentOrders(limit = 50) {
        return await this.ordersRepo.find({}, {
            sort: { orderDate: -1 },
            limit: limit
        });
    }
    
    async getOrdersByStatus(status, limit = 100) {
        return await this.ordersRepo.find({ status: status }, {
            sort: { orderDate: -1 },
            limit: limit
        });
    }
    
    async getFraudAlerts(status = 'pending_review') {
        return await this.fraudAlertsRepo.find({ status: status }, {
            sort: { createdAt: -1 }
        });
    }
    
    async reviewFraudAlert(alertId, decision, notes = '') {
        try {
            const alert = await this.fraudAlertsRepo.findOne({ id: alertId });
            if (!alert) {
                throw new Error('Fraud alert not found');
            }
            
            await this.fraudAlertsRepo.update(alertId, {
                status: decision === 'approve' ? 'approved' : 'rejected',
                reviewedAt: new Date().toISOString(),
                reviewNotes: notes
            });
            
            // If approved, process the order
            if (decision === 'approve') {
                await this.processOrder(alert.order);
            }
            
            return true;
            
        } catch (error) {
            logger.error('Failed to review fraud alert:', error.message);
            throw error;
        }
    }
    
    _generateOrderId() {
        return `ord_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    
    _generateProcessingId() {
        return `proc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    
    _generateAlertId() {
        return `alert_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    
    async _delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

module.exports = OrderProcessor;
