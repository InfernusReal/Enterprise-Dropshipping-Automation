/**
 * AnalyticsEngine.js
 * 
 * Core analytics data processing engine for dropshipping business intelligence.
 * Handles data aggregation, metric calculations, and trend analysis.
 */

const fs = require('fs').promises;
const path = require('path');
const moment = require('moment');
const winston = require('winston');

class AnalyticsEngine {
    constructor() {
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/analytics-engine.log' }),
                new winston.transports.Console()
            ]
        });

        this.dataPath = path.join(__dirname, '../../../data');
        this.cache = new Map();
        this.cacheExpiry = 5 * 60 * 1000; // 5 minutes
    }

    async getOverview(timeframe = '30d') {
        return this.getAnalyticsOverview(timeframe);
    }

    /**
     * Get comprehensive analytics overview
     */
    async getAnalyticsOverview(timeframe = '30d') {
        try {
            const cacheKey = `overview_${timeframe}`;
            const cached = this.getFromCache(cacheKey);
            if (cached) return cached;

            const [orders, catalog, tracking, metrics] = await Promise.all([
                this.loadJsonData('orders.json'),
                this.loadJsonData('catalog.json'),
                this.loadJsonData('tracking.json'),
                this.loadJsonData('metrics.json')
            ]);

            const startDate = this.getStartDate(timeframe);
            const overview = {
                summary: await this.calculateSummaryMetrics(orders, startDate),
                sales: await this.calculateSalesMetrics(orders, startDate),
                products: await this.calculateProductMetrics(catalog, orders, startDate),
                fulfillment: await this.calculateFulfillmentMetrics(tracking, orders, startDate),
                trends: await this.calculateTrends(orders, metrics, startDate),
                timestamp: new Date().toISOString(),
                timeframe
            };

            this.setCache(cacheKey, overview);
            return overview;

        } catch (error) {
            this.logger.error('Error generating analytics overview:', error);
            throw new Error(`Analytics overview generation failed: ${error.message}`);
        }
    }

    /**
     * Calculate summary metrics
     */
    async calculateSummaryMetrics(orders, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        
        const totalOrders = filteredOrders.length;
        const totalRevenue = filteredOrders.reduce((sum, order) => sum + (order.total || 0), 0);
        const totalCosts = filteredOrders.reduce((sum, order) => sum + (order.cost || 0), 0);
        const totalProfit = totalRevenue - totalCosts;
        
        const completedOrders = filteredOrders.filter(order => order.status === 'DELIVERED').length;
        const pendingOrders = filteredOrders.filter(order => ['PENDING', 'PROCESSING', 'SHIPPED'].includes(order.status)).length;
        const cancelledOrders = filteredOrders.filter(order => order.status === 'CANCELLED').length;

        return {
            totalOrders,
            completedOrders,
            pendingOrders,
            cancelledOrders,
            totalRevenue,
            totalCosts,
            totalProfit,
            profitMargin: totalRevenue > 0 ? (totalProfit / totalRevenue * 100) : 0,
            averageOrderValue: totalOrders > 0 ? (totalRevenue / totalOrders) : 0,
            conversionRate: totalOrders > 0 ? (completedOrders / totalOrders * 100) : 0
        };
    }

    /**
     * Calculate sales metrics with detailed breakdown
     */
    async calculateSalesMetrics(orders, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        
        // Daily sales breakdown
        const dailySales = {};
        const dailyOrders = {};
        
        filteredOrders.forEach(order => {
            const date = moment(order.created_at).format('YYYY-MM-DD');
            dailySales[date] = (dailySales[date] || 0) + (order.total || 0);
            dailyOrders[date] = (dailyOrders[date] || 0) + 1;
        });

        // Top products by revenue
        const productRevenue = {};
        filteredOrders.forEach(order => {
            if (order.items) {
                order.items.forEach(item => {
                    const productId = item.productId || item.sku;
                    productRevenue[productId] = (productRevenue[productId] || 0) + (item.price * item.quantity);
                });
            }
        });

        const topProducts = Object.entries(productRevenue)
            .sort(([,a], [,b]) => b - a)
            .slice(0, 10)
            .map(([productId, revenue]) => ({ productId, revenue }));

        // Customer segments
        const customerOrders = {};
        filteredOrders.forEach(order => {
            const customerId = order.customer?.id || order.customer_id;
            if (customerId) {
                customerOrders[customerId] = (customerOrders[customerId] || 0) + 1;
            }
        });

        const newCustomers = Object.values(customerOrders).filter(count => count === 1).length;
        const returningCustomers = Object.values(customerOrders).filter(count => count > 1).length;

        return {
            dailySales: Object.entries(dailySales).map(([date, revenue]) => ({
                date,
                revenue,
                orders: dailyOrders[date] || 0
            })),
            topProducts,
            customerSegments: {
                newCustomers,
                returningCustomers,
                totalCustomers: Object.keys(customerOrders).length
            },
            salesVelocity: this.calculateSalesVelocity(dailySales),
            seasonality: this.calculateSeasonality(dailySales)
        };
    }

    /**
     * Calculate product performance metrics
     */
    async calculateProductMetrics(catalog, orders, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        
        // Product performance analysis
        const productStats = {};
        
        filteredOrders.forEach(order => {
            if (order.items) {
                order.items.forEach(item => {
                    const productId = item.productId || item.sku;
                    if (!productStats[productId]) {
                        productStats[productId] = {
                            sales: 0,
                            revenue: 0,
                            quantity: 0,
                            orders: 0
                        };
                    }
                    
                    productStats[productId].sales += 1;
                    productStats[productId].revenue += (item.price * item.quantity);
                    productStats[productId].quantity += item.quantity;
                    productStats[productId].orders += 1;
                });
            }
        });

        // Top performers
        const topPerformers = Object.entries(productStats)
            .sort(([,a], [,b]) => b.revenue - a.revenue)
            .slice(0, 20)
            .map(([productId, stats]) => ({
                productId,
                ...stats,
                averageOrderValue: stats.orders > 0 ? (stats.revenue / stats.orders) : 0
            }));

        // Inventory analysis
        const catalogProducts = catalog.products || [];
        const lowStockProducts = catalogProducts.filter(product => 
            product.stock < (product.minimumStock || 10)
        );

        const outOfStockProducts = catalogProducts.filter(product => 
            product.stock === 0
        );

        return {
            totalProducts: catalogProducts.length,
            activeProducts: catalogProducts.filter(p => p.status === 'active').length,
            lowStockProducts: lowStockProducts.length,
            outOfStockProducts: outOfStockProducts.length,
            topPerformers,
            lowStockAlerts: lowStockProducts.map(p => ({
                productId: p.id,
                name: p.name,
                currentStock: p.stock,
                minimumStock: p.minimumStock || 10
            })),
            categoryPerformance: this.calculateCategoryPerformance(catalogProducts, productStats)
        };
    }

    /**
     * Calculate fulfillment metrics
     */
    async calculateFulfillmentMetrics(tracking, orders, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        const trackingData = tracking.shipments || [];
        
        // Processing times
        const processingTimes = [];
        const shippingTimes = [];
        const deliveryTimes = [];

        filteredOrders.forEach(order => {
            const shipment = trackingData.find(s => s.orderId === order.id);
            if (shipment && shipment.events) {
                const orderDate = moment(order.created_at);
                const shippedDate = moment(shipment.shipped_at);
                const deliveredDate = moment(shipment.delivered_at);

                if (shippedDate.isValid()) {
                    processingTimes.push(shippedDate.diff(orderDate, 'hours'));
                }

                if (deliveredDate.isValid() && shippedDate.isValid()) {
                    shippingTimes.push(deliveredDate.diff(shippedDate, 'days'));
                }

                if (deliveredDate.isValid()) {
                    deliveryTimes.push(deliveredDate.diff(orderDate, 'days'));
                }
            }
        });

        // Status breakdown
        const statusCounts = {};
        filteredOrders.forEach(order => {
            statusCounts[order.status] = (statusCounts[order.status] || 0) + 1;
        });

        return {
            averageProcessingTime: this.calculateAverage(processingTimes),
            averageShippingTime: this.calculateAverage(shippingTimes),
            averageDeliveryTime: this.calculateAverage(deliveryTimes),
            statusBreakdown: statusCounts,
            fulfillmentRate: filteredOrders.length > 0 ? 
                ((statusCounts.DELIVERED || 0) / filteredOrders.length * 100) : 0,
            onTimeDelivery: this.calculateOnTimeDelivery(trackingData, filteredOrders),
            carrierPerformance: this.calculateCarrierPerformance(trackingData)
        };
    }

    /**
     * Calculate trends and forecasting
     */
    async calculateTrends(orders, metrics, startDate) {
        const filteredOrders = this.filterByDate(orders, startDate);
        
        // Weekly trends
        const weeklyData = {};
        filteredOrders.forEach(order => {
            const week = moment(order.created_at).format('YYYY-[W]WW');
            if (!weeklyData[week]) {
                weeklyData[week] = { orders: 0, revenue: 0, profit: 0 };
            }
            weeklyData[week].orders += 1;
            weeklyData[week].revenue += (order.total || 0);
            weeklyData[week].profit += ((order.total || 0) - (order.cost || 0));
        });

        const weeklyTrends = Object.entries(weeklyData)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([week, data]) => ({ week, ...data }));

        // Growth calculations
        const currentWeek = weeklyTrends[weeklyTrends.length - 1];
        const previousWeek = weeklyTrends[weeklyTrends.length - 2];
        
        const orderGrowth = previousWeek ? 
            ((currentWeek.orders - previousWeek.orders) / previousWeek.orders * 100) : 0;
        const revenueGrowth = previousWeek ? 
            ((currentWeek.revenue - previousWeek.revenue) / previousWeek.revenue * 100) : 0;

        return {
            weeklyTrends,
            orderGrowth,
            revenueGrowth,
            forecast: this.generateForecast(weeklyTrends),
            seasonalPatterns: this.identifySeasonalPatterns(weeklyTrends)
        };
    }

    /**
     * Helper methods
     */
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

    calculateAverage(numbers) {
        if (numbers.length === 0) return 0;
        return numbers.reduce((sum, num) => sum + num, 0) / numbers.length;
    }

    calculateSalesVelocity(dailySales) {
        const values = Object.values(dailySales);
        if (values.length < 2) return 0;
        
        const recent = values.slice(-7).reduce((sum, val) => sum + val, 0) / 7;
        const previous = values.slice(-14, -7).reduce((sum, val) => sum + val, 0) / 7;
        
        return previous > 0 ? ((recent - previous) / previous * 100) : 0;
    }

    calculateSeasonality(dailySales) {
        const dayOfWeekSales = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
        const dayOfWeekCounts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
        
        Object.entries(dailySales).forEach(([date, sales]) => {
            const dayOfWeek = moment(date).day();
            dayOfWeekSales[dayOfWeek] += sales;
            dayOfWeekCounts[dayOfWeek] += 1;
        });

        const averages = {};
        Object.keys(dayOfWeekSales).forEach(day => {
            averages[day] = dayOfWeekCounts[day] > 0 ? 
                dayOfWeekSales[day] / dayOfWeekCounts[day] : 0;
        });

        return averages;
    }

    calculateCategoryPerformance(products, productStats) {
        const categoryStats = {};
        
        products.forEach(product => {
            const category = product.category || 'Uncategorized';
            const stats = productStats[product.id] || { revenue: 0, quantity: 0 };
            
            if (!categoryStats[category]) {
                categoryStats[category] = { revenue: 0, quantity: 0, products: 0 };
            }
            
            categoryStats[category].revenue += stats.revenue;
            categoryStats[category].quantity += stats.quantity;
            categoryStats[category].products += 1;
        });

        return Object.entries(categoryStats)
            .sort(([,a], [,b]) => b.revenue - a.revenue)
            .map(([category, stats]) => ({ category, ...stats }));
    }

    calculateOnTimeDelivery(trackingData, orders) {
        const deliveredOrders = orders.filter(order => order.status === 'DELIVERED');
        if (deliveredOrders.length === 0) return 100;

        const onTimeCount = deliveredOrders.filter(order => {
            const shipment = trackingData.find(s => s.orderId === order.id);
            if (!shipment || !shipment.delivered_at || !shipment.estimated_delivery) return false;
            
            const delivered = moment(shipment.delivered_at);
            const estimated = moment(shipment.estimated_delivery);
            
            return delivered.isSameOrBefore(estimated);
        }).length;

        return (onTimeCount / deliveredOrders.length) * 100;
    }

    calculateCarrierPerformance(trackingData) {
        const carrierStats = {};
        
        trackingData.forEach(shipment => {
            const carrier = shipment.carrier || 'Unknown';
            if (!carrierStats[carrier]) {
                carrierStats[carrier] = {
                    shipments: 0,
                    delivered: 0,
                    averageDeliveryTime: 0,
                    onTime: 0
                };
            }
            
            carrierStats[carrier].shipments += 1;
            
            if (shipment.status === 'DELIVERED') {
                carrierStats[carrier].delivered += 1;
                
                if (shipment.shipped_at && shipment.delivered_at) {
                    const deliveryTime = moment(shipment.delivered_at)
                        .diff(moment(shipment.shipped_at), 'days');
                    carrierStats[carrier].averageDeliveryTime += deliveryTime;
                }
                
                if (shipment.delivered_at && shipment.estimated_delivery) {
                    const delivered = moment(shipment.delivered_at);
                    const estimated = moment(shipment.estimated_delivery);
                    if (delivered.isSameOrBefore(estimated)) {
                        carrierStats[carrier].onTime += 1;
                    }
                }
            }
        });

        // Calculate averages
        Object.keys(carrierStats).forEach(carrier => {
            const stats = carrierStats[carrier];
            if (stats.delivered > 0) {
                stats.averageDeliveryTime = stats.averageDeliveryTime / stats.delivered;
                stats.onTimeRate = (stats.onTime / stats.delivered) * 100;
            }
            stats.deliveryRate = (stats.delivered / stats.shipments) * 100;
        });

        return carrierStats;
    }

    generateForecast(weeklyTrends) {
        if (weeklyTrends.length < 4) return null;
        
        // Simple linear regression for forecasting
        const recentTrends = weeklyTrends.slice(-8);
        const xValues = recentTrends.map((_, index) => index);
        const yValues = recentTrends.map(trend => trend.revenue);
        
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
            const predictedRevenue = slope * (n + i - 1) + intercept;
            forecast.push({
                week: nextWeek,
                predictedRevenue: Math.max(0, predictedRevenue)
            });
        }
        
        return forecast;
    }

    identifySeasonalPatterns(weeklyTrends) {
        // Identify patterns in the data
        const patterns = {
            trend: 'stable',
            volatility: 'low',
            growth: 'moderate'
        };
        
        if (weeklyTrends.length >= 8) {
            const recent4 = weeklyTrends.slice(-4);
            const previous4 = weeklyTrends.slice(-8, -4);
            
            const recentAvg = recent4.reduce((sum, w) => sum + w.revenue, 0) / 4;
            const previousAvg = previous4.reduce((sum, w) => sum + w.revenue, 0) / 4;
            
            const growthRate = ((recentAvg - previousAvg) / previousAvg) * 100;
            
            if (growthRate > 20) patterns.trend = 'growing';
            else if (growthRate < -20) patterns.trend = 'declining';
            
            if (growthRate > 50) patterns.growth = 'high';
            else if (growthRate < 10) patterns.growth = 'low';
        }
        
        return patterns;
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

module.exports = AnalyticsEngine;
