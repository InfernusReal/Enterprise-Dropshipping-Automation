const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('rate-limiter-flexible');
const winston = require('winston');
const path = require('path');
require('dotenv').config();

// Import service modules
const ComplianceEngine = require('./ComplianceEngine');
const ContentFilter = require('./ContentFilter');
const PolicyValidator = require('./PolicyValidator');
const EventIntegration = require('./EventIntegration');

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
        new winston.transports.File({ filename: '../../logs/compliance-guard.log' })
    ]
});

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 9007;

// Rate limiting
const rateLimiter = new rateLimit.RateLimiterMemory({
    keyPrefix: 'compliance_guard',
    points: 100, // Number of requests
    duration: 60, // Per 60 seconds
});

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting middleware
app.use(async (req, res, next) => {
    try {
        await rateLimiter.consume(req.ip);
        next();
    } catch (rejRes) {
        res.status(429).json({
            error: 'Too many requests',
            message: 'Rate limit exceeded',
            retryAfter: Math.round(rejRes.msBeforeNext / 1000)
        });
    }
});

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
let complianceEngine;
let contentFilter;
let policyValidator;
let eventClient;

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        service: 'compliance-guard',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        components: {
            complianceEngine: complianceEngine ? complianceEngine.isReady() : false,
            contentFilter: contentFilter ? contentFilter.isReady() : false,
            policyValidator: policyValidator ? policyValidator.isReady() : false
        }
    });
});

// Content validation endpoints
app.post('/validate/product', async (req, res) => {
    try {
        const { product } = req.body;
        
        if (!product) {
            return res.status(400).json({
                error: 'Missing product data',
                message: 'Product object is required'
            });
        }
        
        logger.info(`🔍 Validating product: ${product.id || 'unknown'}`, {
            correlationId: req.correlationId
        });
        
        // Run comprehensive compliance checks
        const results = await complianceEngine.validateProduct(product);
        
        // Emit validation event (non-blocking)
        if (eventClient) {
            try {
                await eventClient.publish('compliance.product_validated', {
                    productId: product.id,
                    results,
                    correlationId: req.correlationId
                });
            } catch (publishError) {
                logger.warn('�s��,? Failed to publish compliance event', {
                    error: publishError.message,
                    correlationId: req.correlationId
                });
            }
        }
        
        res.json({
            success: true,
            productId: product.id,
            valid: results.overall.valid,
            score: results.overall.score,
            results,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Product validation failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Validation failed',
            message: error.message
        });
    }
});

app.post('/validate/content', async (req, res) => {
    try {
        const { content, type = 'general' } = req.body;
        
        if (!content) {
            return res.status(400).json({
                error: 'Missing content',
                message: 'Content is required for validation'
            });
        }
        
        logger.info(`📝 Validating content (${type})`, {
            correlationId: req.correlationId,
            contentLength: content.length
        });
        
        const results = await contentFilter.validateContent(content, type);
        
        res.json({
            valid: results.valid,
            score: results.score,
            issues: results.issues,
            suggestions: results.suggestions,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Content validation failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Content validation failed',
            message: error.message
        });
    }
});

app.post('/validate/listing', async (req, res) => {
    try {
        const { listing } = req.body;
        
        if (!listing) {
            return res.status(400).json({
                error: 'Missing listing data',
                message: 'Listing object is required'
            });
        }
        
        logger.info(`🏪 Validating listing: ${listing.title || 'unknown'}`, {
            correlationId: req.correlationId
        });
        
        const results = await policyValidator.validateListing(listing);
        
        res.json({
            listingId: listing.id,
            valid: results.valid,
            compliance: results.compliance,
            warnings: results.warnings,
            blockers: results.blockers,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Listing validation failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Listing validation failed',
            message: error.message
        });
    }
});

