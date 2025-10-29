const express = require('express');
const cors = require('cors');
const ScraperOrchestrator = require('./ScraperOrchestrator');
const { getEventBus } = require('../../../shared/event-bus');
const winston = require('winston');
const Joi = require('joi');
require('dotenv').config();

/**
 * Catalog Scraper API Server
 * Provides REST endpoints for managing scraping operations
 */
class CatalogScraperAPI {
  constructor(options = {}) {
    this.app = express();
    this.port = options.port || process.env.CATALOG_SCRAPER_PORT || 9001;
    
    this.orchestrator = new ScraperOrchestrator({
      maxConcurrentJobs: process.env.MAX_CONCURRENT_SCRAPING_JOBS || 3,
      scrapeInterval: process.env.SCRAPE_INTERVAL || '0 */6 * * *',
      batchSize: process.env.SCRAPE_BATCH_SIZE || 10,
      proxyList: process.env.PROXY_LIST ? process.env.PROXY_LIST.split(',') : []
    });
    
    this.eventBus = getEventBus();
    
    // Setup logger
    this.logger = winston.createLogger({
      level: 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
      ),
      transports: [
        new winston.transports.File({ filename: '../../../logs/catalog-api.log' }),
        new winston.transports.Console()
      ]
    });
    
    this.setupMiddleware();
    this.setupRoutes();
  }

  /**
   * Setup Express middleware
   */
  setupMiddleware() {
    const defaultOrigins = [
      'http://localhost:3000',
      'http://localhost:5173'
    ];

    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));
    this.app.use(cors({
      origin: process.env.ALLOWED_ORIGINS
        ? process.env.ALLOWED_ORIGINS.split(',').map(origin => origin.trim())
        : defaultOrigins,
      credentials: true
    }));
    
    // Request logging
    this.app.use((req, res, next) => {
      this.logger.info(`${req.method} ${req.path}`, {
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        correlationId: req.headers['x-correlation-id']
      });
      next();
    });
    
    // Error handling middleware
    this.app.use((error, req, res, next) => {
      this.logger.error('API Error:', error);
      
      if (error.isJoi) {
        return res.status(400).json({
          error: 'Validation Error',
          details: error.details.map(d => d.message)
        });
      }
      
      res.status(500).json({
        error: 'Internal Server Error',
        message: process.env.NODE_ENV === 'development' ? error.message : 'Something went wrong'
      });
    });
  }

  /**
   * Setup API routes
   */
  setupRoutes() {
    // Health check
    this.app.get('/health', (req, res) => {
      res.json({
        status: 'healthy',
        service: 'catalog-scraper',
        timestamp: new Date().toISOString(),
        uptime: process.uptime()
      });
    });

    // Get service statistics
    this.app.get('/stats', (req, res) => {
      const stats = {
        orchestrator: this.orchestrator.getStats(),
        eventBus: this.eventBus.getStats(),
        process: {
          uptime: process.uptime(),
          memory: process.memoryUsage(),
          pid: process.pid
        }
      };
      
      res.json(stats);
    });

    // Scrape specific product
    this.app.post('/scrape/product', async (req, res) => {
      try {
        const schema = Joi.object({
          url: Joi.string().uri().required(),
          priority: Joi.number().min(1).max(10).default(5),
          source: Joi.string().default('manual')
        });
        
        const { error, value } = schema.validate(req.body);
        if (error) throw error;
        
        const jobId = await this.orchestrator.addScrapeJob({
          type: 'product',
          target: value.url,
          priority: value.priority,
          source: value.source
        });
        
        res.json({
          success: true,
          jobId,
          message: 'Product scraping job queued successfully'
        });
        
      } catch (error) {
        res.status(400).json({
          success: false,
          error: error.message
        });
      }
    });

    // Search and scrape products by keyword
    this.app.post('/scrape/search', async (req, res) => {
      try {
        const schema = Joi.object({
          keyword: Joi.string().required(),
          priority: Joi.number().min(1).max(10).default(5),
          maxResults: Joi.number().min(1).max(50).default(20)
        });
        
        const { error, value } = schema.validate(req.body);
        if (error) throw error;
        
        const jobId = await this.orchestrator.addScrapeJob({
          type: 'search',
          target: value.keyword,
          priority: value.priority,
          options: {
            maxResults: value.maxResults
          },
          source: 'manual'
        });
        
        res.json({
          success: true,
          jobId,
          message: 'Search scraping job queued successfully'
        });
        
      } catch (error) {
        res.status(400).json({
          success: false,
          error: error.message
        });
      }
    });

    // Bulk scrape multiple products
    this.app.post('/scrape/bulk', async (req, res) => {
      try {
        const schema = Joi.object({
          urls: Joi.array().items(Joi.string().uri()).max(50).required(),
          priority: Joi.number().min(1).max(10).default(5)
        });
        
        const { error, value } = schema.validate(req.body);
        if (error) throw error;
        
        const jobIds = [];
        for (const url of value.urls) {
          const jobId = await this.orchestrator.addScrapeJob({
            type: 'product',
            target: url,
            priority: value.priority,
            source: 'bulk'
          });
          jobIds.push(jobId);
        }
        
        res.json({
          success: true,
          jobIds,
          message: `${jobIds.length} scraping jobs queued successfully`
        });
        
      } catch (error) {
        res.status(400).json({
          success: false,
          error: error.message
        });
      }
    });

    // Trigger manual scrape of existing catalog
    this.app.post('/scrape/catalog', async (req, res) => {
      try {
        const schema = Joi.object({
          batchSize: Joi.number().min(1).max(100).default(10),
          priority: Joi.number().min(1).max(10).default(4)
        });
        
        const { error, value } = schema.validate(req.body);
        if (error) throw error;
        
        // Trigger catalog re-scraping
        await this.eventBus.publish('scraping.catalog_requested', {
          batchSize: value.batchSize,
          priority: value.priority,
          requestedBy: 'api',
          timestamp: new Date().toISOString()
        });
        
        res.json({
          success: true,
          message: 'Catalog re-scraping triggered'
        });
        
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message
        });
      }
    });

    // 🎯 MANUAL PRODUCT SELECTION - Add specific AliExpress products
    this.app.post('/products/add-manual', async (req, res) => {
      try {
        const schema = Joi.object({
          aliexpressUrl: Joi.string().uri().required(),
          targetMargin: Joi.number().min(10).max(500).default(80),
          category: Joi.string().default('general'),
          priority: Joi.string().valid('low', 'medium', 'high').default('high'),
          targetPlatform: Joi.string().default('daraz'),
          notes: Joi.string().allow('')
        });
        
        const { error, value } = schema.validate(req.body);
        if (error) throw error;
        
        this.logger.info('🎯 Manual product selection:', { 
          url: value.aliexpressUrl,
          targetMargin: value.targetMargin,
          category: value.category 
        });
        
        // Add high-priority scraping job
        const jobId = await this.orchestrator.addScrapeJob({
          type: 'manual_product',
          target: value.aliexpressUrl,
          priority: value.priority === 'high' ? 9 : value.priority === 'medium' ? 6 : 3,
          source: 'manual_selection',
          metadata: {
            targetMargin: value.targetMargin,
            category: value.category,
            targetPlatform: value.targetPlatform,
            notes: value.notes,
            addedBy: 'user',
            addedAt: new Date().toISOString()
          }
        });
        
        // Emit event for downstream processing
        await this.eventBus.publish('product.manual_selected', {
          jobId,
          aliexpressUrl: value.aliexpressUrl,
          targetMargin: value.targetMargin,
          category: value.category,
          priority: value.priority,
          timestamp: new Date().toISOString()
        });
        
        res.json({
          success: true,
          jobId,
          product: {
            url: value.aliexpressUrl,
            targetMargin: value.targetMargin,
            category: value.category,
            priority: value.priority
          },
          message: '🎯 Product added for manual processing! Will be scraped and listed shortly.',
          estimatedProcessingTime: '2-5 minutes',
          nextSteps: [
            '1. Product will be scraped from AliExpress',
            '2. ML pricing will calculate optimal sell price',
            '3. Listing will be created on Daraz',
            '4. System will monitor for orders'
          ]
        });
        
      } catch (error) {
        this.logger.error('❌ Error adding manual product:', error);
        res.status(400).json({
          success: false,
          error: error.message
        });
      }
    });

    // 📦 BATCH MANUAL SELECTION - Add multiple products at once  
    this.app.post('/products/add-batch', async (req, res) => {
      try {
        const schema = Joi.object({
          products: Joi.array().items(
            Joi.object({
              aliexpressUrl: Joi.string().uri().required(),
              targetMargin: Joi.number().min(10).max(500).default(80),
              category: Joi.string().default('general'),
              priority: Joi.string().valid('low', 'medium', 'high').default('medium')
            })
          ).max(20).required()
        });
        
        const { error, value } = schema.validate(req.body);
        if (error) throw error;
        
        this.logger.info('📦 Batch manual product selection:', { 
          count: value.products.length 
        });
        
        const results = [];
        
        for (const product of value.products) {
          try {
            const jobId = await this.orchestrator.addScrapeJob({
              type: 'manual_product',
              target: product.aliexpressUrl,
              priority: product.priority === 'high' ? 9 : product.priority === 'medium' ? 6 : 3,
              source: 'batch_selection',
              metadata: {
                targetMargin: product.targetMargin,
                category: product.category,
                addedBy: 'user',
                addedAt: new Date().toISOString()
              }
            });
            
            results.push({
              url: product.aliexpressUrl,
              jobId,
              status: 'queued',
              targetMargin: product.targetMargin
            });
            
          } catch (error) {
            results.push({
              url: product.aliexpressUrl,
              status: 'failed',
              error: error.message
            });
          }
        }
        
        const successCount = results.filter(r => r.status === 'queued').length;
        
        await this.eventBus.publish('products.batch_selected', {
          count: successCount,
          products: results,
          timestamp: new Date().toISOString()
        });
        
        res.json({
          success: true,
          results,
          summary: {
            total: value.products.length,
            queued: successCount,
            failed: value.products.length - successCount
          },
          message: `📦 ${successCount}/${value.products.length} products queued for processing`,
          estimatedProcessingTime: `${Math.ceil(successCount / 3)} minutes`
        });
        
      } catch (error) {
        this.logger.error('❌ Error in batch selection:', error);
        res.status(400).json({
          success: false,
          error: error.message
        });
      }
    });

    // Get current job queue status
    this.app.get('/queue', (req, res) => {
      const stats = this.orchestrator.getStats();
      
      res.json({
        activeJobs: stats.activeJobs,
        queuedJobs: stats.queuedJobs,
        totalScrapers: stats.totalScrapers
      });
    });

    // Manual trigger for testing
    this.app.post('/test/scrape', async (req, res) => {
      if (process.env.NODE_ENV === 'production') {
        return res.status(403).json({
          error: 'Test endpoints not available in production'
        });
      }
      
      try {
        // Test with a sample AliExpress product
        const testUrl = 'https://www.aliexpress.com/item/1005005000000000.html';
        
        const jobId = await this.orchestrator.addScrapeJob({
          type: 'product',
          target: testUrl,
          priority: 10,
          source: 'test'
        });
        
        res.json({
          success: true,
          jobId,
          message: 'Test scraping job queued'
        });
        
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message
        });
      }
    });
  }

  /**
   * Start the API server
   */
  async start() {
    try {
      // Start the orchestrator first
      await this.orchestrator.start();
      
      // Start the Express server
      this.server = this.app.listen(this.port, () => {
        this.logger.info(`Catalog Scraper API listening on port ${this.port}`);
      });
      
      // Graceful shutdown handling
      process.on('SIGTERM', () => this.shutdown());
      process.on('SIGINT', () => this.shutdown());
      
      this.logger.info('Catalog Scraper API started successfully');
      
    } catch (error) {
      this.logger.error('Failed to start Catalog Scraper API:', error);
      throw error;
    }
  }

  /**
   * Graceful shutdown
   */
  async shutdown() {
    this.logger.info('Shutting down Catalog Scraper API...');
    
    try {
      // Stop accepting new connections
      if (this.server) {
        await new Promise((resolve) => {
          this.server.close(resolve);
        });
      }
      
      // Shutdown orchestrator
      await this.orchestrator.shutdown();
      
      this.logger.info('Catalog Scraper API shutdown complete');
      process.exit(0);
      
    } catch (error) {
      this.logger.error('Error during shutdown:', error);
      process.exit(1);
    }
  }
}

module.exports = CatalogScraperAPI;
