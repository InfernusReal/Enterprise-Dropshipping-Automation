const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const winston = require('winston');

puppeteer.use(StealthPlugin());

class DarazPublisher {
    constructor() {
        this.browser = null;
        this.page = null;
        this.loggedIn = false;
        
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.printf(({ timestamp, level, message }) => {
                    return `${timestamp} [DARAZ-PUBLISHER] [${level}] ${message}`;
                })
            ),
            transports: [new winston.transports.Console()]
        });
    }
    
    async initialize() {
        this.logger.info('🚀 Initializing Daraz Publisher');
        
        // Don't launch browser immediately - launch it when needed
        this.logger.info('✅ Daraz Publisher initialized (browser will launch on first use)');
    }
    
    async ensureBrowserReady() {
        if (!this.browser) {
            this.logger.info('🚀 Launching browser for Daraz operations');
            
            this.browser = await puppeteer.launch({
                headless: false, // Set to true for production
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-blink-features=AutomationControlled',
                    '--disable-web-security',
                    '--disable-features=VizDisplayCompositor'
                ]
            });
            
            this.page = await this.browser.newPage();
            await this.page.setViewport({ width: 1366, height: 768 });
            
            this.logger.info('✅ Browser launched successfully');
        }
        return true;
    }
    
    async login() {
        if (this.loggedIn) return true;
        
        // Check if credentials are provided
        if (!process.env.DARAZ_EMAIL || !process.env.DARAZ_PASSWORD) {
            this.logger.warn('⚠️ Daraz credentials not provided - running in mock mode');
            this.loggedIn = true; // Mock login for testing
            return true;
        }
        
        try {
            // Ensure browser is ready before attempting login
            await this.ensureBrowserReady();
            
            this.logger.info('🔐 Logging into Daraz Seller Center');
            
            await this.page.goto('https://sellercenter.daraz.pk/login', { 
                waitUntil: 'networkidle0' 
            });
            
            // Wait for login form
            await this.page.waitForSelector('input[type="email"]');
            
            // Enter credentials (from environment variables)
            await this.page.type('input[type="email"]', process.env.DARAZ_EMAIL);
            await this.page.type('input[type="password"]', process.env.DARAZ_PASSWORD);
            
            // Click login and wait for navigation
            await Promise.all([
                this.page.click('button[type="submit"]'),
                this.page.waitForNavigation({ waitUntil: 'networkidle0' })
            ]);
            
            // Verify login success
            const url = this.page.url();
            if (url.includes('dashboard') || url.includes('products')) {
                this.loggedIn = true;
                this.logger.info('✅ Successfully logged into Daraz Seller Center');
                return true;
            }
            
            throw new Error('Login failed - unexpected redirect');
            
        } catch (error) {
            this.logger.error(`❌ Daraz login failed: ${error.message}`);
            throw error;
        }
    }
    
    async publishListing(listingData) {
        try {
            this.logger.info(`📝 Publishing listing: ${listingData.title}`);
            
            // Check if credentials are provided
            if (!process.env.DARAZ_EMAIL || !process.env.DARAZ_PASSWORD) {
                this.logger.info('🔄 Mock publishing (no credentials provided)');
                return {
                    success: true,
                    productId: `MOCK-${Date.now()}`,
                    status: 'mock-published',
                    url: 'https://mock-daraz-url.com/product/123',
                    message: 'Mock publish successful - add credentials for real publishing'
                };
            }
            
            // Ensure browser is ready
            await this.ensureBrowserReady();
            
            // Ensure we're logged in
            if (!this.loggedIn) {
                await this.login();
            }
            
            // Navigate to "Add Product" page
            await this.page.goto('https://sellercenter.daraz.pk/products/create', {
                waitUntil: 'networkidle0'
            });
            
            // Fill product form
            await this._fillProductForm(listingData);
            
            // Upload images (if available)
            if (listingData.images && listingData.images.length > 0) {
                await this._uploadImages(listingData.images);
            }
            
            // Set pricing
            await this._setPricing(listingData);
            
            // Set inventory
            await this._setInventory(listingData);
            
            // Submit for review or auto-publish
            const publishResult = await this._submitListing(listingData.autoPublish);
            
            this.logger.info(`✅ Listing published successfully: ${publishResult.productId}`);
            
            return {
                success: true,
                productId: publishResult.productId,
                status: publishResult.status,
                url: publishResult.url,
                message: 'Listing published to Daraz successfully'
            };
            
        } catch (error) {
            this.logger.error(`❌ Failed to publish listing: ${error.message}`);
            throw error;
        }
    }
    
    async _fillProductForm(listingData) {
        // Product title
        await this.page.waitForSelector('input[name="name"]');
        await this.page.type('input[name="name"]', listingData.title);
        
        // Product description
        await this.page.waitForSelector('textarea[name="description"]');
        await this.page.type('textarea[name="description"]', listingData.description);
        
        // Category selection
        if (listingData.category) {
            await this._selectCategory(listingData.category);
        }
        
        // Brand (if available)
        if (listingData.brand) {
            await this.page.type('input[name="brand"]', listingData.brand);
        }
        
        this.logger.info('📝 Product form filled successfully');
    }
    
    async _selectCategory(categoryName) {
        // This would implement category selection logic
        // Categories in Daraz have specific IDs and hierarchies
        this.logger.info(`📂 Selecting category: ${categoryName}`);
        
        // Simplified category selection - would need category mapping
        await this.page.click('select[name="category"]');
        await this.page.select('select[name="category"]', categoryName);
    }
    
    async _uploadImages(images) {
        this.logger.info(`📸 Uploading ${images.length} product images`);
        
        // Find file upload input
        const uploadInput = await this.page.$('input[type="file"][accept*="image"]');
        
        if (uploadInput) {
            // Upload multiple images
            await uploadInput.uploadFile(...images);
            
            // Wait for upload completion
            await this.page.waitForSelector('.upload-success', { timeout: 30000 });
            this.logger.info('✅ Images uploaded successfully');
        }
    }
    
    async _setPricing(listingData) {
        this.logger.info(`💰 Setting price: ${listingData.currency} ${listingData.price}`);
        
        // Regular price
        await this.page.waitForSelector('input[name="price"]');
        await this.page.type('input[name="price"]', listingData.price.toString());
        
        // Sale price (if applicable)
        if (listingData.salePrice) {
            await this.page.type('input[name="sale_price"]', listingData.salePrice.toString());
        }
    }
    
    async _setInventory(listingData) {
        this.logger.info('📦 Setting inventory details');
        
        // Stock quantity
        const stockQuantity = listingData.stock || 999; // Default high stock
        await this.page.type('input[name="quantity"]', stockQuantity.toString());
        
        // SKU
        if (listingData.sku) {
            await this.page.type('input[name="sku"]', listingData.sku);
        }
    }
    
    async _submitListing(autoPublish = false) {
        this.logger.info(`🚀 Submitting listing (Auto-publish: ${autoPublish})`);
        
        if (autoPublish) {
            // Submit directly for publishing
            await this.page.click('button[name="publish"]');
        } else {
            // Save as draft for manual review
            await this.page.click('button[name="save_draft"]');
        }
        
        // Wait for confirmation
        await this.page.waitForSelector('.success-message', { timeout: 10000 });
        
        // Extract product ID and URL from success page
        const productId = await this.page.$eval('.product-id', el => el.textContent);
        const productUrl = this.page.url();
        
        return {
            productId,
            status: autoPublish ? 'published' : 'draft',
            url: productUrl
        };
    }
    
    async close() {
        if (this.browser) {
            await this.browser.close();
            this.logger.info('🔒 Daraz Publisher closed');
        }
    }
}

module.exports = DarazPublisher;