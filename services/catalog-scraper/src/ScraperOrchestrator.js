const AliExpressScraper = require('./AliExpressScraper');
const { CatalogRepository } = require('../../../shared/json-store');
const { getEventBus } = require('../../../shared/event-bus');
const cron = require('node-cron');
const winston = require('winston');

/**
 * Scraper Orchestrator - Manages scraping jobs and coordination
 */
class ScraperOrchestrator {
  constructor(options = {}) {
    const allowManualCaptcha = options.allowManualCaptcha ?? (process.env.ALLOW_MANUAL_CAPTCHA !== 'false');
    const autoCaptchaSolve = options.autoCaptchaSolve ?? (process.env.AUTO_CAPTCHA_SOLVE !== 'false');
    const manualCaptchaTimeout = options.manualCaptchaTimeout ?? process.env.MANUAL_CAPTCHA_TIMEOUT_MS;

    this.options = {
      ...options,
      maxConcurrentJobs: options.maxConcurrentJobs || 3,
      scrapeInterval: options.scrapeInterval || '0 */6 * * *', // Every 6 hours
      batchSize: options.batchSize || 10,
      allowManualCaptcha,
      autoCaptchaSolve,
      manualCaptchaTimeout
    };
    
    this.catalogRepo = new CatalogRepository();
    this.eventBus = getEventBus();
    this.scrapers = new Map();
    this.activeJobs = new Set();
    this.jobQueue = [];
    
    // Setup logger
    this.logger = winston.createLogger({
      level: 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
      ),
      transports: [
        new winston.transports.File({ filename: '../../../logs/scraper-orchestrator.log' }),
        new winston.transports.Console()
      ]
    });
    
