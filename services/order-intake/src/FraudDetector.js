const winston = require('winston');
const moment = require('moment');
const crypto = require('crypto');
const { OrderRepository, MetricsRepository } = require('../../../shared/json-store/src/repositories');
const { JsonStore } = require('../../../shared/json-store');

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

class FraudDetector {
    constructor() {
        // Fraud detection configuration
        this.config = {
            highValueThreshold: parseFloat(process.env.FRAUD_HIGH_VALUE_THRESHOLD) || 50000,
            duplicateOrderWindow: parseInt(process.env.FRAUD_DUPLICATE_WINDOW_HOURS) || 24,
            maxOrdersPerCustomer: parseInt(process.env.FRAUD_MAX_ORDERS_PER_CUSTOMER) || 5,
            suspiciousAmountVariance: parseFloat(process.env.FRAUD_AMOUNT_VARIANCE) || 100,
            blacklistCheckEnabled: process.env.FRAUD_BLACKLIST_CHECK !== 'false'
        };
        
        // Risk scoring weights
        this.riskWeights = {
            highValue: 30,
            duplicateOrder: 40,
            suspiciousAddress: 35,
            frequentCustomer: 20,
            blacklistedCustomer: 100,
            unusualTime: 15,
            newCustomer: 10
        };
        
        // Suspicious patterns
        this.suspiciousPatterns = {
            addresses: [
                /\b(test|testing|sample|demo)\b/i,
                /\b(fake|fraud|scam|spam)\b/i,
                /\b(xxx|yyy|zzz)\b/i,
                /\b(n\/a|na|not applicable)\b/i,
                /^(.)\1+$/i, // Repeated characters
                /\b(123|abc|qwerty)\b/i
            ],
            customerInfo: [
                /\b(test|testing|sample)\b/i,
                /\b(fake|fraud|scam)\b/i,
                /^(.)\1+$/i // Repeated characters
            ]
        };
        
        // Initialize repositories
        this.ordersRepo = new OrderRepository();
        this.fraudAlertsRepo = new JsonStore('data/fraud_alerts.json');
        this.blacklistRepo = new JsonStore('data/fraud_blacklist.json');
        this.fraudRulesRepo = new JsonStore('data/fraud_rules.json');
        
        // Detection stats
        this.stats = {
            totalChecks: 0,
            fraudDetected: 0,
            falsePositives: 0,
            averageRiskScore: 0,
            lastCheck: null
        };
        
        this._initializeDefaultRules();
    }

    isReady() {
        return Boolean(this.ordersRepo && this.fraudAlertsRepo);
    }
    
    async _initializeDefaultRules() {
        try {
            // Check if default rules exist
            const existingRules = await this.fraudRulesRepo.find();
            if (existingRules.length === 0) {
                await this._createDefaultRules();
            }
        } catch (error) {
            logger.error('Failed to initialize fraud detection rules:', error.message);
        }
    }
    
    async _createDefaultRules() {
        const defaultRules = [
            {
                id: 'high_value_order',
                name: 'High Value Order',
                description: 'Orders above threshold amount',
                enabled: true,
                severity: 'medium',
                threshold: this.config.highValueThreshold,
                action: 'flag'
            },
            {
                id: 'duplicate_order',
                name: 'Duplicate Order Detection',
                description: 'Multiple similar orders from same customer',
                enabled: true,
                severity: 'high',
                threshold: 2,
                action: 'block'
            },
            {
                id: 'suspicious_address',
                name: 'Suspicious Address Patterns',
                description: 'Address contains suspicious keywords',
                enabled: true,
                severity: 'high',
                threshold: 1,
                action: 'flag'
            },
            {
                id: 'frequent_customer',
                name: 'Frequent Customer Alert',
                description: 'Customer placing too many orders',
                enabled: true,
                severity: 'medium',
                threshold: this.config.maxOrdersPerCustomer,
                action: 'flag'
            }
        ];
        
        for (const rule of defaultRules) {
            await this.fraudRulesRepo.create({
                ...rule,
                createdAt: new Date().toISOString()
            });
        }
        
        logger.info('✅ Default fraud detection rules created');
    }
    
