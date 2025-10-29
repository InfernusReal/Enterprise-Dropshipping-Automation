const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('rate-limiter-flexible');
const winston = require('winston');
const cron = require('node-cron');
const path = require('path');
require('dotenv').config();

// Import service modules
const OrderMonitor = require('./OrderMonitor');
const DarazScraper = require('./DarazScraper');
const OrderProcessor = require('./OrderProcessor');
const FraudDetector = require('./FraudDetector');
const EventIntegration = require('./EventIntegration');

// Import shared components
const { OrderRepository } = require('../../../shared/json-store/src');

// Configure logger
const logger = winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.errors({ stack: true }),
        winston.format.colorize(),
        winston.format.printf(({ timestamp, level, message, stack }) => {
            return `${timestamp} [${level}] ${message}${stack ? '\n' + stack : ''}`;
        })
    ),
    transports: [
        new winston.transports.Console(),
        new winston.transports.File({ filename: '../../logs/order-intake.log' })
    ]
});

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 9002;

// Security middleware
app.use(helmet());
const defaultOrigins = ['http://localhost:3000', 'http://localhost:5173'];

app.use(cors({
    origin: process.env.ALLOWED_ORIGINS
        ? process.env.ALLOWED_ORIGINS.split(',').map(origin => origin.trim())
        : defaultOrigins,
    credentials: true
}));

// Rate limiting
const rateLimiter = new rateLimit.RateLimiterMemory({
    keyGenerator: (req) => req.ip,
    points: 100, // requests
    duration: 60, // per 60 seconds
});

app.use(async (req, res, next) => {
    try {
        await rateLimiter.consume(req.ip);
        next();
    } catch (rejRes) {
        res.status(429).json({ error: 'Too many requests' });
    }
});

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging middleware
app.use((req, res, next) => {
    const correlationId = req.headers['x-correlation-id'] || require('uuid').v4();
    req.correlationId = correlationId;
    res.setHeader('x-correlation-id', correlationId);
    
    logger.info(`📥 ${req.method} ${req.path}`, {
        correlationId,
        ip: req.ip,
        userAgent: req.get('User-Agent')
    });
    
    next();
});

// Global instances
let orderMonitor;
let darazScraper;
let orderProcessor;
let fraudDetector;
let eventClient;
let orderRepo;

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        service: 'order-intake',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        components: {
            orderMonitor: orderMonitor ? orderMonitor.isRunning() : false,
            darazScraper: darazScraper ? darazScraper.isReady() : false,
            orderProcessor: orderProcessor ? orderProcessor.isReady() : false,
            fraudDetector: fraudDetector ? fraudDetector.isReady() : false
        }
    });
});

// Webhook endpoint for Daraz order notifications
app.post('/webhook/daraz/orders', async (req, res) => {
    try {
        logger.info('📦 Received Daraz order webhook', {
            correlationId: req.correlationId,
            payload: req.body
        });
        
        // Validate webhook signature if configured
        if (process.env.DARAZ_WEBHOOK_SECRET) {
            const signature = req.headers['x-daraz-signature'];
            if (!signature || !validateWebhookSignature(req.body, signature)) {
                return res.status(401).json({ error: 'Invalid webhook signature' });
            }
        }
        
        // Process the order
        const processedOrder = await orderProcessor.processWebhookOrder(req.body);
        
        res.json({
            success: true,
            orderId: processedOrder.id,
            status: processedOrder.status,
            correlationId: req.correlationId
        });
        
    } catch (error) {
        logger.error('❌ Webhook processing failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Webhook processing failed',
            message: error.message,
            correlationId: req.correlationId
        });
    }
});

