/**
 * ProfitTracker.js
 * 
 * Advanced profit tracking and financial analysis for dropshipping operations.
 * Handles revenue, costs, margins, and profitability analytics.
 */

const fs = require('fs').promises;
const path = require('path');
const moment = require('moment');
const winston = require('winston');

class ProfitTracker {
    constructor() {
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/profit-tracker.log' }),
                new winston.transports.Console()
            ]
        });

        this.dataPath = path.join(__dirname, '../../../data');
        this.cache = new Map();
        this.cacheExpiry = 5 * 60 * 1000; // 5 minutes
    }

    /**
     * Get comprehensive profit analysis
     */
    async getProfitAnalysis(timeframe = '30d') {
        try {
            const cacheKey = `profit_${timeframe}`;
            const cached = this.getFromCache(cacheKey);
            if (cached) return cached;

            const [orders, catalog, metrics] = await Promise.all([
                this.loadJsonData('orders.json'),
                this.loadJsonData('catalog.json'),
                this.loadJsonData('metrics.json')
            ]);

            const startDate = this.getStartDate(timeframe);
            const analysis = {
                summary: await this.calculateProfitSummary(orders, startDate),
                breakdown: await this.calculateProfitBreakdown(orders, startDate),
                margins: await this.calculateMarginAnalysis(orders, catalog, startDate),
                trends: await this.calculateProfitTrends(orders, startDate),
                costs: await this.calculateCostAnalysis(orders, startDate),
                optimization: await this.generateOptimizationInsights(orders, catalog, startDate),
                timestamp: new Date().toISOString(),
                timeframe
            };

            this.setCache(cacheKey, analysis);
            return analysis;

        } catch (error) {
            this.logger.error('Error generating profit analysis:', error);
            throw new Error(`Profit analysis generation failed: ${error.message}`);
        }
    }

    /**
     * Calculate overall profit summary
     */
    async calculateProfitSummary(orders, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        
        const totalRevenue = filteredOrders.reduce((sum, order) => sum + (order.total || 0), 0);
        const totalCosts = filteredOrders.reduce((sum, order) => sum + (order.cost || 0), 0);
        const totalProfit = totalRevenue - totalCosts;
        
        const shippingRevenue = filteredOrders.reduce((sum, order) => sum + (order.shipping_fee || 0), 0);
        const transactionFees = filteredOrders.reduce((sum, order) => sum + (order.transaction_fee || 0), 0);
        const marketplaceFees = filteredOrders.reduce((sum, order) => sum + (order.marketplace_fee || 0), 0);
        
        const netProfit = totalProfit - transactionFees - marketplaceFees;
        const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue * 100) : 0;
        const netProfitMargin = totalRevenue > 0 ? (netProfit / totalRevenue * 100) : 0;
        
        // Calculate ROI
        const totalInvestment = totalCosts + transactionFees + marketplaceFees;
        const roi = totalInvestment > 0 ? (netProfit / totalInvestment * 100) : 0;
        
        // Calculate average order metrics
        const orderCount = filteredOrders.length;
        const avgRevenue = orderCount > 0 ? (totalRevenue / orderCount) : 0;
        const avgCost = orderCount > 0 ? (totalCosts / orderCount) : 0;
        const avgProfit = orderCount > 0 ? (totalProfit / orderCount) : 0;

        return {
            totalRevenue,
            totalCosts,
            totalProfit,
            netProfit,
            profitMargin,
            netProfitMargin,
            roi,
            orderCount,
            avgRevenue,
            avgCost,
            avgProfit,
            fees: {
                shipping: shippingRevenue,
                transaction: transactionFees,
                marketplace: marketplaceFees,
                total: transactionFees + marketplaceFees
            }
        };
    }

    /**
     * Calculate detailed profit breakdown
     */
    async calculateProfitBreakdown(orders, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        
        // Daily profit breakdown
        const dailyProfit = {};
        filteredOrders.forEach(order => {
            const date = moment(order.created_at).format('YYYY-MM-DD');
            const profit = (order.total || 0) - (order.cost || 0);
            
            if (!dailyProfit[date]) {
                dailyProfit[date] = {
                    revenue: 0,
                    costs: 0,
                    profit: 0,
                    orders: 0,
                    fees: 0
                };
            }
            
            dailyProfit[date].revenue += (order.total || 0);
            dailyProfit[date].costs += (order.cost || 0);
            dailyProfit[date].profit += profit;
            dailyProfit[date].orders += 1;
            dailyProfit[date].fees += (order.transaction_fee || 0) + (order.marketplace_fee || 0);
        });

        // Category profit breakdown
        const categoryProfit = {};
        filteredOrders.forEach(order => {
            if (order.items) {
                order.items.forEach(item => {
                    const category = item.category || 'Uncategorized';
                    const itemRevenue = (item.price || 0) * (item.quantity || 1);
                    const itemCost = (item.cost || 0) * (item.quantity || 1);
                    const itemProfit = itemRevenue - itemCost;
                    
                    if (!categoryProfit[category]) {
                        categoryProfit[category] = {
                            revenue: 0,
                            costs: 0,
                            profit: 0,
                            orders: 0,
                            items: 0
                        };
                    }
                    
                    categoryProfit[category].revenue += itemRevenue;
                    categoryProfit[category].costs += itemCost;
                    categoryProfit[category].profit += itemProfit;
                    categoryProfit[category].items += (item.quantity || 1);
                });
            }
        });

        // Product profit breakdown
        const productProfit = {};
        filteredOrders.forEach(order => {
            if (order.items) {
                order.items.forEach(item => {
                    const productId = item.productId || item.sku;
                    const itemRevenue = (item.price || 0) * (item.quantity || 1);
                    const itemCost = (item.cost || 0) * (item.quantity || 1);
                    const itemProfit = itemRevenue - itemCost;
                    
                    if (!productProfit[productId]) {
                        productProfit[productId] = {
                            revenue: 0,
                            costs: 0,
                            profit: 0,
                            quantity: 0,
                            orders: 0,
                            name: item.name || productId
                        };
                    }
                    
                    productProfit[productId].revenue += itemRevenue;
                    productProfit[productId].costs += itemCost;
                    productProfit[productId].profit += itemProfit;
                    productProfit[productId].quantity += (item.quantity || 1);
                    productProfit[productId].orders += 1;
                });
            }
        });

        return {
            daily: Object.entries(dailyProfit)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([date, data]) => ({ date, ...data })),
            categories: Object.entries(categoryProfit)
                .sort(([,a], [,b]) => b.profit - a.profit)
                .map(([category, data]) => ({ category, ...data })),
            products: Object.entries(productProfit)
                .sort(([,a], [,b]) => b.profit - a.profit)
                .slice(0, 50) // Top 50 products
                .map(([productId, data]) => ({ productId, ...data }))
        };
    }

    /**
     * Calculate margin analysis
     */
    async calculateMarginAnalysis(orders, catalog, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        const products = catalog.products || [];
        
        // Margin distribution
        const marginBuckets = {
            '0-10%': 0,
            '10-20%': 0,
            '20-30%': 0,
            '30-40%': 0,
            '40-50%': 0,
            '50%+': 0
        };

        const productMargins = [];
        filteredOrders.forEach(order => {
            if (order.items) {
                order.items.forEach(item => {
                    const revenue = (item.price || 0) * (item.quantity || 1);
                    const cost = (item.cost || 0) * (item.quantity || 1);
                    const margin = revenue > 0 ? ((revenue - cost) / revenue * 100) : 0;
                    
                    productMargins.push({
                        productId: item.productId || item.sku,
                        margin,
                        revenue,
                        cost,
                        profit: revenue - cost
                    });
                    
                    // Categorize margin
                    if (margin < 10) marginBuckets['0-10%']++;
                    else if (margin < 20) marginBuckets['10-20%']++;
                    else if (margin < 30) marginBuckets['20-30%']++;
                    else if (margin < 40) marginBuckets['30-40%']++;
                    else if (margin < 50) marginBuckets['40-50%']++;
                    else marginBuckets['50%+']++;
                });
            }
        });

        // Calculate average margins
        const avgMargin = productMargins.length > 0 ? 
            productMargins.reduce((sum, p) => sum + p.margin, 0) / productMargins.length : 0;
        
        // Top and bottom margins
        const sortedMargins = productMargins.sort((a, b) => b.margin - a.margin);
        const topMargins = sortedMargins.slice(0, 10);
        const bottomMargins = sortedMargins.slice(-10).reverse();

        // Margin improvement opportunities
        const improvementOpportunities = this.identifyMarginOpportunities(products, productMargins);

        return {
            averageMargin: avgMargin,
            marginDistribution: marginBuckets,
            topMargins,
            bottomMargins,
            improvementOpportunities,
            marginTrends: this.calculateMarginTrends(filteredOrders)
        };
    }

    /**
     * Calculate profit trends
     */
    async calculateProfitTrends(orders, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        
        // Weekly profit trends
        const weeklyProfit = {};
        filteredOrders.forEach(order => {
            const week = moment(order.created_at).format('YYYY-[W]WW');
            const profit = (order.total || 0) - (order.cost || 0);
            
            if (!weeklyProfit[week]) {
                weeklyProfit[week] = {
                    revenue: 0,
                    costs: 0,
                    profit: 0,
                    orders: 0,
                    margin: 0
                };
            }
            
            weeklyProfit[week].revenue += (order.total || 0);
            weeklyProfit[week].costs += (order.cost || 0);
            weeklyProfit[week].profit += profit;
            weeklyProfit[week].orders += 1;
        });

        // Calculate margins for each week
        Object.keys(weeklyProfit).forEach(week => {
            const data = weeklyProfit[week];
            data.margin = data.revenue > 0 ? (data.profit / data.revenue * 100) : 0;
        });

        const weeklyTrends = Object.entries(weeklyProfit)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([week, data]) => ({ week, ...data }));

        // Calculate growth rates
        const growthRates = this.calculateGrowthRates(weeklyTrends);
        
        // Seasonal patterns
        const seasonalPatterns = this.identifySeasonalProfitPatterns(weeklyTrends);

        return {
            weeklyTrends,
            growthRates,
            seasonalPatterns,
            forecast: this.generateProfitForecast(weeklyTrends)
        };
    }

    /**
     * Calculate cost analysis
     */
    async calculateCostAnalysis(orders, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        
        const costBreakdown = {
            productCosts: 0,
            shippingCosts: 0,
            transactionFees: 0,
            marketplaceFees: 0,
            other: 0
        };

        const supplierCosts = {};
        const categoryCosts = {};

        filteredOrders.forEach(order => {
            costBreakdown.productCosts += (order.cost || 0);
            costBreakdown.shippingCosts += (order.shipping_cost || 0);
            costBreakdown.transactionFees += (order.transaction_fee || 0);
            costBreakdown.marketplaceFees += (order.marketplace_fee || 0);
            costBreakdown.other += (order.other_fees || 0);

            // Supplier cost analysis
            const supplier = order.supplier || 'Unknown';
            if (!supplierCosts[supplier]) {
                supplierCosts[supplier] = { cost: 0, orders: 0, avgCost: 0 };
            }
            supplierCosts[supplier].cost += (order.cost || 0);
            supplierCosts[supplier].orders += 1;

            // Category cost analysis
            if (order.items) {
                order.items.forEach(item => {
                    const category = item.category || 'Uncategorized';
                    const itemCost = (item.cost || 0) * (item.quantity || 1);
                    
                    if (!categoryCosts[category]) {
                        categoryCosts[category] = { cost: 0, quantity: 0, avgCost: 0 };
                    }
                    categoryCosts[category].cost += itemCost;
                    categoryCosts[category].quantity += (item.quantity || 1);
                });
            }
        });

        // Calculate averages
        Object.keys(supplierCosts).forEach(supplier => {
            const data = supplierCosts[supplier];
            data.avgCost = data.orders > 0 ? data.cost / data.orders : 0;
        });

        Object.keys(categoryCosts).forEach(category => {
            const data = categoryCosts[category];
            data.avgCost = data.quantity > 0 ? data.cost / data.quantity : 0;
        });

        const totalCosts = Object.values(costBreakdown).reduce((sum, cost) => sum + cost, 0);

        return {
            breakdown: costBreakdown,
            totalCosts,
            costPerOrder: filteredOrders.length > 0 ? totalCosts / filteredOrders.length : 0,
            supplierAnalysis: Object.entries(supplierCosts)
                .sort(([,a], [,b]) => b.cost - a.cost)
                .map(([supplier, data]) => ({ supplier, ...data })),
            categoryAnalysis: Object.entries(categoryCosts)
                .sort(([,a], [,b]) => b.cost - a.cost)
                .map(([category, data]) => ({ category, ...data })),
            costOptimization: this.generateCostOptimizationSuggestions(supplierCosts, categoryCosts)
        };
    }

    /**
     * Generate optimization insights
     */
    async generateOptimizationInsights(orders, catalog, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        const products = catalog.products || [];
        
        const insights = {
            priceOptimization: [],
            productMix: [],
            costReduction: [],
            marginImprovement: []
        };

        // Analyze each product for optimization opportunities
        const productPerformance = {};
        filteredOrders.forEach(order => {
            if (order.items) {
                order.items.forEach(item => {
                    const productId = item.productId || item.sku;
                    if (!productPerformance[productId]) {
                        productPerformance[productId] = {
                            revenue: 0,
                            cost: 0,
                            quantity: 0,
                            orders: 0,
                            avgPrice: 0,
                            margin: 0
                        };
                    }
                    
                    const itemRevenue = (item.price || 0) * (item.quantity || 1);
                    const itemCost = (item.cost || 0) * (item.quantity || 1);
                    
                    productPerformance[productId].revenue += itemRevenue;
                    productPerformance[productId].cost += itemCost;
                    productPerformance[productId].quantity += (item.quantity || 1);
                    productPerformance[productId].orders += 1;
                });
            }
        });

        // Calculate metrics and generate insights
        Object.keys(productPerformance).forEach(productId => {
            const perf = productPerformance[productId];
            perf.avgPrice = perf.quantity > 0 ? perf.revenue / perf.quantity : 0;
            perf.margin = perf.revenue > 0 ? ((perf.revenue - perf.cost) / perf.revenue * 100) : 0;
            
            const product = products.find(p => p.id === productId);
            if (product) {
                // Price optimization opportunities
                if (perf.margin < 20 && perf.quantity > 10) {
                    insights.priceOptimization.push({
                        productId,
                        name: product.name,
                        currentMargin: perf.margin,
                        suggestedAction: 'Increase price by 10-15%',
                        potentialImpact: `Could improve margin to ${(perf.margin + 12).toFixed(1)}%`
                    });
                }

                // Cost reduction opportunities
                if (perf.cost > product.target_cost && perf.quantity > 5) {
                    insights.costReduction.push({
                        productId,
                        name: product.name,
                        currentCost: perf.cost / perf.quantity,
                        targetCost: product.target_cost,
                        suggestedAction: 'Find alternative supplier or negotiate better pricing',
                        potentialSavings: ((perf.cost / perf.quantity) - product.target_cost) * perf.quantity
                    });
                }

                // Product mix optimization
                if (perf.margin > 40 && perf.quantity < 20) {
                    insights.productMix.push({
                        productId,
                        name: product.name,
                        margin: perf.margin,
                        suggestedAction: 'Increase marketing focus - high margin, low volume',
                        potentialImpact: 'Could significantly boost overall profitability'
                    });
                }
            }
        });

        // Sort insights by potential impact
        insights.priceOptimization.sort((a, b) => b.potentialImpact.localeCompare(a.potentialImpact));
        insights.costReduction.sort((a, b) => b.potentialSavings - a.potentialSavings);
        insights.productMix.sort((a, b) => b.margin - a.margin);

        return insights;
    }

    /**
     * Helper methods
     */
    identifyMarginOpportunities(products, productMargins) {
        const opportunities = [];
        
        productMargins.forEach(pm => {
            const product = products.find(p => p.id === pm.productId);
            if (product && pm.margin < 30 && pm.revenue > 100) {
                opportunities.push({
                    productId: pm.productId,
                    name: product.name,
                    currentMargin: pm.margin,
                    opportunity: 'Low margin, high revenue - price optimization needed',
                    suggestedMargin: 35,
                    potentialIncrease: ((35 - pm.margin) / 100) * pm.revenue
                });
            }
        });

        return opportunities.sort((a, b) => b.potentialIncrease - a.potentialIncrease);
    }

    calculateMarginTrends(orders) {
        const monthlyMargins = {};
        
        orders.forEach(order => {
            const month = moment(order.created_at).format('YYYY-MM');
            const revenue = order.total || 0;
            const cost = order.cost || 0;
            const margin = revenue > 0 ? ((revenue - cost) / revenue * 100) : 0;
            
            if (!monthlyMargins[month]) {
                monthlyMargins[month] = { margins: [], avgMargin: 0 };
            }
            monthlyMargins[month].margins.push(margin);
        });

        Object.keys(monthlyMargins).forEach(month => {
            const margins = monthlyMargins[month].margins;
            monthlyMargins[month].avgMargin = margins.reduce((sum, m) => sum + m, 0) / margins.length;
        });

        return Object.entries(monthlyMargins)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([month, data]) => ({ month, avgMargin: data.avgMargin }));
    }

    calculateGrowthRates(weeklyTrends) {
        if (weeklyTrends.length < 2) return null;
        
        const current = weeklyTrends[weeklyTrends.length - 1];
        const previous = weeklyTrends[weeklyTrends.length - 2];
        
        return {
            revenue: previous.revenue > 0 ? ((current.revenue - previous.revenue) / previous.revenue * 100) : 0,
            profit: previous.profit > 0 ? ((current.profit - previous.profit) / previous.profit * 100) : 0,
            margin: current.margin - previous.margin,
            orders: previous.orders > 0 ? ((current.orders - previous.orders) / previous.orders * 100) : 0
        };
    }

    identifySeasonalProfitPatterns(weeklyTrends) {
        const patterns = {
            bestWeeks: [],
            worstWeeks: [],
            consistency: 'stable'
        };
        
        if (weeklyTrends.length >= 8) {
            const sorted = [...weeklyTrends].sort((a, b) => b.profit - a.profit);
            patterns.bestWeeks = sorted.slice(0, 3).map(w => ({ week: w.week, profit: w.profit }));
            patterns.worstWeeks = sorted.slice(-3).map(w => ({ week: w.week, profit: w.profit }));
            
            // Calculate coefficient of variation for consistency
            const profits = weeklyTrends.map(w => w.profit);
            const avg = profits.reduce((sum, p) => sum + p, 0) / profits.length;
            const variance = profits.reduce((sum, p) => sum + Math.pow(p - avg, 2), 0) / profits.length;
            const cv = Math.sqrt(variance) / avg;
            
            if (cv < 0.2) patterns.consistency = 'very stable';
            else if (cv < 0.4) patterns.consistency = 'stable';
            else if (cv < 0.6) patterns.consistency = 'variable';
            else patterns.consistency = 'highly variable';
        }
        
        return patterns;
    }

    generateProfitForecast(weeklyTrends) {
        if (weeklyTrends.length < 4) return null;
        
        // Simple linear regression
        const recentTrends = weeklyTrends.slice(-8);
        const xValues = recentTrends.map((_, index) => index);
        const yValues = recentTrends.map(trend => trend.profit);
        
        const n = xValues.length;
        const sumX = xValues.reduce((sum, x) => sum + x, 0);
        const sumY = yValues.reduce((sum, y) => sum + y, 0);
        const sumXY = xValues.reduce((sum, x, i) => sum + x * yValues[i], 0);
        const sumXX = xValues.reduce((sum, x) => sum + x * x, 0);
        
        const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
        const intercept = (sumY - slope * sumX) / n;
        
        // Forecast next 4 weeks
        const forecast = [];
        for (let i = 1; i <= 4; i++) {
            const nextWeek = moment().add(i, 'weeks').format('YYYY-[W]WW');
            const predictedProfit = slope * (n + i - 1) + intercept;
            forecast.push({
                week: nextWeek,
                predictedProfit: Math.max(0, predictedProfit)
            });
        }
        
        return forecast;
    }

    generateCostOptimizationSuggestions(supplierCosts, categoryCosts) {
        const suggestions = [];
        
        // Supplier optimization
        const sortedSuppliers = Object.entries(supplierCosts).sort(([,a], [,b]) => b.avgCost - a.avgCost);
        if (sortedSuppliers.length > 0) {
            const [expensiveSupplier, data] = sortedSuppliers[0];
            suggestions.push({
                type: 'supplier',
                suggestion: `${expensiveSupplier} has highest average cost (${data.avgCost.toFixed(2)})`,
                action: 'Negotiate better rates or find alternative suppliers',
                impact: 'High'
            });
        }
        
        // Category optimization
        const sortedCategories = Object.entries(categoryCosts).sort(([,a], [,b]) => b.cost - a.cost);
        if (sortedCategories.length > 0) {
            const [expensiveCategory, data] = sortedCategories[0];
            suggestions.push({
                type: 'category',
                suggestion: `${expensiveCategory} represents highest total costs (${data.cost.toFixed(2)})`,
                action: 'Focus on bulk purchasing or alternative suppliers for this category',
                impact: 'Medium'
            });
        }
        
        return suggestions;
    }

    // Standard helper methods
    async loadJsonData(filename) {
        try {
            const filePath = path.join(this.dataPath, filename);
            const data = await fs.readFile(filePath, 'utf8');
            return JSON.parse(data);
        } catch (error) {
            this.logger.warn(`Could not load ${filename}:`, error.message);
            return {};
        }
    }

    filterByDate(data, startDate) {
        if (!Array.isArray(data)) return [];
        return data.filter(item => {
            const itemDate = moment(item.created_at || item.timestamp);
            return itemDate.isAfter(startDate);
        });
    }

    getStartDate(timeframe) {
        const now = moment();
        switch (timeframe) {
            case '7d': return now.subtract(7, 'days');
            case '30d': return now.subtract(30, 'days');
            case '90d': return now.subtract(90, 'days');
            case '1y': return now.subtract(1, 'year');
            default: return now.subtract(30, 'days');
        }
    }

    getFromCache(key) {
        const cached = this.cache.get(key);
        if (cached && Date.now() - cached.timestamp < this.cacheExpiry) {
            return cached.data;
        }
        return null;
    }

    setCache(key, data) {
        this.cache.set(key, {
            data,
            timestamp: Date.now()
        });
    }

    clearCache() {
        this.cache.clear();
    }
}

module.exports = ProfitTracker;