    this.initializeEventHandlers();
  }

  /**
   * Initialize event handlers
   */
  initializeEventHandlers() {
    // Listen for scraping requests
    this.eventBus.subscribe('scraping.requested', async (event) => {
      await this.handleScrapeRequest(event.data);
    });
    
    // Listen for product updates to trigger re-scraping
    this.eventBus.subscribe('catalog.updated', async (event) => {
      await this.handleProductUpdate(event.data);
    });
  }

  /**
   * Start the orchestrator
   */
  async start() {
    this.logger.info('Starting Scraper Orchestrator...');
    
    // Schedule automatic scraping
    cron.schedule(this.options.scrapeInterval, async () => {
      await this.runScheduledScrape();
    });
    
    // Start processing job queue
    this.processJobQueue();
    
    this.logger.info('Scraper Orchestrator started successfully');
  }

  /**
   * Add scraping job to queue
   */
  async addScrapeJob(jobConfig) {
    const job = {
      id: require('uuid').v4(),
      type: jobConfig.type || 'product', // 'product' or 'search'
      target: jobConfig.target, // URL or search keyword
      priority: jobConfig.priority || 5,
      retries: 0,
      maxRetries: jobConfig.maxRetries || 3,
      createdAt: new Date().toISOString(),
      ...jobConfig
    };
    
    this.jobQueue.push(job);
    this.jobQueue.sort((a, b) => b.priority - a.priority); // Higher priority first
    
    this.logger.info(`Added scrape job: ${job.id} (${job.type}: ${job.target})`);
    
    return job.id;
  }

  /**
   * Process job queue
   */
  async processJobQueue() {
    while (true) {
      try {
        // Check if we can process more jobs
        if (this.activeJobs.size < this.options.maxConcurrentJobs && this.jobQueue.length > 0) {
          const now = Date.now();
          // Find first eligible job (no nextRetryAt or due)
          const idx = this.jobQueue.findIndex(j => !j.nextRetryAt || new Date(j.nextRetryAt).getTime() <= now);
          if (idx !== -1) {
            const job = this.jobQueue.splice(idx, 1)[0];
            this.processJob(job); // Fire and forget
          }
        }
        
        // Wait before checking again
        await new Promise(resolve => setTimeout(resolve, 1000));
        
      } catch (error) {
        this.logger.error('Error in job queue processing:', error);
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }
  }

  /**
   * Process individual scraping job
   */
  async processJob(job) {
    this.activeJobs.add(job.id);
    
    try {
      this.logger.info(`Processing job: ${job.id}`);
      
      const scraper = await this.getScraper();
      let result;
      
      if (job.type === 'product') {
        result = await scraper.scrapeProduct(job.target);
        await this.handleProductResult(result, job);
      } else if (job.type === 'search') {
        result = await scraper.searchProducts(job.target, job.options);
        await this.handleSearchResult(result, job);
      }
      
      this.logger.info(`Completed job: ${job.id}`);
      
    } catch (error) {
      this.logger.error(`Job failed: ${job.id}`, error);
      
      // Retry logic
      if (job.retries < job.maxRetries) {
        job.retries++;
        job.nextRetryAt = new Date(Date.now() + (job.retries * 60000)); // Exponential backoff (minutes)
        // Requeue job; will only be picked when nextRetryAt is due
        this.jobQueue.push(job);

        this.logger.info(`Retrying job: ${job.id} (attempt ${job.retries + 1})`);
      } else {
        this.logger.error(`Job permanently failed: ${job.id}`);
        
        // Emit failure event
        await this.eventBus.publish('scraping.failed', {
          jobId: job.id,
          target: job.target,
          error: error.message,
          retries: job.retries
        });
      }
    } finally {
      this.activeJobs.delete(job.id);
    }
  }

  /**
   * Handle successful product scraping result
   */
  async handleProductResult(productData, job) {
    try {
      const normalizedProduct = this.normalizeProductPayload(productData);

      // Check if product already exists
      const existingCatalog = await this.catalogRepo.read() || { products: [] };
      const existingProduct = existingCatalog.products.find(p => p.sku === normalizedProduct.sku);

      if (existingProduct) {
        normalizedProduct.id = existingProduct.id;
      }
      
      if (existingProduct) {
        // Update existing product
        const changes = this.detectChanges(existingProduct, normalizedProduct);
        
        if (Object.keys(changes).length > 0) {
          await this.catalogRepo.update(data => {
            const productIndex = data.products.findIndex(p => p.sku === normalizedProduct.sku);
            if (productIndex !== -1) {
              data.products[productIndex] = {
                ...data.products[productIndex],
                ...normalizedProduct
              };
            }

            data.lastUpdated = new Date().toISOString();
            if (data.metadata) {
              data.metadata.lastScrapeTimestamp = new Date().toISOString();
            }
            return data;
          });
          
          // Emit update events
          await this.eventBus.publish('catalog.updated', {
            productId: normalizedProduct.sku,
            changes,
            supplier: 'aliexpress',
            timestamp: new Date().toISOString()
          });
          
          // Emit specific change events
          if (changes.price) {
            const changePercentage = existingProduct.price
              ? ((normalizedProduct.price - existingProduct.price) / existingProduct.price) * 100
              : 0;

            await this.eventBus.publish('price.changed', {
              productId: normalizedProduct.sku,
              oldPrice: existingProduct.price,
              newPrice: normalizedProduct.price,
              supplier: 'aliexpress',
              changePercentage
            });
          }
          
          if (changes.stock) {
            await this.eventBus.publish('stock.changed', {
              productId: normalizedProduct.sku,
              oldStock: existingProduct.stock,
              newStock: normalizedProduct.stock,
              supplier: 'aliexpress'
            });
          }
        }
      } else {
        // Add new product
        await this.catalogRepo.addProduct(normalizedProduct);
        await this.catalogRepo.update(data => {
          data.lastUpdated = new Date().toISOString();
          if (data.metadata) {
            data.metadata.totalProducts = Array.isArray(data.products) ? data.products.length : 0;
            data.metadata.lastScrapeTimestamp = new Date().toISOString();
          }
          return data;
        });
        
        await this.eventBus.publish('catalog.updated', {
          productId: normalizedProduct.sku,
          changes: { created: true },
          supplier: 'aliexpress',
          timestamp: new Date().toISOString()
        });
      }
      
      this.logger.info(`Processed product: ${productData.name} (${productData.sku})`);
      
    } catch (error) {
      this.logger.error('Failed to handle product result:', error);
      throw error;
    }
  }

  /**
   * Handle successful search result
   */
  async handleSearchResult(productUrls, job) {
    try {
      // Queue individual product scraping jobs for each URL found
      for (const url of productUrls) {
        await this.addScrapeJob({
          type: 'product',
          target: url,
          priority: job.priority - 1, // Lower priority than search job
          source: 'search',
          searchKeyword: job.target
        });
      }
      
      await this.eventBus.publish('scraping.search_completed', {
        keyword: job.target,
        foundProducts: productUrls.length,
        jobId: job.id
      });
      
      this.logger.info(`Search completed: ${job.target} found ${productUrls.length} products`);
      
    } catch (error) {
      this.logger.error('Failed to handle search result:', error);
      throw error;
    }
  }

  /**
   * Detect changes between old and new product data
   */
  detectChanges(oldProduct, newProduct) {
    const changes = {};
    
    if (oldProduct.price !== newProduct.price) {
      changes.price = { old: oldProduct.price, new: newProduct.price };
    }
    
    if (oldProduct.stock !== newProduct.stock) {
      changes.stock = { old: oldProduct.stock, new: newProduct.stock };
    }
    
    if (oldProduct.name !== newProduct.name) {
      changes.name = { old: oldProduct.name, new: newProduct.name };
    }
    
    return changes;
  }

  normalizeProductPayload(rawProduct) {
    if (!rawProduct) {
      throw new Error('Invalid product payload received from scraper');
    }

    const toNumber = (value) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : 0;
    };

    const toStringOrNull = (value) => {
      if (value === null || value === undefined) return null;
      return String(value).trim();
    };

    const sku = toStringOrNull(rawProduct.sku);
    const url = toStringOrNull(rawProduct.url);

    if (!sku || !url) {
      throw new Error('Scraped product missing required identifiers (sku or url)');
    }

    const supplierName = toStringOrNull(rawProduct.sellerName)
      || toStringOrNull(rawProduct.supplier)
      || 'AliExpress';

    const stockValue = toNumber(rawProduct.stock);
    const sanitizedStock = Number.isFinite(stockValue) ? Math.max(0, Math.floor(stockValue)) : 0;

    const normalized = {
      id: toStringOrNull(rawProduct.id) || sku,
      sku,
      name: toStringOrNull(rawProduct.name) || 'Unknown Product',
      price: toNumber(rawProduct.price),
      stock: Number.isInteger(rawProduct.stock) ? rawProduct.stock : sanitizedStock,
      supplier: supplierName,
      url
    };

    if (rawProduct.pricing && typeof rawProduct.pricing === 'object') {
      const { recommendedMarkup, riskScore, lastUpdated } = rawProduct.pricing;
      normalized.pricing = {};
      if (recommendedMarkup !== undefined) normalized.pricing.recommendedMarkup = toNumber(recommendedMarkup);
      if (riskScore !== undefined) normalized.pricing.riskScore = toNumber(riskScore);
      if (lastUpdated) normalized.pricing.lastUpdated = toStringOrNull(lastUpdated);
      if (Object.keys(normalized.pricing).length === 0) {
        delete normalized.pricing;
      }
    }

    return normalized;
  }

  /**
   * Get or create scraper instance
   */
  async getScraper() {
    const scraperId = 'default';
    
    if (!this.scrapers.has(scraperId)) {
      const scraper = new AliExpressScraper({
        headless: process.env.NODE_ENV === 'production',
        proxyList: this.options.proxyList || [],
        autoCaptchaSolve: this.options.autoCaptchaSolve,
        allowManualCaptcha: this.options.allowManualCaptcha,
        manualCaptchaTimeout: this.options.manualCaptchaTimeout
      });
      
      await scraper.initialize();
      this.scrapers.set(scraperId, scraper);
    }
    
    return this.scrapers.get(scraperId);
  }

  /**
   * Run scheduled scraping of existing products
   */
  async runScheduledScrape() {
    try {
      this.logger.info('Starting scheduled scrape...');
      
      const catalog = await this.catalogRepo.read();
      if (!catalog || !catalog.products || catalog.products.length === 0) {
        this.logger.info('No products to scrape');
        return;
      }
      
      // Get products that need updating (older than 6 hours)
      const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000);
      const productsToUpdate = catalog.products.filter(product => {
        const lastUpdated = new Date(product.lastUpdated || product.scrapedAt);
        return lastUpdated < sixHoursAgo;
      });
      
      this.logger.info(`Found ${productsToUpdate.length} products to update`);
      
      // Queue scraping jobs for outdated products
      for (const product of productsToUpdate.slice(0, this.options.batchSize)) {
        await this.addScrapeJob({
          type: 'product',
          target: product.url,
          priority: 3,
          source: 'scheduled'
        });
      }
      
    } catch (error) {
      this.logger.error('Scheduled scrape failed:', error);
    }
  }

  /**
   * Handle scrape request event
   */
  async handleScrapeRequest(data) {
    try {
      await this.addScrapeJob(data);
    } catch (error) {
      this.logger.error('Failed to handle scrape request:', error);
    }
  }

  /**
   * Handle product update event
   */
  async handleProductUpdate(data) {
    // Could trigger additional scraping or processing based on updates
    this.logger.info(`Product updated: ${data.productId}`);
  }

  /**
   * Get orchestrator statistics
   */
  getStats() {
    return {
      activeJobs: this.activeJobs.size,
      queuedJobs: this.jobQueue.length,
      totalScrapers: this.scrapers.size,
      uptime: process.uptime()
    };
  }

  /**
   * Cleanup and shutdown
   */
  async shutdown() {
    this.logger.info('Shutting down Scraper Orchestrator...');
    
    // Close all scrapers
    for (const scraper of this.scrapers.values()) {
      await scraper.close();
    }
    
    this.scrapers.clear();
    this.activeJobs.clear();
    this.jobQueue.length = 0;
    
    this.logger.info('Scraper Orchestrator shutdown complete');
  }
}

module.exports = ScraperOrchestrator;
