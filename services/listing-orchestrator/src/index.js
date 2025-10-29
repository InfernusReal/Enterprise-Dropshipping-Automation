const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('rate-limiter-flexible');
const winston = require('winston');
const multer = require('multer');
const path = require('path');
require('dotenv').config();

// Import service modules
const ListingGenerator = require('./ListingGenerator');
const ProductAnalyzer = require('./ProductAnalyzer');
const PlatformAdapter = require('./PlatformAdapter');
const AIContentEnhancer = require('./AIContentEnhancer');
const EventIntegration = require('./EventIntegration');
const DarazPublisher = require('./DarazPublisher');

// Import shared components
const { InventoryRepository } = require('../../../shared/json-store/src');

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
        new winston.transports.File({ filename: '../../logs/listing-orchestrator.log' })
    ]
});

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 9008;

// Configure multer for file uploads
const storage = multer.memoryStorage();
const upload = multer({ 
    storage,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('Only image files are allowed'), false);
        }
    }
});

// Rate limiting
const rateLimiter = new rateLimit.RateLimiterMemory({
    keyPrefix: 'listing_orchestrator',
    points: 50, // Number of requests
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
let listingGenerator;
let productAnalyzer;
let platformAdapter;
let aiEnhancer;
let darazPublisher;
let eventClient;
let inventoryRepo;

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        service: 'listing-orchestrator',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        components: {
            listingGenerator: listingGenerator ? listingGenerator.isReady() : false,
            productAnalyzer: productAnalyzer ? productAnalyzer.isReady() : false,
            platformAdapter: platformAdapter ? platformAdapter.isReady() : false,
            aiEnhancer: aiEnhancer ? aiEnhancer.isReady() : false
        }
    });
});

// Manual product conversion endpoint
app.post('/convert/aliexpress-to-daraz', async (req, res) => {
    try {
        const { 
            aliexpressUrl, 
            aliexpressProduct, 
            preferences = {},
            targetMargin = 0.25,
            strategy = 'balanced' 
        } = req.body;
        
        if (!aliexpressUrl && !aliexpressProduct) {
            return res.status(400).json({
                error: 'Missing input',
                message: 'Either aliexpressUrl or aliexpressProduct object is required'
            });
        }
        
        logger.info(`🔄 Converting AliExpress product to Daraz listing`, {
            correlationId: req.correlationId,
            hasUrl: !!aliexpressUrl,
            hasProduct: !!aliexpressProduct
        });
        
        // Step 1: Get product data
        let productData;
        if (aliexpressProduct) {
            productData = aliexpressProduct;
        } else {
            // Scrape from URL
            productData = await productAnalyzer.scrapeProduct(aliexpressUrl);
        }
        
        // Step 2: Analyze product for optimization opportunities
        const analysis = await productAnalyzer.analyzeProduct(productData);
        
        // Step 3: Generate optimized Daraz listing
        const darazListing = await listingGenerator.generateListing(
            productData, 
            'daraz', 
            { 
                targetMargin, 
                strategy, 
                preferences,
                analysis 
            }
        );
        
        // Step 4: Enhance content with AI
        const enhancedListing = await aiEnhancer.enhanceListing(darazListing, analysis);
        
        // Step 5: Validate compliance
        const compliance = await platformAdapter.validateListing(enhancedListing, 'daraz');
        
        // Step 6: Persist listing to inventory
        const listingRecord = {
            id: require('uuid').v4(),
            sourceUrl: aliexpressUrl,
            sourceProduct: {
                id: productData?.id,
                title: productData.title,
                price: productData.price,
                currency: productData.currency
            },
            targetPlatform: 'daraz',
            listing: enhancedListing,
            analysis: analysis,
            compliance: compliance,
            status: 'generated',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            correlationId: req.correlationId
        };
        
        if (inventoryRepo) {
            try {
                await inventoryRepo.append('inventory', listingRecord);
                logger.info(`💾 Listing saved to inventory: ${listingRecord.id}`);
            } catch (error) {
                logger.warn(`⚠️ Failed to save listing to inventory: ${error.message}`);
            }
        }
        
        // Emit event
        if (eventClient) {
            await eventClient.publishListingGenerated({
                listingId: listingRecord.id,
                sourceUrl: aliexpressUrl,
                sourceProduct: productData?.id,
                targetPlatform: 'daraz',
                listing: enhancedListing,
                analysis,
                compliance,
                correlationId: req.correlationId
            });
        }

        // Auto-publish to Daraz if enabled
        let publishResult = null;
        if (preferences.autoPublish && darazPublisher) {
            try {
                logger.info(`🚀 Auto-publishing listing to Daraz: ${listingRecord.id}`);
                
                publishResult = await darazPublisher.publishListing({
                    ...enhancedListing,
                    sku: listingRecord.id,
                    autoPublish: preferences.autoPublish,
                    images: productData.images || []
                });
                
                // Update listing record with Daraz product ID
                if (publishResult.success && inventoryRepo) {
                    listingRecord.darazProductId = publishResult.productId;
                    listingRecord.darazUrl = publishResult.url;
                    listingRecord.publishStatus = publishResult.status;
                    listingRecord.publishedAt = new Date().toISOString();
                    
                    await inventoryRepo.update('inventory', listingRecord.id, listingRecord);
                    logger.info(`✅ Listing published to Daraz: ${publishResult.productId}`);
                }
                
            } catch (publishError) {
                logger.error(`❌ Failed to auto-publish to Daraz: ${publishError.message}`);
                publishResult = {
                    success: false,
                    error: publishError.message
                };
            }
        }

        res.json({
            success: true,
            listingId: listingRecord.id,
            sourceProduct: {
                title: productData.title,
                price: productData.price,
                currency: productData.currency,
                url: aliexpressUrl
            },
            darazListing: enhancedListing,
            analysis: analysis,
            compliance: compliance,
            publishResult: publishResult, // Include publish status
            recommendations: {
                profitMargin: analysis.profitEstimate,
                competitiveness: analysis.marketPosition,
                optimizationSuggestions: analysis.suggestions
            },
            timestamp: new Date().toISOString(),
            saved: !!inventoryRepo
        });
        
    } catch (error) {
        logger.error('❌ Product conversion failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Conversion failed',
            message: error.message,
            correlationId: req.correlationId
        });
    }
});

