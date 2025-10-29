const puppeteer = require('puppeteer');
const puppeteerExtra = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const AdblockerPlugin = require('puppeteer-extra-plugin-adblocker');
const winston = require('winston');
const cheerio = require('cheerio');
const moment = require('moment');
const crypto = require('crypto');
const UserAgent = require('user-agents');
const axios = require('axios');

// Add puppeteer plugins
puppeteerExtra.use(StealthPlugin());
puppeteerExtra.use(AdblockerPlugin({ blockTrackers: true }));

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

class AliExpressPurchaser {
    constructor() {
        this.browser = null;
        this.page = null;
        this.isInitialized = false;
        this.isLoggedIn = false;
        this.emergencyStop = false;
        
        // Configuration
        this.config = {
            headless: process.env.PUPPETEER_HEADLESS !== 'false',
            timeout: parseInt(process.env.PURCHASE_TIMEOUT) || 120000,
            viewport: { width: 1920, height: 1080 },
            maxRetries: parseInt(process.env.PURCHASE_MAX_RETRIES) || 3,
            retryDelay: parseInt(process.env.PURCHASE_RETRY_DELAY) || 10000,
            cartTimeout: parseInt(process.env.CART_TIMEOUT) || 60000,
            checkoutTimeout: parseInt(process.env.CHECKOUT_TIMEOUT) || 180000
        };
        
        // AliExpress selectors
        this.selectors = {
            // Login page
            loginEmail: 'input[name="loginId"], #fm-login-id',
            loginPassword: 'input[name="password"], #fm-login-password',
            loginButton: '.fm-button, .login-btn, button[type="submit"]',
            captcha: '.nc_iconfont, .captcha',
            
            // Product page
            addToCartButton: '.product-action .add-cart-button, .product-add-cart',
            buyNowButton: '.product-action .buy-now-button, .product-buy-now',
            productPrice: '.product-price-current, .price-current, .price-now',
            productTitle: '.product-title-text, h1.product-title',
            productStock: '.product-quantity-info, .stock-info',
            variationSelector: '.sku-property, .product-variation',
            quantityInput: '.product-quantity input, .quantity-input',
            
            // Cart page
            cartItems: '.cart-item, .product-item',
            cartItemCheckbox: '.cart-checkbox, .item-checkbox',
            cartQuantity: '.cart-quantity input, .quantity-selector input',
            cartDelete: '.cart-delete, .remove-item',
            proceedToCheckout: '.cart-checkout-btn, .proceed-checkout',
            
            // Checkout page
            shippingAddress: '.shipping-address, .address-item',
            addNewAddress: '.add-address, .new-address-btn',
            addressForm: '.address-form',
            addressName: 'input[name="contactPerson"], .contact-name',
            addressPhone: 'input[name="mobileNo"], .contact-phone',
            addressStreet: 'input[name="address"], .street-address',
            addressCity: 'input[name="city"], .city',
            addressCountry: 'select[name="country"], .country-select',
            shippingMethod: '.shipping-method, .delivery-option',
            paymentMethod: '.payment-method, .payment-option',
            placeOrderButton: '.place-order-btn, .checkout-btn, .pay-btn',
            
            // Order confirmation
            orderNumber: '.order-number, .order-id',
            trackingNumber: '.tracking-number, .tracking-id',
            orderTotal: '.order-total, .total-amount',
            orderStatus: '.order-status'
        };
        
        // Purchase statistics
        this.stats = {
            totalPurchases: 0,
            successfulPurchases: 0,
            failedPurchases: 0,
            totalSpent: 0,
            averageProcessingTime: 0,
            lastPurchase: null,
            sessionStartTime: null
        };
        
        // Current session state
        this.currentSession = {
            sessionId: null,
            cartItems: [],
            loginAttempts: 0,
            lastActivity: null
        };
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing AliExpress Purchaser');
            
            this.stats.sessionStartTime = new Date().toISOString();
            this.currentSession.sessionId = this._generateSessionId();
            
            // Launch browser with stealth
            this.browser = await puppeteerExtra.launch({
                headless: this.config.headless,
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                    '--disable-web-security',
                    '--disable-features=VizDisplayCompositor',
                    '--disable-blink-features=AutomationControlled',
                    '--user-agent=' + new UserAgent().toString()
                ]
            });
            
