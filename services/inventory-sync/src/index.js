/**
 * Inventory Sync Service
 * 
 * Real-time inventory monitoring and listing management service.
 * Handles stock level monitoring, automatic listing pause/resume, and inventory synchronization.
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const winston = require('winston');
const path = require('path');

const InventorySyncOrchestrator = require('./InventorySyncOrchestrator');
const EventIntegration = require('./EventIntegration');

class InventorySyncService {
    constructor() {
        this.app = express();
        this.port = process.env.PORT || 9005;
        
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/inventory-sync.log' }),
                new winston.transports.Console()
            ]
        });

        this.orchestrator = new InventorySyncOrchestrator();
        this.eventIntegration = new EventIntegration(this.orchestrator);
        
        this.setupMiddleware();
        this.setupRoutes();
        this.setupErrorHandling();
    }

    setupMiddleware() {
        this.app.use(helmet());
        this.app.use(cors());
        this.app.use(express.json({ limit: '10mb' }));
        this.app.use(express.urlencoded({ extended: true }));
        
        // Request logging
        this.app.use((req, res, next) => {
            this.logger.info(`${req.method} ${req.path}`, {
                ip: req.ip,
                userAgent: req.get('User-Agent'),
                timestamp: new Date().toISOString()
            });
            next();
        });
    }

    setupRoutes() {
        // Health check
        this.app.get('/health', (req, res) => {
            res.json({
                status: 'healthy',
                service: 'inventory-sync',
                timestamp: new Date().toISOString(),
                uptime: process.uptime()
            });
        });

        // Inventory monitoring routes
        this.app.get('/api/inventory/status', async (req, res) => {
            try {
                const status = await this.orchestrator.getInventoryStatus();
                res.json({ success: true, data: status });
            } catch (error) {
                this.logger.error('Error getting inventory status:', error);
                res.status(500).json({ success: false, error: error.message });
            }
        });

        this.app.get('/api/inventory/alerts', async (req, res) => {
            try {
                const alerts = await this.orchestrator.getActiveAlerts();
                res.json({ success: true, data: alerts });
            } catch (error) {
                this.logger.error('Error getting inventory alerts:', error);
                res.status(500).json({ success: false, error: error.message });
            }
        });

        this.app.post('/api/inventory/sync', async (req, res) => {
            try {
                const result = await this.orchestrator.forceInventorySync();
                res.json({ success: true, data: result });
            } catch (error) {
                this.logger.error('Error forcing inventory sync:', error);
                res.status(500).json({ success: false, error: error.message });
            }
        });

        // Listing management routes
        this.app.post('/api/listings/pause/:productId', async (req, res) => {
            try {
                const { productId } = req.params;
                const { reason } = req.body;
                const result = await this.orchestrator.pauseListing(productId, reason);
                res.json({ success: true, data: result });
            } catch (error) {
                this.logger.error('Error pausing listing:', error);
                res.status(500).json({ success: false, error: error.message });
            }
        });

        this.app.post('/api/listings/resume/:productId', async (req, res) => {
            try {
                const { productId } = req.params;
                const result = await this.orchestrator.resumeListing(productId);
                res.json({ success: true, data: result });
            } catch (error) {
                this.logger.error('Error resuming listing:', error);
                res.status(500).json({ success: false, error: error.message });
            }
        });

        this.app.get('/api/listings/paused', async (req, res) => {
            try {
                const pausedListings = await this.orchestrator.getPausedListings();
                res.json({ success: true, data: pausedListings });
            } catch (error) {
                this.logger.error('Error getting paused listings:', error);
                res.status(500).json({ success: false, error: error.message });
            }
        });

        // Stock monitoring routes
        this.app.get('/api/stock/levels', async (req, res) => {
            try {
                const levels = await this.orchestrator.getStockLevels();
                res.json({ success: true, data: levels });
            } catch (error) {
                this.logger.error('Error getting stock levels:', error);
                res.status(500).json({ success: false, error: error.message });
            }
        });

        this.app.post('/api/stock/update/:productId', async (req, res) => {
            try {
                const { productId } = req.params;
                const { stock, price } = req.body;
                const result = await this.orchestrator.updateProductStock(productId, stock, price);
                res.json({ success: true, data: result });
            } catch (error) {
                this.logger.error('Error updating product stock:', error);
                res.status(500).json({ success: false, error: error.message });
            }
        });

        // Metrics and monitoring
        this.app.get('/api/metrics', async (req, res) => {
            try {
                const metrics = await this.orchestrator.getMetrics();
                res.json({ success: true, data: metrics });
            } catch (error) {
                this.logger.error('Error getting metrics:', error);
                res.status(500).json({ success: false, error: error.message });
            }
        });
    }

    setupErrorHandling() {
        // 404 handler
        this.app.use('*', (req, res) => {
            res.status(404).json({
                success: false,
                error: 'Endpoint not found',
                path: req.originalUrl
            });
        });

        // Global error handler
        this.app.use((error, req, res, next) => {
            this.logger.error('Unhandled error:', error);
            res.status(500).json({
                success: false,
                error: 'Internal server error',
                message: process.env.NODE_ENV === 'development' ? error.message : undefined
            });
        });
    }

    async start() {
        try {
            // Initialize event integration
            await this.eventIntegration.initialize();
            
            // Start inventory monitoring
            await this.orchestrator.startMonitoring();
            
            // Start HTTP server
            this.server = this.app.listen(this.port, () => {
                this.logger.info(`Inventory Sync Service started on port ${this.port}`);
            });

            // Graceful shutdown
            process.on('SIGTERM', () => this.shutdown());
            process.on('SIGINT', () => this.shutdown());

        } catch (error) {
            this.logger.error('Failed to start Inventory Sync Service:', error);
            process.exit(1);
        }
    }

    async shutdown() {
        this.logger.info('Shutting down Inventory Sync Service...');
        
        try {
            // Stop monitoring
            await this.orchestrator.stopMonitoring();
            
            // Close event integration
            await this.eventIntegration.close();
            
            // Close HTTP server
            if (this.server) {
                this.server.close();
            }
            
            this.logger.info('Inventory Sync Service shutdown complete');
            process.exit(0);
        } catch (error) {
            this.logger.error('Error during shutdown:', error);
            process.exit(1);
        }
    }
}

// Start service if run directly
if (require.main === module) {
    const service = new InventorySyncService();
    service.start().catch(error => {
        console.error('Failed to start service:', error);
        process.exit(1);
    });
}

module.exports = InventorySyncService;