// Batch conversion endpoint
app.post('/convert/batch', async (req, res) => {
    try {
        const { products, targetPlatform = 'daraz', globalSettings = {} } = req.body;
        
        if (!Array.isArray(products) || products.length === 0) {
            return res.status(400).json({
                error: 'Invalid input',
                message: 'Products array is required and must not be empty'
            });
        }
        
        logger.info(`🔄 Batch converting ${products.length} products to ${targetPlatform}`, {
            correlationId: req.correlationId
        });
        
        const results = [];
        const errors = [];
        
        for (let i = 0; i < products.length; i++) {
            try {
                const product = products[i];
                
                // Analyze product
                const analysis = await productAnalyzer.analyzeProduct(product);
                
                // Generate listing
                const listing = await listingGenerator.generateListing(
                    product, 
                    targetPlatform, 
                    { ...globalSettings, analysis }
                );
                
                // Enhance with AI
                const enhanced = await aiEnhancer.enhanceListing(listing, analysis);
                
                // Validate
                const compliance = await platformAdapter.validateListing(enhanced, targetPlatform);
                
                // Create listing record
                const listingRecord = {
                    id: require('uuid').v4(),
                    sourceProduct: {
                        id: product.id,
                        title: product.title,
                        price: product.price
                    },
                    targetPlatform: targetPlatform,
                    listing: enhanced,
                    analysis: analysis,
                    compliance: compliance,
                    status: 'generated',
                    createdAt: new Date().toISOString(),
                    correlationId: req.correlationId
                };
                
                // Save to inventory
                if (inventoryRepo) {
                    try {
                        await inventoryRepo.append('inventory', listingRecord);
                    } catch (error) {
                        logger.warn(`⚠️ Failed to save batch item ${i}: ${error.message}`);
                    }
                }
                
                results.push({
                    index: i,
                    listingId: listingRecord.id,
                    sourceProductId: product.id,
                    listing: enhanced,
                    analysis: analysis,
                    compliance: compliance,
                    success: true
                });
                
            } catch (error) {
                errors.push({
                    index: i,
                    productId: products[i].id,
                    error: error.message
                });
                
                logger.error(`❌ Batch item ${i} failed`, {
                    error: error.message,
                    correlationId: req.correlationId
                });
            }
        }
        
        const summary = {
            total: products.length,
            successful: results.length,
            failed: errors.length,
            successRate: (results.length / products.length * 100).toFixed(1) + '%'
        };
        
        res.json({
            success: true,
            summary,
            results,
            errors,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Batch conversion failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Batch conversion failed',
            message: error.message
        });
    }
});

