const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const winston = require('winston');

// Import core modules
const { JsonStore } = require('../../../shared/json-store/src');
const FulfillmentOrchestrator = require('./FulfillmentOrchestrator');
const AliExpressPurchaser = require('./AliExpressPurchaser');
const OrderTracker = require('./OrderTracker');
const InventoryManager = require('./InventoryManager');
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
        new winston.transports.Console(),
        new winston.transports.File({ filename: '../../../logs/fulfillment-engine.log' })
    ]
});

class FulfillmentEngineAPI {
    constructor() {
        this.app = express();
        this.port = process.env.PORT || 9003;
        this.jsonStore = null;
        this.fulfillmentOrchestrator = null;
        this.aliExpressPurchaser = null;
        this.orderTracker = null;
        this.inventoryManager = null;
        this.eventIntegration = null;
        
        this._setupMiddleware();
        this._setupRoutes();
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Fulfillment Engine API');
            
            // Initialize JSON Store
            this.jsonStore = new JsonStore(
                process.env.JSON_STORE_PATH || '../../../data/fulfillment.json',
                null,
                {
                    encryptionKey: process.env.JSON_STORE_ENCRYPTION_KEY,
                    backupDir: '../../../data/backups'
                }
            );
            
            // Initialize core services
            this.fulfillmentOrchestrator = new FulfillmentOrchestrator(this.jsonStore);
            this.aliExpressPurchaser = new AliExpressPurchaser();
            this.orderTracker = new OrderTracker();
            this.inventoryManager = new InventoryManager();
            this.eventIntegration = new EventIntegration();
            
            // Initialize all services
            await this.fulfillmentOrchestrator.initialize();
            await this.aliExpressPurchaser.initialize();
            await this.orderTracker.initialize();
            await this.inventoryManager.initialize();
            await this.eventIntegration.initialize();
            
            // Setup event handlers
            this._setupEventHandlers();
            
            logger.info('✅ Fulfillment Engine API initialized successfully');
            
        } catch (error) {
            logger.error('❌ Fulfillment Engine API initialization failed:', error.message);
            logger.error('Full error details:', error);
            throw error;
        }
    }
    
    _setupMiddleware() {
        // Security middleware
        this.app.use(helmet());
        this.app.use(cors());
        
        // Rate limiting
        const limiter = rateLimit({
            windowMs: 15 * 60 * 1000, // 15 minutes
            max: 100, // Limit each IP to 100 requests per windowMs
            message: 'Too many requests from this IP, please try again later.'
        });
        this.app.use('/api/', limiter);
        
        // Body parsing
        this.app.use(express.json({ limit: '10mb' }));
        this.app.use(express.urlencoded({ extended: true }));
        
        // Request logging
        this.app.use((req, res, next) => {
            logger.info(`${req.method} ${req.path} - ${req.ip}`);
            next();
        });
    }
    
    _setupRoutes() {
        // Health check
        this.app.get('/health', (req, res) => {
            res.json({
                status: 'healthy',
                service: 'fulfillment-engine',
                timestamp: new Date().toISOString(),
                uptime: process.uptime()
            });
        });
        
        // Detailed health check
        this.app.get('/health/detailed', async (req, res) => {
            try {
                const health = {
                    status: 'healthy',
                    service: 'fulfillment-engine',
                    timestamp: new Date().toISOString(),
                    uptime: process.uptime(),
                    components: {
                        orchestrator: this.fulfillmentOrchestrator ? await this.fulfillmentOrchestrator.getHealth() : 'not_initialized',
                        purchaser: this.aliExpressPurchaser ? await this.aliExpressPurchaser.getHealth() : 'not_initialized',
                        tracker: this.orderTracker ? await this.orderTracker.getHealth() : 'not_initialized',
                        inventory: this.inventoryManager ? await this.inventoryManager.getHealth() : 'not_initialized',
                        events: this.eventIntegration ? await this.eventIntegration.getHealth() : 'not_initialized'
                    }
                };
                
                res.json(health);
            } catch (error) {
                res.status(500).json({
                    status: 'unhealthy',
                    error: error.message
                });
            }
        });
        
        // Fulfillment management routes
        this._setupFulfillmentRoutes();
        this._setupOrderRoutes();
        this._setupInventoryRoutes();
        this._setupTrackingRoutes();
        this._setupManagementRoutes();
        
        // Error handling
        this.app.use(this._errorHandler.bind(this));
    }
    
    _setupFulfillmentRoutes() {
        // Trigger fulfillment for an order
        this.app.post('/api/fulfillment/trigger',
            [
                body('orderId').notEmpty().withMessage('Order ID is required'),
                body('products').isArray().withMessage('Products must be an array'),
                body('shippingAddress').notEmpty().withMessage('Shipping address is required')
            ],
            async (req, res) => {
                try {
                    const errors = validationResult(req);
                    if (!errors.isEmpty()) {
                        return res.status(400).json({ errors: errors.array() });
                    }
                    
                    const { orderId, products, shippingAddress, priority } = req.body;
                    
                    const result = await this.fulfillmentOrchestrator.processFulfillmentRequest({
                        orderId,
                        products,
                        shippingAddress,
                        priority: priority || 'normal'
                    });
                    
                    res.json({
                        success: true,
                        fulfillmentId: result.fulfillmentId,
                        status: result.status,
                        estimatedDelivery: result.estimatedDelivery
                    });
                    
                } catch (error) {
                    logger.error('Fulfillment trigger failed:', error.message);
                    res.status(500).json({
                        success: false,
                        error: error.message
                    });
                }
            }
        );
        
        // Get fulfillment status
        this.app.get('/api/fulfillment/:fulfillmentId', async (req, res) => {
            try {
                const { fulfillmentId } = req.params;
                const fulfillment = await this.fulfillmentOrchestrator.getFulfillmentStatus(fulfillmentId);
                
                if (!fulfillment) {
                    return res.status(404).json({
                        success: false,
                        error: 'Fulfillment not found'
                    });
                }
                
                res.json({
                    success: true,
                    fulfillment
                });
                
            } catch (error) {
                logger.error('Get fulfillment status failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Get fulfillment history
        this.app.get('/api/fulfillment/history', async (req, res) => {
            try {
                const { limit = 50, status, startDate, endDate } = req.query;
                
                const filters = {};
                if (status) filters.status = status;
                if (startDate) filters.startDate = startDate;
                if (endDate) filters.endDate = endDate;
                
                const history = await this.fulfillmentOrchestrator.getFulfillmentHistory(filters, limit);
                
                res.json({
                    success: true,
                    fulfillments: history
                });
                
            } catch (error) {
                logger.error('Get fulfillment history failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
    }
    
    _setupOrderRoutes() {
        // Manual purchase order
        this.app.post('/api/orders/purchase',
            [
                body('products').isArray().withMessage('Products must be an array'),
                body('shippingAddress').notEmpty().withMessage('Shipping address is required')
            ],
            async (req, res) => {
                try {
                    const errors = validationResult(req);
                    if (!errors.isEmpty()) {
                        return res.status(400).json({ errors: errors.array() });
                    }
                    
                    const { products, shippingAddress, orderReference } = req.body;
                    
                    const result = await this.aliExpressPurchaser.purchaseProducts({
                        products,
                        shippingAddress,
                        orderReference
                    });
                    
                    res.json({
                        success: true,
                        purchaseResult: result
                    });
                    
                } catch (error) {
                    logger.error('Manual purchase failed:', error.message);
                    res.status(500).json({
                        success: false,
                        error: error.message
                    });
                }
            }
        );
        
        // Check product availability
        this.app.post('/api/orders/check-availability',
            [
                body('products').isArray().withMessage('Products must be an array')
            ],
            async (req, res) => {
                try {
                    const errors = validationResult(req);
                    if (!errors.isEmpty()) {
                        return res.status(400).json({ errors: errors.array() });
                    }
                    
                    const { products } = req.body;
                    
                    const availability = await this.inventoryManager.checkProductAvailability(products);
                    
                    res.json({
                        success: true,
                        availability
                    });
                    
                } catch (error) {
                    logger.error('Availability check failed:', error.message);
                    res.status(500).json({
                        success: false,
                        error: error.message
                    });
                }
            }
        );
    }
    
    _setupInventoryRoutes() {
        // Get inventory status
        this.app.get('/api/inventory/status', async (req, res) => {
            try {
                const status = await this.inventoryManager.getInventoryStatus();
                
                res.json({
                    success: true,
                    inventory: status
                });
                
            } catch (error) {
                logger.error('Get inventory status failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Update product stock
        this.app.post('/api/inventory/update-stock',
            [
                body('productId').notEmpty().withMessage('Product ID is required'),
                body('stock').isInt({ min: 0 }).withMessage('Stock must be a non-negative integer')
            ],
            async (req, res) => {
                try {
                    const errors = validationResult(req);
                    if (!errors.isEmpty()) {
                        return res.status(400).json({ errors: errors.array() });
                    }
                    
                    const { productId, stock } = req.body;
                    
                    await this.inventoryManager.updateProductStock(productId, stock);
                    
                    res.json({
                        success: true,
                        message: 'Stock updated successfully'
                    });
                    
                } catch (error) {
                    logger.error('Update stock failed:', error.message);
                    res.status(500).json({
                        success: false,
                        error: error.message
                    });
                }
            }
        );
    }
    
    _setupTrackingRoutes() {
        // Get tracking information
        this.app.get('/api/tracking/:trackingNumber', async (req, res) => {
            try {
                const { trackingNumber } = req.params;
                const tracking = await this.orderTracker.getTrackingInfo(trackingNumber);
                
                if (!tracking) {
                    return res.status(404).json({
                        success: false,
                        error: 'Tracking information not found'
                    });
                }
                
                res.json({
                    success: true,
                    tracking
                });
                
            } catch (error) {
                logger.error('Get tracking info failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Update tracking status
        this.app.post('/api/tracking/update',
            [
                body('fulfillmentId').notEmpty().withMessage('Fulfillment ID is required'),
                body('status').notEmpty().withMessage('Status is required')
            ],
            async (req, res) => {
                try {
                    const errors = validationResult(req);
                    if (!errors.isEmpty()) {
                        return res.status(400).json({ errors: errors.array() });
                    }
                    
                    const { fulfillmentId, status, trackingNumber, notes } = req.body;
                    
                    await this.orderTracker.updateTrackingStatus({
                        fulfillmentId,
                        status,
                        trackingNumber,
                        notes
                    });
                    
                    res.json({
                        success: true,
                        message: 'Tracking status updated successfully'
                    });
                    
                } catch (error) {
                    logger.error('Update tracking status failed:', error.message);
                    res.status(500).json({
                        success: false,
                        error: error.message
                    });
                }
            }
        );
    }
    
    _setupManagementRoutes() {
        // Get service statistics
        this.app.get('/api/stats', async (req, res) => {
            try {
                const stats = {
                    fulfillment: await this.fulfillmentOrchestrator.getStats(),
                    purchaser: await this.aliExpressPurchaser.getStats(),
                    tracker: await this.orderTracker.getStats(),
                    inventory: await this.inventoryManager.getStats()
                };
                
                res.json({
                    success: true,
                    stats
                });
                
            } catch (error) {
                logger.error('Get stats failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Emergency stop
        this.app.post('/api/emergency-stop', async (req, res) => {
            try {
                await this.fulfillmentOrchestrator.emergencyStop();
                await this.aliExpressPurchaser.emergencyStop();
                
                res.json({
                    success: true,
                    message: 'Emergency stop activated'
                });
                
            } catch (error) {
                logger.error('Emergency stop failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Resume operations
        this.app.post('/api/resume', async (req, res) => {
            try {
                await this.fulfillmentOrchestrator.resume();
                await this.aliExpressPurchaser.resume();
                
                res.json({
                    success: true,
                    message: 'Operations resumed'
                });
                
            } catch (error) {
                logger.error('Resume operations failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
    }
    
    _setupEventHandlers() {
        // Handle fulfillment trigger events from order-intake
        this.eventIntegration.onFulfillmentTrigger(async (eventData) => {
            try {
                logger.info(`🚀 Received fulfillment trigger: ${eventData.orderNumber}`);
                
                await this.fulfillmentOrchestrator.processFulfillmentRequest({
                    orderId: eventData.orderId,
                    orderNumber: eventData.orderNumber,
                    products: eventData.products,
                    shippingAddress: eventData.shippingAddress,
                    priority: eventData.priority
                });
                
            } catch (error) {
                logger.error('Failed to handle fulfillment trigger:', error.message);
            }
        });
        
        // Handle inventory update events
        this.eventIntegration.onInventoryUpdate(async (eventData) => {
            try {
                logger.info(`📦 Received inventory update: ${eventData.productId}`);
                
                await this.inventoryManager.handleInventoryUpdate(eventData);
                
            } catch (error) {
                logger.error('Failed to handle inventory update:', error.message);
            }
        });
    }
    
    _errorHandler(error, req, res, next) {
        logger.error('API Error:', error.message);
        
        res.status(error.status || 500).json({
            success: false,
            error: error.message,
            timestamp: new Date().toISOString()
        });
    }
    
    async start() {
        try {
            await this.initialize();
            
            this.server = this.app.listen(this.port, () => {
                logger.info(`🚀 Fulfillment Engine API running on port ${this.port}`);
                logger.info(`📊 Health check: http://localhost:${this.port}/health`);
                logger.info(`📈 Detailed health: http://localhost:${this.port}/health/detailed`);
            });
            
        } catch (error) {
            logger.error('❌ Failed to start Fulfillment Engine API:', error.message);
            process.exit(1);
        }
    }
    
    async stop() {
        try {
            logger.info('🛑 Shutting down Fulfillment Engine API');
            
            // Cleanup services
            if (this.fulfillmentOrchestrator) {
                await this.fulfillmentOrchestrator.shutdown();
            }
            
            if (this.aliExpressPurchaser) {
                await this.aliExpressPurchaser.shutdown();
            }
            
            if (this.orderTracker) {
                await this.orderTracker.shutdown();
            }
            
            if (this.eventIntegration) {
                await this.eventIntegration.shutdown();
            }
            
            // Close server
            if (this.server) {
                this.server.close();
            }
            
            logger.info('✅ Fulfillment Engine API shutdown complete');
            
        } catch (error) {
            logger.error('❌ Shutdown error:', error.message);
        }
    }
}

// Handle graceful shutdown
process.on('SIGTERM', async () => {
    logger.info('Received SIGTERM, shutting down gracefully');
    await api.stop();
    process.exit(0);
});

process.on('SIGINT', async () => {
    logger.info('Received SIGINT, shutting down gracefully');
    await api.stop();
    process.exit(0);
});

// Start the server if this file is run directly
if (require.main === module) {
    const api = new FulfillmentEngineAPI();
    api.start();
}

module.exports = FulfillmentEngineAPI;