    async analyzeOrder(order) {
        try {
            this.stats.totalChecks++;
            this.stats.lastCheck = new Date().toISOString();
            
            logger.info(`🔍 Analyzing order for fraud: ${order.orderNumber}`);
            
            const analysis = {
                orderId: order.orderNumber,
                riskScore: 0,
                riskLevel: 'low',
                flags: [],
                recommendations: [],
                isFraud: false,
                shouldBlock: false,
                analyzedAt: new Date().toISOString()
            };
            
            // Run all fraud detection checks
            await this._checkHighValueOrder(order, analysis);
            await this._checkDuplicateOrders(order, analysis);
            await this._checkSuspiciousPatterns(order, analysis);
            await this._checkFrequentCustomer(order, analysis);
            await this._checkBlacklist(order, analysis);
            await this._checkUnusualTiming(order, analysis);
            await this._checkNewCustomer(order, analysis);
            
            // Calculate final risk assessment
            this._calculateRiskLevel(analysis);
            this._generateRecommendations(analysis);
            
            // Update stats
            this.stats.averageRiskScore = (this.stats.averageRiskScore * (this.stats.totalChecks - 1) + analysis.riskScore) / this.stats.totalChecks;
            
            if (analysis.isFraud) {
                this.stats.fraudDetected++;
                logger.warning(`🚨 Fraud detected for order ${order.orderNumber} (Risk: ${analysis.riskScore})`);
            } else {
                logger.info(`✅ Order ${order.orderNumber} passed fraud checks (Risk: ${analysis.riskScore})`);
            }
            
            return analysis;
            
        } catch (error) {
            logger.error(`❌ Fraud analysis failed for order ${order.orderNumber}:`, error.message);
            throw error;
        }
    }
    
    async _checkHighValueOrder(order, analysis) {
        if (order.amount > this.config.highValueThreshold) {
            const riskIncrease = this.riskWeights.highValue;
            analysis.riskScore += riskIncrease;
            analysis.flags.push({
                type: 'high_value_order',
                severity: 'medium',
                message: `High value order: Rs. ${order.amount}`,
                riskIncrease: riskIncrease
            });
        }
    }
    
    async _checkDuplicateOrders(order, analysis) {
        try {
            const windowStart = moment().subtract(this.config.duplicateOrderWindow, 'hours').toISOString();
            
            // Find recent orders from same customer
            const recentOrders = await this.ordersRepo.find({
                'customer.info': order.customer.info,
                orderDate: { $gte: windowStart }
            });
            
            if (recentOrders.length > 0) {
                // Check for similar amounts
                const similarOrders = recentOrders.filter(o => 
                    Math.abs(o.amount - order.amount) < this.config.suspiciousAmountVariance
                );
                
                if (similarOrders.length > 0) {
                    const riskIncrease = this.riskWeights.duplicateOrder;
                    analysis.riskScore += riskIncrease;
                    analysis.flags.push({
                        type: 'duplicate_order',
                        severity: 'high',
                        message: `${similarOrders.length} similar order(s) found within ${this.config.duplicateOrderWindow} hours`,
                        riskIncrease: riskIncrease,
                        details: {
                            similarOrdersCount: similarOrders.length,
                            timeWindow: this.config.duplicateOrderWindow
                        }
                    });
                }
            }
            
        } catch (error) {
            logger.error('Duplicate order check failed:', error.message);
        }
    }
    