// Get listing suggestions endpoint
app.post('/suggestions/listing', async (req, res) => {
    try {
        const { productData, targetPlatform = 'daraz' } = req.body;
        
        if (!productData) {
            return res.status(400).json({
                error: 'Missing product data',
                message: 'Product data is required'
            });
        }
        
        logger.info(`💡 Generating listing suggestions`, {
            correlationId: req.correlationId,
            platform: targetPlatform
        });
        
        // Analyze product
        const analysis = await productAnalyzer.analyzeProduct(productData);
        
        // Get AI suggestions
        const suggestions = await aiEnhancer.generateSuggestions(productData, analysis, targetPlatform);
        
        res.json({
            productId: productData.id,
            targetPlatform,
            suggestions,
            analysis: {
                category: analysis.category,
                marketPosition: analysis.marketPosition,
                profitEstimate: analysis.profitEstimate,
                riskLevel: analysis.riskLevel
            },
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Suggestion generation failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Suggestion generation failed',
            message: error.message
        });
    }
});

// Pricing optimization endpoint
app.post('/optimize/pricing', async (req, res) => {
    try {
        const { productData, targetPlatform = 'daraz', strategy = 'balanced' } = req.body;
        
        if (!productData || !productData.price) {
            return res.status(400).json({
                error: 'Invalid input',
                message: 'Product data with price is required'
            });
        }
        
        logger.info(`💰 Optimizing pricing for product`, {
            correlationId: req.correlationId,
            strategy
        });
        
        // Get pricing recommendation from pricing-ml service
        const pricingResponse = await fetch('http://localhost:8002/price/recommend', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                product_id: productData.id,
                source_price: productData.price,
                category: productData.category || 'general',
                urgency: 'normal'
            })
        });
        
        if (!pricingResponse.ok) {
            throw new Error('Pricing service unavailable');
        }
        
        const pricingData = await pricingResponse.json();
        
        // Add platform-specific adjustments
        const platformAdjusted = await platformAdapter.adjustPricing(pricingData, targetPlatform);
        
        res.json({
            productId: productData.id,
            originalPrice: productData.price,
            recommendedPrice: platformAdjusted.recommended_price,
            margin: platformAdjusted.margin_percentage,
            confidence: platformAdjusted.confidence_score,
            strategy: platformAdjusted.strategy,
            reasoning: platformAdjusted.reasoning,
            platformAdjustments: platformAdjusted.adjustments,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Pricing optimization failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Pricing optimization failed',
            message: error.message
        });
    }
});

// Content enhancement endpoint
app.post('/enhance/content', async (req, res) => {
    try {
        const { content, contentType = 'description', targetPlatform = 'daraz' } = req.body;
        
        if (!content) {
            return res.status(400).json({
                error: 'Missing content',
                message: 'Content to enhance is required'
            });
        }
        
        logger.info(`✨ Enhancing content (${contentType})`, {
            correlationId: req.correlationId,
            contentLength: content.length
        });
        
        const enhanced = await aiEnhancer.enhanceContent(content, contentType, targetPlatform);
        
        res.json({
            originalContent: content,
            enhancedContent: enhanced.content,
            improvements: enhanced.improvements,
            qualityScore: enhanced.qualityScore,
            suggestions: enhanced.suggestions,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Content enhancement failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Content enhancement failed',
            message: error.message
        });
    }
});

