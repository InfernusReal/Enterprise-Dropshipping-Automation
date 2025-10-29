const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { body, query, validationResult } = require('express-validator');
const winston = require('winston');
const cron = require('node-cron');

// Import core modules
const { JsonStore } = require('../../../shared/json-store/src');
const AnalyticsEngine = require('./AnalyticsEngine');
const ProfitTracker = require('./ProfitTracker');
const PerformanceMonitor = require('./PerformanceMonitor');
const ReportGenerator = require('./ReportGenerator');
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
        new winston.transports.File({ filename: '../../../logs/analytics-api.log' })
    ]
});

class AnalyticsAPI {
    constructor() {
        this.app = express();
        this.port = process.env.PORT || 9004;
        this.jsonStore = null;
        this.analyticsEngine = null;
        this.profitTracker = null;
        this.performanceMonitor = null;
        this.reportGenerator = null;
        this.eventIntegration = null;
        
        this._setupMiddleware();
        this._setupRoutes();
        this._setupScheduledJobs();
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Analytics API');
            
            // Initialize JSON Store
            this.jsonStore = new JsonStore(
                process.env.JSON_STORE_PATH || '../../../data/analytics.json',
                null,
                {
                    encryptionKey: process.env.JSON_STORE_ENCRYPTION_KEY,
                    backupDir: '../../../data/backups'
                }
            );
            
            // Initialize core services
            this.analyticsEngine = new AnalyticsEngine(this.jsonStore);
            this.profitTracker = new ProfitTracker(this.jsonStore);
            this.performanceMonitor = new PerformanceMonitor(this.jsonStore);
            this.reportGenerator = new ReportGenerator(this.jsonStore);
            this.eventIntegration = new EventIntegration();
            
            // Initialize event integration
            await this.eventIntegration.initialize();
            
            // Setup event handlers
            this._setupEventHandlers();
            
            logger.info('✅ Analytics API initialized successfully');
            
        } catch (error) {
            logger.error('❌ Analytics API initialization failed:', error.message);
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
            max: 200, // Limit each IP to 200 requests per windowMs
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
                service: 'analytics-api',
                timestamp: new Date().toISOString(),
                uptime: process.uptime()
            });
        });
        
        // Detailed health check
        this.app.get('/health/detailed', async (req, res) => {
            try {
                const health = {
                    status: 'healthy',
                    service: 'analytics-api',
                    timestamp: new Date().toISOString(),
                    uptime: process.uptime(),
                    components: {
                        analytics: this.analyticsEngine ? await this.analyticsEngine.getHealth() : 'not_initialized',
                        profits: this.profitTracker ? await this.profitTracker.getHealth() : 'not_initialized',
                        performance: this.performanceMonitor ? await this.performanceMonitor.getHealth() : 'not_initialized',
                        reports: this.reportGenerator ? await this.reportGenerator.getHealth() : 'not_initialized',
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
        
        // Analytics routes
        this._setupAnalyticsRoutes();
        this._setupProfitRoutes();
        this._setupPerformanceRoutes();
        this._setupReportRoutes();
        this._setupDashboardRoutes();
        
        // Error handling
        this.app.use(this._errorHandler.bind(this));
    }
    
    _setupAnalyticsRoutes() {
        // Get overview analytics
        this.app.get('/api/analytics/overview', async (req, res) => {
            try {
                const { period = '30d' } = req.query;
                const overview = await this.analyticsEngine.getOverview(period);
                
                res.json({
                    success: true,
                    data: overview
                });
                
            } catch (error) {
                logger.error('Overview analytics failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Get sales analytics
        this.app.get('/api/analytics/sales',
            [
                query('startDate').optional().isISO8601(),
                query('endDate').optional().isISO8601(),
                query('groupBy').optional().isIn(['day', 'week', 'month'])
            ],
            async (req, res) => {
                try {
                    const errors = validationResult(req);
                    if (!errors.isEmpty()) {
                        return res.status(400).json({ errors: errors.array() });
                    }
                    
                    const { startDate, endDate, groupBy = 'day' } = req.query;
                    const salesData = await this.analyticsEngine.getSalesAnalytics({
                        startDate,
                        endDate,
                        groupBy
                    });
                    
                    res.json({
                        success: true,
                        data: salesData
                    });
                    
                } catch (error) {
                    logger.error('Sales analytics failed:', error.message);
                    res.status(500).json({
                        success: false,
                        error: error.message
                    });
                }
            }
        );
        
        // Get product performance analytics
        this.app.get('/api/analytics/products', async (req, res) => {
            try {
                const { limit = 50, sortBy = 'profit', period = '30d' } = req.query;
                const productAnalytics = await this.analyticsEngine.getProductAnalytics({
                    limit: parseInt(limit),
                    sortBy,
                    period
                });
                
                res.json({
                    success: true,
                    data: productAnalytics
                });
                
            } catch (error) {
                logger.error('Product analytics failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Get customer analytics
        this.app.get('/api/analytics/customers', async (req, res) => {
            try {
                const { period = '30d' } = req.query;
                const customerAnalytics = await this.analyticsEngine.getCustomerAnalytics(period);
                
                res.json({
                    success: true,
                    data: customerAnalytics
                });
                
            } catch (error) {
                logger.error('Customer analytics failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
    }
    
    _setupProfitRoutes() {
        // Get profit summary
        this.app.get('/api/profits/summary', async (req, res) => {
            try {
                const { period = '30d' } = req.query;
                const profitSummary = await this.profitTracker.getProfitSummary(period);
                
                res.json({
                    success: true,
                    data: profitSummary
                });
                
            } catch (error) {
                logger.error('Profit summary failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Get profit trends
        this.app.get('/api/profits/trends', async (req, res) => {
            try {
                const { period = '30d', groupBy = 'day' } = req.query;
                const trends = await this.profitTracker.getProfitTrends(period, groupBy);
                
                res.json({
                    success: true,
                    data: trends
                });
                
            } catch (error) {
                logger.error('Profit trends failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Get profit by product
        this.app.get('/api/profits/products', async (req, res) => {
            try {
                const { limit = 20, period = '30d' } = req.query;
                const productProfits = await this.profitTracker.getProductProfits(period, parseInt(limit));
                
                res.json({
                    success: true,
                    data: productProfits
                });
                
            } catch (error) {
                logger.error('Product profits failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Get cost breakdown
        this.app.get('/api/profits/costs', async (req, res) => {
            try {
                const { period = '30d' } = req.query;
                const costBreakdown = await this.profitTracker.getCostBreakdown(period);
                
                res.json({
                    success: true,
                    data: costBreakdown
                });
                
            } catch (error) {
                logger.error('Cost breakdown failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
    }
    
    _setupPerformanceRoutes() {
        // Get performance metrics
        this.app.get('/api/performance/metrics', async (req, res) => {
            try {
                const { period = '24h' } = req.query;
                const metrics = await this.performanceMonitor.getPerformanceMetrics(period);
                
                res.json({
                    success: true,
                    data: metrics
                });
                
            } catch (error) {
                logger.error('Performance metrics failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Get service performance
        this.app.get('/api/performance/services', async (req, res) => {
            try {
                const servicePerformance = await this.performanceMonitor.getServicePerformance();
                
                res.json({
                    success: true,
                    data: servicePerformance
                });
                
            } catch (error) {
                logger.error('Service performance failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Get automation efficiency
        this.app.get('/api/performance/automation', async (req, res) => {
            try {
                const { period = '7d' } = req.query;
                const efficiency = await this.performanceMonitor.getAutomationEfficiency(period);
                
                res.json({
                    success: true,
                    data: efficiency
                });
                
            } catch (error) {
                logger.error('Automation efficiency failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
    }
    
    _setupReportRoutes() {
        // Generate report
        this.app.post('/api/reports/generate',
            [
                body('reportType').isIn(['daily', 'weekly', 'monthly', 'custom']),
                body('format').optional().isIn(['json', 'pdf', 'excel']),
                body('startDate').optional().isISO8601(),
                body('endDate').optional().isISO8601()
            ],
            async (req, res) => {
                try {
                    const errors = validationResult(req);
                    if (!errors.isEmpty()) {
                        return res.status(400).json({ errors: errors.array() });
                    }
                    
                    const { reportType, format = 'json', startDate, endDate, email } = req.body;
                    
                    const report = await this.reportGenerator.generateReport({
                        reportType,
                        format,
                        startDate,
                        endDate,
                        email
                    });
                    
                    if (format === 'json') {
                        res.json({
                            success: true,
                            data: report
                        });
                    } else {
                        res.setHeader('Content-Type', report.mimeType);
                        res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
                        res.send(report.data);
                    }
                    
                } catch (error) {
                    logger.error('Report generation failed:', error.message);
                    res.status(500).json({
                        success: false,
                        error: error.message
                    });
                }
            }
        );
        
        // Get report history
        this.app.get('/api/reports/history', async (req, res) => {
            try {
                const { limit = 50 } = req.query;
                const history = await this.reportGenerator.getReportHistory(parseInt(limit));
                
                res.json({
                    success: true,
                    data: history
                });
                
            } catch (error) {
                logger.error('Report history failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Schedule report
        this.app.post('/api/reports/schedule',
            [
                body('reportType').isIn(['daily', 'weekly', 'monthly']),
                body('frequency').isIn(['daily', 'weekly', 'monthly']),
                body('email').isEmail(),
                body('format').optional().isIn(['pdf', 'excel'])
            ],
            async (req, res) => {
                try {
                    const errors = validationResult(req);
                    if (!errors.isEmpty()) {
                        return res.status(400).json({ errors: errors.array() });
                    }
                    
                    const { reportType, frequency, email, format = 'pdf' } = req.body;
                    
                    const schedule = await this.reportGenerator.scheduleReport({
                        reportType,
                        frequency,
                        email,
                        format
                    });
                    
                    res.json({
                        success: true,
                        data: schedule
                    });
                    
                } catch (error) {
                    logger.error('Report scheduling failed:', error.message);
                    res.status(500).json({
                        success: false,
                        error: error.message
                    });
                }
            }
        );
    }
    
    _setupDashboardRoutes() {
        // Get dashboard data
        this.app.get('/api/dashboard', async (req, res) => {
            try {
                const dashboard = {
                    overview: await this.analyticsEngine.getOverview('30d'),
                    profits: await this.profitTracker.getProfitSummary('30d'),
                    performance: await this.performanceMonitor.getPerformanceMetrics('24h'),
                    recentActivity: await this.analyticsEngine.getRecentActivity(),
                    alerts: await this.performanceMonitor.getActiveAlerts()
                };
                
                res.json({
                    success: true,
                    data: dashboard
                });
                
            } catch (error) {
                logger.error('Dashboard data failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
        
        // Get real-time metrics
        this.app.get('/api/dashboard/realtime', async (req, res) => {
            try {
                const realtime = await this.performanceMonitor.getRealTimeMetrics();
                
                res.json({
                    success: true,
                    data: realtime
                });
                
            } catch (error) {
                logger.error('Real-time metrics failed:', error.message);
                res.status(500).json({
                    success: false,
                    error: error.message
                });
            }
        });
    }
    
    _setupEventHandlers() {
        // Handle order events
        this.eventIntegration.onOrderReceived(async (eventData) => {
            try {
                await this.analyticsEngine.processOrderEvent(eventData);
                await this.profitTracker.trackOrderRevenue(eventData);
                await this.performanceMonitor.recordOrderActivity(eventData);
            } catch (error) {
                logger.error('Failed to handle order received event:', error.message);
            }
        });
        
        // Handle fulfillment events
        this.eventIntegration.onFulfillmentCompleted(async (eventData) => {
            try {
                await this.profitTracker.trackFulfillmentCosts(eventData);
                await this.performanceMonitor.recordFulfillmentMetrics(eventData);
            } catch (error) {
                logger.error('Failed to handle fulfillment completed event:', error.message);
            }
        });
        
        // Handle other business events
        this.eventIntegration.onInventoryUpdate(async (eventData) => {
            try {
                await this.analyticsEngine.processInventoryEvent(eventData);
            } catch (error) {
                logger.error('Failed to handle inventory update event:', error.message);
            }
        });
    }
    
    _setupScheduledJobs() {
        // Daily analytics processing
        cron.schedule('0 1 * * *', async () => {
            try {
                logger.info('🔄 Running daily analytics processing');
                await this.analyticsEngine.processDailyAnalytics();
                await this.profitTracker.calculateDailyProfits();
                await this.performanceMonitor.generateDailyReport();
            } catch (error) {
                logger.error('Daily analytics processing failed:', error.message);
            }
        });
        
        // Weekly reports
        cron.schedule('0 2 * * 1', async () => {
            try {
                logger.info('📊 Generating weekly reports');
                await this.reportGenerator.generateScheduledReports('weekly');
            } catch (error) {
                logger.error('Weekly report generation failed:', error.message);
            }
        });
        
        // Monthly reports
        cron.schedule('0 3 1 * *', async () => {
            try {
                logger.info('📈 Generating monthly reports');
                await this.reportGenerator.generateScheduledReports('monthly');
            } catch (error) {
                logger.error('Monthly report generation failed:', error.message);
            }
        });
        
        // Performance monitoring
        cron.schedule('*/5 * * * *', async () => {
            try {
                await this.performanceMonitor.collectMetrics();
            } catch (error) {
                logger.error('Performance metrics collection failed:', error.message);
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
                logger.info(`🚀 Analytics API running on port ${this.port}`);
                logger.info(`📊 Dashboard: http://localhost:${this.port}/api/dashboard`);
                logger.info(`📈 Health check: http://localhost:${this.port}/health`);
            });
            
        } catch (error) {
            logger.error('❌ Failed to start Analytics API:', error.message);
            process.exit(1);
        }
    }
    
    async stop() {
        try {
            logger.info('🛑 Shutting down Analytics API');
            
            // Cleanup services
            if (this.analyticsEngine) {
                await this.analyticsEngine.shutdown();
            }
            
            if (this.profitTracker) {
                await this.profitTracker.shutdown();
            }
            
            if (this.performanceMonitor) {
                await this.performanceMonitor.shutdown();
            }
            
            if (this.reportGenerator) {
                await this.reportGenerator.shutdown();
            }
            
            if (this.eventIntegration) {
                await this.eventIntegration.shutdown();
            }
            
            // Close server
            if (this.server) {
                this.server.close();
            }
            
            logger.info('✅ Analytics API shutdown complete');
            
        } catch (error) {
            logger.error('❌ Shutdown error:', error.message);
        }
    }
}

// Global shutdown handlers
let apiInstance = null;

process.on('SIGTERM', async () => {
    logger.info('Received SIGTERM, shutting down gracefully');
    if (apiInstance) {
        await apiInstance.stop();
    }
    process.exit(0);
});

process.on('SIGINT', async () => {
    logger.info('Received SIGINT, shutting down gracefully');
    if (apiInstance) {
        await apiInstance.stop();
    }
    process.exit(0);
});

// Start the server if this file is run directly
if (require.main === module) {
    apiInstance = new AnalyticsAPI();
    apiInstance.start();
}

module.exports = AnalyticsAPI;