app.post('/dev/orders/sample', async (req, res) => {
    if (process.env.NODE_ENV === 'production') {
        return res.status(403).json({
            success: false,
            error: 'Sample order endpoint is disabled in production'
        });
    }

    try {
        const sample = req.body || {};
        const now = new Date();
        const amount = Number(sample.amount || 2499);

        const orderPayload = {
            id: sample.orderNumber || `DRZ-DEMO-${now.getTime()}`,
            orderNumber: sample.orderNumber || `DRZ-DEMO-${now.getTime()}`,
            orderDate: sample.orderDate || now.toISOString(),
            status: sample.status || 'pending',
            amount,
            currency: sample.currency || 'PKR',
            customer: {
                info: `${sample.customerName || 'Demo Customer'} / ${sample.customerPhone || '+92-300-0000000'}`,
                shippingAddress: sample.address || '123 Demo Street, Karachi, Pakistan'
            },
            products: (Array.isArray(sample.products) && sample.products.length
                ? sample.products
                : [
                    {
                        name: 'Automation Demo Product',
                        sku: 'DEMO-SKU',
                        price: String(amount),
                        quantity: 1
                    }
                ]).map((item) => ({
                    name: item.name || 'Unnamed product',
                    sku: item.sku || '',
                    price: item.price || String(amount),
                    quantity: item.quantity || 1
                })),
            shipping: {
                info: `${sample.customerName || 'Demo Customer'} / ${sample.customerPhone || '+92-300-0000000'}`,
                address: sample.address || '123 Demo Street, Karachi, Pakistan'
            },
            source: 'daraz',
            scrapedAt: now.toISOString()
        };

        const result = await orderProcessor.processOrder(orderPayload);

        res.status(result.status === 'processed' ? 200 : 400).json({
            success: result.status === 'processed',
            result
        });
    } catch (error) {
        logger.error('💥 Sample order creation failed', {
            error: error.message,
            correlationId: req.correlationId
        });

        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Manual order processing endpoint
app.post('/orders/process', async (req, res) => {
    try {
        const { orderData, source = 'manual' } = req.body;
        
        if (!orderData) {
            return res.status(400).json({
                error: 'Order data is required'
            });
        }
        
        logger.info(`📋 Processing manual order`, {
            correlationId: req.correlationId,
            source
        });
        
        const processedOrder = await orderProcessor.processOrder(orderData, source);
        
        res.json({
            success: true,
            order: processedOrder,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Manual order processing failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Order processing failed',
            message: error.message
        });
    }
});

// Force scrape Daraz seller center
app.post('/scrape/orders', async (req, res) => {
    try {
        const { dateRange, filters } = req.body;
        
        logger.info(`🕷️ Manual Daraz scrape requested`, {
            correlationId: req.correlationId,
            dateRange,
            filters
        });
        
        const scrapedOrders = await darazScraper.scrapeOrders({
            dateRange,
            filters,
            correlationId: req.correlationId
        });
        
        res.json({
            success: true,
            ordersFound: scrapedOrders.length,
            orders: scrapedOrders,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Manual scraping failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Scraping failed',
            message: error.message
        });
    }
});

// Get order status
app.get('/orders/:orderId', async (req, res) => {
    try {
        const { orderId } = req.params;
        
        const order = await orderRepo.getById(orderId);
        
        if (!order) {
            return res.status(404).json({
                error: 'Order not found'
            });
        }
        
        res.json({
            success: true,
            order: order
        });
        
    } catch (error) {
        logger.error('❌ Order retrieval failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Order retrieval failed',
            message: error.message
        });
    }
});

// Get pending orders
app.get('/orders/status/pending', async (req, res) => {
    try {
        const pendingOrders = await orderRepo.findByStatus('PENDING_ROUTING');
        
        res.json({
            success: true,
            count: pendingOrders.length,
            orders: pendingOrders
        });
        
    } catch (error) {
        logger.error('❌ Pending orders retrieval failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Failed to retrieve pending orders',
            message: error.message
        });
    }
});

// Get monitoring statistics
app.get('/stats/monitoring', async (req, res) => {
    try {
        const stats = {
            monitoring: orderMonitor ? await orderMonitor.getStats() : null,
            processing: orderProcessor ? await orderProcessor.getStats() : null,
            fraud: fraudDetector ? await fraudDetector.getStats() : null,
            uptime: process.uptime(),
            timestamp: new Date().toISOString()
        };
        
        res.json({
            success: true,
            stats: stats
        });
        
    } catch (error) {
        logger.error('❌ Stats retrieval failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Stats retrieval failed',
            message: error.message
        });
    }
});

