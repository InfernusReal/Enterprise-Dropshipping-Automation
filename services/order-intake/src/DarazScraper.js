const puppeteer = require('puppeteer');
const winston = require('winston');
const cheerio = require('cheerio');
const moment = require('moment');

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

class DarazScraper {
    constructor() {
        this.browser = null;
        this.page = null;
        this.ready = false;
        this.loggedIn = false;
        
        // Configuration
        this.config = {
            headless: process.env.PUPPETEER_HEADLESS !== 'false',
            timeout: parseInt(process.env.SCRAPER_TIMEOUT) || 30000,
            viewport: { width: 1920, height: 1080 },
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        };
        
        // Selectors for Daraz seller center
        this.selectors = {
            loginEmail: 'input[name="loginId"]',
            loginPassword: 'input[name="password"]',
            loginButton: 'button[type="submit"]',
            ordersMenu: 'a[href*="orders"]',
            ordersTable: '.order-list-table',
            orderRow: '.order-item',
            orderNumber: '.order-number',
            orderDate: '.order-date',
            customerInfo: '.customer-info',
            orderAmount: '.order-amount',
            orderStatus: '.order-status',
            productDetails: '.product-details',
            shippingInfo: '.shipping-info'
        };
        
        // Stats tracking
        this.stats = {
            totalScrapes: 0,
            successfulScrapes: 0,
            failedScrapes: 0,
            ordersExtracted: 0,
            lastScrape: null
        };
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Daraz Scraper');
            
            // Launch browser
            this.browser = await puppeteer.launch({
                headless: this.config.headless,
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                    '--disable-web-security',
                    '--disable-features=VizDisplayCompositor'
                ]
            });
            
            // Create page
            this.page = await this.browser.newPage();
            await this.page.setViewport(this.config.viewport);
            await this.page.setUserAgent(this.config.userAgent);
            
            // Set timeouts
            this.page.setDefaultTimeout(this.config.timeout);
            