// Bulk validation endpoints
app.post('/validate/bulk/products', async (req, res) => {
    try {
        const { products } = req.body;
        
        if (!Array.isArray(products)) {
            return res.status(400).json({
                error: 'Invalid input',
                message: 'Products must be an array'
            });
        }
        
        logger.info(`🔄 Bulk validating ${products.length} products`, {
            correlationId: req.correlationId
        });
        
        const results = await Promise.all(
            products.map(async (product, index) => {
                try {
                    const validation = await complianceEngine.validateProduct(product);
                    return {
                        index,
                        productId: product.id,
                        valid: validation.overall.valid,
                        score: validation.overall.score,
                        issues: validation.overall.issues || []
                    };
                } catch (error) {
                    return {
                        index,
                        productId: product.id,
                        valid: false,
                        error: error.message
                    };
                }
            })
        );
        
        const summary = {
            total: products.length,
            valid: results.filter(r => r.valid).length,
            invalid: results.filter(r => !r.valid).length,
            errors: results.filter(r => r.error).length
        };
        
        res.json({
            summary,
            results,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Bulk validation failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Bulk validation failed',
            message: error.message
        });
    }
});

// Policy management endpoints
app.get('/policies', async (req, res) => {
    try {
        const policies = await policyValidator.getAllPolicies();
        res.json(policies);
        
    } catch (error) {
        logger.error('❌ Policy retrieval failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Policy retrieval failed',
            message: error.message
        });
    }
});

app.get('/policies/:platform', async (req, res) => {
    try {
        const { platform } = req.params;
        const policies = await policyValidator.getPolicySet(platform);
        
        if (!policies) {
            return res.status(404).json({
                error: 'Platform not found',
                message: `No policies found for platform: ${platform}`
            });
        }
        
        res.json(policies);
        
    } catch (error) {
        logger.error('❌ Platform policy retrieval failed', {
            error: error.message,
            platform: req.params.platform,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Platform policy retrieval failed',
            message: error.message
        });
    }
});

// Analytics endpoints
app.get('/analytics/summary', async (req, res) => {
    try {
        const analytics = await complianceEngine.getAnalytics();
        res.json(analytics);
        
    } catch (error) {
        logger.error('❌ Analytics retrieval failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Analytics retrieval failed',
            message: error.message
        });
    }
});

// Error handling middleware
app.use((error, req, res, next) => {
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

// Graceful shutdown
process.on('SIGTERM', async () => {
    logger.info('🛑 Received SIGTERM, shutting down gracefully');
    
    if (eventClient) {
        await eventClient.disconnect();
    }
    
    process.exit(0);
});

// Initialize and start server
async function startServer() {
    try {
        logger.info('🚀 Starting Compliance Guard Service');
        
        // Initialize core components
        complianceEngine = new ComplianceEngine();
        await complianceEngine.initialize();
        
        contentFilter = new ContentFilter();
        await contentFilter.initialize();
        
        policyValidator = new PolicyValidator();
        await policyValidator.initialize();
        
        // Initialize event integration
        eventClient = new EventIntegration(complianceEngine, contentFilter, policyValidator);
        await eventClient.initialize();
        
        // Subscribe to relevant events
        await eventClient.subscribe('product.scraped', async (eventData) => {
            try {
                logger.info(`📦 Auto-validating scraped product: ${eventData.productId}`);
                const results = await complianceEngine.validateProduct(eventData.product);
                
                await eventClient.publish('compliance.auto_validated', {
                    productId: eventData.productId,
                    results,
                    autoGenerated: true
                });
            } catch (error) {
                logger.error('❌ Auto-validation failed', { error: error.message });
            }
        });
        
        // Start HTTP server
        app.listen(PORT, () => {
            logger.info(`✅ Compliance Guard Service running on port ${PORT}`);
            logger.info(`📚 API Documentation: http://localhost:${PORT}/health`);
        });
        
    } catch (error) {
        logger.error('💥 Failed to start server', { error: error.message });
        process.exit(1);
    }
}

// Start the server
startServer();