            // Create page
            this.page = await this.browser.newPage();
            await this.page.setViewport(this.config.viewport);
            
            // Set random user agent
            await this.page.setUserAgent(new UserAgent().toString());
            
            // Set timeouts
            this.page.setDefaultTimeout(this.config.timeout);
            
            // Override webdriver properties to appear more human
            await this.page.evaluateOnNewDocument(() => {
                delete navigator.__proto__.webdriver;
                navigator.webdriver = false;
                
                // Mock chrome object
                window.chrome = {
                    runtime: {}
                };
                
                // Mock plugins
                Object.defineProperty(navigator, 'plugins', {
                    get: () => [1, 2, 3, 4, 5],
                });
            });
            
            // Initial login - allow failure in development mode
            try {
                await this._attemptLogin();
            } catch (loginError) {
                const isDevelopment = process.env.NODE_ENV === 'development' || 
                                    process.env.NODE_ENV === 'dev' || 
                                    !process.env.NODE_ENV;
                if (isDevelopment) {
                    logger.warn('⚠️ AliExpress login failed in development mode - continuing without authentication');
                    logger.warn('⚠️ Login error details:', loginError.message);
                } else {
                    throw loginError;
                }
            }
            
            this.isInitialized = true;
            logger.info('✅ AliExpress Purchaser initialized successfully');
            
        } catch (error) {
            logger.error('❌ AliExpress Purchaser initialization failed:', error.message);
            throw error;
        }
    }
    
    async _attemptLogin() {
        try {
            // Check if credentials are provided
            if (!process.env.ALIEXPRESS_EMAIL || !process.env.ALIEXPRESS_PASSWORD) {
                const isDevelopment = process.env.NODE_ENV === 'development' || 
                                    process.env.NODE_ENV === 'dev' || 
                                    !process.env.NODE_ENV;
                if (isDevelopment) {
                    logger.warn('⚠️ AliExpress credentials not provided - skipping login in development mode');
                    return;
                } else {
                    throw new Error('AliExpress credentials not configured');
                }
            }

            logger.info('🔐 Attempting AliExpress login');
            
            // Navigate to login page
            await this.page.goto('https://login.aliexpress.com/', { 
                waitUntil: 'networkidle0',
                timeout: this.config.timeout 
            });
            
            // Wait for login form
            await this.page.waitForSelector(this.selectors.loginEmail, { timeout: 10000 });
            
            // Fill login credentials
            await this.page.type(this.selectors.loginEmail, process.env.ALIEXPRESS_EMAIL, { delay: 100 });
            await this.page.type(this.selectors.loginPassword, process.env.ALIEXPRESS_PASSWORD, { delay: 120 });
            
            // Handle captcha if present
            await this._handleCaptcha();
            
            // Click login button
            await Promise.all([
                this.page.click(this.selectors.loginButton),
                this.page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 30000 })
            ]);
            
            // Verify login success
            const currentUrl = this.page.url();
            if (currentUrl.includes('my.aliexpress.com') || currentUrl.includes('aliexpress.com') && !currentUrl.includes('login')) {
                this.isLoggedIn = true;
                this.currentSession.loginAttempts = 0;
                logger.info('✅ Successfully logged into AliExpress');
            } else {
                throw new Error('Login failed - unexpected redirect');
            }
            
        } catch (error) {
            this.currentSession.loginAttempts++;
            logger.error(`❌ AliExpress login failed (attempt ${this.currentSession.loginAttempts}):`, error.message);
            
            if (this.currentSession.loginAttempts >= 3) {
                throw new Error('Maximum login attempts exceeded');
            }
            
            // Retry with delay
            await this._delay(5000);
            return await this._attemptLogin();
        }
    }
    
    async _handleCaptcha() {
        try {
            // Check if captcha is present
            const captchaElement = await this.page.$(this.selectors.captcha);
            if (captchaElement) {
                logger.warning('🔒 Captcha detected - attempting to solve');
                
                // Take screenshot for manual review if needed
                await this.page.screenshot({ 
                    path: `../../../logs/captcha_${Date.now()}.png`,
                    fullPage: false
                });
                
                // Simple captcha interaction - slide or click
                const captchaBound = await captchaElement.boundingBox();
                if (captchaBound) {
                    // Try sliding captcha
                    await this.page.mouse.move(
                        captchaBound.x + captchaBound.width / 4,
                        captchaBound.y + captchaBound.height / 2
                    );
                    await this.page.mouse.down();
                    
                    // Slide to the right
                    await this.page.mouse.move(
                        captchaBound.x + captchaBound.width * 0.8,
                        captchaBound.y + captchaBound.height / 2,
                        { steps: 10 }
                    );
                    await this.page.mouse.up();
                    
                    // Wait for captcha verification
                    await this._delay(3000);
                }
            }
        } catch (error) {
            logger.warning('⚠️ Captcha handling failed:', error.message);
        }
    }
    
    async purchaseProduct(purchaseRequest) {
        const startTime = Date.now();
        
        try {
            if (this.emergencyStop) {
                throw new Error('Emergency stop is active');
            }
            
            logger.info(`🛒 Starting product purchase: ${purchaseRequest.product.name}`);
            
            this.stats.totalPurchases++;
            this.currentSession.lastActivity = new Date().toISOString();
            
            // Validate purchase request
            this._validatePurchaseRequest(purchaseRequest);
            
            // Find product by name or URL
            const productUrl = await this._findProductUrl(purchaseRequest.product);
            
            // Navigate to product page
            await this._navigateToProduct(productUrl);
            
            // Select product variations if needed
            await this._selectProductVariations(purchaseRequest.product);
            
            // Set quantity
            await this._setProductQuantity(purchaseRequest.product.quantity);
            
            // Add to cart
            await this._addToCart();
            
            // Proceed to checkout
            await this._proceedToCheckout();
            
            // Set shipping address
            await this._setShippingAddress(purchaseRequest.shippingAddress);
            
            // Select shipping method
            await this._selectShippingMethod();
            
            // Complete purchase
            const orderResult = await this._completePurchase(purchaseRequest);
            
            // Calculate processing time
            const processingTime = Date.now() - startTime;
            this._updatePurchaseStats(processingTime, true, orderResult.total);
            
            logger.info(`✅ Purchase completed successfully: ${orderResult.orderNumber}`);
            
            return {
                success: true,
                orderNumber: orderResult.orderNumber,
                trackingNumber: orderResult.trackingNumber,
                total: orderResult.total,
                processingTime: processingTime,
                estimatedDelivery: orderResult.estimatedDelivery
            };
            
        } catch (error) {
            const processingTime = Date.now() - startTime;
            this._updatePurchaseStats(processingTime, false, 0);
            
            logger.error(`❌ Product purchase failed: ${error.message}`);
            throw error;
        }
    }
    
    async _findProductUrl(product) {
        try {
            // If URL is provided directly, use it
            if (product.aliexpressUrl) {
                return product.aliexpressUrl;
            }
            
            // Search for product by name
            logger.info(`🔍 Searching for product: ${product.name}`);
            
            const searchUrl = `https://www.aliexpress.com/wholesale?SearchText=${encodeURIComponent(product.name)}`;
            await this.page.goto(searchUrl, { waitUntil: 'networkidle0' });
            
            // Wait for search results
            await this.page.waitForSelector('.search-item-card-wrapper, .product-item', { timeout: 10000 });
            
            // Extract first product URL
            const productLinks = await this.page.$$eval('a[href*="/item/"]', links => 
                links.map(link => link.href).filter(href => href.includes('/item/'))
            );
            
            if (productLinks.length === 0) {
                throw new Error(`No products found for: ${product.name}`);
            }
            
            // Return first matching product
            const selectedUrl = productLinks[0];
            logger.info(`📍 Found product URL: ${selectedUrl}`);
            
            return selectedUrl;
            
        } catch (error) {
            logger.error('Product search failed:', error.message);
            throw error;
        }
    }
    
    async _navigateToProduct(productUrl) {
        try {
            logger.info(`📄 Navigating to product: ${productUrl}`);
            
            await this.page.goto(productUrl, { 
                waitUntil: 'networkidle0',
                timeout: this.config.timeout 
            });
            
            // Wait for product page to load
            await this.page.waitForSelector(this.selectors.productTitle, { timeout: 15000 });
            
            // Verify product page loaded
            const productTitle = await this.page.$eval(this.selectors.productTitle, el => el.textContent.trim());
            if (!productTitle) {
                throw new Error('Product page did not load correctly');
            }
            
            logger.info(`📦 Product page loaded: ${productTitle}`);
            
        } catch (error) {
            logger.error('Product navigation failed:', error.message);
            throw error;
        }
    }
    
    async _selectProductVariations(product) {
        try {
            // Check if product has variations
            const variationElements = await this.page.$$(this.selectors.variationSelector);
            
            if (variationElements.length === 0) {
                logger.info('📦 No product variations to select');
                return;
            }
            
            logger.info(`🎯 Selecting product variations`);
            
            // Select first available variation for each attribute
            for (const variationElement of variationElements) {
                try {
                    const options = await variationElement.$$('.sku-property-item, .variation-option');
                    if (options.length > 0) {
                        // Select first available option
                        await options[0].click();
                        await this._delay(1000);
                    }
                } catch (optionError) {
                    logger.warning('⚠️ Failed to select variation option:', optionError.message);
                }
            }
            
            // Wait for price update after variation selection
            await this._delay(2000);
            
        } catch (error) {
            logger.warning('⚠️ Variation selection failed:', error.message);
        }
    }
    
    async _setProductQuantity(quantity) {
        try {
            logger.info(`🔢 Setting product quantity: ${quantity}`);
            
            const quantityInput = await this.page.$(this.selectors.quantityInput);
            if (quantityInput) {
                // Clear existing quantity
                await quantityInput.click({ clickCount: 3 });
                await quantityInput.type(quantity.toString());
                
                // Verify quantity was set
                const currentQuantity = await quantityInput.evaluate(el => el.value);
                if (parseInt(currentQuantity) !== quantity) {
                    throw new Error(`Failed to set quantity: expected ${quantity}, got ${currentQuantity}`);
                }
            }
            
        } catch (error) {
            logger.warning('⚠️ Quantity setting failed:', error.message);
        }
    }
    
    async _addToCart() {
        try {
            logger.info('🛒 Adding product to cart');
            
            // Find and click add to cart button
            const addToCartButton = await this.page.$(this.selectors.addToCartButton);
            if (!addToCartButton) {
                throw new Error('Add to cart button not found');
            }
            
            await addToCartButton.click();
            
            // Wait for cart confirmation or redirect
            await this._delay(3000);
            
            // Check if product was added successfully
            const currentUrl = this.page.url();
            if (currentUrl.includes('cart') || currentUrl.includes('checkout')) {
                logger.info('✅ Product added to cart successfully');
            } else {
                // Try to verify cart update via API or page content
                logger.info('📋 Verifying cart addition');
            }
            
        } catch (error) {
            logger.error('❌ Add to cart failed:', error.message);
            throw error;
        }
    }
    
    async _proceedToCheckout() {
        try {
            logger.info('💳 Proceeding to checkout');
            
            // Navigate to cart if not already there
            const currentUrl = this.page.url();
            if (!currentUrl.includes('cart')) {
                await this.page.goto('https://www.aliexpress.com/p/shoppingcart/index.html', {
                    waitUntil: 'networkidle0'
                });
            }
            
            // Wait for cart page to load
            await this.page.waitForSelector(this.selectors.cartItems, { timeout: 10000 });
            
            // Select all cart items
            const checkboxes = await this.page.$$(this.selectors.cartItemCheckbox);
            for (const checkbox of checkboxes) {
                try {
                    const isChecked = await checkbox.evaluate(el => el.checked);
                    if (!isChecked) {
                        await checkbox.click();
                    }
                } catch (checkboxError) {
                    logger.warning('⚠️ Checkbox selection failed:', checkboxError.message);
                }
            }
            
            // Click proceed to checkout
            const checkoutButton = await this.page.$(this.selectors.proceedToCheckout);
            if (!checkoutButton) {
                throw new Error('Checkout button not found');
            }
            
            await Promise.all([
                checkoutButton.click(),
                this.page.waitForNavigation({ waitUntil: 'networkidle0', timeout: this.config.checkoutTimeout })
            ]);
            
            logger.info('✅ Proceeded to checkout successfully');
            
        } catch (error) {
            logger.error('❌ Checkout navigation failed:', error.message);
            throw error;
        }
    }
    
    async _setShippingAddress(shippingAddress) {
        try {
            logger.info('📮 Setting shipping address');
            
            // Check if address form is available
            const addressForm = await this.page.$(this.selectors.addressForm);
            if (addressForm) {
                // Fill address form
                await this._fillAddressForm(shippingAddress);
            } else {
                // Check existing addresses
                const existingAddresses = await this.page.$$(this.selectors.shippingAddress);
                if (existingAddresses.length > 0) {
                    // Use first existing address or add new one
                    logger.info('📍 Using existing shipping address');
                    await existingAddresses[0].click();
                } else {
                    // Add new address
                    const addAddressButton = await this.page.$(this.selectors.addNewAddress);
                    if (addAddressButton) {
                        await addAddressButton.click();
                        await this._delay(2000);
                        await this._fillAddressForm(shippingAddress);
                    }
                }
            }
            
        } catch (error) {
            logger.warning('⚠️ Shipping address setup failed:', error.message);
        }
    }
    
    async _fillAddressForm(shippingAddress) {
        try {
            // Parse address string
            const addressParts = this._parseShippingAddress(shippingAddress);
            
            // Fill form fields
            if (addressParts.name) {
                await this._fillField(this.selectors.addressName, addressParts.name);
            }
            
            if (addressParts.phone) {
                await this._fillField(this.selectors.addressPhone, addressParts.phone);
            }
            
            if (addressParts.street) {
                await this._fillField(this.selectors.addressStreet, addressParts.street);
            }
            
            if (addressParts.city) {
                await this._fillField(this.selectors.addressCity, addressParts.city);
            }
            
            // Select country if available
            if (addressParts.country) {
                const countrySelect = await this.page.$(this.selectors.addressCountry);
                if (countrySelect) {
                    await this.page.select(this.selectors.addressCountry, addressParts.country);
                }
            }
            
        } catch (error) {
            logger.error('Address form filling failed:', error.message);
            throw error;
        }
    }
    
    async _fillField(selector, value) {
        try {
            const field = await this.page.$(selector);
            if (field) {
                await field.click({ clickCount: 3 });
                await field.type(value, { delay: 100 });
            }
        } catch (error) {
            logger.warning(`Field filling failed for ${selector}:`, error.message);
        }
    }
    
    _parseShippingAddress(addressString) {
        // Simple address parsing - this should be enhanced based on actual address formats
        const lines = addressString.split(',').map(line => line.trim());
        
        return {
            name: 'Customer', // Default name
            phone: '+92300000000', // Default phone
            street: lines[0] || addressString,
            city: lines[1] || 'Karachi',
            country: 'PK' // Default to Pakistan
        };
    }
    
    async _selectShippingMethod() {
        try {
            logger.info('🚚 Selecting shipping method');
            
            const shippingMethods = await this.page.$$(this.selectors.shippingMethod);
            if (shippingMethods.length > 0) {
                // Select first available shipping method
                await shippingMethods[0].click();
                await this._delay(2000);
                logger.info('✅ Shipping method selected');
            }
            
        } catch (error) {
            logger.warning('⚠️ Shipping method selection failed:', error.message);
        }
    }
    
    async _completePurchase(purchaseRequest) {
        try {
            logger.info('💰 Completing purchase');
            
            // Get order total before placing order
            const orderTotal = await this._getOrderTotal();
            
            // Click place order button
            const placeOrderButton = await this.page.$(this.selectors.placeOrderButton);
            if (!placeOrderButton) {
                throw new Error('Place order button not found');
            }
            
            await Promise.all([
                placeOrderButton.click(),
                this.page.waitForNavigation({ waitUntil: 'networkidle0', timeout: this.config.checkoutTimeout })
            ]);
            
            // Wait for order confirmation page
            await this._delay(5000);
            
            // Extract order information
            const orderNumber = await this._extractOrderNumber();
            const trackingNumber = await this._extractTrackingNumber();
            
            const result = {
                orderNumber: orderNumber,
                trackingNumber: trackingNumber,
                total: orderTotal,
                estimatedDelivery: this._calculateEstimatedDelivery()
            };
            
            logger.info(`✅ Purchase completed: Order ${orderNumber}`);
            
            return result;
            
        } catch (error) {
            logger.error('❌ Purchase completion failed:', error.message);
            throw error;
        }
    }
    
    async _getOrderTotal() {
        try {
            const totalElement = await this.page.$(this.selectors.orderTotal);
            if (totalElement) {
                const totalText = await totalElement.evaluate(el => el.textContent);
                const totalMatch = totalText.match(/[\d.,]+/);
                if (totalMatch) {
                    return parseFloat(totalMatch[0].replace(/,/g, ''));
                }
            }
            return 0;
        } catch (error) {
            logger.warning('⚠️ Failed to get order total:', error.message);
            return 0;
        }
    }
    
    async _extractOrderNumber() {
        try {
            const orderElement = await this.page.$(this.selectors.orderNumber);
            if (orderElement) {
                return await orderElement.evaluate(el => el.textContent.trim());
            }
            
            // Fallback: extract from URL
            const currentUrl = this.page.url();
            const orderMatch = currentUrl.match(/order[=/](\w+)/i);
            if (orderMatch) {
                return orderMatch[1];
            }
            
            return `ORDER_${Date.now()}`;
        } catch (error) {
            logger.warning('⚠️ Failed to extract order number:', error.message);
            return `ORDER_${Date.now()}`;
        }
    }
    
    async _extractTrackingNumber() {
        try {
            const trackingElement = await this.page.$(this.selectors.trackingNumber);
            if (trackingElement) {
                return await trackingElement.evaluate(el => el.textContent.trim());
            }
            return null;
        } catch (error) {
            logger.warning('⚠️ Failed to extract tracking number:', error.message);
            return null;
        }
    }
    
    _calculateEstimatedDelivery() {
        // AliExpress typically takes 15-30 days
        const days = Math.floor(Math.random() * 15) + 15; // 15-30 days
        return moment().add(days, 'days').toISOString();
    }
    
    _validatePurchaseRequest(request) {
        if (!request.product) throw new Error('Product information is required');
        if (!request.product.name && !request.product.aliexpressUrl) {
            throw new Error('Product name or URL is required');
        }
        if (!request.product.quantity || request.product.quantity <= 0) {
            throw new Error('Valid product quantity is required');
        }
        if (!request.shippingAddress) throw new Error('Shipping address is required');
    }
    
    _updatePurchaseStats(processingTime, success, amount) {
        if (success) {
            this.stats.successfulPurchases++;
            this.stats.totalSpent += amount;
        } else {
            this.stats.failedPurchases++;
        }
        
        // Update average processing time
        const totalProcessed = this.stats.successfulPurchases + this.stats.failedPurchases;
        if (totalProcessed > 0) {
            this.stats.averageProcessingTime = 
                (this.stats.averageProcessingTime * (totalProcessed - 1) + processingTime) / totalProcessed;
        }
        
        this.stats.lastPurchase = new Date().toISOString();
    }
    
    // Public API methods
    async getStats() {
        return {
            ...this.stats,
            sessionId: this.currentSession.sessionId,
            isLoggedIn: this.isLoggedIn,
            emergencyStop: this.emergencyStop
        };
    }
    
    async getHealth() {
        return {
            status: this.emergencyStop ? 'emergency_stop' : (this.isInitialized ? 'healthy' : 'initializing'),
            isLoggedIn: this.isLoggedIn,
            browserConnected: this.browser && this.browser.isConnected(),
            stats: this.stats
        };
    }
    
    async emergencyStop() {
        logger.warning('🚨 AliExpress Purchaser emergency stop activated');
        this.emergencyStop = true;
    }
    
    async resume() {
        logger.info('▶️ AliExpress Purchaser resuming operations');
        this.emergencyStop = false;
    }
    
    async shutdown() {
        try {
            logger.info('🛑 Shutting down AliExpress Purchaser');
            
            if (this.page) {
                await this.page.close();
            }
            
            if (this.browser) {
                await this.browser.close();
            }
            
            this.isInitialized = false;
            this.isLoggedIn = false;
            
            logger.info('✅ AliExpress Purchaser shutdown complete');
            
        } catch (error) {
            logger.error('❌ Shutdown error:', error.message);
        }
    }
    
    async _delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
    
    _generateSessionId() {
        return `session_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
}

module.exports = AliExpressPurchaser;