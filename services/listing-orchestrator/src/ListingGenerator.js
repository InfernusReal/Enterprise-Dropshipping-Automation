const winston = require('winston');
const path = require('path');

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

class ListingGenerator {
    constructor() {
        this.ready = false;
        this.analytics = {
            totalListings: 0,
            successfulGenerations: 0,
            platforms: {},
            categories: {},
            averageProcessingTime: 0
        };
        
        // Platform-specific templates and configurations
        this.platformConfigs = {
            daraz: {
                maxTitleLength: 200,
                maxDescriptionLength: 5000,
                requiredFields: ['title', 'description', 'price', 'category', 'images'],
                currency: 'PKR',
                imageRequirements: {
                    minCount: 1,
                    maxCount: 8,
                    minWidth: 500,
                    minHeight: 500,
                    formats: ['jpg', 'jpeg', 'png']
                },
                categoryMapping: {
                    'electronics': 'Electronics',
                    'clothing': 'Women\'s Fashion',
                    'home': 'Home & Living',
                    'sports': 'Sports & Outdoor',
                    'beauty': 'Beauty & Personal Care',
                    'automotive': 'Automotive & Motorcycles'
                }
            },
            amazon: {
                maxTitleLength: 200,
                maxDescriptionLength: 2000,
                requiredFields: ['title', 'description', 'price', 'category', 'brand', 'bulletPoints'],
                currency: 'USD',
                imageRequirements: {
                    minCount: 1,
                    maxCount: 9,
                    minWidth: 1000,
                    minHeight: 1000,
                    formats: ['jpg', 'jpeg', 'png']
                }
            },
            ebay: {
                maxTitleLength: 80,
                maxDescriptionLength: 1000000,
                requiredFields: ['title', 'description', 'price', 'category', 'condition'],
                currency: 'USD',
                imageRequirements: {
                    minCount: 1,
                    maxCount: 12,
                    minWidth: 500,
                    minHeight: 500,
                    formats: ['jpg', 'jpeg', 'png', 'gif']
                }
            }
        };
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Listing Generator');
            
            // Load any cached data or configurations
            this._initializeTemplates();
            
            this.ready = true;
            logger.info('✅ Listing Generator initialized successfully');
            
        } catch (error) {
            logger.error('❌ Listing Generator initialization failed:', error.message);
            throw error;
        }
    }
    
    _initializeTemplates() {
        // Initialize listing templates for different platforms
        this.templates = {
            daraz: {
                titleFormat: "{productName} - {keyFeature} | {brand} | {specifications}",
                descriptionTemplate: `
🔥 **{productName}**

✨ **Key Features:**
{features}

📋 **Specifications:**
{specifications}

📦 **What's in the Box:**
{contents}

🚚 **Shipping & Delivery:**
{shippingInfo}

💯 **Why Choose Us:**
{sellerBenefits}

⚠️ **Important Notes:**
{importantNotes}
                `.trim()
            }
        };
    }
    
    isReady() {
        return this.ready;
    }
    
    async generateListing(sourceProduct, targetPlatform, options = {}) {
        try {
            const startTime = Date.now();
            
            logger.info(`🔄 Generating ${targetPlatform} listing for product: ${sourceProduct.title}`);
            
            this.analytics.totalListings++;
            
            // Get platform configuration
            const platformConfig = this.platformConfigs[targetPlatform];
            if (!platformConfig) {
                throw new Error(`Unsupported platform: ${targetPlatform}`);
            }
            
            // Extract and process product data
            const processedData = await this._processSourceProduct(sourceProduct, options);
            
            // Generate platform-specific listing
            const listing = await this._generatePlatformListing(
                processedData, 
                targetPlatform, 
                platformConfig, 
                options
            );
            
            // Apply business rules and optimizations
            const optimizedListing = await this._optimizeListing(listing, options);
            
            // Calculate processing time
            const processingTime = Date.now() - startTime;
            this._updateAnalytics(targetPlatform, processedData.category, processingTime);
            
            logger.info(`✅ Listing generated successfully in ${processingTime}ms`);
            
            return optimizedListing;
            
        } catch (error) {
            logger.error('❌ Listing generation failed:', error.message);
            throw error;
        }
    }
    
    async _processSourceProduct(sourceProduct, options) {
        try {
            // Extract and clean product data
            const processed = {
                id: sourceProduct.id || `generated_${Date.now()}`,
                originalTitle: sourceProduct.title || '',
                originalDescription: sourceProduct.description || '',
                originalPrice: this._parsePrice(sourceProduct.price),
                originalCurrency: sourceProduct.currency || 'USD',
                category: this._normalizeCategory(sourceProduct.category),
                brand: sourceProduct.brand || 'Generic',
                images: sourceProduct.images || [],
                specifications: sourceProduct.specifications || {},
                features: this._extractFeatures(sourceProduct),
                keywords: this._extractKeywords(sourceProduct),
                sourceUrl: sourceProduct.url || sourceProduct.sourceUrl
            };
            
            // Add analysis data if provided
            if (options.analysis) {
                processed.analysis = options.analysis;
            }
            
            return processed;
            
        } catch (error) {
            logger.error('❌ Product processing failed:', error.message);
            throw error;
        }
    }
    
    async _generatePlatformListing(productData, platform, config, options) {
        try {
            const listing = {
                platform,
                generatedAt: new Date().toISOString(),
                sourceProductId: productData.id
            };
            
            // Generate title
            listing.title = await this._generateTitle(productData, config, options);
            
            // Generate description
            listing.description = await this._generateDescription(productData, config, options);
            
            // Calculate pricing
            listing.pricing = await this._calculatePricing(productData, options);
            
            // Map category
            listing.category = this._mapCategory(productData.category, config);
            
            // Process images
            listing.images = await this._processImages(productData.images, config);
            
            // Add platform-specific fields
            listing.platformSpecific = await this._addPlatformSpecificFields(productData, platform, config);
            
            // Add SEO optimization
            listing.seo = await this._generateSEOData(productData, platform);
            
            return listing;
            
        } catch (error) {
            logger.error('❌ Platform listing generation failed:', error.message);
            throw error;
        }
    }
    
    async _generateTitle(productData, config, options) {
        try {
            let title = productData.originalTitle;
            
            // Clean and optimize title
            title = this._cleanTitle(title);
            
            // Add key features if space allows
            const keyFeatures = this._extractKeyFeatures(productData);
            if (keyFeatures.length > 0 && title.length < config.maxTitleLength - 20) {
                const feature = keyFeatures[0];
                if (!title.toLowerCase().includes(feature.toLowerCase())) {
                    title += ` - ${feature}`;
                }
            }
            
            // Add brand if not already included
            if (productData.brand && productData.brand !== 'Generic' && 
                !title.toLowerCase().includes(productData.brand.toLowerCase())) {
                if (title.length < config.maxTitleLength - productData.brand.length - 3) {
                    title += ` | ${productData.brand}`;
                }
            }
            
            // Ensure title doesn't exceed max length
            if (title.length > config.maxTitleLength) {
                title = title.substring(0, config.maxTitleLength - 3) + '...';
            }
            
            return title;
            
        } catch (error) {
            logger.error('❌ Title generation failed:', error.message);
            return productData.originalTitle.substring(0, config.maxTitleLength);
        }
    }
    
    async _generateDescription(productData, config, options) {
        try {
            const sections = [];
            
            // Product overview
            if (productData.originalDescription) {
                const cleaned = this._cleanDescription(productData.originalDescription);
                sections.push(`📝 **Product Overview:**\n${cleaned}\n`);
            }
            
            // Key features
            const features = this._extractKeyFeatures(productData);
            if (features.length > 0) {
                const featureList = features.map(f => `• ${f}`).join('\n');
                sections.push(`✨ **Key Features:**\n${featureList}\n`);
            }
            
            // Specifications
            if (productData.specifications && Object.keys(productData.specifications).length > 0) {
                const specList = Object.entries(productData.specifications)
                    .map(([key, value]) => `• **${key}:** ${value}`)
                    .join('\n');
                sections.push(`📋 **Specifications:**\n${specList}\n`);
            }
            
            // Platform-specific content
            if (config.platform === 'daraz') {
                sections.push(this._generateDarazSpecificContent(productData, options));
            }
            
            // Seller benefits
            sections.push(this._generateSellerBenefits());
            
            // Join all sections
            let description = sections.join('\n');
            
            // Ensure description doesn't exceed max length
            if (description.length > config.maxDescriptionLength) {
                description = description.substring(0, config.maxDescriptionLength - 100) + '\n\n[Content truncated for length]';
            }
            
            return description;
            
        } catch (error) {
            logger.error('❌ Description generation failed:', error.message);
            return productData.originalDescription || 'No description available.';
        }
    }
    
    async _calculatePricing(productData, options) {
        try {
            const sourcePrice = productData.originalPrice;
            const targetMargin = options.targetMargin || 0.25;
            const strategy = options.strategy || 'balanced';
            
            // Convert currency if needed (simplified conversion)
            let basePriceInPKR = sourcePrice;
            if (productData.originalCurrency === 'USD') {
                basePriceInPKR = sourcePrice * 280; // Approximate USD to PKR
            } else if (productData.originalCurrency === 'CNY') {
                basePriceInPKR = sourcePrice * 40; // Approximate CNY to PKR
            }
            
            // Apply margin
            let targetPrice = basePriceInPKR * (1 + targetMargin);
            
            // Strategy adjustments
            const strategyMultipliers = {
                aggressive: 0.9,
                balanced: 1.0,
                premium: 1.15,
                penetration: 0.85
            };
            
            targetPrice *= strategyMultipliers[strategy] || 1.0;
            
            // Round to sensible price points
            targetPrice = this._roundToSensiblePrice(targetPrice);
            
            return {
                sourcePrice: sourcePrice,
                sourceCurrency: productData.originalCurrency,
                targetPrice: targetPrice,
                targetCurrency: 'PKR',
                margin: ((targetPrice - basePriceInPKR) / basePriceInPKR * 100).toFixed(1),
                strategy: strategy,
                conversionRate: basePriceInPKR / sourcePrice
            };
            
        } catch (error) {
            logger.error('❌ Pricing calculation failed:', error.message);
            return {
                sourcePrice: productData.originalPrice,
                targetPrice: productData.originalPrice * 300, // Fallback
                targetCurrency: 'PKR',
                margin: '25.0',
                strategy: 'fallback'
            };
        }
    }
    
    _roundToSensiblePrice(price) {
        if (price < 100) return Math.round(price / 5) * 5;
        if (price < 1000) return Math.round(price / 10) * 10;
        if (price < 10000) return Math.round(price / 50) * 50;
        return Math.round(price / 100) * 100;
    }
    
    _mapCategory(category, config) {
        if (config.categoryMapping && config.categoryMapping[category]) {
            return config.categoryMapping[category];
        }
        
        // Default category mapping
        const categoryMap = {
            'electronics': 'Electronics',
            'clothing': 'Fashion',
            'home': 'Home & Living',
            'sports': 'Sports & Outdoor',
            'beauty': 'Beauty & Personal Care',
            'toys': 'Toys & Games',
            'automotive': 'Automotive',
            'books': 'Books & Media'
        };
        
        return categoryMap[category] || 'Others';
    }
    
    async _processImages(images, config) {
        try {
            const processedImages = [];
            
            for (let i = 0; i < Math.min(images.length, config.imageRequirements.maxCount); i++) {
                const image = images[i];
                
                if (typeof image === 'string') {
                    // URL-based image
                    processedImages.push({
                        originalUrl: image,
                        url: image,
                        order: i + 1,
                        type: 'url'
                    });
                } else if (image.url) {
                    // Object with URL
                    processedImages.push({
                        originalUrl: image.url,
                        url: image.url,
                        order: i + 1,
                        type: 'url',
                        alt: image.alt || `Product image ${i + 1}`
                    });
                }
            }
            
            // Ensure minimum image count
            if (processedImages.length < config.imageRequirements.minCount) {
                logger.warning(`⚠️ Insufficient images: ${processedImages.length}/${config.imageRequirements.minCount}`);
            }
            
            return processedImages;
            
        } catch (error) {
            logger.error('❌ Image processing failed:', error.message);
            return [];
        }
    }
    
    async _addPlatformSpecificFields(productData, platform, config) {
        const fields = {};
        
        switch (platform) {
            case 'daraz':
                fields.deliveryOption = 'Standard Delivery';
                fields.warranty = '7 Days Return Policy';
                fields.authenticity = 'Genuine Product';
                fields.sellerType = 'Verified Seller';
                break;
                
            case 'amazon':
                fields.bulletPoints = this._generateBulletPoints(productData);
                fields.searchTerms = productData.keywords.join(', ');
                fields.itemType = 'Physical Product';
                break;
                
            case 'ebay':
                fields.condition = 'New';
                fields.listingType = 'Fixed Price';
                fields.paymentMethods = ['PayPal', 'Credit Card'];
                break;
        }
        
        return fields;
    }
    
    async _generateSEOData(productData, platform) {
        const keywords = [
            ...productData.keywords,
            productData.brand,
            productData.category,
            'buy online',
            platform === 'daraz' ? 'pakistan' : 'global'
        ].filter(Boolean);
        
        return {
            keywords: keywords.join(', '),
            metaTitle: productData.originalTitle.substring(0, 60),
            metaDescription: this._generateMetaDescription(productData)
        };
    }
    
    _generateMetaDescription(productData) {
        const title = productData.originalTitle.substring(0, 100);
        const category = productData.category;
        return `Buy ${title} in ${category} category. Quality products with fast delivery and genuine warranty.`;
    }
    
    _generateBulletPoints(productData) {
        const features = this._extractKeyFeatures(productData);
        return features.slice(0, 5).map(feature => `• ${feature}`);
    }
    
    _generateDarazSpecificContent(productData, options) {
        return `
🚚 **Delivery Information:**
• Fast delivery across Pakistan
• Cash on Delivery available
• Free delivery on orders over Rs. 1999

💯 **Quality Assurance:**
• 100% Original Product
• 7 Days Return Policy
• Verified Seller

📞 **Customer Support:**
• 24/7 Customer Service
• Easy Returns & Exchanges
• Satisfaction Guaranteed
        `.trim();
    }
    
    _generateSellerBenefits() {
        return `
🌟 **Why Shop With Us:**
• Trusted Seller with High Ratings
• Fast & Secure Shipping
• Responsive Customer Service
• Hassle-Free Returns
• Competitive Prices
        `.trim();
    }
    
    async _optimizeListing(listing, options) {
        try {
            // Apply final optimizations
            const optimized = { ...listing };
            
            // Optimize for search
            optimized.searchOptimized = this._optimizeForSearch(listing);
            
            // Add quality scores
            optimized.qualityMetrics = this._calculateQualityMetrics(listing);
            
            // Add recommendations
            optimized.recommendations = this._generateRecommendations(listing, options);
            
            return optimized;
            
        } catch (error) {
            logger.error('❌ Listing optimization failed:', error.message);
            return listing;
        }
    }
    
    _optimizeForSearch(listing) {
        return {
            titleKeywordDensity: this._calculateKeywordDensity(listing.title),
            descriptionReadability: this._calculateReadability(listing.description),
            imageOptimization: listing.images.length >= 3 ? 'Good' : 'Needs Improvement'
        };
    }
    
    _calculateQualityMetrics(listing) {
        let score = 0;
        const metrics = {};
        
        // Title quality
        if (listing.title.length >= 30 && listing.title.length <= 150) {
            score += 20;
            metrics.titleQuality = 'Good';
        } else {
            metrics.titleQuality = 'Needs Improvement';
        }
        
        // Description quality
        if (listing.description.length >= 200) {
            score += 25;
            metrics.descriptionQuality = 'Good';
        } else {
            metrics.descriptionQuality = 'Needs Improvement';
        }
        
        // Image quality
        if (listing.images.length >= 3) {
            score += 25;
            metrics.imageQuality = 'Good';
        } else {
            metrics.imageQuality = 'Needs Improvement';
        }
        
        // Pricing competitiveness
        if (listing.pricing.margin >= 15 && listing.pricing.margin <= 40) {
            score += 20;
            metrics.pricingQuality = 'Competitive';
        } else {
            metrics.pricingQuality = 'Review Needed';
        }
        
        // SEO optimization
        if (listing.seo.keywords) {
            score += 10;
            metrics.seoQuality = 'Optimized';
        }
        
        return {
            overallScore: score,
            maxScore: 100,
            grade: this._calculateGrade(score),
            metrics
        };
    }
    
    _calculateGrade(score) {
        if (score >= 90) return 'A+';
        if (score >= 80) return 'A';
        if (score >= 70) return 'B+';
        if (score >= 60) return 'B';
        if (score >= 50) return 'C';
        return 'D';
    }
    
    _generateRecommendations(listing, options) {
        const recommendations = [];
        
        if (listing.title.length < 30) {
            recommendations.push({
                type: 'title',
                priority: 'high',
                message: 'Consider making the title more descriptive by adding key features'
            });
        }
        
        if (listing.images.length < 3) {
            recommendations.push({
                type: 'images',
                priority: 'high',
                message: 'Add more product images to improve conversion rates'
            });
        }
        
        if (listing.pricing.margin < 15) {
            recommendations.push({
                type: 'pricing',
                priority: 'medium',
                message: 'Consider increasing the profit margin for better sustainability'
            });
        }
        
        if (listing.description.length < 200) {
            recommendations.push({
                type: 'description',
                priority: 'medium',
                message: 'Expand the product description with more details and benefits'
            });
        }
        
        return recommendations;
    }
    
    // Utility methods
    _parsePrice(priceString) {
        if (typeof priceString === 'number') return priceString;
        if (typeof priceString === 'string') {
            const cleaned = priceString.replace(/[^0-9.]/g, '');
            return parseFloat(cleaned) || 0;
        }
        return 0;
    }
    
    _normalizeCategory(category) {
        if (!category) return 'general';
        return category.toLowerCase().replace(/[^a-z0-9]/g, '');
    }
    
    _extractFeatures(product) {
        const features = [];
        
        // Extract from title
        if (product.title) {
            const titleFeatures = product.title.match(/\b(wireless|bluetooth|waterproof|portable|premium|professional|hd|4k|smart|auto|fast|quick|easy|safe|secure)\b/gi);
            if (titleFeatures) features.push(...titleFeatures);
        }
        
        // Extract from description
        if (product.description) {
            const descFeatures = product.description.match(/\b(feature|benefit|advantage|quality|specification):\s*([^.\n]+)/gi);
            if (descFeatures) {
                features.push(...descFeatures.map(f => f.split(':')[1]?.trim()).filter(Boolean));
            }
        }
        
        return [...new Set(features)]; // Remove duplicates
    }
    
    _extractKeywords(product) {
        const keywords = new Set();
        
        if (product.title) {
            const words = product.title.toLowerCase().split(/\s+/);
            words.forEach(word => {
                if (word.length > 3 && !this._isStopWord(word)) {
                    keywords.add(word);
                }
            });
        }
        
        if (product.category) keywords.add(product.category);
        if (product.brand) keywords.add(product.brand.toLowerCase());
        
        return Array.from(keywords);
    }
    
    _extractKeyFeatures(productData) {
        const features = [];
        
        // From specifications
        if (productData.specifications) {
            Object.entries(productData.specifications).forEach(([key, value]) => {
                features.push(`${key}: ${value}`);
            });
        }
        
        // From extracted features
        if (productData.features) {
            features.push(...productData.features);
        }
        
        return features.slice(0, 8); // Limit to top 8 features
    }
    
    _cleanTitle(title) {
        return title
            .replace(/[^\w\s\-|&]/g, '') // Remove special characters except basic ones
            .replace(/\s+/g, ' ') // Normalize whitespace
            .trim();
    }
    
    _cleanDescription(description) {
        return description
            .replace(/<[^>]*>/g, '') // Remove HTML tags
            .replace(/\s+/g, ' ') // Normalize whitespace
            .trim();
    }
    
    _isStopWord(word) {
        const stopWords = ['the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'a', 'an'];
        return stopWords.includes(word.toLowerCase());
    }
    
    _calculateKeywordDensity(text) {
        const words = text.toLowerCase().split(/\s+/);
        const wordCount = {};
        words.forEach(word => {
            if (!this._isStopWord(word)) {
                wordCount[word] = (wordCount[word] || 0) + 1;
            }
        });
        
        const totalWords = words.length;
        const topKeyword = Object.entries(wordCount).sort(([,a], [,b]) => b - a)[0];
        
        return topKeyword ? (topKeyword[1] / totalWords * 100).toFixed(1) : 0;
    }
    
    _calculateReadability(text) {
        const sentences = text.split(/[.!?]+/).length;
        const words = text.split(/\s+/).length;
        
        if (sentences === 0 || words === 0) return 0;
        
        const avgWordsPerSentence = words / sentences;
        
        if (avgWordsPerSentence < 15) return 'Easy';
        if (avgWordsPerSentence < 20) return 'Medium';
        return 'Complex';
    }
    
    _updateAnalytics(platform, category, processingTime) {
        this.analytics.successfulGenerations++;
        
        // Update platform stats
        if (!this.analytics.platforms[platform]) {
            this.analytics.platforms[platform] = 0;
        }
        this.analytics.platforms[platform]++;
        
        // Update category stats
        if (!this.analytics.categories[category]) {
            this.analytics.categories[category] = 0;
        }
        this.analytics.categories[category]++;
        
        // Update average processing time
        const totalTime = this.analytics.averageProcessingTime * (this.analytics.successfulGenerations - 1) + processingTime;
        this.analytics.averageProcessingTime = Math.round(totalTime / this.analytics.successfulGenerations);
    }
    
    async getAnalytics() {
        return {
            ...this.analytics,
            successRate: this.analytics.totalListings > 0 
                ? (this.analytics.successfulGenerations / this.analytics.totalListings * 100).toFixed(1)
                : 0,
            timestamp: new Date().toISOString()
        };
    }
}

module.exports = ListingGenerator;