    async _checkSuspiciousPatterns(order, analysis) {
        let suspiciousFlags = 0;
        
        // Check shipping address
        const shippingAddress = (order.shipping.address || '').toLowerCase();
        for (const pattern of this.suspiciousPatterns.addresses) {
            if (pattern.test(shippingAddress)) {
                suspiciousFlags++;
                break;
            }
        }
        
        // Check customer info
        const customerInfo = (order.customer.info || '').toLowerCase();
        for (const pattern of this.suspiciousPatterns.customerInfo) {
            if (pattern.test(customerInfo)) {
                suspiciousFlags++;
                break;
            }
        }
        
        // Check for incomplete address
        if (shippingAddress.length < 20) {
            suspiciousFlags++;
        }
        
        // Check for suspicious product names
        const suspiciousProducts = order.products.filter(product => {
            const productName = product.name.toLowerCase();
            return this.suspiciousPatterns.addresses.some(pattern => pattern.test(productName));
        });
        
        if (suspiciousProducts.length > 0) {
            suspiciousFlags++;
        }
        
        if (suspiciousFlags > 0) {
            const riskIncrease = this.riskWeights.suspiciousAddress * suspiciousFlags;
            analysis.riskScore += riskIncrease;
            analysis.flags.push({
                type: 'suspicious_patterns',
                severity: 'high',
                message: `${suspiciousFlags} suspicious pattern(s) detected`,
                riskIncrease: riskIncrease,
                details: {
                    flagsCount: suspiciousFlags,
                    suspiciousProducts: suspiciousProducts.length
                }
            });
        }
    }
    
    async _checkFrequentCustomer(order, analysis) {
        try {
            const last30Days = moment().subtract(30, 'days').toISOString();
            
            const customerOrders = await this.ordersRepo.find({
                'customer.info': order.customer.info,
                orderDate: { $gte: last30Days }
            });
            
            if (customerOrders.length >= this.config.maxOrdersPerCustomer) {
                const riskIncrease = this.riskWeights.frequentCustomer;
                analysis.riskScore += riskIncrease;
                analysis.flags.push({
                    type: 'frequent_customer',
                    severity: 'medium',
                    message: `Customer has ${customerOrders.length} orders in last 30 days`,
                    riskIncrease: riskIncrease,
                    details: {
                        ordersCount: customerOrders.length,
                        period: '30 days'
                    }
                });
            }
            
        } catch (error) {
            logger.error('Frequent customer check failed:', error.message);
        }
    }
    
    async _checkBlacklist(order, analysis) {
        if (!this.config.blacklistCheckEnabled) return;
        
        try {
            const blacklistEntries = await this.blacklistRepo.find({
                $or: [
                    { customerInfo: order.customer.info },
                    { shippingAddress: order.shipping.address },
                    { phone: order.customer.phone }
                ]
            });
            
            if (blacklistEntries.length > 0) {
                const riskIncrease = this.riskWeights.blacklistedCustomer;
                analysis.riskScore += riskIncrease;
                analysis.flags.push({
                    type: 'blacklisted_customer',
                    severity: 'critical',
                    message: 'Customer found in blacklist',
                    riskIncrease: riskIncrease,
                    details: {
                        blacklistReasons: blacklistEntries.map(entry => entry.reason)
                    }
                });
                analysis.shouldBlock = true;
            }
            
        } catch (error) {
            logger.error('Blacklist check failed:', error.message);
        }
    }
    
    async _checkUnusualTiming(order, analysis) {
        const orderTime = moment(order.orderDate);
        const hour = orderTime.hour();
        
        // Flag orders placed during unusual hours (2 AM - 6 AM)
        if (hour >= 2 && hour <= 6) {
            const riskIncrease = this.riskWeights.unusualTime;
            analysis.riskScore += riskIncrease;
            analysis.flags.push({
                type: 'unusual_timing',
                severity: 'low',
                message: `Order placed at unusual time: ${orderTime.format('HH:mm')}`,
                riskIncrease: riskIncrease
            });
        }
    }
    
    async _checkNewCustomer(order, analysis) {
        try {
            const existingOrders = await this.ordersRepo.find({
                'customer.info': order.customer.info
            });
            
            if (existingOrders.length === 0 && order.amount > 10000) {
                const riskIncrease = this.riskWeights.newCustomer;
                analysis.riskScore += riskIncrease;
                analysis.flags.push({
                    type: 'new_customer_high_value',
                    severity: 'low',
                    message: 'New customer with high value order',
                    riskIncrease: riskIncrease
                });
            }
            
        } catch (error) {
            logger.error('New customer check failed:', error.message);
        }
    }
    
    _calculateRiskLevel(analysis) {
        if (analysis.riskScore >= 80) {
            analysis.riskLevel = 'critical';
            analysis.isFraud = true;
        } else if (analysis.riskScore >= 60) {
            analysis.riskLevel = 'high';
            analysis.isFraud = true;
        } else if (analysis.riskScore >= 40) {
            analysis.riskLevel = 'medium';
        } else if (analysis.riskScore >= 20) {
            analysis.riskLevel = 'low';
        } else {
            analysis.riskLevel = 'minimal';
        }
    }
    
