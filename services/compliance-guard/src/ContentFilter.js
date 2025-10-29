class ContentFilter {
    constructor() {
        this.ready = false;
        this.profanityList = [
            // Basic profanity filter list
            'damn', 'hell', 'crap', 'stupid', 'idiot'
        ];
        
        this.spamPatterns = [
            /(.)\1{4,}/g, // Repeated characters (aaaaa)
            /[A-Z]{5,}/g, // Excessive caps
            /\b(click here|buy now|limited time|act fast|don't wait)\b/gi
        ];
        
        this.qualityMetrics = {
            minLength: {
                title: 10,
                description: 50,
                general: 5
            },
            maxLength: {
                title: 200,
                description: 5000,
                general: 1000
            }
        };
    }
    
    async initialize() {
        // Initialize content filtering models and datasets
        this.ready = true;
        console.log('✅ Content Filter initialized');
    }
    
    isReady() {
        return this.ready;
    }
    
    async validateContent(content, type = 'general') {
        try {
            const issues = [];
            let score = 100;
            
            // Length validation
            const lengthCheck = this._validateLength(content, type);
            if (!lengthCheck.valid) {
                issues.push(...lengthCheck.issues);
                score -= lengthCheck.penalty;
            }
            
            // Profanity check
            const profanityCheck = this._checkProfanity(content);
            if (!profanityCheck.valid) {
                issues.push(...profanityCheck.issues);
                score -= profanityCheck.penalty;
            }
            
            // Spam pattern check
            const spamCheck = this._checkSpamPatterns(content);
            if (!spamCheck.valid) {
                issues.push(...spamCheck.issues);
                score -= spamCheck.penalty;
            }
            
            // Quality assessment
            const qualityCheck = this._assessQuality(content, type);
            if (!qualityCheck.valid) {
                issues.push(...qualityCheck.issues);
                score -= qualityCheck.penalty;
            }
            
            // Generate suggestions
            const suggestions = this._generateSuggestions(content, type, issues);
            
            return {
                valid: score >= 70,
                score: Math.max(0, score),
                issues,
                suggestions,
                metrics: {
                    length: content.length,
                    wordCount: content.split(/\s+/).length,
                    readabilityScore: this._calculateReadability(content)
                }
            };
            
        } catch (error) {
            console.error('❌ Content validation failed:', error.message);
            return {
                valid: false,
                score: 0,
                issues: [{ type: 'validation_error', severity: 'high', message: error.message }],
                suggestions: []
            };
        }
    }
    
    _validateLength(content, type) {
        const issues = [];
        let penalty = 0;
        
        const minLength = this.qualityMetrics.minLength[type] || this.qualityMetrics.minLength.general;
        const maxLength = this.qualityMetrics.maxLength[type] || this.qualityMetrics.maxLength.general;
        
        if (content.length < minLength) {
            issues.push({
                type: 'content_too_short',
                severity: 'medium',
                message: `Content is too short (${content.length} chars, minimum ${minLength})`
            });
            penalty = 20;
        }
        
        if (content.length > maxLength) {
            issues.push({
                type: 'content_too_long',
                severity: 'low',
                message: `Content is very long (${content.length} chars, maximum recommended ${maxLength})`
            });
            penalty = 10;
        }
        
        return {
            valid: issues.length === 0,
            issues,
            penalty
        };
    }
    
    _checkProfanity(content) {
        const issues = [];
        let penalty = 0;
        
        const lowerContent = content.toLowerCase();
        const foundProfanity = this.profanityList.filter(word => 
            lowerContent.includes(word)
        );
        
        if (foundProfanity.length > 0) {
            issues.push({
                type: 'inappropriate_language',
                severity: 'high',
                message: `Inappropriate language detected: ${foundProfanity.join(', ')}`
            });
            penalty = 30;
        }
        
        return {
            valid: issues.length === 0,
            issues,
            penalty
        };
    }
    
    _checkSpamPatterns(content) {
        const issues = [];
        let penalty = 0;
        
        for (const pattern of this.spamPatterns) {
            const matches = content.match(pattern);
            if (matches) {
                issues.push({
                    type: 'spam_pattern',
                    severity: 'medium',
                    message: `Spam-like pattern detected: ${matches[0]}`
                });
                penalty += 15;
            }
        }
        
        return {
            valid: issues.length === 0,
            issues,
            penalty: Math.min(penalty, 45) // Cap penalty at 45
        };
    }
    
    _assessQuality(content, type) {
        const issues = [];
        let penalty = 0;
        
        // Check for reasonable sentence structure
        const sentences = content.split(/[.!?]+/).filter(s => s.trim().length > 0);
        if (sentences.length === 0 && content.length > 20) {
            issues.push({
                type: 'poor_structure',
                severity: 'low',
                message: 'Content lacks proper sentence structure'
            });
            penalty = 10;
        }
        
        // Check for excessive punctuation
        const punctuationRatio = (content.match(/[!?]{2,}/g) || []).length / content.length;
        if (punctuationRatio > 0.05) {
            issues.push({
                type: 'excessive_punctuation',
                severity: 'low',
                message: 'Excessive use of punctuation marks'
            });
            penalty = 5;
        }
        
        // Check for word repetition
        const words = content.toLowerCase().split(/\s+/);
        const wordCounts = {};
        words.forEach(word => {
            if (word.length > 3) {
                wordCounts[word] = (wordCounts[word] || 0) + 1;
            }
        });
        
        const repeatedWords = Object.entries(wordCounts).filter(([word, count]) => 
            count > Math.max(3, Math.floor(words.length / 10))
        );
        
        if (repeatedWords.length > 0) {
            issues.push({
                type: 'word_repetition',
                severity: 'low',
                message: `Excessive word repetition: ${repeatedWords.map(([word]) => word).join(', ')}`
            });
            penalty = 10;
        }
        
        return {
            valid: issues.length === 0,
            issues,
            penalty
        };
    }
    
    _calculateReadability(content) {
        // Simple readability score (Flesch-like)
        const sentences = content.split(/[.!?]+/).filter(s => s.trim().length > 0).length;
        const words = content.split(/\s+/).length;
        const syllables = this._countSyllables(content);
        
        if (sentences === 0 || words === 0) return 0;
        
        const avgWordsPerSentence = words / sentences;
        const avgSyllablesPerWord = syllables / words;
        
        // Simplified Flesch formula
        const score = 206.835 - (1.015 * avgWordsPerSentence) - (84.6 * avgSyllablesPerWord);
        return Math.max(0, Math.min(100, Math.round(score)));
    }
    
    _countSyllables(content) {
        // Simple syllable counting heuristic
        const words = content.toLowerCase().split(/\s+/);
        let syllableCount = 0;
        
        words.forEach(word => {
            // Remove non-letters
            word = word.replace(/[^a-z]/g, '');
            if (word.length === 0) return;
            
            // Count vowel groups
            const vowelGroups = word.match(/[aeiouy]+/g) || [];
            syllableCount += vowelGroups.length;
            
            // Adjust for silent 'e'
            if (word.endsWith('e') && vowelGroups.length > 1) {
                syllableCount--;
            }
            
            // Minimum one syllable per word
            if (vowelGroups.length === 0) {
                syllableCount++;
            }
        });
        
        return syllableCount;
    }
    
    _generateSuggestions(content, type, issues) {
        const suggestions = [];
        
        issues.forEach(issue => {
            switch (issue.type) {
                case 'content_too_short':
                    suggestions.push({
                        type: 'improvement',
                        message: 'Consider adding more descriptive details or benefits'
                    });
                    break;
                    
                case 'content_too_long':
                    suggestions.push({
                        type: 'improvement',
                        message: 'Consider breaking content into shorter, more focused sections'
                    });
                    break;
                    
                case 'inappropriate_language':
                    suggestions.push({
                        type: 'fix',
                        message: 'Remove or replace inappropriate language with professional alternatives'
                    });
                    break;
                    
                case 'spam_pattern':
                    suggestions.push({
                        type: 'fix',
                        message: 'Reduce excessive capitalization, repeated characters, or sales pressure'
                    });
                    break;
                    
                case 'poor_structure':
                    suggestions.push({
                        type: 'improvement',
                        message: 'Add proper punctuation and break content into clear sentences'
                    });
                    break;
                    
                case 'word_repetition':
                    suggestions.push({
                        type: 'improvement',
                        message: 'Use synonyms or rephrase to reduce word repetition'
                    });
                    break;
            }
        });
        
        // General suggestions based on type
        if (type === 'title' && !issues.some(i => i.type === 'content_too_short')) {
            suggestions.push({
                type: 'tip',
                message: 'Include key product benefits or unique features in the title'
            });
        }
        
        if (type === 'description' && !issues.some(i => i.type === 'content_too_short')) {
            suggestions.push({
                type: 'tip',
                message: 'Include specifications, usage instructions, or customer benefits'
            });
        }
        
        return suggestions;
    }
}

module.exports = ContentFilter;