// Image optimization endpoint
app.post('/optimize/images', upload.array('images', 10), async (req, res) => {
    try {
        const { targetPlatform = 'daraz', imageUrls = [] } = req.body;
        const uploadedFiles = req.files || [];
        
        if (uploadedFiles.length === 0 && imageUrls.length === 0) {
            return res.status(400).json({
                error: 'No images provided',
                message: 'Upload images or provide image URLs'
            });
        }
        
        logger.info(`🖼️ Optimizing ${uploadedFiles.length + imageUrls.length} images`, {
            correlationId: req.correlationId,
            platform: targetPlatform
        });
        
        const optimizedImages = await platformAdapter.optimizeImages(
            uploadedFiles, 
            imageUrls, 
            targetPlatform
        );
        
        res.json({
            optimizedImages,
            platform: targetPlatform,
            totalProcessed: optimizedImages.length,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        logger.error('❌ Image optimization failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Image optimization failed',
            message: error.message
        });
    }
});

// Platform configuration endpoints
app.get('/platforms', async (req, res) => {
    try {
        const platforms = await platformAdapter.getSupportedPlatforms();
        res.json(platforms);
        
    } catch (error) {
        logger.error('❌ Platform list retrieval failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Platform retrieval failed',
            message: error.message
        });
    }
});

app.get('/platforms/:platform/requirements', async (req, res) => {
    try {
        const { platform } = req.params;
        const requirements = await platformAdapter.getPlatformRequirements(platform);
        
        if (!requirements) {
            return res.status(404).json({
                error: 'Platform not found',
                message: `Platform '${platform}' is not supported`
            });
        }
        
        res.json(requirements);
        
    } catch (error) {
        logger.error('❌ Platform requirements retrieval failed', {
            error: error.message,
            correlationId: req.correlationId
        });
        
        res.status(500).json({
            error: 'Requirements retrieval failed',
            message: error.message
        });
    }
});

// Analytics endpoint
app.get('/analytics/summary', async (req, res) => {
    try {
        const analytics = await listingGenerator.getAnalytics();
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
    if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
                error: 'File too large',
                message: 'Image files must be smaller than 10MB'
            });
        }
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

// Graceful shutdown
process.on('SIGTERM', async () => {
    logger.info('🛑 Received SIGTERM, shutting down gracefully');
    
    if (darazPublisher) {
        await darazPublisher.close();
    }
    
    if (eventClient) {
        await eventClient.disconnect();
    }
    
    process.exit(0);
});

// Initialize and start server
async function startServer() {
    try {
        logger.info('🚀 Starting Listing Orchestrator Service');
        
        // Initialize core components
        listingGenerator = new ListingGenerator();
        await listingGenerator.initialize();
        
        productAnalyzer = new ProductAnalyzer();
        await productAnalyzer.initialize();
        
        platformAdapter = new PlatformAdapter();
        await platformAdapter.initialize();
        
        aiEnhancer = new AIContentEnhancer();
        await aiEnhancer.initialize();
        
        // Initialize Daraz Publisher for auto-publishing
        darazPublisher = new DarazPublisher();
        await darazPublisher.initialize();
        
        // Initialize inventory repository (JSON-backed)
        inventoryRepo = new InventoryRepository();
        
        // Initialize event integration
        eventClient = new EventIntegration({
            eventBusType: process.env.EVENT_BUS_TYPE || 'memory',
            kafkaBroker: process.env.KAFKA_BROKER,
            rabbitmqUrl: process.env.RABBITMQ_URL
        });
        await eventClient.connect();
        
        // Start HTTP server
        app.listen(PORT, () => {
            logger.info(`✅ Listing Orchestrator Service running on port ${PORT}`);
            logger.info(`📚 API Documentation: http://localhost:${PORT}/health`);
        });
        
    } catch (error) {
        logger.error('💥 Failed to start server', { error: error.message });
        process.exit(1);
    }
}

// Start the server
startServer();