    _generateRecommendations(analysis) {
        if (analysis.shouldBlock) {
            analysis.recommendations.push({
                action: 'block',
                message: 'Block order immediately - customer blacklisted'
            });
        } else if (analysis.riskLevel === 'critical') {
            analysis.recommendations.push({
                action: 'manual_review',
                message: 'Require manual review before processing'
            });
        } else if (analysis.riskLevel === 'high') {
            analysis.recommendations.push({
                action: 'additional_verification',
                message: 'Request additional verification from customer'
            });
        } else if (analysis.riskLevel === 'medium') {
            analysis.recommendations.push({
                action: 'monitor',
                message: 'Process order but monitor closely'
            });
        } else {
            analysis.recommendations.push({
                action: 'approve',
                message: 'Order appears legitimate, safe to process'
            });
        }
        
        // Add specific recommendations based on flags
        const highValueFlags = analysis.flags.filter(f => f.type === 'high_value_order');
        if (highValueFlags.length > 0) {
            analysis.recommendations.push({
                action: 'payment_verification',
                message: 'Verify payment method for high value order'
            });
        }
        
        const duplicateFlags = analysis.flags.filter(f => f.type === 'duplicate_order');
        if (duplicateFlags.length > 0) {
            analysis.recommendations.push({
                action: 'customer_contact',
                message: 'Contact customer to confirm duplicate order intention'
            });
        }
    }
    
    async addToBlacklist(customerInfo, reason, addedBy = 'system') {
        try {
            const blacklistEntry = {
                id: this._generateBlacklistId(),
                customerInfo: customerInfo,
                reason: reason,
                addedBy: addedBy,
                addedAt: new Date().toISOString(),
                active: true
            };
            
            await this.blacklistRepo.create(blacklistEntry);
            logger.info(`🚫 Added to blacklist: ${customerInfo} (${reason})`);
            
            return blacklistEntry;
            
        } catch (error) {
            logger.error('Failed to add to blacklist:', error.message);
            throw error;
        }
    }
    
    async removeFromBlacklist(blacklistId) {
        try {
            await this.blacklistRepo.update(blacklistId, {
                active: false,
                removedAt: new Date().toISOString()
            });
            
            logger.info(`✅ Removed from blacklist: ${blacklistId}`);
            return true;
            
        } catch (error) {
            logger.error('Failed to remove from blacklist:', error.message);
            throw error;
        }
    }
    
    async getBlacklist() {
        return await this.blacklistRepo.find({ active: true });
    }
    
    async markFalsePositive(alertId) {
        try {
            await this.fraudAlertsRepo.update(alertId, {
                falsePositive: true,
                reviewedAt: new Date().toISOString()
            });
            
            this.stats.falsePositives++;
            logger.info(`📝 Marked false positive: ${alertId}`);
            
        } catch (error) {
            logger.error('Failed to mark false positive:', error.message);
            throw error;
        }
    }
    
    async getFraudStats() {
        const recentAlerts = await this.fraudAlertsRepo.find({
            createdAt: { $gte: moment().subtract(30, 'days').toISOString() }
        });
        
        return {
            ...this.stats,
            recentAlerts: recentAlerts.length,
            falsePositiveRate: this.stats.totalChecks > 0 ? (this.stats.falsePositives / this.stats.totalChecks * 100).toFixed(2) : 0,
            detectionRate: this.stats.totalChecks > 0 ? (this.stats.fraudDetected / this.stats.totalChecks * 100).toFixed(2) : 0
        };
    }
    
    async updateRiskWeights(newWeights) {
        try {
            this.riskWeights = { ...this.riskWeights, ...newWeights };
            logger.info('🔧 Updated fraud detection risk weights');
            return this.riskWeights;
        } catch (error) {
            logger.error('Failed to update risk weights:', error.message);
            throw error;
        }
    }
    
    _generateBlacklistId() {
        return `bl_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
}

module.exports = FraudDetector;
