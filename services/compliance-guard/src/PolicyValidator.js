class PolicyValidator {
    constructor() {
        this.ready = false;
        this.policyDatabase = {};
        this.initializePolicies();
    }
    
    async initialize() {
        // Initialize policy validation system
        this.ready = true;
        console.log('✅ Policy Validator initialized');
    }
    
    isReady() {
        return this.ready;
    }
    
    initializePolicies() {
        // Daraz Pakistan policies
        this.policyDatabase.daraz = {
            prohibited_categories: [
                'weapons', 'ammunition', 'explosives', 'drugs', 'narcotics',
                'tobacco', 'alcohol', 'adult_content', 'gambling', 'lottery',
                'counterfeit', 'replica', 'stolen_goods', 'illegal_items'
            ],
            restricted_categories: [
                'electronics', 'cosmetics', 'health_supplements', 'automotive_parts',
                'jewelry', 'watches', 'branded_items'
            ],
            content_requirements: {
                title_max_length: 200,
                description_max_length: 5000,
                required_fields: ['title', 'description', 'price', 'category', 'images'],
                image_requirements: {
                    min_count: 1,
                    max_count: 10,
                    formats: ['jpg', 'jpeg', 'png', 'gif'],
                    max_size_mb: 5
                }
            },
            pricing_policies: {
                min_price: 50, // PKR
                max_price: 1000000, // PKR
                currency: 'PKR'
            },
            shipping_requirements: {
                processing_time_max_days: 3,
                delivery_commitment_required: true
            }
        };
        
        // Amazon policies (simplified)
        this.policyDatabase.amazon = {
            prohibited_categories: [
                'weapons', 'drugs', 'tobacco', 'alcohol', 'adult_content',
                'counterfeit', 'hazardous_materials', 'recalled_products'
            ],
            restricted_categories: [
                'electronics', 'health_personal_care', 'automotive',
                'collectibles', 'fine_art', 'grocery', 'handmade'
            ],
            content_requirements: {
                title_max_length: 150,
                description_max_length: 2000,
                required_fields: ['title', 'description', 'price', 'category', 'brand'],
                bullet_points_required: true,
                keywords_required: true
            },
            brand_requirements: {
                brand_approval_required: true,
                trademark_verification: true
            }
        };
        
        // eBay policies (simplified)
        this.policyDatabase.ebay = {
            prohibited_categories: [
                'weapons', 'drugs', 'tobacco', 'alcohol', 'adult_content',
                'counterfeit', 'stolen_goods', 'recalled_products'
            ],
            restricted_categories: [
                'electronics', 'automotive', 'collectibles', 'art',
                'event_tickets', 'gift_cards'
            ],
            content_requirements: {
                title_max_length: 80,
                description_max_length: 1000000,
                required_fields: ['title', 'category', 'price', 'condition'],
                condition_required: true
            },
            listing_policies: {
                duplicate_listings_prohibited: true,
                keyword_spamming_prohibited: true
            }
        };
    }
    
    async validateListing(listing, platform = 'daraz') {
        try {
            const policy = this.policyDatabase[platform];
            if (!policy) {
                throw new Error(`Unknown platform: ${platform}`);
            }
            
            const results = {
                valid: true,
                compliance: {},
                warnings: [],
                blockers: [],
                platform
            };
            
            // Category validation
            const categoryCheck = this._validateCategory(listing, policy);
            results.compliance.category = categoryCheck.compliant;
            if (!categoryCheck.compliant) {
                results.valid = false;
                results.blockers.push(...categoryCheck.blockers);
            }
            results.warnings.push(...categoryCheck.warnings);
            
            // Content validation
            const contentCheck = this._validateContent(listing, policy);
            results.compliance.content = contentCheck.compliant;
            if (!contentCheck.compliant) {
                results.valid = false;
                results.blockers.push(...contentCheck.blockers);
            }
            results.warnings.push(...contentCheck.warnings);
            
            // Pricing validation
            const pricingCheck = this._validatePricing(listing, policy);
            results.compliance.pricing = pricingCheck.compliant;
            if (!pricingCheck.compliant) {
                results.warnings.push(...pricingCheck.warnings);
            }
            
            // Platform-specific validations
            const platformCheck = this._validatePlatformSpecific(listing, policy, platform);
            results.compliance.platform_specific = platformCheck.compliant;
            if (!platformCheck.compliant) {
                results.blockers.push(...platformCheck.blockers);
                results.valid = false;
            }
            results.warnings.push(...platformCheck.warnings);
            
            return results;
            
        } catch (error) {
            console.error('❌ Listing validation failed:', error.message);
            return {
                valid: false,
                compliance: {},
                warnings: [],
                blockers: [{ type: 'validation_error', message: error.message }],
                platform
            };
        }
    }
    
    _validateCategory(listing, policy) {
        const warnings = [];
        const blockers = [];
        let compliant = true;
        
        const category = (listing.category || '').toLowerCase();
        
        // Check prohibited categories
        if (policy.prohibited_categories.includes(category)) {
            blockers.push({
                type: 'prohibited_category',
                message: `Category '${listing.category}' is prohibited on this platform`,
                severity: 'high'
            });
            compliant = false;
        }
        
        // Check restricted categories
        if (policy.restricted_categories && policy.restricted_categories.includes(category)) {
            warnings.push({
                type: 'restricted_category',
                message: `Category '${listing.category}' has additional requirements and restrictions`,
                severity: 'medium'
            });
        }
        
        // Category requirement validation
        if (!listing.category || listing.category.trim() === '') {
            blockers.push({
                type: 'missing_category',
                message: 'Product category is required',
                severity: 'high'
            });
            compliant = false;
        }
        
        return { compliant, warnings, blockers };
    }
    
    _validateContent(listing, policy) {
        const warnings = [];
        const blockers = [];
        let compliant = true;
        
        const requirements = policy.content_requirements;
        
        // Required fields validation
        for (const field of requirements.required_fields) {
            if (!listing[field] || (typeof listing[field] === 'string' && listing[field].trim() === '')) {
                blockers.push({
                    type: 'missing_required_field',
                    message: `Required field '${field}' is missing`,
                    severity: 'high'
                });
                compliant = false;
            }
        }
        
        // Title validation
        if (listing.title) {
            if (listing.title.length > requirements.title_max_length) {
                warnings.push({
                    type: 'title_too_long',
                    message: `Title exceeds maximum length of ${requirements.title_max_length} characters`,
                    severity: 'medium'
                });
            }
            
            if (listing.title.length < 10) {
                warnings.push({
                    type: 'title_too_short',
                    message: 'Title should be more descriptive (minimum 10 characters recommended)',
                    severity: 'low'
                });
            }
        }
        
        // Description validation
        if (listing.description) {
            if (listing.description.length > requirements.description_max_length) {
                warnings.push({
                    type: 'description_too_long',
                    message: `Description exceeds maximum length of ${requirements.description_max_length} characters`,
                    severity: 'medium'
                });
            }
            
            if (listing.description.length < 50) {
                warnings.push({
                    type: 'description_too_short',
                    message: 'Description should be more detailed (minimum 50 characters recommended)',
                    severity: 'low'
                });
            }
        }
        
        // Image validation
        if (requirements.image_requirements) {
            const imgReq = requirements.image_requirements;
            const images = listing.images || [];
            
            if (images.length < imgReq.min_count) {
                blockers.push({
                    type: 'insufficient_images',
                    message: `Minimum ${imgReq.min_count} image(s) required`,
                    severity: 'high'
                });
                compliant = false;
            }
            
            if (images.length > imgReq.max_count) {
                warnings.push({
                    type: 'too_many_images',
                    message: `Maximum ${imgReq.max_count} images allowed`,
                    severity: 'medium'
                });
            }
        }
        
        return { compliant, warnings, blockers };
    }
    
    _validatePricing(listing, policy) {
        const warnings = [];
        const blockers = [];
        let compliant = true;
        
        if (!policy.pricing_policies) {
            return { compliant, warnings, blockers };
        }
        
        const pricingPolicy = policy.pricing_policies;
        const price = listing.price;
        
        if (price !== undefined) {
            if (price < pricingPolicy.min_price) {
                warnings.push({
                    type: 'price_too_low',
                    message: `Price below minimum recommended (${pricingPolicy.min_price} ${pricingPolicy.currency})`,
                    severity: 'medium'
                });
            }
            
            if (price > pricingPolicy.max_price) {
                warnings.push({
                    type: 'price_too_high',
                    message: `Price above maximum limit (${pricingPolicy.max_price} ${pricingPolicy.currency})`,
                    severity: 'high'
                });
            }
            
            if (price <= 0) {
                blockers.push({
                    type: 'invalid_price',
                    message: 'Price must be greater than 0',
                    severity: 'high'
                });
                compliant = false;
            }
        }
        
        return { compliant, warnings, blockers };
    }
    
    _validatePlatformSpecific(listing, policy, platform) {
        const warnings = [];
        const blockers = [];
        let compliant = true;
        
        switch (platform) {
            case 'daraz':
                return this._validateDarazSpecific(listing, policy, warnings, blockers);
                
            case 'amazon':
                return this._validateAmazonSpecific(listing, policy, warnings, blockers);
                
            case 'ebay':
                return this._validateEbaySpecific(listing, policy, warnings, blockers);
                
            default:
                return { compliant, warnings, blockers };
        }
    }
    
    _validateDarazSpecific(listing, policy, warnings, blockers) {
        let compliant = true;
        
        // Daraz-specific validations
        if (policy.shipping_requirements) {
            if (!listing.processing_time) {
                warnings.push({
                    type: 'missing_processing_time',
                    message: 'Processing time should be specified for better customer experience',
                    severity: 'low'
                });
            }
            
            if (!listing.delivery_commitment) {
                warnings.push({
                    type: 'missing_delivery_commitment',
                    message: 'Delivery commitment helps build customer trust',
                    severity: 'low'
                });
            }
        }
        
        // Currency validation
        if (listing.currency && listing.currency !== 'PKR') {
            warnings.push({
                type: 'currency_mismatch',
                message: 'Daraz Pakistan primarily uses PKR currency',
                severity: 'medium'
            });
        }
        
        return { compliant, warnings, blockers };
    }
    
    _validateAmazonSpecific(listing, policy, warnings, blockers) {
        let compliant = true;
        
        // Amazon-specific validations
        if (policy.content_requirements.bullet_points_required && !listing.bullet_points) {
            warnings.push({
                type: 'missing_bullet_points',
                message: 'Bullet points are recommended for Amazon listings',
                severity: 'medium'
            });
        }
        
        if (policy.content_requirements.keywords_required && !listing.keywords) {
            warnings.push({
                type: 'missing_keywords',
                message: 'Search keywords are important for Amazon visibility',
                severity: 'medium'
            });
        }
        
        if (policy.brand_requirements.brand_approval_required && !listing.brand_approval) {
            blockers.push({
                type: 'brand_approval_required',
                message: 'Brand approval required for this category on Amazon',
                severity: 'high'
            });
            compliant = false;
        }
        
        return { compliant, warnings, blockers };
    }
    
    _validateEbaySpecific(listing, policy, warnings, blockers) {
        let compliant = true;
        
        // eBay-specific validations
        if (policy.content_requirements.condition_required && !listing.condition) {
            blockers.push({
                type: 'missing_condition',
                message: 'Item condition must be specified for eBay listings',
                severity: 'high'
            });
            compliant = false;
        }
        
        if (policy.listing_policies.duplicate_listings_prohibited) {
            // This would check against existing listings in a real implementation
            // For now, just add a warning about the policy
            warnings.push({
                type: 'duplicate_listing_policy',
                message: 'Ensure this listing is not a duplicate of existing items',
                severity: 'medium'
            });
        }
        
        return { compliant, warnings, blockers };
    }
    
    async getAllPolicies() {
        return {
            platforms: Object.keys(this.policyDatabase),
            policies: this.policyDatabase,
            last_updated: new Date().toISOString()
        };
    }
    
    async getPolicySet(platform) {
        return this.policyDatabase[platform] || null;
    }
    
    async updatePolicy(platform, policyUpdates) {
        if (!this.policyDatabase[platform]) {
            throw new Error(`Platform '${platform}' not found`);
        }
        
        // Deep merge policy updates
        this.policyDatabase[platform] = {
            ...this.policyDatabase[platform],
            ...policyUpdates
        };
        
        console.log(`✅ Policy updated for platform: ${platform}`);
        return this.policyDatabase[platform];
    }
    
    async addPlatform(platform, policies) {
        this.policyDatabase[platform] = policies;
        console.log(`✅ New platform added: ${platform}`);
        return true;
    }
    
    getSupportedPlatforms() {
        return Object.keys(this.policyDatabase);
    }
    
    async validateBulkListings(listings, platform = 'daraz') {
        const results = await Promise.all(
            listings.map(async (listing, index) => {
                try {
                    const validation = await this.validateListing(listing, platform);
                    return {
                        index,
                        listingId: listing.id,
                        valid: validation.valid,
                        compliance: validation.compliance,
                        warningCount: validation.warnings.length,
                        blockerCount: validation.blockers.length
                    };
                } catch (error) {
                    return {
                        index,
                        listingId: listing.id,
                        valid: false,
                        error: error.message
                    };
                }
            })
        );
        
        const summary = {
            total: listings.length,
            valid: results.filter(r => r.valid).length,
            invalid: results.filter(r => !r.valid).length,
            warnings: results.reduce((sum, r) => sum + (r.warningCount || 0), 0),
            blockers: results.reduce((sum, r) => sum + (r.blockerCount || 0), 0)
        };
        
        return { summary, results };
    }
}

module.exports = PolicyValidator;