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

class OrderMonitor {
    constructor(darazScraper, orderProcessor, eventClient) {
        this.darazScraper = darazScraper;
        this.orderProcessor = orderProcessor;
        this.eventClient = eventClient;
        this.running = false;
        this.stats = {
            totalChecks: 0,
            ordersFound: 0,
            ordersProcessed: 0,
            errors: 0,
            lastCheck: null,
            lastSuccess: null
        };
        
        // Configuration
        this.config = {
            checkInterval: parseInt(process.env.ORDER_CHECK_INTERVAL) || 300000, // 5 minutes
            batchSize: parseInt(process.env.ORDER_BATCH_SIZE) || 50,
            maxRetries: parseInt(process.env.ORDER_MAX_RETRIES) || 3,
            lookbackHours: parseInt(process.env.ORDER_LOOKBACK_HOURS) || 24
        };
        
        this.lastProcessedOrderTime = null;
    }
    
    async initialize() {
        try {
            logger.info('🔍 Initializing Order Monitor');
            
            // Load last processed order timestamp
            await this._loadLastProcessedTime();
            
            logger.info('✅ Order Monitor initialized successfully');
            
        } catch (error) {
            logger.error('❌ Order Monitor initialization failed:', error.message);
            throw error;
        }
    }
    
    async start() {
        if (this.running) {
            logger.warning('⚠️ Order Monitor already running');
            return;
        }
        
        this.running = true;
        logger.info('▶️ Order Monitor started');
        
        // Start monitoring loop
        this._startMonitoringLoop();
    }
    
    async stop() {
        if (!this.running) {
            return;
        }
        
        this.running = false;
        logger.info('⏹️ Order Monitor stopped');
        
        // Save state
        await this._saveLastProcessedTime();
    }
    
    isRunning() {
        return this.running;
    }
    
    async checkForNewOrders() {
        if (!this.running) {
            return;
        }
        
        try {
            this.stats.totalChecks++;
            this.stats.lastCheck = new Date().toISOString();
            
            logger.info('🔍 Checking for new orders');
            
            // Calculate time range for scraping
            const endTime = new Date();
            const startTime = new Date(endTime.getTime() - (this.config.lookbackHours * 60 * 60 * 1000));
            
            if (this.lastProcessedOrderTime) {
                startTime.setTime(Math.max(startTime.getTime(), this.lastProcessedOrderTime.getTime()));
            }
            
            // Scrape orders from Daraz
            const orders = await this.darazScraper.scrapeOrders({
                startTime: startTime.toISOString(),
                endTime: endTime.toISOString(),
                limit: this.config.batchSize
            });
            
            if (orders.length > 0) {
                logger.info(`📦 Found ${orders.length} new orders`);
                this.stats.ordersFound += orders.length;
                
                // Process each order
                for (const order of orders) {
                    try {
                        await this.orderProcessor.processOrder(order, 'scraper');
                        this.stats.ordersProcessed++;
                        
                        // Update last processed time
                        const orderTime = new Date(order.createdAt || order.orderDate);
                        if (!this.lastProcessedOrderTime || orderTime > this.lastProcessedOrderTime) {
                            this.lastProcessedOrderTime = orderTime;
                        }
                        
                    } catch (error) {
                        logger.error(`❌ Failed to process order ${order.id}:`, error.message);
                        this.stats.errors++;
                    }
                }
                
                // Save progress
                await this._saveLastProcessedTime();
                
                // Emit monitoring event
                if (this.eventClient) {
                    await this.eventClient.publishEvent('orders.batch_processed', {
                        ordersFound: orders.length,
                        ordersProcessed: this.stats.ordersProcessed,
                        timeRange: { startTime: startTime.toISOString(), endTime: endTime.toISOString() },
                        timestamp: new Date().toISOString()
                    });
                }
                
            } else {
                logger.info('📭 No new orders found');
            }
            
            this.stats.lastSuccess = new Date().toISOString();
            
        } catch (error) {
            logger.error('❌ Order monitoring check failed:', error.message);
            this.stats.errors++;
            
            // Emit error event
            if (this.eventClient) {
                await this.eventClient.publishEvent('orders.monitoring_error', {
                    error: error.message,
                    timestamp: new Date().toISOString()
                });
            }
        }
    }
    
    async getStats() {
        return {
            ...this.stats,
            running: this.running,
            lastProcessedOrderTime: this.lastProcessedOrderTime?.toISOString(),
            config: this.config
        };
    }
    
    async _startMonitoringLoop() {
        while (this.running) {
            try {
                await this.checkForNewOrders();
                
                // Wait for next check
                await this._sleep(this.config.checkInterval);
                
            } catch (error) {
                logger.error('❌ Monitoring loop error:', error.message);
                
                // Wait before retrying
                await this._sleep(30000); // 30 seconds
            }
        }
    }
    
    async _loadLastProcessedTime() {
        try {
            // Try to load from a state file or database
            // For now, we'll start from config lookback time
            const lookbackMs = this.config.lookbackHours * 60 * 60 * 1000;
            this.lastProcessedOrderTime = new Date(Date.now() - lookbackMs);
            
            logger.info(`📅 Starting monitoring from: ${this.lastProcessedOrderTime.toISOString()}`);
            
        } catch (error) {
            logger.warning('⚠️ Could not load last processed time, starting fresh');
            this.lastProcessedOrderTime = new Date(Date.now() - (24 * 60 * 60 * 1000)); // 24 hours ago
        }
    }
    
    async _saveLastProcessedTime() {
        try {
            // Save state to file or database
            // This would persist the last processed order time
            logger.debug(`💾 Saved last processed time: ${this.lastProcessedOrderTime?.toISOString()}`);
            
        } catch (error) {
            logger.warning('⚠️ Could not save last processed time:', error.message);
        }
    }
    
    _sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
    
    // Manual trigger methods
    async forceCheck() {
        logger.info('🔄 Force checking for orders');
        await this.checkForNewOrders();
    }
    
    async resetLastProcessedTime() {
        logger.info('🔄 Resetting last processed time');
        this.lastProcessedOrderTime = new Date(Date.now() - (this.config.lookbackHours * 60 * 60 * 1000));
        await this._saveLastProcessedTime();
    }
}

module.exports = OrderMonitor;