            this.ready = true;
            logger.info('✅ Daraz Scraper initialized successfully');
            
        } catch (error) {
            logger.error('❌ Daraz Scraper initialization failed:', error.message);
            throw error;
        }
    }
    
    isReady() {
        return this.ready && this.browser && !this.browser.isConnected === false;
    }
    
    async login() {
        if (this.loggedIn) {
            return true;
        }
        
        try {
            logger.info('🔐 Logging into Daraz Seller Center');
            
            const loginUrl = 'https://sellercenter.daraz.pk/login';
            await this.page.goto(loginUrl, { waitUntil: 'networkidle0' });
            
            // Wait for login form
            await this.page.waitForSelector(this.selectors.loginEmail);
            
            // Enter credentials
            await this.page.type(this.selectors.loginEmail, process.env.DARAZ_EMAIL);
            await this.page.type(this.selectors.loginPassword, process.env.DARAZ_PASSWORD);
            
            // Click login
            await Promise.all([
                this.page.click(this.selectors.loginButton),
                this.page.waitForNavigation({ waitUntil: 'networkidle0' })
            ]);
            
            // Check if login was successful
            const currentUrl = this.page.url();
            if (currentUrl.includes('dashboard') || currentUrl.includes('orders')) {
                this.loggedIn = true;
                logger.info('✅ Successfully logged into Daraz');
                return true;
            } else {
                throw new Error('Login failed - redirected to unexpected page');
            }
            
        } catch (error) {
            logger.error('❌ Daraz login failed:', error.message);
            throw error;
        }
    }
    
    async scrapeOrders(options = {}) {
        try {
            this.stats.totalScrapes++;
            this.stats.lastScrape = new Date().toISOString();
            
            logger.info('🕷️ Starting Daraz order scraping');
            
            // Ensure we're logged in
            if (!this.loggedIn) {
                await this.login();
            }
            
            // Navigate to orders page
            const ordersUrl = 'https://sellercenter.daraz.pk/orders';
            await this.page.goto(ordersUrl, { waitUntil: 'networkidle0' });
            
            // Apply filters if provided
            if (options.startTime || options.endTime) {
                await this._applyDateFilters(options.startTime, options.endTime);
            }
            
            // Extract orders
            const orders = await this._extractOrdersFromPage();
            
            // Handle pagination if needed
            if (options.limit && orders.length < options.limit) {
                const additionalOrders = await this._handlePagination(options.limit - orders.length);
                orders.push(...additionalOrders);
            }
            
            this.stats.successfulScrapes++;
            this.stats.ordersExtracted += orders.length;
            
            logger.info(`✅ Successfully scraped ${orders.length} orders`);
            
            return orders;
            
        } catch (error) {
            this.stats.failedScrapes++;
            logger.error('❌ Order scraping failed:', error.message);
            throw error;
        }
    }
    
    async _extractOrdersFromPage() {
        try {
            // Wait for orders table to load
            await this.page.waitForSelector(this.selectors.ordersTable, { timeout: 10000 });
            
            // Get page content
            const content = await this.page.content();
            const $ = cheerio.load(content);
            
            const orders = [];
            
            // Extract each order row
            $(this.selectors.orderRow).each((index, element) => {
                try {
                    const order = this._extractOrderData($, element);
                    if (order) {
                        orders.push(order);
                    }
                } catch (error) {
                    logger.warning(`⚠️ Failed to extract order at index ${index}:`, error.message);
                }
            });
            
            return orders;
            
        } catch (error) {
            logger.error('❌ Failed to extract orders from page:', error.message);
            return [];
        }
    }
    
    _extractOrderData($, element) {
        const $el = $(element);
        
        // Extract basic order information
        const orderNumber = $el.find(this.selectors.orderNumber).text().trim();
        const orderDate = $el.find(this.selectors.orderDate).text().trim();
        const customerInfo = $el.find(this.selectors.customerInfo).text().trim();
        const orderAmount = $el.find(this.selectors.orderAmount).text().trim();
        const orderStatus = $el.find(this.selectors.orderStatus).text().trim();
        
        if (!orderNumber) {
            return null;
        }
        
        // Parse order amount
        const amountMatch = orderAmount.match(/Rs[.\s]*([0-9,]+)/);
        const parsedAmount = amountMatch ? parseFloat(amountMatch[1].replace(/,/g, '')) : 0;
        
        // Parse order date
        const parsedDate = moment(orderDate, ['DD/MM/YYYY', 'DD-MM-YYYY', 'YYYY-MM-DD']).toISOString();
        
        // Extract product details
        const products = [];
        $el.find(this.selectors.productDetails).each((index, productEl) => {
            const $prod = $(productEl);
            const productName = $prod.find('.product-name').text().trim();
            const productSku = $prod.find('.product-sku').text().trim();
            const productPrice = $prod.find('.product-price').text().trim();
            const quantity = $prod.find('.quantity').text().trim();
            
            if (productName) {
                products.push({
                    name: productName,
                    sku: productSku,
                    price: productPrice,
                    quantity: parseInt(quantity) || 1
                });
            }
        });
        
        // Extract shipping information
        const shippingInfo = $el.find(this.selectors.shippingInfo).text().trim();
        const shippingAddress = this._extractShippingAddress($el);
        
        return {
            id: orderNumber,
            orderNumber: orderNumber,
            orderDate: parsedDate,
            status: orderStatus,
            amount: parsedAmount,
            currency: 'PKR',
            customer: {
                info: customerInfo,
                shippingAddress: shippingAddress
            },
            products: products,
            shipping: {
                info: shippingInfo,
                address: shippingAddress
            },
            source: 'daraz',
            scrapedAt: new Date().toISOString()
        };
    }
    
    _extractShippingAddress($el) {
        // Try to extract shipping address from various possible locations
        const addressSelectors = [
            '.shipping-address',
            '.delivery-address',
            '.customer-address',
            '.address-info'
        ];
        
        for (const selector of addressSelectors) {
            const address = $el.find(selector).text().trim();
            if (address) {
                return address;
            }
        }
        
        return null;
    }
    
    async _applyDateFilters(startTime, endTime) {
        try {
            // Look for date filter controls
            const dateFromSelector = 'input[name="dateFrom"], #dateFrom, .date-from';
            const dateToSelector = 'input[name="dateTo"], #dateTo, .date-to';
            
            if (startTime) {
                const startDate = moment(startTime).format('DD/MM/YYYY');
                await this.page.waitForSelector(dateFromSelector, { timeout: 5000 });
                await this.page.type(dateFromSelector, startDate);
            }
            
            if (endTime) {
                const endDate = moment(endTime).format('DD/MM/YYYY');
                await this.page.waitForSelector(dateToSelector, { timeout: 5000 });
                await this.page.type(dateToSelector, endDate);
            }
            
            // Click apply filter button
            const applyButton = 'button[type="submit"], .apply-filter, .filter-apply';
            await this.page.click(applyButton);
            await this.page.waitForNavigation({ waitUntil: 'networkidle0' });
            
        } catch (error) {
            logger.warning('⚠️ Could not apply date filters:', error.message);
        }
    }
    
    async _handlePagination(remainingLimit) {
        const additionalOrders = [];
        let hasNextPage = true;
        
        while (hasNextPage && additionalOrders.length < remainingLimit) {
            try {
                // Look for next page button
                const nextPageSelector = '.pagination .next, .page-next, [aria-label="Next"]';
                const nextPageExists = await this.page.$(nextPageSelector);
                
                if (nextPageExists) {
                    await this.page.click(nextPageSelector);
                    await this.page.waitForNavigation({ waitUntil: 'networkidle0' });
                    
                    const pageOrders = await this._extractOrdersFromPage();
                    additionalOrders.push(...pageOrders);
                    
                } else {
                    hasNextPage = false;
                }
                
            } catch (error) {
                logger.warning('⚠️ Pagination handling failed:', error.message);
                hasNextPage = false;
            }
        }
        
        return additionalOrders.slice(0, remainingLimit);
    }
    
    async getStats() {
        return {
            ...this.stats,
            ready: this.ready,
            loggedIn: this.loggedIn,
            browserConnected: this.browser && this.browser.isConnected()
        };
    }
    
    async cleanup() {
        try {
            if (this.page) {
                await this.page.close();
            }
            
            if (this.browser) {
                await this.browser.close();
            }
            
            this.ready = false;
            this.loggedIn = false;
            
            logger.info('🧹 Daraz Scraper cleanup completed');
            
        } catch (error) {
            logger.error('❌ Daraz Scraper cleanup failed:', error.message);
        }
    }
}

module.exports = DarazScraper;