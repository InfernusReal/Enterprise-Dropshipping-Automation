const sharp = require('sharp');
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

class PlatformAdapter {
    constructor() {
        this.ready = false;
        
        // Platform-specific configurations
        this.platforms = {
            daraz: {
                name: 'Daraz Pakistan',
                currency: 'PKR',
                language: 'en',
                requirements: {
                    title: { min: 10, max: 200 },
                    description: { min: 50, max: 5000 },
                    images: { min: 1, max: 8, formats: ['jpg', 'jpeg', 'png'], minSize: '500x500' },
                    price: { min: 50, max: 1000000 },
                    categories: this._getDarazCategories(),
                    shipping: { required: true, freeThreshold: 1999 },
                    warranty: { recommended: true },
                    brand: { required: false }
                },
                policies: {
                    prohibited: ['weapons', 'drugs', 'tobacco', 'alcohol', 'counterfeit'],
                    restricted: ['electronics', 'cosmetics', 'health'],
                    contentGuidelines: {
                        noExcessiveCaps: true,
                        noContactInfo: true,
                        noExternalLinks: true
                    }
                },
                fees: {
                    commission: 0.05, // 5%
                    payment: 0.02,    // 2%
                    shipping: 0.01    // 1%
                }
            },
            amazon: {
                name: 'Amazon',
                currency: 'USD',
                language: 'en',
                requirements: {
                    title: { min: 15, max: 200 },
                    description: { min: 100, max: 2000 },
                    images: { min: 1, max: 9, formats: ['jpg', 'jpeg', 'png'], minSize: '1000x1000' },
                    price: { min: 1, max: 999999 },
                    bulletPoints: { required: true, count: 5 },
                    brand: { required: true },
                    productId: { required: true }
                }
            },
            ebay: {
                name: 'eBay',
                currency: 'USD',
                language: 'en',
                requirements: {
                    title: { min: 10, max: 80 },
                    description: { min: 50, max: 500000 },
                    images: { min: 1, max: 12, formats: ['jpg', 'jpeg', 'png', 'gif'], minSize: '500x500' },
                    condition: { required: true },
                    category: { required: true }
                }
            }
        };
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Platform Adapter');
            
            // Initialize platform-specific configurations
            this._initializePlatformConfigs();
            
            this.ready = true;
            logger.info('✅ Platform Adapter initialized successfully');
            
        } catch (error) {
            logger.error('❌ Platform Adapter initialization failed:', error.message);
            throw error;
        }
    }
    
    _initializePlatformConfigs() {
        // Load any dynamic platform configurations
        // In production, this might fetch from external APIs
    }
    
    isReady() {
        return this.ready;
    }
    
    async validateListing(listing, platform) {
        try {
            logger.info(`🔍 Validating listing for ${platform}`);
            
            const platformConfig = this.platforms[platform];
            if (!platformConfig) {
                throw new Error(`Unsupported platform: ${platform}`);
            }
            
            const validation = {
                platform: platform,
                valid: true,
                errors: [],
                warnings: [],
                requirements: {},
                compliance: {}
            };
            
            // Validate title
            validation.requirements.title = await this._validateTitle(listing.title, platformConfig);
            if (!validation.requirements.title.valid) {
                validation.valid = false;
                validation.errors.push(...validation.requirements.title.errors);
            }
            
            // Validate description
            validation.requirements.description = await this._validateDescription(listing.description, platformConfig);
            if (!validation.requirements.description.valid) {
                validation.valid = false;
                validation.errors.push(...validation.requirements.description.errors);
            }
            
            // Validate images
            validation.requirements.images = await this._validateImages(listing.images, platformConfig);
            if (!validation.requirements.images.valid) {
                validation.warnings.push(...validation.requirements.images.warnings);
            }
            
            // Validate pricing
            validation.requirements.pricing = await this._validatePricing(listing.pricing, platformConfig);
            if (!validation.requirements.pricing.valid) {
                validation.errors.push(...validation.requirements.pricing.errors);
                validation.valid = false;
            }
            
            // Platform-specific validations
            validation.compliance = await this._validateCompliance(listing, platformConfig);
            if (!validation.compliance.valid) {
                validation.valid = false;
                validation.errors.push(...validation.compliance.errors);
            }
            
            // Calculate overall score
            validation.score = this._calculateValidationScore(validation);
            
            logger.info(`✅ Listing validation completed: ${validation.valid ? 'PASS' : 'FAIL'} (${validation.score}%)`);
            
            return validation;
            
        } catch (error) {
            logger.error('❌ Listing validation failed:', error.message);
            return {
                platform: platform,
                valid: false,
                errors: [{ type: 'validation_error', message: error.message }],
                warnings: [],
                score: 0
            };
        }
    }
    
    async adjustPricing(pricingData, platform) {
        try {
            const platformConfig = this.platforms[platform];
            if (!platformConfig) {
                throw new Error(`Unsupported platform: ${platform}`);
            }
            
            const adjusted = { ...pricingData };
            const adjustments = [];
            
            // Convert currency if needed
            if (platform === 'daraz' && pricingData.recommended_price) {
                // Ensure price is in PKR
                adjusted.recommended_price = Math.round(pricingData.recommended_price);
                adjusted.currency = 'PKR';
            }
            
            // Platform fee adjustments
            if (platformConfig.fees) {
                const totalFees = Object.values(platformConfig.fees).reduce((a, b) => a + b, 0);
                const feeAdjustment = adjusted.recommended_price * totalFees;
                adjusted.recommended_price += feeAdjustment;
                adjustments.push({
                    type: 'platform_fees',
                    amount: feeAdjustment,
                    percentage: totalFees * 100
                });
            }
            
            // Minimum price enforcement
            if (platformConfig.requirements.price.min > adjusted.recommended_price) {
                const oldPrice = adjusted.recommended_price;
                adjusted.recommended_price = platformConfig.requirements.price.min;
                adjustments.push({
                    type: 'minimum_price',
                    oldPrice: oldPrice,
                    newPrice: adjusted.recommended_price,
                    reason: 'Platform minimum price requirement'
                });
            }
            
            // Maximum price enforcement
            if (platformConfig.requirements.price.max < adjusted.recommended_price) {
                const oldPrice = adjusted.recommended_price;
                adjusted.recommended_price = platformConfig.requirements.price.max;
                adjustments.push({
                    type: 'maximum_price',
                    oldPrice: oldPrice,
                    newPrice: adjusted.recommended_price,
                    reason: 'Platform maximum price limit'
                });
            }
            
            // Psychological pricing adjustments
            adjusted.recommended_price = this._applyPsychologicalPricing(adjusted.recommended_price, platform);
            
            // Recalculate margin
            if (pricingData.sourcePrice) {
                const sourcePricePKR = pricingData.sourcePrice * (pricingData.conversionRate || 280);
                adjusted.margin_percentage = ((adjusted.recommended_price - sourcePricePKR) / sourcePricePKR * 100).toFixed(1);
            }
            
            adjusted.adjustments = adjustments;
            adjusted.platform = platform;
            
            return adjusted;
            
        } catch (error) {
            logger.error('❌ Pricing adjustment failed:', error.message);
            return pricingData;
        }
    }
    
    async optimizeImages(uploadedFiles, imageUrls, platform) {
        try {
            logger.info(`🖼️ Optimizing images for ${platform}`);
            
            const platformConfig = this.platforms[platform];
            if (!platformConfig) {
                throw new Error(`Unsupported platform: ${platform}`);
            }
            
            const optimizedImages = [];
            const requirements = platformConfig.requirements.images;
            
            // Process uploaded files
            for (const file of uploadedFiles) {
                try {
                    const optimized = await this._optimizeImage(file.buffer, requirements, platform);
                    optimizedImages.push({
                        type: 'uploaded',
                        originalName: file.originalname,
                        optimized: optimized,
                        order: optimizedImages.length + 1
                    });
                } catch (error) {
                    logger.warning(`⚠️ Failed to optimize uploaded image: ${error.message}`);
                }
            }
            
            // Process image URLs
            for (const url of imageUrls) {
                try {
                    // In production, you would download and optimize these images
                    optimizedImages.push({
                        type: 'url',
                        originalUrl: url,
                        optimizedUrl: url, // Placeholder - would be optimized version
                        order: optimizedImages.length + 1,
                        requirements: this._getImageRequirements(url, requirements)
                    });
                } catch (error) {
                    logger.warning(`⚠️ Failed to process image URL: ${error.message}`);
                }
            }
            
            // Ensure minimum image count
            if (optimizedImages.length < requirements.min) {
                logger.warning(`⚠️ Insufficient images: ${optimizedImages.length}/${requirements.min} required`);
            }
            
            return optimizedImages.slice(0, requirements.max);
            
        } catch (error) {
            logger.error('❌ Image optimization failed:', error.message);
            return [];
        }
    }
    
    async _optimizeImage(imageBuffer, requirements, platform) {
        try {
            const [width, height] = requirements.minSize.split('x').map(Number);
            
            // Optimize image using Sharp
            const optimized = await sharp(imageBuffer)
                .resize(width, height, {
                    fit: 'cover',
                    position: 'center'
                })
                .jpeg({
                    quality: platform === 'amazon' ? 85 : 80,
                    progressive: true
                })
                .toBuffer();
            
            return {
                buffer: optimized,
                width: width,
                height: height,
                format: 'jpeg',
                size: optimized.length,
                quality: platform === 'amazon' ? 85 : 80
            };
            
        } catch (error) {
            logger.error('❌ Image optimization failed:', error.message);
            throw error;
        }
    }
    
    _getImageRequirements(imageUrl, requirements) {
        return {
            url: imageUrl,
            requiredSize: requirements.minSize,
            formats: requirements.formats,
            recommendations: [
                'Ensure image is high resolution and clear',
                'Show product from multiple angles',
                'Use good lighting and neutral background'
            ]
        };
    }
    
    async _validateTitle(title, platformConfig) {
        const validation = { valid: true, errors: [], warnings: [] };
        const requirements = platformConfig.requirements.title;
        
        if (!title || title.trim() === '') {
            validation.valid = false;
            validation.errors.push({
                type: 'required',
                message: 'Title is required'
            });
            return validation;
        }
        
        if (title.length < requirements.min) {
            validation.valid = false;
            validation.errors.push({
                type: 'length',
                message: `Title too short: ${title.length}/${requirements.min} minimum characters`
            });
        }
        
        if (title.length > requirements.max) {
            validation.valid = false;
            validation.errors.push({
                type: 'length',
                message: `Title too long: ${title.length}/${requirements.max} maximum characters`
            });
        }
        
        // Check for content guidelines
        if (platformConfig.policies.contentGuidelines.noExcessiveCaps) {
            const capsRatio = (title.match(/[A-Z]/g) || []).length / title.length;
            if (capsRatio > 0.5) {
                validation.warnings.push({
                    type: 'style',
                    message: 'Excessive use of capital letters detected'
                });
            }
        }
        
        return validation;
    }
    
    async _validateDescription(description, platformConfig) {
        const validation = { valid: true, errors: [], warnings: [] };
        const requirements = platformConfig.requirements.description;
        
        if (!description || description.trim() === '') {
            validation.valid = false;
            validation.errors.push({
                type: 'required',
                message: 'Description is required'
            });
            return validation;
        }
        
        if (description.length < requirements.min) {
            validation.valid = false;
            validation.errors.push({
                type: 'length',
                message: `Description too short: ${description.length}/${requirements.min} minimum characters`
            });
        }
        
        if (description.length > requirements.max) {
            validation.valid = false;
            validation.errors.push({
                type: 'length',
                message: `Description too long: ${description.length}/${requirements.max} maximum characters`
            });
        }
        
        // Check for prohibited content
        if (platformConfig.policies.contentGuidelines.noContactInfo) {
            const contactPatterns = [
                /\b\d{10,15}\b/, // Phone numbers
                /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/, // Email
                /whatsapp|telegram|contact me/i // Contact apps
            ];
            
            contactPatterns.forEach(pattern => {
                if (pattern.test(description)) {
                    validation.warnings.push({
                        type: 'policy',
                        message: 'Contact information detected in description'
                    });
                }
            });
        }
        
        return validation;
    }
    
    async _validateImages(images, platformConfig) {
        const validation = { valid: true, errors: [], warnings: [] };
        const requirements = platformConfig.requirements.images;
        
        if (!images || images.length === 0) {
            validation.valid = false;
            validation.errors.push({
                type: 'required',
                message: 'At least one image is required'
            });
            return validation;
        }
        
        if (images.length < requirements.min) {
            validation.warnings.push({
                type: 'count',
                message: `Only ${images.length} images provided, ${requirements.min} recommended`
            });
        }
        
        if (images.length > requirements.max) {
            validation.warnings.push({
                type: 'count',
                message: `Too many images: ${images.length}/${requirements.max} maximum`
            });
        }
        
        // Validate image formats
        images.forEach((image, index) => {
            const url = image.url || image.originalUrl || '';
            const extension = url.split('.').pop().toLowerCase();
            
            if (!requirements.formats.includes(extension)) {
                validation.warnings.push({
                    type: 'format',
                    message: `Image ${index + 1} format '${extension}' not recommended. Use: ${requirements.formats.join(', ')}`
                });
            }
        });
        
        return validation;
    }
    
    async _validatePricing(pricing, platformConfig) {
        const validation = { valid: true, errors: [], warnings: [] };
        const requirements = platformConfig.requirements.price;
        
        if (!pricing || !pricing.targetPrice) {
            validation.valid = false;
            validation.errors.push({
                type: 'required',
                message: 'Price is required'
            });
            return validation;
        }
        
        const price = pricing.targetPrice;
        
        if (price < requirements.min) {
            validation.valid = false;
            validation.errors.push({
                type: 'range',
                message: `Price too low: ${price} < ${requirements.min} minimum`
            });
        }
        
        if (price > requirements.max) {
            validation.valid = false;
            validation.errors.push({
                type: 'range',
                message: `Price too high: ${price} > ${requirements.max} maximum`
            });
        }
        
        // Check margin
        if (pricing.margin && parseFloat(pricing.margin) < 10) {
            validation.warnings.push({
                type: 'margin',
                message: `Low profit margin: ${pricing.margin}%`
            });
        }
        
        return validation;
    }
    
    async _validateCompliance(listing, platformConfig) {
        const validation = { valid: true, errors: [], warnings: [] };
        const policies = platformConfig.policies;
        
        const content = `${listing.title || ''} ${listing.description || ''}`.toLowerCase();
        
        // Check prohibited items
        policies.prohibited.forEach(item => {
            if (content.includes(item.toLowerCase())) {
                validation.valid = false;
                validation.errors.push({
                    type: 'prohibited',
                    message: `Prohibited item detected: ${item}`
                });
            }
        });
        
        // Check restricted items
        policies.restricted.forEach(item => {
            if (content.includes(item.toLowerCase())) {
                validation.warnings.push({
                    type: 'restricted',
                    message: `Restricted category detected: ${item}. Additional requirements may apply.`
                });
            }
        });
        
        return validation;
    }
    
    _calculateValidationScore(validation) {
        let score = 100;
        
        // Deduct for errors
        score -= validation.errors.length * 20;
        
        // Deduct for warnings
        score -= validation.warnings.length * 5;
        
        // Bonus for meeting all requirements
        const allRequirements = Object.values(validation.requirements);
        const validRequirements = allRequirements.filter(req => req.valid).length;
        if (validRequirements === allRequirements.length) {
            score += 10;
        }
        
        return Math.max(0, Math.min(100, score));
    }
    
    _applyPsychologicalPricing(price, platform) {
        // Apply psychological pricing based on platform
        if (platform === 'daraz') {
            // Pakistani market prefers .00 endings for round numbers
            if (price > 1000) {
                return Math.round(price / 100) * 100 - 1; // e.g., 1999, 2999
            } else {
                return Math.round(price / 10) * 10 - 1; // e.g., 199, 299
            }
        } else {
            // International markets prefer .99 endings
            return Math.round(price) - 0.01;
        }
    }
    
    _getDarazCategories() {
        return [
            'Electronics',
            'Women\'s Fashion',
            'Men\'s Fashion',
            'Home & Living',
            'Sports & Outdoor',
            'Beauty & Personal Care',
            'Automotive & Motorcycles',
            'Toys & Games',
            'Books & Media',
            'Groceries',
            'Health & Wellness',
            'Babies & Kids',
            'Others'
        ];
    }
    
    async getSupportedPlatforms() {
        return Object.keys(this.platforms).map(key => ({
            id: key,
            name: this.platforms[key].name,
            currency: this.platforms[key].currency,
            language: this.platforms[key].language,
            status: 'active'
        }));
    }
    
    async getPlatformRequirements(platform) {
        if (!this.platforms[platform]) {
            return null;
        }
        
        return {
            platform: platform,
            name: this.platforms[platform].name,
            requirements: this.platforms[platform].requirements,
            policies: this.platforms[platform].policies,
            fees: this.platforms[platform].fees || {},
            documentation: {
                titleGuidelines: this._getTitleGuidelines(platform),
                descriptionGuidelines: this._getDescriptionGuidelines(platform),
                imageGuidelines: this._getImageGuidelines(platform),
                pricingGuidelines: this._getPricingGuidelines(platform)
            }
        };
    }
    
    _getTitleGuidelines(platform) {
        const guidelines = {
            daraz: [
                'Use clear, descriptive product names',
                'Include key features and benefits',
                'Avoid excessive capitalization',
                'Include brand name if applicable',
                'Use relevant keywords for search'
            ],
            amazon: [
                'Start with brand name',
                'Include model number or key identifier',
                'Mention key features',
                'Avoid promotional language',
                'Keep under 200 characters'
            ],
            ebay: [
                'Be specific and descriptive',
                'Include brand, model, and condition',
                'Use searchable keywords',
                'Mention key selling points',
                'Keep under 80 characters'
            ]
        };
        
        return guidelines[platform] || [];
    }
    
    _getDescriptionGuidelines(platform) {
        const guidelines = {
            daraz: [
                'Provide detailed product information',
                'Include specifications and features',
                'Mention shipping and return policies',
                'Use bullet points for readability',
                'Avoid contact information'
            ],
            amazon: [
                'Focus on benefits, not just features',
                'Use HTML formatting sparingly',
                'Include size charts if applicable',
                'Mention compatible products',
                'Keep it scannable with bullets'
            ],
            ebay: [
                'Tell the complete product story',
                'Include condition details',
                'Mention shipping and payment terms',
                'Use photos to supplement text',
                'Be honest about any flaws'
            ]
        };
        
        return guidelines[platform] || [];
    }
    
    _getImageGuidelines(platform) {
        const requirements = this.platforms[platform]?.requirements.images;
        if (!requirements) return [];
        
        return [
            `Use ${requirements.formats.join(', ')} formats`,
            `Minimum size: ${requirements.minSize}`,
            `Include ${requirements.min}-${requirements.max} images`,
            'Show product from multiple angles',
            'Use good lighting and clean background',
            'Include lifestyle or usage shots',
            'Ensure images are clear and high quality'
        ];
    }
    
    _getPricingGuidelines(platform) {
        const requirements = this.platforms[platform]?.requirements.price;
        if (!requirements) return [];
        
        const currency = this.platforms[platform].currency;
        
        return [
            `Price range: ${requirements.min}-${requirements.max} ${currency}`,
            'Research competitor pricing',
            'Consider platform fees in pricing',
            'Use psychological pricing techniques',
            'Factor in shipping costs',
            'Monitor and adjust based on performance'
        ];
    }
}

module.exports = PlatformAdapter;