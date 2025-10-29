const natural = require('natural');
const compromise = require('compromise');
const sentiment = require('sentiment');
const winston = require('winston');
const path = require('path');
const ContentFilter = require('./ContentFilter');
const PolicyValidator = require('./PolicyValidator');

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

class ComplianceEngine {
    constructor() {
        this.ready = false;
        this.analytics = {
            totalValidations: 0,
            passedValidations: 0,
            failedValidations: 0,
            commonIssues: {},
            categoryStats: {}
        };
        
        // Compliance rules and patterns
        this.prohibitedKeywords = [
            'fake', 'replica', 'counterfeit', 'knock-off', 'bootleg',
            'pirated', 'unauthorized', 'illegal', 'banned', 'prohibited',
            'weapons', 'drugs', 'tobacco', 'alcohol', 'adult',
            'gambling', 'lottery', 'casino', 'prescription', 'medical'
        ];
        
        this.suspiciousPatterns = [
            /\b(100%|guaranteed|miracle|instant|secret|amazing)\b/gi,
            /\b(cure|heal|treatment|therapy|medicine)\b/gi,
            /\b(get rich|make money|earn \$|profit guaranteed)\b/gi,
            /\b(limited time|act now|hurry|urgent|expires)\b/gi,
            /\b(authentic|genuine|original|brand new)\s*(guarantee|guaranteed)\b/gi
        ];
        
        this.brandProtectionPatterns = [
            /\b(nike|adidas|gucci|prada|louis vuitton|chanel|rolex|apple|samsung)\b/gi,
            /\b(supreme|off-white|balenciaga|versace|armani|dolce)\b/gi,
            /\b(cartier|tiffany|hermès|burberry|dior|fendi)\b/gi
        ];
        
        this.contentFilters = new ContentFilter();
        this.policyValidator = new PolicyValidator();
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Compliance Engine');
            
            // Initialize NLP models
            await this._initializeNLP();
            
            // Initialize content filters
            await this.contentFilters.initialize();
            
            // Initialize policy validator
            await this.policyValidator.initialize();
            
            this.ready = true;
            logger.info('✅ Compliance Engine initialized successfully');
            
        } catch (error) {
            logger.error('❌ Compliance Engine initialization failed:', error.message);
            throw error;
        }
    }
    
    async _initializeNLP() {
        try {
            // Initialize Natural.js components
            this.tokenizer = new natural.WordTokenizer();
            this.stem = (word) => natural.PorterStemmer.stem(word || '');
            
            // Set up sentiment analyzer
            this.sentimentAnalyzer = new sentiment();
            
            logger.info('NLP models initialized');
            
        } catch (error) {
            logger.error('❌ NLP initialization failed:', error.message);
            throw error;
        }
    }
    
    isReady() {
        return this.ready;
    }
    
    async validateProduct(product) {
        try {
            this.analytics.totalValidations++;
            
            logger.info(`🔍 Validating product: ${product.id || 'unknown'}`);
            
            const results = {
                overall: {
                    valid: true,
                    score: 100,
                    issues: []
                },
                content: {},
                policy: {},
                brand: {},
                safety: {},
                legal: {}
            };
            
            // Content validation
            results.content = await this._validateContent(product);
            
            // Policy compliance
            results.policy = await this._validatePolicyCompliance(product);
            
            // Brand protection
            results.brand = await this._validateBrandCompliance(product);
            
            // Safety validation
            results.safety = await this._validateSafety(product);
            
            // Legal compliance
            results.legal = await this._validateLegalCompliance(product);
            
            // Calculate overall score and validity
            const scores = [
                results.content.score || 0,
                results.policy.score || 0,
                results.brand.score || 0,
                results.safety.score || 0,
                results.legal.score || 0
            ];
            
            results.overall.score = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
            results.overall.valid = results.overall.score >= 70; // 70% threshold
            
            // Collect all issues
            results.overall.issues = [
                ...(results.content.issues || []),
                ...(results.policy.issues || []),
                ...(results.brand.issues || []),
                ...(results.safety.issues || []),
                ...(results.legal.issues || [])
            ];
            
            // Update analytics
            if (results.overall.valid) {
                this.analytics.passedValidations++;
            } else {
                this.analytics.failedValidations++;
                results.overall.issues.forEach(issue => {
                    this.analytics.commonIssues[issue.type] = (this.analytics.commonIssues[issue.type] || 0) + 1;
                });
            }
            
            // Update category stats
            const category = product.category || 'unknown';
            if (!this.analytics.categoryStats[category]) {
                this.analytics.categoryStats[category] = { total: 0, passed: 0 };
            }
            this.analytics.categoryStats[category].total++;
            if (results.overall.valid) {
                this.analytics.categoryStats[category].passed++;
            }
            
            logger.info(`📊 Product validation completed: ${results.overall.valid ? 'PASS' : 'FAIL'} (${results.overall.score}%)`);
            
            return results;
            
        } catch (error) {
            logger.error('❌ Product validation failed:', error.message);
            throw error;
        }
    }
    
    async _validateContent(product) {
        try {
            const issues = [];
            let score = 100;
            
            // Validate title
            if (product.title) {
                const titleIssues = await this.contentFilters.validateContent(product.title, 'title');
                if (!titleIssues.valid) {
                    issues.push(...titleIssues.issues);
                    score -= 20;
                }
                
                // Check for prohibited keywords in title
                const titleProhibited = this._checkProhibitedKeywords(product.title);
                if (titleProhibited.length > 0) {
                    issues.push({
                        type: 'prohibited_content',
                        severity: 'high',
                        message: `Prohibited keywords in title: ${titleProhibited.join(', ')}`,
                        field: 'title'
                    });
                    score -= 30;
                }
            }
            
            // Validate description
            if (product.description) {
                const descIssues = await this.contentFilters.validateContent(product.description, 'description');
                if (!descIssues.valid) {
                    issues.push(...descIssues.issues);
                    score -= 15;
                }
                
                // Check for suspicious patterns
                const suspiciousFound = this._checkSuspiciousPatterns(product.description);
                if (suspiciousFound.length > 0) {
                    issues.push({
                        type: 'suspicious_claims',
                        severity: 'medium',
                        message: `Suspicious marketing claims detected: ${suspiciousFound.join(', ')}`,
                        field: 'description'
                    });
                    score -= 20;
                }
            }
            
            // Validate images (metadata and naming)
            if (product.images && Array.isArray(product.images)) {
                for (const image of product.images) {
                    if (typeof image === 'string' && this._containsProhibitedContent(image)) {
                        issues.push({
                            type: 'inappropriate_image',
                            severity: 'medium',
                            message: 'Image filename contains inappropriate content',
                            field: 'images'
                        });
                        score -= 10;
                    }
                }
            }
            
            return {
                valid: score >= 70,
                score: Math.max(0, score),
                issues,
                checkedFields: ['title', 'description', 'images']
            };
            
        } catch (error) {
            logger.error('❌ Content validation failed:', error.message);
            return {
                valid: false,
                score: 0,
                issues: [{ type: 'validation_error', severity: 'high', message: error.message }]
            };
        }
    }
    
    async _validatePolicyCompliance(product) {
        try {
            const issues = [];
            let score = 100;
            
            // Category restrictions
            const restrictedCategories = [
                'weapons', 'drugs', 'tobacco', 'alcohol', 'adult', 'medical', 
                'pharmaceuticals', 'supplements', 'gambling', 'cryptocurrency'
            ];
            
            if (product.category && restrictedCategories.includes(product.category.toLowerCase())) {
                issues.push({
                    type: 'restricted_category',
                    severity: 'high',
                    message: `Product category '${product.category}' is restricted`,
                    field: 'category'
                });
                score -= 50;
            }
            
            // Price validation
            if (product.price !== undefined) {
                if (product.price <= 0) {
                    issues.push({
                        type: 'invalid_price',
                        severity: 'high',
                        message: 'Product price must be greater than 0',
                        field: 'price'
                    });
                    score -= 20;
                }
                
                if (product.price > 10000) {
                    issues.push({
                        type: 'high_value_item',
                        severity: 'medium',
                        message: 'High-value items require additional verification',
                        field: 'price'
                    });
                    score -= 10;
                }
            }
            
            // Required fields validation
            const requiredFields = ['title', 'description', 'price', 'category'];
            for (const field of requiredFields) {
                if (!product[field] || (typeof product[field] === 'string' && product[field].trim() === '')) {
                    issues.push({
                        type: 'missing_required_field',
                        severity: 'medium',
                        message: `Required field '${field}' is missing or empty`,
                        field
                    });
                    score -= 15;
                }
            }
            
            return {
                valid: score >= 70,
                score: Math.max(0, score),
                issues,
                checkedPolicies: ['category_restrictions', 'pricing_policy', 'required_fields']
            };
            
        } catch (error) {
            logger.error('❌ Policy validation failed:', error.message);
            return {
                valid: false,
                score: 0,
                issues: [{ type: 'validation_error', severity: 'high', message: error.message }]
            };
        }
    }
    
    async _validateBrandCompliance(product) {
        try {
            const issues = [];
            let score = 100;
            
            const contentToCheck = [
                product.title || '',
                product.description || '',
                product.brand || '',
                ...(product.tags || [])
            ].join(' ');
            
            // Check for brand trademark violations
            const brandMatches = this._checkBrandProtection(contentToCheck);
            if (brandMatches.length > 0) {
                issues.push({
                    type: 'trademark_violation',
                    severity: 'high',
                    message: `Potential trademark violation: ${brandMatches.join(', ')}`,
                    field: 'content'
                });
                score -= 40;
            }
            
            // Check for authenticity claims without verification
            const authenticityTerms = ['authentic', 'genuine', 'original', 'certified'];
            const hasAuthenticityClams = authenticityTerms.some(term => 
                contentToCheck.toLowerCase().includes(term)
            );
            
            if (hasAuthenticityClams && !product.authenticity_certificate) {
                issues.push({
                    type: 'unverified_authenticity',
                    severity: 'medium',
                    message: 'Authenticity claims require verification documentation',
                    field: 'content'
                });
                score -= 20;
            }
            
            return {
                valid: score >= 70,
                score: Math.max(0, score),
                issues,
                checkedAspects: ['trademark_protection', 'authenticity_claims']
            };
            
        } catch (error) {
            logger.error('❌ Brand validation failed:', error.message);
            return {
                valid: false,
                score: 0,
                issues: [{ type: 'validation_error', severity: 'high', message: error.message }]
            };
        }
    }
    
    async _validateSafety(product) {
        try {
            const issues = [];
            let score = 100;
            
            // Safety-sensitive categories
            const safetyCategories = ['electronics', 'toys', 'beauty', 'health', 'automotive'];
            
            if (product.category && safetyCategories.includes(product.category.toLowerCase())) {
                // Check for safety certifications
                if (!product.safety_certifications || product.safety_certifications.length === 0) {
                    issues.push({
                        type: 'missing_safety_cert',
                        severity: 'medium',
                        message: 'Safety-sensitive products require certification documentation',
                        field: 'safety_certifications'
                    });
                    score -= 15;
                }
                
                // Check for age restrictions
                if (product.category === 'toys' && !product.age_restriction) {
                    issues.push({
                        type: 'missing_age_restriction',
                        severity: 'medium',
                        message: 'Toy products must specify age restrictions',
                        field: 'age_restriction'
                    });
                    score -= 10;
                }
            }
            
            // Check for hazardous materials
            const hazardousKeywords = [
                'battery', 'lithium', 'chemical', 'flammable', 'toxic', 
                'mercury', 'lead', 'asbestos', 'radioactive'
            ];
            
            const contentToCheck = [product.title || '', product.description || ''].join(' ').toLowerCase();
            const hazardousFound = hazardousKeywords.filter(keyword => 
                contentToCheck.includes(keyword)
            );
            
            if (hazardousFound.length > 0) {
                issues.push({
                    type: 'hazardous_materials',
                    severity: 'high',
                    message: `Product may contain hazardous materials: ${hazardousFound.join(', ')}`,
                    field: 'content'
                });
                score -= 25;
            }
            
            return {
                valid: score >= 70,
                score: Math.max(0, score),
                issues,
                checkedAspects: ['safety_certifications', 'age_restrictions', 'hazardous_materials']
            };
            
        } catch (error) {
            logger.error('❌ Safety validation failed:', error.message);
            return {
                valid: false,
                score: 0,
                issues: [{ type: 'validation_error', severity: 'high', message: error.message }]
            };
        }
    }
    
    async _validateLegalCompliance(product) {
        try {
            const issues = [];
            let score = 100;
            
            // Check for required disclaimers
            const description = product.description || '';
            
            // Health-related products need disclaimers
            const healthKeywords = ['health', 'fitness', 'diet', 'weight', 'muscle', 'supplement'];
            const hasHealthClaims = healthKeywords.some(keyword => 
                description.toLowerCase().includes(keyword)
            );
            
            if (hasHealthClaims && !description.toLowerCase().includes('disclaimer')) {
                issues.push({
                    type: 'missing_health_disclaimer',
                    severity: 'medium',
                    message: 'Health-related products require appropriate disclaimers',
                    field: 'description'
                });
                score -= 15;
            }
            
            // Check for warranty information
            if (product.category === 'electronics' && !product.warranty_info) {
                issues.push({
                    type: 'missing_warranty',
                    severity: 'low',
                    message: 'Electronic products should include warranty information',
                    field: 'warranty_info'
                });
                score -= 5;
            }
            
            // Check for return policy compliance
            if (!product.return_policy) {
                issues.push({
                    type: 'missing_return_policy',
                    severity: 'low',
                    message: 'Products should include return policy information',
                    field: 'return_policy'
                });
                score -= 5;
            }
            
            return {
                valid: score >= 70,
                score: Math.max(0, score),
                issues,
                checkedAspects: ['disclaimers', 'warranty', 'return_policy']
            };
            
        } catch (error) {
            logger.error('❌ Legal validation failed:', error.message);
            return {
                valid: false,
                score: 0,
                issues: [{ type: 'validation_error', severity: 'high', message: error.message }]
            };
        }
    }
    
    _checkProhibitedKeywords(content) {
        const found = [];
        const lowerContent = content.toLowerCase();
        
        for (const keyword of this.prohibitedKeywords) {
            if (lowerContent.includes(keyword.toLowerCase())) {
                found.push(keyword);
            }
        }
        
        return found;
    }
    
    _checkSuspiciousPatterns(content) {
        const found = [];
        
        for (const pattern of this.suspiciousPatterns) {
            const matches = content.match(pattern);
            if (matches) {
                found.push(...matches);
            }
        }
        
        return [...new Set(found)]; // Remove duplicates
    }
    
    _checkBrandProtection(content) {
        const found = [];
        
        for (const pattern of this.brandProtectionPatterns) {
            const matches = content.match(pattern);
            if (matches) {
                found.push(...matches);
            }
        }
        
        return [...new Set(found)]; // Remove duplicates
    }
    
    _containsProhibitedContent(text) {
        const prohibited = ['porn', 'xxx', 'adult', 'nude', 'sex'];
        return prohibited.some(word => text.toLowerCase().includes(word));
    }
    
    async getAnalytics() {
        return {
            ...this.analytics,
            successRate: this.analytics.totalValidations > 0 
                ? (this.analytics.passedValidations / this.analytics.totalValidations * 100).toFixed(2)
                : 0,
            timestamp: new Date().toISOString()
        };
    }
}

module.exports = ComplianceEngine;






