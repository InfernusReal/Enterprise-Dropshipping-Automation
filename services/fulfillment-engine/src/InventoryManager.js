const winston = require('winston');
const moment = require('moment');
const crypto = require('crypto');
const axios = require('axios');
const { InventoryRepository } = require('../../../shared/json-store/src/repositories');
const { JsonStore } = require('../../../shared/json-store');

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

class InventoryManager {
    constructor() {
        // Configuration
        this.config = {
            lowStockThreshold: parseInt(process.env.LOW_STOCK_THRESHOLD) || 5,
            outOfStockThreshold: parseInt(process.env.OUT_OF_STOCK_THRESHOLD) || 0,
            inventoryCheckInterval: parseInt(process.env.INVENTORY_CHECK_INTERVAL) || 1800000, // 30 minutes
            enableAutoRestock: process.env.ENABLE_AUTO_RESTOCK !== 'false',
            restockBuffer: parseInt(process.env.RESTOCK_BUFFER) || 10,
            maxRetries: parseInt(process.env.INVENTORY_MAX_RETRIES) || 3
        };
        
        // Inventory status tracking
        this.inventoryStatus = new Map();
        this.lowStockAlerts = new Set();
        this.outOfStockProducts = new Set();
        
        // Statistics
        this.stats = {
            totalProducts: 0,
            inStockProducts: 0,
            lowStockProducts: 0,
            outOfStockProducts: 0,
            totalReserved: 0,
            lastInventoryCheck: null,
            inventoryValue: 0,
            restockAlerts: 0
        };
        
        // Initialize repositories
        this.inventoryRepo = new InventoryRepository();
        this.stockHistoryRepo = new JsonStore('data/stock_history.json');
        this.reservationsRepo = new JsonStore('data/stock_reservations.json');
        this.restockAlertsRepo = new JsonStore('data/restock_alerts.json');
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Inventory Manager');
            
            // Load existing inventory data
            await this._loadInventoryData();
            
            // Start automatic inventory checks
            this._startInventoryMonitoring();
            
            logger.info('✅ Inventory Manager initialized successfully');
            
        } catch (error) {
            logger.error('❌ Inventory Manager initialization failed:', error.message);
            throw error;
        }
    }
    
    async checkProductAvailability(products) {
        try {
            logger.info(`📦 Checking availability for ${products.length} products`);
            
            const availabilityResults = {
                allAvailable: true,
                availableProducts: [],
                unavailableProducts: [],
                lowStockProducts: [],
                totalRequiredQuantity: 0,
                totalAvailableQuantity: 0
            };
            
            for (const product of products) {
                const quantity = parseInt(product.quantity) || 1;
                availabilityResults.totalRequiredQuantity += quantity;
                
                // Get current stock for product
                const stockInfo = await this._getProductStock(product);
                
                if (stockInfo.availableStock >= quantity) {
                    // Product is available
                    availabilityResults.availableProducts.push({
                        ...product,
                        availableStock: stockInfo.availableStock,
                        reserved: stockInfo.reserved
                    });
                    availabilityResults.totalAvailableQuantity += quantity;
                    
                    // Check if it's low stock
                    if (stockInfo.availableStock <= this.config.lowStockThreshold) {
                        availabilityResults.lowStockProducts.push({
                            ...product,
                            availableStock: stockInfo.availableStock
                        });
                    }
                } else {
                    // Product is not available in required quantity
                    availabilityResults.allAvailable = false;
                    availabilityResults.unavailableProducts.push({
                        ...product,
                        requiredQuantity: quantity,
                        availableStock: stockInfo.availableStock,
                        shortfall: quantity - stockInfo.availableStock
                    });
                }
            }
            
            // Log availability check results
            if (availabilityResults.allAvailable) {
                logger.info(`✅ All products available for fulfillment`);
            } else {
                logger.warning(`⚠️ ${availabilityResults.unavailableProducts.length} products unavailable`);
            }
            
            return availabilityResults;
            
        } catch (error) {
            logger.error('❌ Product availability check failed:', error.message);
            throw error;
        }
    }
    
    async _getProductStock(product) {
        try {
            // Look up product by SKU or name
            let inventoryRecord = null;
            
            if (product.sku) {
                inventoryRecord = await this.inventoryRepo.findOne({ sku: product.sku });
            }
            
            if (!inventoryRecord && product.name) {
                inventoryRecord = await this.inventoryRepo.findOne({ name: product.name });
            }
            
            if (!inventoryRecord) {
                // Create new inventory record with unknown stock
                inventoryRecord = await this._createInventoryRecord(product);
            }
            
            // Get current reservations
            const reservations = await this.reservationsRepo.find({
                productId: inventoryRecord.id,
                status: 'active'
            });
            
            const totalReserved = reservations.reduce((sum, res) => sum + res.quantity, 0);
            const availableStock = Math.max(0, inventoryRecord.stock - totalReserved);
            
            return {
                ...inventoryRecord,
                reserved: totalReserved,
                availableStock: availableStock
            };
            
        } catch (error) {
            logger.error('Failed to get product stock:', error.message);
            return {
                stock: 0,
                reserved: 0,
                availableStock: 0
            };
        }
    }
    
    async _createInventoryRecord(product) {
        try {
            const newRecord = {
                id: this._generateInventoryId(),
                sku: product.sku || this._generateSKU(product.name),
                name: product.name,
                stock: 0, // Unknown stock initially
                minStock: this.config.lowStockThreshold,
                maxStock: 100, // Default max stock
                costPrice: parseFloat(product.price) || 0,
                supplier: 'AliExpress',
                category: product.category || 'General',
                status: 'active',
                lastStockCheck: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            };
            
            await this.inventoryRepo.create(newRecord);
            this.inventoryStatus.set(newRecord.id, newRecord);
            
            logger.info(`📋 Created new inventory record: ${newRecord.name}`);
            
            return newRecord;
            
        } catch (error) {
            logger.error('Failed to create inventory record:', error.message);
            throw error;
        }
    }
    
    async reserveStock(productSku, quantity) {
        try {
            logger.info(`🔒 Reserving stock: ${quantity} units of ${productSku}`);
            
            const inventoryRecord = await this.inventoryRepo.findOne({ sku: productSku });
            if (!inventoryRecord) {
                throw new Error(`Product not found: ${productSku}`);
            }
            
            // Check available stock
            const stockInfo = await this._getProductStock({ sku: productSku });
            if (stockInfo.availableStock < quantity) {
                throw new Error(`Insufficient stock: need ${quantity}, available ${stockInfo.availableStock}`);
            }
            
            // Create reservation
            const reservation = {
                id: this._generateReservationId(),
                productId: inventoryRecord.id,
                productSku: productSku,
                quantity: quantity,
                status: 'active',
                reservedAt: new Date().toISOString(),
                expiresAt: moment().add(1, 'hour').toISOString(), // Reservation expires in 1 hour
                metadata: {}
            };
            
            await this.reservationsRepo.create(reservation);
            
            // Update stats
            this.stats.totalReserved += quantity;
            
            logger.info(`✅ Stock reserved: ${quantity} units of ${productSku}`);
            
            return reservation;
            
        } catch (error) {
            logger.error('❌ Stock reservation failed:', error.message);
            throw error;
        }
    }
    
    async confirmReservation(reservationId) {
        try {
            const reservation = await this.reservationsRepo.findOne({ id: reservationId });
            if (!reservation) {
                throw new Error('Reservation not found');
            }
            
            // Update inventory stock
            const inventoryRecord = await this.inventoryRepo.findOne({ id: reservation.productId });
            if (inventoryRecord) {
                const newStock = Math.max(0, inventoryRecord.stock - reservation.quantity);
                
                await this.inventoryRepo.update(inventoryRecord.id, {
                    stock: newStock,
                    updatedAt: new Date().toISOString()
                });
                
                // Record stock history
                await this._recordStockChange(inventoryRecord.id, -reservation.quantity, 'sale_confirmed');
            }
            
            // Mark reservation as confirmed
            await this.reservationsRepo.update(reservationId, {
                status: 'confirmed',
                confirmedAt: new Date().toISOString()
            });
            
            // Update stats
            this.stats.totalReserved -= reservation.quantity;
            
            logger.info(`✅ Reservation confirmed: ${reservationId}`);
            
        } catch (error) {
            logger.error('❌ Reservation confirmation failed:', error.message);
            throw error;
        }
    }
    
    async releaseReservation(reservationId) {
        try {
            const reservation = await this.reservationsRepo.findOne({ id: reservationId });
            if (!reservation || reservation.status !== 'active') {
                return; // Already released or doesn't exist
            }
            
            // Mark reservation as released
            await this.reservationsRepo.update(reservationId, {
                status: 'released',
                releasedAt: new Date().toISOString()
            });
            
            // Update stats
            this.stats.totalReserved -= reservation.quantity;
            
            logger.info(`🔓 Reservation released: ${reservationId}`);
            
        } catch (error) {
            logger.error('❌ Reservation release failed:', error.message);
        }
    }
    
    async updateProductStock(productId, newStock) {
        try {
            logger.info(`📊 Updating stock for product ${productId}: ${newStock}`);
            
            const inventoryRecord = await this.inventoryRepo.findOne({ id: productId });
            if (!inventoryRecord) {
                throw new Error('Product not found');
            }
            
            const oldStock = inventoryRecord.stock;
            const stockChange = newStock - oldStock;
            
            // Update inventory record
            await this.inventoryRepo.update(productId, {
                stock: newStock,
                lastStockCheck: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            });
            
            // Record stock history
            await this._recordStockChange(productId, stockChange, 'manual_update');
            
            // Update local cache
            if (this.inventoryStatus.has(productId)) {
                const cachedRecord = this.inventoryStatus.get(productId);
                this.inventoryStatus.set(productId, { ...cachedRecord, stock: newStock });
            }
            
            // Check for alerts
            await this._checkStockAlerts(inventoryRecord, newStock);
            
            logger.info(`✅ Stock updated for ${inventoryRecord.name}: ${oldStock} → ${newStock}`);
            
        } catch (error) {
            logger.error('❌ Stock update failed:', error.message);
            throw error;
        }
    }
    
    async _recordStockChange(productId, changeQuantity, changeType, metadata = {}) {
        try {
            await this.stockHistoryRepo.create({
                id: this._generateHistoryId(),
                productId: productId,
                changeQuantity: changeQuantity,
                changeType: changeType,
                timestamp: new Date().toISOString(),
                metadata: metadata
            });
        } catch (error) {
            logger.error('Failed to record stock change:', error.message);
        }
    }
    
    async _checkStockAlerts(inventoryRecord, newStock) {
        try {
            // Check for low stock
            if (newStock <= this.config.lowStockThreshold && newStock > this.config.outOfStockThreshold) {
                if (!this.lowStockAlerts.has(inventoryRecord.id)) {
                    await this._createLowStockAlert(inventoryRecord, newStock);
                    this.lowStockAlerts.add(inventoryRecord.id);
                }
            } else {
                this.lowStockAlerts.delete(inventoryRecord.id);
            }
            
            // Check for out of stock
            if (newStock <= this.config.outOfStockThreshold) {
                if (!this.outOfStockProducts.has(inventoryRecord.id)) {
                    await this._createOutOfStockAlert(inventoryRecord);
                    this.outOfStockProducts.add(inventoryRecord.id);
                }
            } else {
                this.outOfStockProducts.delete(inventoryRecord.id);
            }
            
        } catch (error) {
            logger.error('Stock alert check failed:', error.message);
        }
    }
    
    async _createLowStockAlert(inventoryRecord, currentStock) {
        try {
            const alert = {
                id: this._generateAlertId(),
                productId: inventoryRecord.id,
                productName: inventoryRecord.name,
                productSku: inventoryRecord.sku,
                alertType: 'low_stock',
                currentStock: currentStock,
                threshold: this.config.lowStockThreshold,
                status: 'active',
                createdAt: new Date().toISOString()
            };
            
            await this.restockAlertsRepo.create(alert);
            this.stats.restockAlerts++;
            
            logger.warning(`⚠️ Low stock alert: ${inventoryRecord.name} (${currentStock} remaining)`);
            
            // Auto-restock if enabled
            if (this.config.enableAutoRestock) {
                await this._triggerAutoRestock(inventoryRecord);
            }
            
        } catch (error) {
            logger.error('Failed to create low stock alert:', error.message);
        }
    }
    
    async _createOutOfStockAlert(inventoryRecord) {
        try {
            const alert = {
                id: this._generateAlertId(),
                productId: inventoryRecord.id,
                productName: inventoryRecord.name,
                productSku: inventoryRecord.sku,
                alertType: 'out_of_stock',
                currentStock: 0,
                status: 'critical',
                createdAt: new Date().toISOString()
            };
            
            await this.restockAlertsRepo.create(alert);
            this.stats.restockAlerts++;
            
            logger.error(`🚨 Out of stock alert: ${inventoryRecord.name}`);
            
        } catch (error) {
            logger.error('Failed to create out of stock alert:', error.message);
        }
    }
    
    async _triggerAutoRestock(inventoryRecord) {
        try {
            logger.info(`🔄 Triggering auto-restock for ${inventoryRecord.name}`);
            
            // Calculate restock quantity
            const restockQuantity = inventoryRecord.maxStock - inventoryRecord.stock + this.config.restockBuffer;
            
            // This would integrate with supplier APIs to place restock orders
            // For now, we'll just log the intention
            logger.info(`📦 Auto-restock triggered: ${restockQuantity} units of ${inventoryRecord.name}`);
            
            // Record the restock request
            await this._recordStockChange(
                inventoryRecord.id,
                0,
                'restock_triggered',
                { requestedQuantity: restockQuantity, type: 'automatic' }
            );
            
        } catch (error) {
            logger.error('Auto-restock trigger failed:', error.message);
        }
    }
    
    async _loadInventoryData() {
        try {
            const inventoryRecords = await this.inventoryRepo.find({ status: 'active' });
            
            for (const record of inventoryRecords) {
                this.inventoryStatus.set(record.id, record);
                
                // Check stock levels and populate alert sets
                if (record.stock <= this.config.lowStockThreshold && record.stock > this.config.outOfStockThreshold) {
                    this.lowStockAlerts.add(record.id);
                } else if (record.stock <= this.config.outOfStockThreshold) {
                    this.outOfStockProducts.add(record.id);
                }
            }
            
            // Update stats
            await this._updateInventoryStats();
            
            logger.info(`📋 Loaded ${inventoryRecords.length} inventory records`);
            
        } catch (error) {
            logger.error('Failed to load inventory data:', error.message);
        }
    }
    
    async _updateInventoryStats() {
        try {
            const allInventory = Array.from(this.inventoryStatus.values());
            
            this.stats.totalProducts = allInventory.length;
            this.stats.inStockProducts = allInventory.filter(item => item.stock > this.config.lowStockThreshold).length;
            this.stats.lowStockProducts = this.lowStockAlerts.size;
            this.stats.outOfStockProducts = this.outOfStockProducts.size;
            
            // Calculate inventory value
            this.stats.inventoryValue = allInventory.reduce((total, item) => {
                return total + (item.stock * item.costPrice);
            }, 0);
            
            this.stats.lastInventoryCheck = new Date().toISOString();
            
        } catch (error) {
            logger.error('Failed to update inventory stats:', error.message);
        }
    }
    
    _startInventoryMonitoring() {
        logger.info('⏰ Starting inventory monitoring');
        
        setInterval(async () => {
            try {
                await this._performInventoryCheck();
            } catch (error) {
                logger.error('Inventory monitoring check failed:', error.message);
            }
        }, this.config.inventoryCheckInterval);
    }
    
    async _performInventoryCheck() {
        try {
            logger.info('🔍 Performing scheduled inventory check');
            
            // Clean up expired reservations
            await this._cleanupExpiredReservations();
            
            // Update inventory stats
            await this._updateInventoryStats();
            
            // Check for products that need restocking
            await this._checkRestockNeeds();
            
            logger.info('✅ Inventory check completed');
            
        } catch (error) {
            logger.error('Inventory check failed:', error.message);
        }
    }
    
    async _cleanupExpiredReservations() {
        try {
            const expiredReservations = await this.reservationsRepo.find({
                status: 'active',
                expiresAt: { $lt: new Date().toISOString() }
            });
            
            for (const reservation of expiredReservations) {
                await this.releaseReservation(reservation.id);
            }
            
            if (expiredReservations.length > 0) {
                logger.info(`🧹 Cleaned up ${expiredReservations.length} expired reservations`);
            }
            
        } catch (error) {
            logger.error('Failed to cleanup expired reservations:', error.message);
        }
    }
    
    async _checkRestockNeeds() {
        try {
            let restockCount = 0;
            
            for (const [productId, inventory] of this.inventoryStatus) {
                if (inventory.stock <= inventory.minStock && this.config.enableAutoRestock) {
                    await this._triggerAutoRestock(inventory);
                    restockCount++;
                }
            }
            
            if (restockCount > 0) {
                logger.info(`📦 Triggered restocking for ${restockCount} products`);
            }
            
        } catch (error) {
            logger.error('Restock needs check failed:', error.message);
        }
    }
    
    // Event handler for inventory updates from external sources
    async handleInventoryUpdate(eventData) {
        try {
            logger.info(`📥 Handling inventory update event: ${eventData.productId}`);
            
            if (eventData.newStock !== undefined) {
                await this.updateProductStock(eventData.productId, eventData.newStock);
            }
            
        } catch (error) {
            logger.error('Failed to handle inventory update:', error.message);
        }
    }
    
    // Public API methods
    async getInventoryStatus() {
        return {
            stats: this.stats,
            lowStockProducts: Array.from(this.lowStockAlerts),
            outOfStockProducts: Array.from(this.outOfStockProducts),
            totalValue: this.stats.inventoryValue
        };
    }
    
    async getProductInventory(productId) {
        const inventory = this.inventoryStatus.get(productId);
        if (!inventory) {
            return null;
        }
        
        const stockInfo = await this._getProductStock({ sku: inventory.sku });
        return stockInfo;
    }
    
    async getStockHistory(productId, limit = 50) {
        return await this.stockHistoryRepo.find(
            { productId: productId },
            { sort: { timestamp: -1 }, limit: limit }
        );
    }
    
    async getRestockAlerts(status = 'active') {
        return await this.restockAlertsRepo.find(
            { status: status },
            { sort: { createdAt: -1 } }
        );
    }
    
    async getStats() {
        await this._updateInventoryStats();
        return this.stats;
    }
    
    async getHealth() {
        return {
            status: 'healthy',
            totalProducts: this.stats.totalProducts,
            lowStockAlerts: this.lowStockAlerts.size,
            outOfStockProducts: this.outOfStockProducts.size,
            inventoryValue: this.stats.inventoryValue
        };
    }
    
    async shutdown() {
        try {
            logger.info('🛑 Shutting down Inventory Manager');
            
            // Release all active reservations
            const activeReservations = await this.reservationsRepo.find({ status: 'active' });
            for (const reservation of activeReservations) {
                await this.releaseReservation(reservation.id);
            }
            
            logger.info('✅ Inventory Manager shutdown complete');
            
        } catch (error) {
            logger.error('❌ Inventory Manager shutdown error:', error.message);
        }
    }
    
    _generateInventoryId() {
        return `inv_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    
    _generateReservationId() {
        return `res_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    
    _generateHistoryId() {
        return `hist_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    
    _generateAlertId() {
        return `alert_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    
    _generateSKU(productName) {
        // Generate a simple SKU from product name
        const cleanName = productName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const timestamp = Date.now().toString().slice(-6);
        return `${cleanName.slice(0, 6)}${timestamp}`;
    }
}

module.exports = InventoryManager;