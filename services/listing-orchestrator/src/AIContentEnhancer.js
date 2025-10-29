const axios = require('axios');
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

class AIContentEnhancer {
    constructor() {
        this.ready = false;
        this.apiKey = process.env.OPENAI_API_KEY;
        this.useOpenAI = false; // Set to true when API key is available
        
        // Fallback enhancement templates
        this.enhancementTemplates = {
            title: {
                patterns: [
                    'Premium {product} - {feature} | {brand}',
                    '{product} with {feature} - {benefit}',
                    'Professional {product} - {specification}'
                ],
                improvements: [
                    'Add benefit-focused keywords',
                    'Include brand name if reputable',
                    'Mention key specifications',
                    'Use action words',
                    'Optimize for search'
                ]
            },
            description: {
                structure: [
                    'Product Overview',
                    'Key Features & Benefits',
                    'Specifications',
                    'Usage Instructions',
                    'Shipping & Warranty'
                ],
                improvements: [
                    'Start with compelling product overview',
                    'Use bullet points for features',
                    'Include emotional benefits',
                    'Add social proof elements',
                    'Include call-to-action'
                ]
            }
        };
        
        // Content quality metrics
        this.qualityMetrics = {
            readability: {
                sentences: { ideal: 15, max: 25 },
                words: { min: 50, ideal: 200, max: 500 },
                paragraphs: { ideal: 3, max: 6 }
            },
            engagement: {
                actionWords: ['discover', 'experience', 'enjoy', 'transform', 'upgrade'],
                benefitWords: ['save', 'improve', 'enhance', 'convenient', 'reliable'],
                emotionalWords: ['amazing', 'perfect', 'incredible', 'outstanding', 'exceptional']
            },
            seo: {
                keywordDensity: { min: 1, max: 5 },
                headings: { recommended: true },
                bullets: { recommended: true }
            }
        };
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing AI Content Enhancer');
            
            // Check if OpenAI API is available
            if (this.apiKey) {
                this.useOpenAI = true;
                logger.info('✅ OpenAI API configured');
            } else {
                logger.info('ℹ️ OpenAI API not configured, using fallback enhancement');
            }
            
            this.ready = true;
            logger.info('✅ AI Content Enhancer initialized successfully');
            
        } catch (error) {
            logger.error('❌ AI Content Enhancer initialization failed:', error.message);
            throw error;
        }
    }
    
    isReady() {
        return this.ready;
    }
    
    async enhanceListing(listing, analysis) {
        try {
            logger.info(`✨ Enhancing listing: ${listing.title || 'untitled'}`);
            
            const enhanced = { ...listing };
            const improvements = [];
            
            // Enhance title
            if (listing.title) {
                const titleEnhancement = await this.enhanceContent(listing.title, 'title', listing.platform, analysis);
                enhanced.title = titleEnhancement.content;
                improvements.push(...titleEnhancement.improvements);
            }
            
            // Enhance description
            if (listing.description) {
                const descEnhancement = await this.enhanceContent(listing.description, 'description', listing.platform, analysis);
                enhanced.description = descEnhancement.content;
                improvements.push(...descEnhancement.improvements);
            }
            
            // Add SEO enhancements
            enhanced.seo = await this._enhanceSEO(enhanced, analysis);
            
            // Add platform-specific optimizations
            enhanced.platformOptimizations = await this._addPlatformOptimizations(enhanced, listing.platform);
            
            // Calculate enhancement score
            enhanced.enhancementScore = this._calculateEnhancementScore(listing, enhanced);
            enhanced.improvements = improvements;
            
            logger.info(`✅ Listing enhanced successfully (score: ${enhanced.enhancementScore}%)`);
            
            return enhanced;
            
        } catch (error) {
            logger.error('❌ Listing enhancement failed:', error.message);
            return listing; // Return original if enhancement fails
        }
    }
    
    async enhanceContent(content, contentType, targetPlatform = 'daraz', analysis = null) {
        try {
            if (this.useOpenAI) {
                return await this._enhanceWithOpenAI(content, contentType, targetPlatform, analysis);
            } else {
                return await this._enhanceWithTemplates(content, contentType, targetPlatform, analysis);
            }
        } catch (error) {
            logger.error('❌ Content enhancement failed:', error.message);
            return {
                content: content,
                improvements: [],
                qualityScore: 50,
                suggestions: ['Enhancement failed, using original content']
            };
        }
    }
    
    async _enhanceWithOpenAI(content, contentType, targetPlatform, analysis) {
        try {
            const prompt = this._buildEnhancementPrompt(content, contentType, targetPlatform, analysis);
            
            const response = await axios.post('https://api.openai.com/v1/chat/completions', {
                model: 'gpt-3.5-turbo',
                messages: [
                    {
                        role: 'system',
                        content: 'You are an expert e-commerce copywriter specializing in product listings for Pakistani markets.'
                    },
                    {
                        role: 'user',
                        content: prompt
                    }
                ],
                max_tokens: 500,
                temperature: 0.7
            }, {
                headers: {
                    'Authorization': `Bearer ${this.apiKey}`,
                    'Content-Type': 'application/json'
                }
            });
            
            const enhancedContent = response.data.choices[0].message.content.trim();
            
            return {
                content: enhancedContent,
                improvements: ['AI-enhanced content', 'Optimized for target market', 'Improved readability'],
                qualityScore: this._calculateQualityScore(enhancedContent, contentType),
                suggestions: this._generateSuggestions(enhancedContent, contentType)
            };
            
        } catch (error) {
            logger.warning('⚠️ OpenAI enhancement failed, falling back to templates:', error.message);
            return await this._enhanceWithTemplates(content, contentType, targetPlatform, analysis);
        }
    }
    
    async _enhanceWithTemplates(content, contentType, targetPlatform, analysis) {
        try {
            let enhancedContent = content;
            const improvements = [];
            
            switch (contentType) {
                case 'title':
                    enhancedContent = await this._enhanceTitle(content, analysis);
                    improvements.push('Title optimized for search', 'Added key features');
                    break;
                    
                case 'description':
                    enhancedContent = await this._enhanceDescription(content, analysis, targetPlatform);
                    improvements.push('Description restructured', 'Added benefits focus', 'Improved readability');
                    break;
                    
                default:
                    enhancedContent = this._enhanceGeneral(content);
                    improvements.push('General content optimization');
            }
            
            return {
                content: enhancedContent,
                improvements: improvements,
                qualityScore: this._calculateQualityScore(enhancedContent, contentType),
                suggestions: this._generateSuggestions(enhancedContent, contentType)
            };
            
        } catch (error) {
            logger.error('❌ Template enhancement failed:', error.message);
            return {
                content: content,
                improvements: [],
                qualityScore: 50,
                suggestions: []
            };
        }
    }
    
    async _enhanceTitle(title, analysis) {
        try {
            let enhanced = title.trim();
            
            // Clean up title
            enhanced = enhanced.replace(/[^\w\s\-|&]/g, '').replace(/\s+/g, ' ');
            
            // Add key features if missing and space allows
            if (analysis && analysis.keywords && enhanced.length < 150) {
                const keyFeatures = analysis.keywords.slice(0, 2);
                keyFeatures.forEach(feature => {
                    if (!enhanced.toLowerCase().includes(feature.toLowerCase()) && enhanced.length < 180) {
                        enhanced += ` - ${feature}`;
                    }
                });
            }
            
            // Add category if missing and relevant
            if (analysis && analysis.category && analysis.category.primary) {
                const category = analysis.category.primary;
                if (!enhanced.toLowerCase().includes(category) && enhanced.length < 170) {
                    enhanced += ` | ${category}`;
                }
            }
            
            // Ensure proper capitalization
            enhanced = this._properCapitalization(enhanced);
            
            return enhanced;
            
        } catch (error) {
            logger.error('❌ Title enhancement failed:', error.message);
            return title;
        }
    }
    
    async _enhanceDescription(description, analysis, targetPlatform) {
        try {
            const sections = [];
            
            // Product overview section
            if (description) {
                const cleanedDesc = this._cleanDescription(description);
                if (cleanedDesc.length > 50) {
                    sections.push(`🔥 **Product Overview:**\n${cleanedDesc}\n`);
                }
            }
            
            // Key benefits section (derived from analysis)
            if (analysis && analysis.suggestions) {
                const benefits = this._extractBenefits(analysis.suggestions);
                if (benefits.length > 0) {
                    sections.push(`✨ **Key Benefits:**\n${benefits.map(b => `• ${b}`).join('\n')}\n`);
                }
            }
            
            // Features section
            if (analysis && analysis.keywords) {
                const features = analysis.keywords.slice(0, 5);
                if (features.length > 0) {
                    sections.push(`📋 **Features:**\n${features.map(f => `• ${this._capitalizeFirst(f)}`).join('\n')}\n`);
                }
            }
            
            // Platform-specific content
            if (targetPlatform === 'daraz') {
                sections.push(this._getDarazSpecificContent());
            }
            
            // Quality assurance
            sections.push(this._getQualityAssuranceContent());
            
            // Join sections
            let enhanced = sections.join('\n');
            
            // Ensure reasonable length
            if (enhanced.length > 3000) {
                enhanced = enhanced.substring(0, 2900) + '\n\n[Content optimized for length]';
            }
            
            return enhanced;
            
        } catch (error) {
            logger.error('❌ Description enhancement failed:', error.message);
            return description;
        }
    }
    
    _enhanceGeneral(content) {
        // General content improvement
        let enhanced = content.trim();
        
        // Fix spacing
        enhanced = enhanced.replace(/\s+/g, ' ');
        
        // Improve punctuation
        enhanced = enhanced.replace(/\.{2,}/g, '.');
        enhanced = enhanced.replace(/!{2,}/g, '!');
        
        // Proper capitalization
        enhanced = this._properCapitalization(enhanced);
        
        return enhanced;
    }
    
    async generateSuggestions(productData, analysis, targetPlatform) {
        try {
            const suggestions = {
                title: [],
                description: [],
                images: [],
                pricing: [],
                seo: [],
                general: []
            };
            
            // Title suggestions
            if (!productData.title || productData.title.length < 30) {
                suggestions.title.push({
                    type: 'improvement',
                    message: 'Expand title to include key product features and benefits',
                    priority: 'high'
                });
            }
            
            if (productData.title && !this._hasActionWords(productData.title)) {
                suggestions.title.push({
                    type: 'enhancement',
                    message: 'Add action words like "Premium", "Professional", or "Advanced"',
                    priority: 'medium'
                });
            }
            
            // Description suggestions
            if (!productData.description || productData.description.length < 200) {
                suggestions.description.push({
                    type: 'improvement',
                    message: 'Create detailed description with benefits, features, and specifications',
                    priority: 'high'
                });
            }
            
            // SEO suggestions
            if (analysis && analysis.keywords && analysis.keywords.length < 5) {
                suggestions.seo.push({
                    type: 'improvement',
                    message: 'Research and include more relevant keywords for better search visibility',
                    priority: 'medium'
                });
            }
            
            // Platform-specific suggestions
            if (targetPlatform === 'daraz') {
                suggestions.general.push({
                    type: 'platform',
                    message: 'Include "Free Delivery" and "Cash on Delivery" mentions for Pakistani market appeal',
                    priority: 'medium'
                });
            }
            
            // Image suggestions
            if (!productData.images || productData.images.length < 3) {
                suggestions.images.push({
                    type: 'improvement',
                    message: 'Add more product images showing different angles and usage scenarios',
                    priority: 'high'
                });
            }
            
            // Pricing suggestions
            if (analysis && analysis.profitEstimate && analysis.profitEstimate.scenarios) {
                const balancedMargin = analysis.profitEstimate.scenarios.balanced?.roi || 0;
                if (balancedMargin < 25) {
                    suggestions.pricing.push({
                        type: 'optimization',
                        message: 'Consider increasing profit margin or finding better source pricing',
                        priority: 'medium'
                    });
                }
            }
            
            return suggestions;
            
        } catch (error) {
            logger.error('❌ Suggestion generation failed:', error.message);
            return {};
        }
    }
    
    async _enhanceSEO(listing, analysis) {
        try {
            const keywords = [];
            
            // Extract keywords from title and description
            const content = `${listing.title || ''} ${listing.description || ''}`;
            const contentWords = content.toLowerCase().split(/\s+/);
            
            // Add high-frequency relevant words
            const wordFreq = {};
            contentWords.forEach(word => {
                if (word.length > 3 && !this._isStopWord(word)) {
                    wordFreq[word] = (wordFreq[word] || 0) + 1;
                }
            });
            
            // Add top keywords
            const topWords = Object.entries(wordFreq)
                .sort(([,a], [,b]) => b - a)
                .slice(0, 10)
                .map(([word]) => word);
            
            keywords.push(...topWords);
            
            // Add analysis keywords
            if (analysis && analysis.keywords) {
                keywords.push(...analysis.keywords);
            }
            
            // Add category-specific keywords
            if (analysis && analysis.category) {
                keywords.push(analysis.category.primary);
            }
            
            // Remove duplicates and limit
            const uniqueKeywords = [...new Set(keywords)].slice(0, 15);
            
            return {
                keywords: uniqueKeywords,
                metaTitle: (listing.title || '').substring(0, 60),
                metaDescription: this._generateMetaDescription(listing),
                searchOptimized: true
            };
            
        } catch (error) {
            logger.error('❌ SEO enhancement failed:', error.message);
            return { keywords: [], searchOptimized: false };
        }
    }
    
    async _addPlatformOptimizations(listing, platform) {
        const optimizations = {
            platform: platform,
            applied: []
        };
        
        switch (platform) {
            case 'daraz':
                optimizations.localizations = {
                    currency: 'PKR',
                    language: 'English (Pakistan)',
                    culturalAdaptations: [
                        'Cash on Delivery emphasized',
                        'Free delivery threshold mentioned',
                        'Urdu keywords consideration'
                    ]
                };
                optimizations.applied.push('Pakistani market optimization');
                break;
                
            case 'amazon':
                optimizations.amazon = {
                    bulletPoints: this._generateBulletPoints(listing),
                    searchTerms: listing.seo?.keywords?.join(', ') || '',
                    categoryRecommendations: []
                };
                optimizations.applied.push('Amazon format optimization');
                break;
                
            case 'ebay':
                optimizations.ebay = {
                    conditionDescription: 'New',
                    shippingDetails: 'Fast and secure shipping',
                    returnPolicy: '30-day return policy'
                };
                optimizations.applied.push('eBay format optimization');
                break;
        }
        
        return optimizations;
    }
    
    _calculateEnhancementScore(original, enhanced) {
        let score = 0;
        
        // Title improvement
        if (enhanced.title && enhanced.title.length > (original.title?.length || 0)) {
            score += 20;
        }
        
        // Description improvement
        if (enhanced.description && enhanced.description.length > (original.description?.length || 0)) {
            score += 25;
        }
        
        // SEO optimization
        if (enhanced.seo && enhanced.seo.keywords && enhanced.seo.keywords.length > 5) {
            score += 20;
        }
        
        // Platform optimization
        if (enhanced.platformOptimizations && enhanced.platformOptimizations.applied.length > 0) {
            score += 15;
        }
        
        // Quality metrics
        score += this._calculateQualityScore(enhanced.description || '', 'description') * 0.2;
        
        return Math.min(100, Math.round(score));
    }
    
    _calculateQualityScore(content, contentType) {
        let score = 0;
        const metrics = this.qualityMetrics;
        
        // Length scoring
        const length = content.length;
        const lengthMetrics = metrics.readability.words;
        
        if (length >= lengthMetrics.min && length <= lengthMetrics.max) {
            score += 30;
        } else if (length >= lengthMetrics.ideal) {
            score += 40;
        } else {
            score += 10;
        }
        
        // Readability scoring
        const sentences = content.split(/[.!?]+/).length;
        const words = content.split(/\s+/).length;
        const avgWordsPerSentence = words / sentences;
        
        if (avgWordsPerSentence <= metrics.readability.sentences.ideal) {
            score += 30;
        } else if (avgWordsPerSentence <= metrics.readability.sentences.max) {
            score += 20;
        } else {
            score += 10;
        }
        
        // Engagement scoring
        const hasActionWords = metrics.engagement.actionWords.some(word => 
            content.toLowerCase().includes(word)
        );
        const hasBenefitWords = metrics.engagement.benefitWords.some(word => 
            content.toLowerCase().includes(word)
        );
        
        if (hasActionWords) score += 10;
        if (hasBenefitWords) score += 10;
        
        return Math.min(100, score);
    }
    
    _generateSuggestions(content, contentType) {
        const suggestions = [];
        
        if (content.length < 100 && contentType === 'description') {
            suggestions.push('Consider expanding the description with more details');
        }
        
        if (!this._hasActionWords(content)) {
            suggestions.push('Add action words to make content more engaging');
        }
        
        if (!content.includes('•') && contentType === 'description') {
            suggestions.push('Use bullet points to improve readability');
        }
        
        return suggestions;
    }
    
    _buildEnhancementPrompt(content, contentType, targetPlatform, analysis) {
        let prompt = `Please enhance this ${contentType} for a ${targetPlatform} product listing:\n\n"${content}"\n\n`;
        
        prompt += `Requirements:\n`;
        prompt += `- Target market: Pakistani consumers\n`;
        prompt += `- Platform: ${targetPlatform}\n`;
        prompt += `- Focus on benefits over features\n`;
        prompt += `- Use engaging, persuasive language\n`;
        prompt += `- Keep cultural preferences in mind\n`;
        
        if (analysis) {
            prompt += `\nProduct insights:\n`;
            if (analysis.category) prompt += `- Category: ${analysis.category.primary}\n`;
            if (analysis.keywords) prompt += `- Key terms: ${analysis.keywords.slice(0, 5).join(', ')}\n`;
        }
        
        prompt += `\nPlease provide enhanced content that is compelling and optimized for the target platform.`;
        
        return prompt;
    }
    
    // Utility methods
    _cleanDescription(description) {
        return description
            .replace(/<[^>]*>/g, '') // Remove HTML
            .replace(/\s+/g, ' ') // Normalize whitespace
            .trim();
    }
    
    _properCapitalization(text) {
        return text.split(' ').map(word => {
            if (word.length <= 3 && ['and', 'or', 'but', 'for', 'nor', 'on', 'at', 'to', 'by'].includes(word.toLowerCase())) {
                return word.toLowerCase();
            }
            return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
        }).join(' ');
    }
    
    _capitalizeFirst(text) {
        return text.charAt(0).toUpperCase() + text.slice(1);
    }
    
    _hasActionWords(content) {
        const actionWords = this.qualityMetrics.engagement.actionWords;
        return actionWords.some(word => content.toLowerCase().includes(word));
    }
    
    _isStopWord(word) {
        const stopWords = ['the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'a', 'an'];
        return stopWords.includes(word.toLowerCase());
    }
    
    _extractBenefits(suggestions) {
        const benefits = [];
        
        // Extract benefits from suggestions
        suggestions.forEach(suggestion => {
            if (suggestion.impact && suggestion.impact.toLowerCase().includes('improve')) {
                benefits.push(suggestion.impact);
            }
        });
        
        // Add generic benefits if none found
        if (benefits.length === 0) {
            benefits.push(
                'High-quality construction for durability',
                'Easy to use and maintain',
                'Great value for money',
                'Fast delivery and reliable service'
            );
        }
        
        return benefits.slice(0, 4);
    }
    
    _getDarazSpecificContent() {
        return `
🚚 **Delivery & Service:**
• Fast delivery across Pakistan
• Cash on Delivery available
• Free shipping on orders over Rs. 1999
• 7-day return guarantee

💰 **Why Choose Us:**
• Verified seller with high ratings
• 100% authentic products
• Secure payment options
• Responsive customer support
        `.trim();
    }
    
    _getQualityAssuranceContent() {
        return `
🛡️ **Quality Guarantee:**
• Thoroughly inspected before shipping
• Original packaging and accessories
• Satisfaction guarantee
• Easy returns and exchanges
        `.trim();
    }
    
    _generateMetaDescription(listing) {
        const title = listing.title || 'Product';
        const platform = listing.platform || 'online';
        return `Buy ${title.substring(0, 80)} on ${platform}. Quality products, fast delivery, and great prices. Shop now!`;
    }
    
    _generateBulletPoints(listing) {
        const bullets = [];
        
        if (listing.title) {
            const words = listing.title.split(' ');
            const features = words.filter(word => word.length > 4);
            bullets.push(`${features.slice(0, 2).join(' ')} for enhanced performance`);
        }
        
        // Generic bullet points
        bullets.push(
            'High-quality materials and construction',
            'Easy to use and maintain',
            'Perfect for daily use',
            'Great value for money',
            'Fast and secure shipping'
        );
        
        return bullets.slice(0, 5);
    }
}

module.exports = AIContentEnhancer;