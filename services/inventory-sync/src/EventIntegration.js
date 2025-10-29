/**
 * EventIntegration.js
 * 
 * Event bus integration for inventory-sync service.
 * Handles stock change events, price updates, and inventory alerts.
 */

const winston = require('winston');
const { getEventBus } = require('../../../shared/event-bus/src/index');

class EventIntegration {
    constructor(orchestrator) {
        this.orchestrator = orchestrator;
        this.eventBus = null;
        
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/inventory-events.log' }),
                new winston.transports.Console()
            ]
        });
    }

    /**
     * Initialize event bus connection and subscriptions
     */
    async initialize() {
        try {
            this.eventBus = getEventBus();
            await this.setupSubscriptions();
            this.logger.info('Inventory sync event integration initialized');
        } catch (error) {
            this.logger.error('Error initializing event integration:', error);
            throw error;
        }
    }

    /**
     * Setup event subscriptions
     */
    async setupSubscriptions() {
        try {
            // Subscribe to stock change events from catalog scraper
            await this.eventBus.subscribe('stock.changed', async (data) => {
                await this.handleStockChanged(data);
            });

            // Subscribe to price change events
            await this.eventBus.subscribe('price.changed', async (data) => {
                await this.handlePriceChanged(data);
            });

            // Subscribe to product update events
            await this.eventBus.subscribe('product.updated', async (data) => {
                await this.handleProductUpdated(data);
            });

            // Subscribe to listing events
            await this.eventBus.subscribe('listing.created', async (data) => {
                await this.handleListingCreated(data);
            });

            // Subscribe to low stock events
            await this.eventBus.subscribe('inventory.low_stock', async (data) => {
                await this.handleLowStockEvent(data);
            });

            this.logger.info('Event subscriptions setup complete');

        } catch (error) {
            this.logger.error('Error setting up subscriptions:', error);
            throw error;
        }
    }

    /**
     * Handle stock change events
     */
    async handleStockChanged(data) {
        try {
            this.logger.info('Processing stock change event:', data);
            
            const { productId, previousStock, currentStock, source } = data;
            
            // Update inventory with new stock level
            await this.orchestrator.updateProductStock(productId, currentStock);
            
            // Publish inventory update event
            await this.publishInventoryUpdated({
                productId,
                type: 'STOCK_CHANGE',
                previousStock,
                currentStock,
                source,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            this.logger.error('Error handling stock change event:', error);
        }
    }

    /**
     * Handle price change events
     */
    async handlePriceChanged(data) {
        try {
            this.logger.info('Processing price change event:', data);
            
            const { productId, previousPrice, currentPrice, source } = data;
            
            // Update inventory with new price
            const inventory = await this.orchestrator.inventoryRepo.read();
            const product = inventory.products?.find(p => p.id === productId);
            
            if (product) {
                await this.orchestrator.updateProductStock(productId, product.stock, currentPrice);
            }
            
            // Publish inventory update event
            await this.publishInventoryUpdated({
                productId,
                type: 'PRICE_CHANGE',
                previousPrice,
                currentPrice,
                source,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            this.logger.error('Error handling price change event:', error);
        }
    }

    /**
     * Handle product update events
     */
    async handleProductUpdated(data) {
        try {
            this.logger.info('Processing product update event:', data);
            
            const { productId, changes } = data;
            
            // Check if stock or price changed
            if (changes.stock !== undefined || changes.price !== undefined) {
                const inventory = await this.orchestrator.inventoryRepo.read();
                const product = inventory.products?.find(p => p.id === productId);
                
                if (product) {
                    const newStock = changes.stock !== undefined ? changes.stock : product.stock;
                    const newPrice = changes.price !== undefined ? changes.price : product.price;
                    
                    await this.orchestrator.updateProductStock(productId, newStock, newPrice);
                }
            }

        } catch (error) {
            this.logger.error('Error handling product update event:', error);
        }
    }

    /**
     * Handle listing created events
     */
    async handleListingCreated(data) {
        try {
            this.logger.info('Processing listing created event:', data);
            
            const { productId, listingData } = data;
            
            // Ensure product is tracked in inventory
            const inventory = await this.orchestrator.inventoryRepo.read();
            let product = inventory.products?.find(p => p.id === productId);
            
            if (!product) {
                // Add new product to inventory tracking
                if (!inventory.products) {
                    inventory.products = [];
                }
                
                product = {
                    id: productId,
                    name: listingData.title || listingData.name,
                    stock: listingData.stock || 0,
                    price: listingData.price || 0,
                    listingStatus: 'ACTIVE',
                    createdAt: new Date().toISOString(),
                    lastSyncAt: new Date().toISOString()
                };
                
                inventory.products.push(product);
                await this.orchestrator.inventoryRepo.write(inventory);
                
                this.logger.info(`Added new product to inventory tracking: ${productId}`);
            }

        } catch (error) {
            this.logger.error('Error handling listing created event:', error);
        }
    }

    /**
     * Handle low stock events
     */
    async handleLowStockEvent(data) {
        try {
            this.logger.info('Processing low stock event:', data);
            
            const { productId, currentStock, threshold } = data;
            
            // Generate alert
            await this.orchestrator.generateLowStockAlert({
                id: productId,
                stock: currentStock
            });
            
            // Publish alert event
            await this.publishInventoryAlert({
                type: 'LOW_STOCK',
                productId,
                currentStock,
                threshold,
                severity: currentStock <= 5 ? 'HIGH' : 'MEDIUM',
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            this.logger.error('Error handling low stock event:', error);
        }
    }

    /**
     * Publish inventory updated event
     */
    async publishInventoryUpdated(data) {
        try {
            await this.eventBus.publish('inventory.updated', data);
            this.logger.info('Published inventory.updated event:', data);
        } catch (error) {
            this.logger.error('Error publishing inventory updated event:', error);
        }
    }

    /**
     * Publish inventory alert event
     */
    async publishInventoryAlert(data) {
        try {
            await this.eventBus.publish('inventory.alert', data);
            this.logger.info('Published inventory.alert event:', data);
        } catch (error) {
            this.logger.error('Error publishing inventory alert event:', error);
        }
    }

    /**
     * Publish listing status change event
     */
    async publishListingStatusChanged(data) {
        try {
            await this.eventBus.publish('listing.status_changed', data);
            this.logger.info('Published listing.status_changed event:', data);
        } catch (error) {
            this.logger.error('Error publishing listing status change event:', error);
        }
    }

    /**
     * Handle service shutdown
     */
    async close() {
        try {
            if (this.eventBus) {
                // Unsubscribe from events if needed
                this.logger.info('Closing inventory sync event integration');
            }
        } catch (error) {
            this.logger.error('Error closing event integration:', error);
        }
    }
}

module.exports = EventIntegration;