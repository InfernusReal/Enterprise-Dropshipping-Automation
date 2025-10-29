/**
 * InventorySyncOrchestrator.js
 * 
 * Core orchestration for inventory monitoring, stock level management,
 * and automatic listing pause/resume based on inventory thresholds.
 */

const fs = require('fs').promises;
const path = require('path');
const moment = require('moment');
const winston = require('winston');
const cron = require('node-cron');
const { InventoryRepository } = require('../../../shared/json-store/src/repositories');

class InventorySyncOrchestrator {
    constructor() {
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/inventory-orchestrator.log' }),
                new winston.transports.Console()
            ]
        });

        this.inventoryRepo = new InventoryRepository();
        this.isMonitoring = false;
        this.cronJobs = [];
        this.activeAlerts = new Map();
        
        // Configuration
        this.config = {
            lowStockThreshold: parseInt(process.env.LOW_STOCK_THRESHOLD) || 10,
            outOfStockThreshold: parseInt(process.env.OUT_OF_STOCK_THRESHOLD) || 0,
            syncInterval: process.env.SYNC_INTERVAL || '*/30 * * * *', // Every 30 minutes
            alertInterval: process.env.ALERT_INTERVAL || '0 */2 * * *', // Every 2 hours
            priceChangeThreshold: parseFloat(process.env.PRICE_CHANGE_THRESHOLD) || 0.05 // 5%
        };
    }

    /**
     * Start inventory monitoring
     */
    async startMonitoring() {
        if (this.isMonitoring) {
            this.logger.warn('Inventory monitoring already running');
            return;
        }

        try {
            this.logger.info('Starting inventory monitoring...');
            
            // Schedule periodic inventory sync
            const syncJob = cron.schedule(this.config.syncInterval, async () => {
                await this.performInventorySync();
            }, { scheduled: false });
            
            // Schedule alert processing
            const alertJob = cron.schedule(this.config.alertInterval, async () => {
                await this.processInventoryAlerts();
            }, { scheduled: false });
            
            // Start jobs
            syncJob.start();
            alertJob.start();
            
            this.cronJobs.push(syncJob, alertJob);
            this.isMonitoring = true;
            
            // Perform initial sync
            await this.performInventorySync();
            
            this.logger.info('Inventory monitoring started successfully');
            
        } catch (error) {
            this.logger.error('Error starting inventory monitoring:', error);
            throw error;
        }
    }

    /**
     * Stop inventory monitoring
     */
    async stopMonitoring() {
        if (!this.isMonitoring) {
            return;
        }

        this.logger.info('Stopping inventory monitoring...');
        
        // Stop all cron jobs
        this.cronJobs.forEach(job => {
            if (job) {
                job.stop();
            }
        });
        
        this.cronJobs = [];
        this.isMonitoring = false;
        
        this.logger.info('Inventory monitoring stopped');
    }

    /**
     * Perform comprehensive inventory synchronization
     */
    async performInventorySync() {
        try {
            this.logger.info('Starting inventory synchronization...');
            
            const inventory = await this.inventoryRepo.read();
            const products = inventory.products || [];
            
            let syncedCount = 0;
            let alertsGenerated = 0;
            let listingsPaused = 0;
            let listingsResumed = 0;
            
            for (const product of products) {
                try {
                    const syncResult = await this.syncProductInventory(product);
                    syncedCount++;
                    
                    if (syncResult.alertGenerated) alertsGenerated++;
                    if (syncResult.listingPaused) listingsPaused++;
                    if (syncResult.listingResumed) listingsResumed++;
                    
                } catch (error) {
                    this.logger.error(`Error syncing product ${product.id}:`, error);
                }
            }
            
            const syncSummary = {
                timestamp: new Date().toISOString(),
                productsProcessed: syncedCount,
                alertsGenerated,
                listingsPaused,
                listingsResumed,
                totalProducts: products.length
            };
            
            this.logger.info('Inventory sync completed:', syncSummary);
            return syncSummary;
            
        } catch (error) {
            this.logger.error('Error during inventory sync:', error);
            throw error;
        }
    }

    /**
     * Sync individual product inventory
     */
    async syncProductInventory(product) {
        const result = {
            alertGenerated: false,
            listingPaused: false,
            listingResumed: false
        };

        try {
            const currentStock = product.stock || 0;
            const previousStock = product.previousStock || currentStock;
            const currentPrice = product.price || 0;
            const previousPrice = product.previousPrice || currentPrice;
            
            // Check for stock changes
            if (currentStock !== previousStock) {
                await this.handleStockChange(product, previousStock, currentStock);
                
                // Generate low stock alert
                if (currentStock <= this.config.lowStockThreshold && currentStock > this.config.outOfStockThreshold) {
                    await this.generateLowStockAlert(product);
                    result.alertGenerated = true;
                }
                
                // Handle out of stock
                if (currentStock <= this.config.outOfStockThreshold) {
                    await this.pauseListing(product.id, 'OUT_OF_STOCK');
                    result.listingPaused = true;
                }
                
                // Resume listing if stock is restored
                if (previousStock <= this.config.outOfStockThreshold && currentStock > this.config.outOfStockThreshold) {
                    await this.resumeListing(product.id);
                    result.listingResumed = true;
                }
            }
            
            // Check for significant price changes
            if (Math.abs(currentPrice - previousPrice) / previousPrice > this.config.priceChangeThreshold) {
                await this.handlePriceChange(product, previousPrice, currentPrice);
            }
            
            // Update tracking fields
            product.previousStock = currentStock;
            product.previousPrice = currentPrice;
            product.lastSyncAt = new Date().toISOString();
            
        } catch (error) {
            this.logger.error(`Error syncing product ${product.id}:`, error);
        }

        return result;
    }

    /**
     * Handle stock level changes
     */
    async handleStockChange(product, previousStock, currentStock) {
        try {
            const eventData = {
                productId: product.id,
                previousStock,
                currentStock,
                change: currentStock - previousStock,
                threshold: this.config.lowStockThreshold,
                timestamp: new Date().toISOString()
            };

            this.logger.info(`Stock change detected for ${product.id}: ${previousStock} → ${currentStock}`);
            
            // Update inventory record
            await this.updateInventoryRecord(product.id, {
                stock: currentStock,
                stockUpdatedAt: new Date().toISOString()
            });

        } catch (error) {
            this.logger.error('Error handling stock change:', error);
        }
    }

    /**
     * Handle price changes
     */
    async handlePriceChange(product, previousPrice, currentPrice) {
        try {
            const priceChange = ((currentPrice - previousPrice) / previousPrice) * 100;
            
            this.logger.info(`Price change detected for ${product.id}: $${previousPrice} → $${currentPrice} (${priceChange.toFixed(2)}%)`);
            
            // Update inventory record
            await this.updateInventoryRecord(product.id, {
                price: currentPrice,
                priceUpdatedAt: new Date().toISOString(),
                priceChangePercent: priceChange
            });

        } catch (error) {
            this.logger.error('Error handling price change:', error);
        }
    }

    /**
     * Generate low stock alert
     */
    async generateLowStockAlert(product) {
        try {
            const alertId = `low_stock_${product.id}_${Date.now()}`;
            const alert = {
                id: alertId,
                type: 'LOW_STOCK',
                productId: product.id,
                productName: product.name,
                currentStock: product.stock,
                threshold: this.config.lowStockThreshold,
                severity: product.stock <= 5 ? 'HIGH' : 'MEDIUM',
                createdAt: new Date().toISOString(),
                status: 'ACTIVE'
            };

            this.activeAlerts.set(alertId, alert);
            
            this.logger.warn(`Low stock alert generated for ${product.name}: ${product.stock} units remaining`);

        } catch (error) {
            this.logger.error('Error generating low stock alert:', error);
        }
    }

    /**
     * Pause listing for a product
     */
    async pauseListing(productId, reason = 'MANUAL') {
        try {
            const inventory = await this.inventoryRepo.read();
            const product = inventory.products?.find(p => p.id === productId);
            
            if (!product) {
                throw new Error(`Product ${productId} not found`);
            }

            // Update product status
            product.listingStatus = 'PAUSED';
            product.pauseReason = reason;
            product.pausedAt = new Date().toISOString();

            await this.inventoryRepo.write(inventory);
            
            this.logger.info(`Listing paused for product ${productId}: ${reason}`);
            
            return {
                productId,
                status: 'PAUSED',
                reason,
                pausedAt: product.pausedAt
            };

        } catch (error) {
            this.logger.error(`Error pausing listing for ${productId}:`, error);
            throw error;
        }
    }

    /**
     * Resume listing for a product
     */
    async resumeListing(productId) {
        try {
            const inventory = await this.inventoryRepo.read();
            const product = inventory.products?.find(p => p.id === productId);
            
            if (!product) {
                throw new Error(`Product ${productId} not found`);
            }

            // Update product status
            product.listingStatus = 'ACTIVE';
            product.pauseReason = null;
            product.resumedAt = new Date().toISOString();

            await this.inventoryRepo.write(inventory);
            
            this.logger.info(`Listing resumed for product ${productId}`);
            
            return {
                productId,
                status: 'ACTIVE',
                resumedAt: product.resumedAt
            };

        } catch (error) {
            this.logger.error(`Error resuming listing for ${productId}:`, error);
            throw error;
        }
    }

    /**
     * Update inventory record
     */
    async updateInventoryRecord(productId, updates) {
        try {
            const inventory = await this.inventoryRepo.read();
            const product = inventory.products?.find(p => p.id === productId);
            
            if (product) {
                Object.assign(product, updates);
                await this.inventoryRepo.write(inventory);
            }

        } catch (error) {
            this.logger.error(`Error updating inventory record for ${productId}:`, error);
        }
    }

    /**
     * Process inventory alerts
     */
    async processInventoryAlerts() {
        try {
            this.logger.info('Processing inventory alerts...');
            
            const activeAlerts = Array.from(this.activeAlerts.values());
            let processedCount = 0;
            
            for (const alert of activeAlerts) {
                // Auto-resolve alerts older than 24 hours
                const alertAge = moment().diff(moment(alert.createdAt), 'hours');
                if (alertAge > 24) {
                    alert.status = 'RESOLVED';
                    alert.resolvedAt = new Date().toISOString();
                    alert.resolvedReason = 'AUTO_TIMEOUT';
                    this.activeAlerts.delete(alert.id);
                    processedCount++;
                }
            }
            
            this.logger.info(`Processed ${processedCount} alerts`);

        } catch (error) {
            this.logger.error('Error processing alerts:', error);
        }
    }

    /**
     * Force inventory synchronization
     */
    async forceInventorySync() {
        this.logger.info('Forcing inventory synchronization...');
        return await this.performInventorySync();
    }

    /**
     * Get current inventory status
     */
    async getInventoryStatus() {
        try {
            const inventory = await this.inventoryRepo.read();
            const products = inventory.products || [];
            
            const status = {
                totalProducts: products.length,
                activeListings: products.filter(p => p.listingStatus === 'ACTIVE').length,
                pausedListings: products.filter(p => p.listingStatus === 'PAUSED').length,
                lowStockProducts: products.filter(p => p.stock <= this.config.lowStockThreshold).length,
                outOfStockProducts: products.filter(p => p.stock <= this.config.outOfStockThreshold).length,
                activeAlerts: this.activeAlerts.size,
                lastSyncAt: inventory.lastSyncAt,
                isMonitoring: this.isMonitoring
            };

            return status;

        } catch (error) {
            this.logger.error('Error getting inventory status:', error);
            throw error;
        }
    }

    /**
     * Get active alerts
     */
    async getActiveAlerts() {
        return Array.from(this.activeAlerts.values());
    }

    /**
     * Get paused listings
     */
    async getPausedListings() {
        try {
            const inventory = await this.inventoryRepo.read();
            const products = inventory.products || [];
            
            return products.filter(p => p.listingStatus === 'PAUSED');

        } catch (error) {
            this.logger.error('Error getting paused listings:', error);
            throw error;
        }
    }

    /**
     * Get stock levels
     */
    async getStockLevels() {
        try {
            const inventory = await this.inventoryRepo.read();
            const products = inventory.products || [];
            
            return products.map(product => ({
                productId: product.id,
                name: product.name,
                currentStock: product.stock || 0,
                previousStock: product.previousStock || 0,
                lowStockThreshold: this.config.lowStockThreshold,
                status: this.getStockStatus(product.stock),
                lastUpdated: product.stockUpdatedAt
            }));

        } catch (error) {
            this.logger.error('Error getting stock levels:', error);
            throw error;
        }
    }

    /**
     * Update product stock
     */
    async updateProductStock(productId, stock, price) {
        try {
            const inventory = await this.inventoryRepo.read();
            const product = inventory.products?.find(p => p.id === productId);
            
            if (!product) {
                throw new Error(`Product ${productId} not found`);
            }

            const previousStock = product.stock;
            const previousPrice = product.price;

            // Update stock and price
            product.stock = stock;
            if (price !== undefined) {
                product.price = price;
            }
            
            await this.inventoryRepo.write(inventory);
            
            // Trigger sync for this product
            await this.syncProductInventory(product);
            
            this.logger.info(`Stock updated for ${productId}: ${previousStock} → ${stock}`);
            
            return {
                productId,
                previousStock,
                currentStock: stock,
                previousPrice,
                currentPrice: product.price,
                updatedAt: new Date().toISOString()
            };

        } catch (error) {
            this.logger.error(`Error updating stock for ${productId}:`, error);
            throw error;
        }
    }

    /**
     * Get service metrics
     */
    async getMetrics() {
        try {
            const status = await this.getInventoryStatus();
            const alerts = await this.getActiveAlerts();
            
            return {
                inventory: status,
                alerts: {
                    total: alerts.length,
                    byType: alerts.reduce((acc, alert) => {
                        acc[alert.type] = (acc[alert.type] || 0) + 1;
                        return acc;
                    }, {}),
                    bySeverity: alerts.reduce((acc, alert) => {
                        acc[alert.severity] = (acc[alert.severity] || 0) + 1;
                        return acc;
                    }, {})
                },
                monitoring: {
                    isActive: this.isMonitoring,
                    activeJobs: this.cronJobs.length,
                    uptime: process.uptime()
                },
                thresholds: this.config
            };

        } catch (error) {
            this.logger.error('Error getting metrics:', error);
            throw error;
        }
    }

    /**
     * Get stock status based on level
     */
    getStockStatus(stock) {
        if (stock <= this.config.outOfStockThreshold) {
            return 'OUT_OF_STOCK';
        } else if (stock <= this.config.lowStockThreshold) {
            return 'LOW_STOCK';
        } else {
            return 'IN_STOCK';
        }
    }
}

module.exports = InventorySyncOrchestrator;