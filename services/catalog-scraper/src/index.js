#!/usr/bin/env node

const CatalogScraperAPI = require('./CatalogScraperAPI');
const winston = require('winston');
require('dotenv').config();

// Setup main logger
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({ 
      filename: '../../../logs/catalog-scraper-error.log', 
      level: 'error' 
    }),
    new winston.transports.File({ 
      filename: '../../../logs/catalog-scraper.log' 
    }),
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});

/**
 * Main entry point for Catalog Scraper Service
 */
async function main() {
  try {
    logger.info('🔥 Starting Catalog Scraper Service...');
    
    // Configuration
    const config = {
      port: process.env.CATALOG_SCRAPER_PORT || 9001,
      environment: process.env.NODE_ENV || 'development',
      logLevel: process.env.LOG_LEVEL || 'info'
    };
    
    logger.info('Configuration:', config);
    
    // Create and start the API service
    const api = new CatalogScraperAPI(config);
    await api.start();
    
    logger.info('🚀 Catalog Scraper Service started successfully!');
    logger.info(`📡 API available at http://localhost:${config.port}`);
    logger.info('🔗 Available endpoints:');
    logger.info('  GET  /health           - Health check');
    logger.info('  GET  /stats            - Service statistics');
    logger.info('  GET  /queue            - Job queue status');
    logger.info('  POST /scrape/product   - Scrape single product');
    logger.info('  POST /scrape/search    - Search and scrape products');
    logger.info('  POST /scrape/bulk      - Bulk scrape multiple products');
    logger.info('  POST /scrape/catalog   - Re-scrape existing catalog');
    
    if (config.environment === 'development') {
      logger.info('  POST /test/scrape      - Test scraping (dev only)');
    }
    
  } catch (error) {
    logger.error('💥 Failed to start Catalog Scraper Service:', error);
    process.exit(1);
  }
}

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

// Start the service
if (require.main === module) {
  main();
}

module.exports = { CatalogScraperAPI };