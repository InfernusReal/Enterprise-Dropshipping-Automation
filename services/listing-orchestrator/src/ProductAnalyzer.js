const axios = require('axios');
const cheerio = require('cheerio');
const natural = require('natural');
const winston = require('winston');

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

class ProductAnalyzer {
    constructor() {
        this.ready = false;
        this.marketData = {};
        this.competitorPrices = {};
        
        // Category confidence mappings
        this.categoryKeywords = {
            electronics: ['phone', 'laptop', 'computer', 'gadget', 'electronic', 'tech', 'digital', 'smart', 'wireless', 'bluetooth'],
            clothing: ['shirt', 'dress', 'pants', 'jacket', 'shoes', 'fashion', 'wear', 'clothing', 'apparel', 'style'],
            home: ['furniture', 'decor', 'kitchen', 'bathroom', 'bedroom', 'living', 'home', 'house', 'decoration'],
            sports: ['fitness', 'gym', 'sport', 'exercise', 'workout', 'athletic', 'outdoor', 'running', 'training'],
            beauty: ['cosmetics', 'makeup', 'skincare', 'beauty', 'cream', 'lotion', 'perfume', 'fragrance'],
            automotive: ['car', 'auto', 'vehicle', 'motorcycle', 'bike', 'parts', 'accessories', 'automotive'],
            toys: ['toy', 'game', 'play', 'kids', 'children', 'baby', 'educational', 'fun'],
            books: ['book', 'novel', 'textbook', 'guide', 'manual', 'literature', 'reading'],
            health: ['health', 'medical', 'wellness', 'supplement', 'vitamin', 'medicine', 'therapy'],
            jewelry: ['jewelry', 'ring', 'necklace', 'bracelet', 'earrings', 'watch', 'gold', 'silver']
        };
        
        // Risk assessment factors
        this.riskFactors = {
            high: ['counterfeit', 'replica', 'fake', 'copy', 'imitation'],
            medium: ['brand', 'trademark', 'patent', 'license'],
            seasonal: ['christmas', 'halloween', 'valentine', 'summer', 'winter']
        };
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Product Analyzer');
            
            // Initialize NLP tools
            this._initializeNLP();
            
            // Load market data cache
            await this._loadMarketData();
            
            this.ready = true;
            logger.info('✅ Product Analyzer initialized successfully');
            
        } catch (error) {
            logger.error('❌ Product Analyzer initialization failed:', error.message);
            throw error;
        }
    }
    
    _initializeNLP() {
        // Initialize Natural.js tokenizer and stemmer
        this.tokenizer = new natural.WordTokenizer();
        this.stemmer = natural.PorterStemmer;
        this.analyzer = new natural.SentimentAnalyzer('English', this.stemmer, 'afinn');
    }
    
    async _loadMarketData() {
        // In a real implementation, this would load from cache or external APIs
        this.marketData = {
            popularCategories: ['electronics', 'clothing', 'home', 'beauty'],
            trendingKeywords: ['wireless', 'smart', 'portable', 'premium', 'eco-friendly'],
            seasonalTrends: this._calculateSeasonalTrends(),
            competitivePricing: {}
        };
    }
    
    isReady() {
        return this.ready;
    }
    
    async analyzeProduct(productData) {
        try {
            logger.info(`🔍 Analyzing product: ${productData.title || productData.id}`);
            
            const analysis = {
                productId: productData.id,
                timestamp: new Date().toISOString(),
                
                // Basic analysis
                category: await this._analyzeCategory(productData),
                sentiment: await this._analyzeSentiment(productData),
                quality: await this._assessQuality(productData),
                
                // Market analysis
                marketPosition: await this._analyzeMarketPosition(productData),
                competitiveness: await this._analyzeCompetitiveness(productData),
                
                // Opportunity analysis
                profitEstimate: await this._estimateProfit(productData),
                riskLevel: await this._assessRisk(productData),
                
                // Optimization suggestions
                suggestions: await this._generateSuggestions(productData),
                keywords: this._extractOptimalKeywords(productData),
                
                // Performance predictions
                predictions: await this._predictPerformance(productData)
            };
            
            logger.info(`✅ Product analysis completed: ${analysis.quality.score}/100 quality score`);
            
            return analysis;
            
        } catch (error) {
            logger.error('❌ Product analysis failed:', error.message);
            throw error;
        }
    }
    
    async scrapeProduct(url) {
        try {
            logger.info(`🕷️ Scraping product from: ${url}`);
            
            // Basic scraping implementation
            // In production, this would use the catalog-scraper service
            const response = await axios.get(url, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                },
                timeout: 30000
            });
            
            const $ = cheerio.load(response.data);
            
            // Extract basic product information
            const product = {
                id: this._generateProductId(url),
                url: url,
                title: this._extractTitle($),
                description: this._extractDescription($),
                price: this._extractPrice($),
                currency: this._extractCurrency($),
                images: this._extractImages($),
                specifications: this._extractSpecifications($),
                brand: this._extractBrand($),
                category: this._extractCategory($),
                availability: this._extractAvailability($),
                rating: this._extractRating($),
                reviewCount: this._extractReviewCount($),
                scrapedAt: new Date().toISOString()
            };
            
            logger.info(`✅ Product scraped successfully: ${product.title}`);
            
            return product;
            
        } catch (error) {
            logger.error('❌ Product scraping failed:', error.message);
            throw error;
        }
    }
    
    async _analyzeCategory(productData) {
        try {
            const text = `${productData.title || ''} ${productData.description || ''}`.toLowerCase();
            const tokens = this.tokenizer.tokenize(text);
            
            const categoryScores = {};
            
            // Calculate scores for each category
            Object.entries(this.categoryKeywords).forEach(([category, keywords]) => {
                let score = 0;
                keywords.forEach(keyword => {
                    const matches = tokens.filter(token => token.includes(keyword) || keyword.includes(token));
                    score += matches.length;
                });
                categoryScores[category] = score;
            });
            
            // Find best matching category
            const bestCategory = Object.entries(categoryScores)
                .sort(([,a], [,b]) => b - a)[0];
            
            return {
                primary: bestCategory ? bestCategory[0] : 'general',
                confidence: bestCategory ? Math.min(bestCategory[1] / 10, 1) : 0.5,
                alternatives: Object.entries(categoryScores)
                    .sort(([,a], [,b]) => b - a)
                    .slice(1, 4)
                    .map(([cat, score]) => ({ category: cat, score: score / 10 }))
            };
            
        } catch (error) {
            logger.error('❌ Category analysis failed:', error.message);
            return { primary: 'general', confidence: 0.5, alternatives: [] };
        }
    }
    
    async _analyzeSentiment(productData) {
        try {
            const description = productData.description || productData.title || '';
            const tokens = this.tokenizer.tokenize(description.toLowerCase());
            const stemmedTokens = tokens.map(token => this.stemmer.stem(token));
            
            const score = this.analyzer.getSentiment(stemmedTokens);
            
            let sentiment;
            if (score > 0.1) sentiment = 'positive';
            else if (score < -0.1) sentiment = 'negative';
            else sentiment = 'neutral';
            
            return {
                score: score,
                sentiment: sentiment,
                confidence: Math.abs(score),
                positiveIndicators: this._extractPositiveIndicators(description),
                negativeIndicators: this._extractNegativeIndicators(description)
            };
            
        } catch (error) {
            logger.error('❌ Sentiment analysis failed:', error.message);
            return { score: 0, sentiment: 'neutral', confidence: 0.5 };
        }
    }
    
    async _assessQuality(productData) {
        try {
            let score = 0;
            const factors = {};
            
            // Title quality (0-25 points)
            if (productData.title) {
                const titleLength = productData.title.length;
                if (titleLength >= 30 && titleLength <= 150) {
                    score += 25;
                    factors.title = 'excellent';
                } else if (titleLength >= 20) {
                    score += 15;
                    factors.title = 'good';
                } else {
                    score += 5;
                    factors.title = 'poor';
                }
            }
            
            // Description quality (0-25 points)
            if (productData.description) {
                const descLength = productData.description.length;
                if (descLength >= 200) {
                    score += 25;
                    factors.description = 'excellent';
                } else if (descLength >= 100) {
                    score += 15;
                    factors.description = 'good';
                } else {
                    score += 5;
                    factors.description = 'poor';
                }
            }
            
            // Image quality (0-20 points)
            if (productData.images && productData.images.length > 0) {
                if (productData.images.length >= 5) {
                    score += 20;
                    factors.images = 'excellent';
                } else if (productData.images.length >= 3) {
                    score += 15;
                    factors.images = 'good';
                } else {
                    score += 10;
                    factors.images = 'fair';
                }
            } else {
                factors.images = 'poor';
            }
            
            // Specifications (0-15 points)
            if (productData.specifications && Object.keys(productData.specifications).length > 0) {
                score += 15;
                factors.specifications = 'present';
            } else {
                factors.specifications = 'missing';
            }
            
            // Pricing (0-15 points)
            if (productData.price && productData.price > 0) {
                score += 15;
                factors.pricing = 'valid';
            } else {
                factors.pricing = 'invalid';
            }
            
            return {
                score: Math.min(score, 100),
                grade: this._calculateGrade(score),
                factors: factors,
                recommendations: this._generateQualityRecommendations(factors)
            };
            
        } catch (error) {
            logger.error('❌ Quality assessment failed:', error.message);
            return { score: 50, grade: 'C', factors: {}, recommendations: [] };
        }
    }
    
    async _analyzeMarketPosition(productData) {
        try {
            const category = productData.category || 'general';
            const title = productData.title || '';
            const price = productData.price || 0;
            
            // Analyze market trends
            const isPopularCategory = this.marketData.popularCategories.includes(category);
            const hasTrendingKeywords = this.marketData.trendingKeywords.some(keyword => 
                title.toLowerCase().includes(keyword)
            );
            
            // Price positioning analysis
            let pricePosition = 'unknown';
            if (price > 0) {
                // Simplified price positioning
                if (price < 50) pricePosition = 'budget';
                else if (price < 200) pricePosition = 'mid-range';
                else pricePosition = 'premium';
            }
            
            // Seasonal analysis
            const seasonalScore = this._calculateSeasonalRelevance(productData);
            
            return {
                category: {
                    name: category,
                    popularity: isPopularCategory ? 'high' : 'medium',
                    competition: isPopularCategory ? 'high' : 'medium'
                },
                pricing: {
                    position: pricePosition,
                    competitiveness: 'unknown' // Would need competitor data
                },
                trends: {
                    hasTrendingKeywords: hasTrendingKeywords,
                    seasonalRelevance: seasonalScore,
                    overallTrendScore: (hasTrendingKeywords ? 0.6 : 0.3) + seasonalScore
                },
                opportunities: this._identifyOpportunities(productData)
            };
            
        } catch (error) {
            logger.error('❌ Market position analysis failed:', error.message);
            return { category: { name: 'general' }, pricing: {}, trends: {}, opportunities: [] };
        }
    }
    
    async _analyzeCompetitiveness(productData) {
        try {
            // In a real implementation, this would query competitor databases
            // For now, we'll simulate competitive analysis
            
            const features = this._extractFeatures(productData);
            const uniqueFeatures = features.filter(feature => 
                this._isUniqueFeature(feature)
            );
            
            const competitiveFactors = {
                uniqueFeatures: uniqueFeatures.length,
                priceCompetitiveness: this._estimatePriceCompetitiveness(productData),
                brandStrength: this._assessBrandStrength(productData),
                qualityIndicators: this._countQualityIndicators(productData)
            };
            
            // Calculate overall competitiveness score
            const score = Math.min(100, 
                (competitiveFactors.uniqueFeatures * 10) +
                (competitiveFactors.priceCompetitiveness * 30) +
                (competitiveFactors.brandStrength * 20) +
                (competitiveFactors.qualityIndicators * 5)
            );
            
            return {
                score: score,
                level: score > 70 ? 'high' : score > 50 ? 'medium' : 'low',
                factors: competitiveFactors,
                advantages: uniqueFeatures,
                recommendations: this._generateCompetitiveRecommendations(competitiveFactors)
            };
            
        } catch (error) {
            logger.error('❌ Competitiveness analysis failed:', error.message);
            return { score: 50, level: 'medium', factors: {}, advantages: [], recommendations: [] };
        }
    }
    
    async _estimateProfit(productData) {
        try {
            const sourcePrice = productData.price || 0;
            if (sourcePrice <= 0) {
                return { estimated: false, reason: 'Invalid source price' };
            }
            
            // Convert to PKR if needed
            let sourcePricePKR = sourcePrice;
            if (productData.currency === 'USD') {
                sourcePricePKR = sourcePrice * 280;
            } else if (productData.currency === 'CNY') {
                sourcePricePKR = sourcePrice * 40;
            }
            
            // Estimate costs
            const costs = {
                source: sourcePricePKR,
                shipping: sourcePricePKR * 0.1, // 10% shipping
                platform: sourcePricePKR * 0.05, // 5% platform fee
                processing: 100, // Fixed processing cost
                marketing: sourcePricePKR * 0.03 // 3% marketing
            };
            
            const totalCost = Object.values(costs).reduce((a, b) => a + b, 0);
            
            // Calculate profit scenarios
            const scenarios = {
                conservative: {
                    margin: 0.20,
                    sellingPrice: totalCost * 1.20,
                    profit: totalCost * 0.20,
                    roi: 20
                },
                balanced: {
                    margin: 0.30,
                    sellingPrice: totalCost * 1.30,
                    profit: totalCost * 0.30,
                    roi: 30
                },
                aggressive: {
                    margin: 0.50,
                    sellingPrice: totalCost * 1.50,
                    profit: totalCost * 0.50,
                    roi: 50
                }
            };
            
            return {
                estimated: true,
                costs: costs,
                totalCost: totalCost,
                scenarios: scenarios,
                recommendation: this._recommendProfitStrategy(scenarios, productData)
            };
            
        } catch (error) {
            logger.error('❌ Profit estimation failed:', error.message);
            return { estimated: false, reason: error.message };
        }
    }
    
    async _assessRisk(productData) {
        try {
            let riskScore = 0;
            const riskFactors = [];
            
            const text = `${productData.title || ''} ${productData.description || ''}`.toLowerCase();
            
            // Check for high-risk keywords
            this.riskFactors.high.forEach(factor => {
                if (text.includes(factor)) {
                    riskScore += 30;
                    riskFactors.push({ type: 'high', factor: factor, impact: 'Legal/Brand risk' });
                }
            });
            
            // Check for medium-risk keywords
            this.riskFactors.medium.forEach(factor => {
                if (text.includes(factor)) {
                    riskScore += 15;
                    riskFactors.push({ type: 'medium', factor: factor, impact: 'Compliance risk' });
                }
            });
            
            // Check for seasonal dependency
            this.riskFactors.seasonal.forEach(factor => {
                if (text.includes(factor)) {
                    riskScore += 10;
                    riskFactors.push({ type: 'seasonal', factor: factor, impact: 'Seasonal dependency' });
                }
            });
            
            // Price risk assessment
            if (productData.price > 1000) {
                riskScore += 10;
                riskFactors.push({ type: 'financial', factor: 'high-value', impact: 'High investment risk' });
            }
            
            // Category risk
            if (productData.category === 'electronics') {
                riskScore += 5;
                riskFactors.push({ type: 'category', factor: 'electronics', impact: 'Technology obsolescence risk' });
            }
            
            const level = riskScore > 50 ? 'high' : riskScore > 25 ? 'medium' : 'low';
            
            return {
                score: Math.min(riskScore, 100),
                level: level,
                factors: riskFactors,
                recommendations: this._generateRiskRecommendations(riskFactors, level)
            };
            
        } catch (error) {
            logger.error('❌ Risk assessment failed:', error.message);
            return { score: 25, level: 'medium', factors: [], recommendations: [] };
        }
    }
    
    async _generateSuggestions(productData) {
        try {
            const suggestions = [];
            
            // Title optimization
            if (!productData.title || productData.title.length < 30) {
                suggestions.push({
                    type: 'title',
                    priority: 'high',
                    suggestion: 'Expand the title to include key features and benefits',
                    impact: 'Improves search visibility and click-through rates'
                });
            }
            
            // Description enhancement
            if (!productData.description || productData.description.length < 200) {
                suggestions.push({
                    type: 'description',
                    priority: 'high',
                    suggestion: 'Add detailed product description with benefits and specifications',
                    impact: 'Increases conversion rates and reduces returns'
                });
            }
            
            // Image optimization
            if (!productData.images || productData.images.length < 3) {
                suggestions.push({
                    type: 'images',
                    priority: 'high',
                    suggestion: 'Add more high-quality product images from different angles',
                    impact: 'Significantly improves conversion rates'
                });
            }
            
            // Pricing optimization
            if (productData.price) {
                const profit = await this._estimateProfit(productData);
                if (profit.estimated && profit.scenarios.balanced.roi < 25) {
                    suggestions.push({
                        type: 'pricing',
                        priority: 'medium',
                        suggestion: 'Consider increasing the profit margin or finding a lower-cost source',
                        impact: 'Improves business sustainability'
                    });
                }
            }
            
            // SEO optimization
            const keywords = this._extractOptimalKeywords(productData);
            if (keywords.length < 5) {
                suggestions.push({
                    type: 'seo',
                    priority: 'medium',
                    suggestion: 'Identify and include more relevant keywords in title and description',
                    impact: 'Improves organic search rankings'
                });
            }
            
            return suggestions;
            
        } catch (error) {
            logger.error('❌ Suggestion generation failed:', error.message);
            return [];
        }
    }
    
    _extractOptimalKeywords(productData) {
        const keywords = new Set();
        
        // Extract from title
        if (productData.title) {
            const titleWords = productData.title.toLowerCase().split(/\s+/);
            titleWords.forEach(word => {
                if (word.length > 3 && !this._isStopWord(word)) {
                    keywords.add(word);
                }
            });
        }
        
        // Add category keywords
        if (productData.category) {
            keywords.add(productData.category);
            const categoryKeywords = this.categoryKeywords[productData.category] || [];
            categoryKeywords.slice(0, 3).forEach(kw => keywords.add(kw));
        }
        
        // Add trending keywords if relevant
        this.marketData.trendingKeywords.forEach(keyword => {
            const text = `${productData.title || ''} ${productData.description || ''}`.toLowerCase();
            if (text.includes(keyword.toLowerCase())) {
                keywords.add(keyword);
            }
        });
        
        return Array.from(keywords).slice(0, 15);
    }
    
    async _predictPerformance(productData) {
        try {
            // Simplified performance prediction based on various factors
            const quality = await this._assessQuality(productData);
            const competitiveness = await this._analyzeCompetitiveness(productData);
            const market = await this._analyzeMarketPosition(productData);
            
            // Calculate performance score
            const performanceScore = (
                quality.score * 0.3 +
                competitiveness.score * 0.4 +
                (market.trends.overallTrendScore * 100) * 0.3
            );
            
            // Predict sales potential
            let salesPotential;
            if (performanceScore > 80) salesPotential = 'high';
            else if (performanceScore > 60) salesPotential = 'medium';
            else salesPotential = 'low';
            
            // Estimate timeframe for first sale
            let timeToFirstSale;
            if (performanceScore > 80) timeToFirstSale = '1-7 days';
            else if (performanceScore > 60) timeToFirstSale = '1-2 weeks';
            else timeToFirstSale = '2-4 weeks';
            
            return {
                performanceScore: Math.round(performanceScore),
                salesPotential: salesPotential,
                timeToFirstSale: timeToFirstSale,
                confidence: Math.min(0.9, performanceScore / 100),
                factors: {
                    quality: quality.score,
                    competitiveness: competitiveness.score,
                    marketTrends: Math.round(market.trends.overallTrendScore * 100)
                }
            };
            
        } catch (error) {
            logger.error('❌ Performance prediction failed:', error.message);
            return { 
                performanceScore: 50, 
                salesPotential: 'medium', 
                timeToFirstSale: '1-2 weeks',
                confidence: 0.5 
            };
        }
    }
    
    // Utility methods for scraping
    _generateProductId(url) {
        return 'scraped_' + Buffer.from(url).toString('base64').slice(0, 10);
    }
    
    _extractTitle($) {
        return $('h1').first().text().trim() || 
               $('.product-title').first().text().trim() ||
               $('title').text().trim();
    }
    
    _extractDescription($) {
        return $('.product-description').text().trim() ||
               $('.description').text().trim() ||
               $('.product-details').text().trim() ||
               '';
    }
    
    _extractPrice($) {
        const priceText = $('.price').first().text() ||
                         $('.product-price').first().text() ||
                         $('[class*="price"]').first().text() ||
                         '';
        
        const priceMatch = priceText.match(/[\d,]+\.?\d*/);
        return priceMatch ? parseFloat(priceMatch[0].replace(/,/g, '')) : 0;
    }
    
    _extractCurrency($) {
        const priceText = $('.price').first().text() ||
                         $('.product-price').first().text() ||
                         '';
        
        if (priceText.includes('$')) return 'USD';
        if (priceText.includes('¥')) return 'CNY';
        if (priceText.includes('€')) return 'EUR';
        if (priceText.includes('£')) return 'GBP';
        return 'USD'; // Default
    }
    
    _extractImages($) {
        const images = [];
        $('img[src*="product"], .product-image img, .gallery img').each((i, el) => {
            const src = $(el).attr('src') || $(el).attr('data-src');
            if (src && !src.includes('placeholder')) {
                images.push(src.startsWith('//') ? 'https:' + src : src);
            }
        });
        return images;
    }
    
    _extractSpecifications($) {
        const specs = {};
        $('.specifications tr, .specs tr, .product-specs tr').each((i, el) => {
            const key = $(el).find('td:first, th:first').text().trim();
            const value = $(el).find('td:last').text().trim();
            if (key && value && key !== value) {
                specs[key] = value;
            }
        });
        return specs;
    }
    
    _extractBrand($) {
        return $('.brand').text().trim() ||
               $('.product-brand').text().trim() ||
               $('[class*="brand"]').text().trim() ||
               'Generic';
    }
    
    _extractCategory($) {
        const breadcrumb = $('.breadcrumb a:last').text().trim();
        const category = $('.category').text().trim();
        return breadcrumb || category || 'general';
    }
    
    _extractAvailability($) {
        const stock = $('.stock').text().toLowerCase();
        if (stock.includes('out of stock') || stock.includes('unavailable')) {
            return 'out_of_stock';
        }
        return 'in_stock';
    }
    
    _extractRating($) {
        const ratingText = $('.rating').text() || $('.stars').text() || '';
        const ratingMatch = ratingText.match(/(\d+\.?\d*)/);
        return ratingMatch ? parseFloat(ratingMatch[1]) : 0;
    }
    
    _extractReviewCount($) {
        const reviewText = $('.reviews').text() || $('.review-count').text() || '';
        const reviewMatch = reviewText.match(/(\d+)/);
        return reviewMatch ? parseInt(reviewMatch[1]) : 0;
    }
    
    // Additional utility methods
    _calculateSeasonalTrends() {
        const month = new Date().getMonth() + 1; // 1-12
        const seasonal = {
            winter: [11, 12, 1, 2],
            spring: [3, 4, 5],
            summer: [6, 7, 8],
            autumn: [9, 10]
        };
        
        for (const [season, months] of Object.entries(seasonal)) {
            if (months.includes(month)) {
                return { current: season, factor: 1.2 };
            }
        }
        return { current: 'neutral', factor: 1.0 };
    }
    
    _calculateSeasonalRelevance(productData) {
        const text = `${productData.title || ''} ${productData.description || ''}`.toLowerCase();
        const currentSeason = this._calculateSeasonalTrends();
        
        const seasonalKeywords = {
            winter: ['winter', 'warm', 'heat', 'cold', 'snow', 'christmas'],
            spring: ['spring', 'fresh', 'new', 'clean', 'garden'],
            summer: ['summer', 'cool', 'beach', 'sun', 'vacation', 'outdoor'],
            autumn: ['autumn', 'fall', 'harvest', 'back to school']
        };
        
        const relevantKeywords = seasonalKeywords[currentSeason.current] || [];
        const matches = relevantKeywords.filter(keyword => text.includes(keyword));
        
        return Math.min(matches.length / relevantKeywords.length, 0.4); // Max 0.4 seasonal score
    }
    
    _extractFeatures(productData) {
        const features = new Set();
        
        const text = `${productData.title || ''} ${productData.description || ''}`.toLowerCase();
        
        // Common feature patterns
        const featurePatterns = [
            /\b(wireless|bluetooth|waterproof|portable|rechargeable|adjustable|automatic|manual|digital|analog)\b/g,
            /\b(\d+(?:gb|mb|tb|inch|cm|mm|kg|g|lbs|oz))\b/g,
            /\b(premium|professional|industrial|commercial|residential|outdoor|indoor)\b/g
        ];
        
        featurePatterns.forEach(pattern => {
            const matches = text.match(pattern) || [];
            matches.forEach(match => features.add(match));
        });
        
        return Array.from(features);
    }
    
    _isUniqueFeature(feature) {
        // Check if feature is relatively unique/valuable
        const commonFeatures = ['new', 'good', 'nice', 'great', 'best', 'high', 'quality'];
        return !commonFeatures.includes(feature.toLowerCase()) && feature.length > 3;
    }
    
    _estimatePriceCompetitiveness(productData) {
        // Simplified price competitiveness estimation
        const price = productData.price || 0;
        if (price < 20) return 0.8; // Very competitive
        if (price < 100) return 0.6; // Competitive
        if (price < 500) return 0.4; // Average
        return 0.2; // Less competitive
    }
    
    _assessBrandStrength(productData) {
        const brand = (productData.brand || '').toLowerCase();
        const strongBrands = ['apple', 'samsung', 'nike', 'adidas', 'sony', 'lg'];
        
        if (strongBrands.includes(brand)) return 0.8;
        if (brand !== 'generic' && brand.length > 3) return 0.5;
        return 0.2;
    }
    
    _countQualityIndicators(productData) {
        const text = `${productData.title || ''} ${productData.description || ''}`.toLowerCase();
        const qualityKeywords = ['premium', 'professional', 'certified', 'warranty', 'guarantee', 'quality'];
        
        return qualityKeywords.filter(keyword => text.includes(keyword)).length;
    }
    
    _identifyOpportunities(productData) {
        const opportunities = [];
        
        // Market gap analysis would go here
        // For now, return generic opportunities
        opportunities.push({
            type: 'market_gap',
            description: 'Consider targeting local Pakistani market preferences',
            potential: 'medium'
        });
        
        return opportunities;
    }
    
    _calculateGrade(score) {
        if (score >= 90) return 'A+';
        if (score >= 80) return 'A';
        if (score >= 70) return 'B+';
        if (score >= 60) return 'B';
        if (score >= 50) return 'C';
        return 'D';
    }
    
    _generateQualityRecommendations(factors) {
        const recommendations = [];
        
        if (factors.title === 'poor') {
            recommendations.push('Improve product title with more descriptive keywords');
        }
        if (factors.description === 'poor') {
            recommendations.push('Add detailed product description with benefits and specifications');
        }
        if (factors.images === 'poor') {
            recommendations.push('Add high-quality product images from multiple angles');
        }
        if (factors.specifications === 'missing') {
            recommendations.push('Include detailed product specifications');
        }
        
        return recommendations;
    }
    
    _generateCompetitiveRecommendations(factors) {
        const recommendations = [];
        
        if (factors.uniqueFeatures < 2) {
            recommendations.push('Highlight more unique product features');
        }
        if (factors.priceCompetitiveness < 0.5) {
            recommendations.push('Consider more competitive pricing strategy');
        }
        if (factors.brandStrength < 0.4) {
            recommendations.push('Focus on building brand trust and credibility');
        }
        
        return recommendations;
    }
    
    _generateRiskRecommendations(riskFactors, level) {
        const recommendations = [];
        
        if (level === 'high') {
            recommendations.push('Conduct thorough legal and compliance review');
            recommendations.push('Consider alternative products with lower risk profile');
        }
        
        riskFactors.forEach(factor => {
            switch (factor.type) {
                case 'high':
                    recommendations.push(`Address ${factor.factor} compliance issues before listing`);
                    break;
                case 'seasonal':
                    recommendations.push(`Plan for seasonal demand fluctuations`);
                    break;
                case 'financial':
                    recommendations.push(`Consider risk mitigation strategies for high-value items`);
                    break;
            }
        });
        
        return recommendations;
    }
    
    _recommendProfitStrategy(scenarios, productData) {
        // Simple logic to recommend best profit strategy
        if (scenarios.aggressive.sellingPrice < 10000) { // Reasonable price
            return {
                recommended: 'aggressive',
                reason: 'High margin achievable with reasonable selling price'
            };
        } else if (scenarios.balanced.sellingPrice < 15000) {
            return {
                recommended: 'balanced',
                reason: 'Balanced approach with good margin and competitive price'
            };
        } else {
            return {
                recommended: 'conservative',
                reason: 'Conservative approach recommended due to high price point'
            };
        }
    }
    
    _extractPositiveIndicators(text) {
        const positive = ['excellent', 'amazing', 'perfect', 'great', 'fantastic', 'premium', 'quality', 'durable'];
        return positive.filter(word => text.toLowerCase().includes(word));
    }
    
    _extractNegativeIndicators(text) {
        const negative = ['cheap', 'flimsy', 'poor', 'bad', 'terrible', 'fragile', 'fake'];
        return negative.filter(word => text.toLowerCase().includes(word));
    }
    
    _isStopWord(word) {
        const stopWords = ['the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'a', 'an'];
        return stopWords.includes(word.toLowerCase());
    }
}

module.exports = ProductAnalyzer;