// Fraud review endpoint
app.post('/orders/:orderId/review', async (req, res) => {
    try {
        const { orderId } = req.params;
        const { action, notes } = req.body; // action: 'approve' | 'reject' | 'investigate'
        
        if (!['approve', 'reject', 'investigate'].includes(action)) {
            return res.status(400).json({
                error: 'Invalid action. Must be approve, reject, or investigate'
            });
        }
        
        const reviewResult = await fraudDetector.reviewOrder(orderId, action, notes);
        
        res.json({
            success: true,
            orderId: orderId,
            action: action,
            result: reviewResult
        });
        
    } catch (error) {
        logger.error('❌ Fraud review failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Fraud review failed',
            message: error.message
        });
    }
});

// Error handling middleware
app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed') {
        return res.status(400).json({
            error: 'Invalid JSON payload',
            correlationId: req.correlationId
        });
    }
    
    if (error.type === 'entity.too.large') {
        return res.status(413).json({
            error: 'Payload too large',
            correlationId: req.correlationId
        });
    }
    
    logger.error('💥 Unhandled error', {
        error: error.message,
        stack: error.stack,
        correlationId: req.correlationId
    });
    
    res.status(500).json({
        error: 'Internal server error',
        message: 'An unexpected error occurred',
        correlationId: req.correlationId
    });
});

// 404 handler
app.use('*', (req, res) => {
    res.status(404).json({
        error: 'Not found',
        message: `Endpoint ${req.method} ${req.originalUrl} not found`
    });
});

// Utility functions
function validateWebhookSignature(payload, signature) {
    const crypto = require('crypto');
    const expectedSignature = crypto
        .createHmac('sha256', process.env.DARAZ_WEBHOOK_SECRET)
        .update(JSON.stringify(payload))
        .digest('hex');
    
    return signature === `sha256=${expectedSignature}`;
}

// Graceful shutdown
process.on('SIGTERM', async () => {
    logger.info('🛑 Received SIGTERM, shutting down gracefully');
    
    if (orderMonitor) {
        await orderMonitor.stop();
    }
    
    if (eventClient) {
        await eventClient.cleanup();
    }
    
    process.exit(0);
});

// Initialize and start server
async function startServer() {
    try {
        logger.info('🚀 Starting Order Intake Service');
        
        // Initialize order repository
        orderRepo = new OrderRepository();
        
        // Initialize core components
        darazScraper = new DarazScraper();
        await darazScraper.initialize();
        
        orderProcessor = new OrderProcessor();
        // OrderProcessor doesn't need initialize() - it's ready after construction
        
        fraudDetector = new FraudDetector();
        // FraudDetector doesn't need initialize() - it's ready after construction
        
        // Initialize event integration
        eventClient = new EventIntegration({
            eventBusType: process.env.EVENT_BUS_TYPE || 'memory',
            kafkaBroker: process.env.KAFKA_BROKER,
            rabbitmqUrl: process.env.RABBITMQ_URL
        });
        await eventClient.connect();
        
        // Initialize order monitor with cron scheduling
        orderMonitor = new OrderMonitor(darazScraper, orderProcessor, eventClient);
        await orderMonitor.initialize();
        
        // Set up scheduled monitoring (every 5 minutes)
        cron.schedule('*/5 * * * *', async () => {
            try {
                await orderMonitor.checkForNewOrders();
            } catch (error) {
                logger.error('❌ Scheduled order check failed:', error.message);
            }
        });
        
        // Start HTTP server
        const server = app.listen(PORT, () => {
            logger.info(`✅ Order Intake Service running on port ${PORT}`);
            logger.info(`📚 API Documentation: http://localhost:${PORT}/health`);
        });
        
        server.on('error', (error) => {
            logger.error('💥 Server listen error:', error);
            throw error;
        });
        
    } catch (error) {
        logger.error('💥 Failed to start server', { 
            error: error.message, 
            stack: error.stack,
            code: error.code,
            port: PORT
        });
        process.exit(1);
    }
}

// Start the server
startServer();
