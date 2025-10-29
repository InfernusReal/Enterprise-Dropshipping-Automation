/**
 * PerformanceMonitor.js
 * 
 * System performance monitoring and metrics collection for dropshipping automation.
 * Tracks service health, response times, error rates, and system reliability.
 */

const fs = require('fs').promises;
const path = require('path');
const moment = require('moment');
const winston = require('winston');
const os = require('os');

class PerformanceMonitor {
    constructor() {
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/performance-monitor.log' }),
                new winston.transports.Console()
            ]
        });

        this.dataPath = path.join(__dirname, '../../../data');
        this.logsPath = path.join(__dirname, '../../../logs');
        this.metrics = {
            requests: new Map(),
            errors: new Map(),
            responseTime: new Map(),
            systemMetrics: new Map()
        };
        
        this.startTime = Date.now();
        this.requestCount = 0;
        this.errorCount = 0;
        
        // Start system monitoring
        this.startSystemMonitoring();
    }

    /**
     * Get comprehensive performance metrics
     */
    async getPerformanceMetrics(timeframe = '1h') {
        try {
            const [serviceMetrics, systemHealth, errorAnalysis, trends] = await Promise.all([
                this.getServiceMetrics(timeframe),
                this.getSystemHealth(),
                this.getErrorAnalysis(timeframe),
                this.getPerformanceTrends(timeframe)
            ]);

            return {
                overview: {
                    uptime: this.getUptime(),
                    requestCount: this.requestCount,
                    errorCount: this.errorCount,
                    errorRate: this.requestCount > 0 ? (this.errorCount / this.requestCount * 100) : 0,
                    avgResponseTime: this.getAverageResponseTime(),
                    timestamp: new Date().toISOString()
                },
                services: serviceMetrics,
                system: systemHealth,
                errors: errorAnalysis,
                trends: trends,
                alerts: this.generateAlerts(),
                timeframe
            };

        } catch (error) {
            this.logger.error('Error getting performance metrics:', error);
            throw new Error(`Performance metrics retrieval failed: ${error.message}`);
        }
    }

    /**
     * Record API request metrics
     */
    recordRequest(service, endpoint, responseTime, statusCode) {
        this.requestCount++;
        
        const key = `${service}:${endpoint}`;
        const timestamp = Date.now();
        
        if (!this.metrics.requests.has(key)) {
            this.metrics.requests.set(key, []);
        }
        
        this.metrics.requests.get(key).push({
            timestamp,
            responseTime,
            statusCode,
            success: statusCode >= 200 && statusCode < 400
        });

        // Record response time
        if (!this.metrics.responseTime.has(service)) {
            this.metrics.responseTime.set(service, []);
        }
        this.metrics.responseTime.get(service).push({ timestamp, responseTime });

        // Record errors
        if (statusCode >= 400) {
            this.errorCount++;
            if (!this.metrics.errors.has(key)) {
                this.metrics.errors.set(key, []);
            }
            this.metrics.errors.get(key).push({
                timestamp,
                statusCode,
                responseTime
            });
        }

        // Clean old metrics (keep last 24 hours)
        this.cleanOldMetrics();
    }

    /**
     * Record custom business metric
     */
    recordBusinessMetric(name, value, unit = 'count') {
        const timestamp = Date.now();
        const key = `business:${name}`;
        
        if (!this.metrics.systemMetrics.has(key)) {
            this.metrics.systemMetrics.set(key, []);
        }
        
        this.metrics.systemMetrics.get(key).push({
            timestamp,
            value,
            unit
        });
    }

    /**
     * Get service-specific metrics
     */
    async getServiceMetrics(timeframe) {
        const cutoff = this.getTimeframeCutoff(timeframe);
        const serviceMetrics = {};

        // Analyze request metrics by service
        for (const [key, requests] of this.metrics.requests.entries()) {
            const [service, endpoint] = key.split(':');
            
            if (!serviceMetrics[service]) {
                serviceMetrics[service] = {
                    totalRequests: 0,
                    successfulRequests: 0,
                    failedRequests: 0,
                    avgResponseTime: 0,
                    maxResponseTime: 0,
                    minResponseTime: Infinity,
                    endpoints: {}
                };
            }

            const recentRequests = requests.filter(req => req.timestamp >= cutoff);
            const successfulRequests = recentRequests.filter(req => req.success);
            const responseTimes = recentRequests.map(req => req.responseTime);

            serviceMetrics[service].totalRequests += recentRequests.length;
            serviceMetrics[service].successfulRequests += successfulRequests.length;
            serviceMetrics[service].failedRequests += (recentRequests.length - successfulRequests.length);

            if (responseTimes.length > 0) {
                const avgTime = responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length;
                serviceMetrics[service].avgResponseTime = avgTime;
                serviceMetrics[service].maxResponseTime = Math.max(serviceMetrics[service].maxResponseTime, Math.max(...responseTimes));
                serviceMetrics[service].minResponseTime = Math.min(serviceMetrics[service].minResponseTime, Math.min(...responseTimes));
            }

            // Endpoint specific metrics
            serviceMetrics[service].endpoints[endpoint] = {
                requests: recentRequests.length,
                successRate: recentRequests.length > 0 ? (successfulRequests.length / recentRequests.length * 100) : 0,
                avgResponseTime: responseTimes.length > 0 ? responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length : 0
            };
        }

        // Calculate success rates
        Object.keys(serviceMetrics).forEach(service => {
            const metrics = serviceMetrics[service];
            metrics.successRate = metrics.totalRequests > 0 ? (metrics.successfulRequests / metrics.totalRequests * 100) : 0;
            metrics.errorRate = 100 - metrics.successRate;
            
            if (metrics.minResponseTime === Infinity) {
                metrics.minResponseTime = 0;
            }
        });

        return serviceMetrics;
    }

    /**
     * Get system health metrics
     */
    async getSystemHealth() {
        const memoryUsage = process.memoryUsage();
        const cpuUsage = process.cpuUsage();
        
        return {
            memory: {
                used: memoryUsage.heapUsed,
                total: memoryUsage.heapTotal,
                external: memoryUsage.external,
                rss: memoryUsage.rss,
                usagePercent: (memoryUsage.heapUsed / memoryUsage.heapTotal * 100)
            },
            cpu: {
                user: cpuUsage.user,
                system: cpuUsage.system,
                loadAverage: os.loadavg()
            },
            system: {
                uptime: os.uptime(),
                platform: os.platform(),
                arch: os.arch(),
                nodeVersion: process.version,
                totalMemory: os.totalmem(),
                freeMemory: os.freemem()
            },
            process: {
                pid: process.pid,
                uptime: process.uptime(),
                version: process.version
            },
            eventLoop: {
                lag: this.measureEventLoopLag()
            }
        };
    }

    /**
     * Get error analysis
     */
    async getErrorAnalysis(timeframe) {
        const cutoff = this.getTimeframeCutoff(timeframe);
        const errorAnalysis = {
            totalErrors: 0,
            errorTypes: {},
            errorsByService: {},
            errorTrends: [],
            topErrors: []
        };

        // Analyze errors by type and service
        for (const [key, errors] of this.metrics.errors.entries()) {
            const [service, endpoint] = key.split(':');
            const recentErrors = errors.filter(err => err.timestamp >= cutoff);
            
            errorAnalysis.totalErrors += recentErrors.length;
            
            if (!errorAnalysis.errorsByService[service]) {
                errorAnalysis.errorsByService[service] = 0;
            }
            errorAnalysis.errorsByService[service] += recentErrors.length;

            recentErrors.forEach(error => {
                const statusCode = error.statusCode.toString();
                errorAnalysis.errorTypes[statusCode] = (errorAnalysis.errorTypes[statusCode] || 0) + 1;
            });

            if (recentErrors.length > 0) {
                errorAnalysis.topErrors.push({
                    service,
                    endpoint,
                    count: recentErrors.length,
                    lastOccurred: new Date(Math.max(...recentErrors.map(e => e.timestamp))).toISOString(),
                    avgResponseTime: recentErrors.reduce((sum, e) => sum + e.responseTime, 0) / recentErrors.length
                });
            }
        }

        // Sort top errors by count
        errorAnalysis.topErrors.sort((a, b) => b.count - a.count);
        errorAnalysis.topErrors = errorAnalysis.topErrors.slice(0, 10);

        // Calculate error trends (hourly)
        const hourlyErrors = {};
        for (const [key, errors] of this.metrics.errors.entries()) {
            errors.filter(err => err.timestamp >= cutoff).forEach(error => {
                const hour = moment(error.timestamp).format('YYYY-MM-DD HH:00');
                hourlyErrors[hour] = (hourlyErrors[hour] || 0) + 1;
            });
        }

        errorAnalysis.errorTrends = Object.entries(hourlyErrors)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([hour, count]) => ({ hour, count }));

        return errorAnalysis;
    }

    /**
     * Get performance trends
     */
    async getPerformanceTrends(timeframe) {
        const cutoff = this.getTimeframeCutoff(timeframe);
        const trends = {
            responseTime: [],
            requestVolume: [],
            errorRate: []
        };

        // Response time trends (by hour)
        const hourlyResponseTimes = {};
        const hourlyRequests = {};
        const hourlyErrors = {};

        for (const [service, responseTimes] of this.metrics.responseTime.entries()) {
            responseTimes.filter(rt => rt.timestamp >= cutoff).forEach(rt => {
                const hour = moment(rt.timestamp).format('YYYY-MM-DD HH:00');
                if (!hourlyResponseTimes[hour]) {
                    hourlyResponseTimes[hour] = [];
                }
                hourlyResponseTimes[hour].push(rt.responseTime);
            });
        }

        for (const [key, requests] of this.metrics.requests.entries()) {
            requests.filter(req => req.timestamp >= cutoff).forEach(req => {
                const hour = moment(req.timestamp).format('YYYY-MM-DD HH:00');
                hourlyRequests[hour] = (hourlyRequests[hour] || 0) + 1;
                if (!req.success) {
                    hourlyErrors[hour] = (hourlyErrors[hour] || 0) + 1;
                }
            });
        }

        // Build trends
        const hours = new Set([
            ...Object.keys(hourlyResponseTimes),
            ...Object.keys(hourlyRequests),
            ...Object.keys(hourlyErrors)
        ]);

        Array.from(hours).sort().forEach(hour => {
            // Average response time
            const responseTimes = hourlyResponseTimes[hour] || [];
            const avgResponseTime = responseTimes.length > 0 ? 
                responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length : 0;

            trends.responseTime.push({ hour, avgResponseTime });

            // Request volume
            const requestCount = hourlyRequests[hour] || 0;
            trends.requestVolume.push({ hour, requestCount });

            // Error rate
            const errorCount = hourlyErrors[hour] || 0;
            const errorRate = requestCount > 0 ? (errorCount / requestCount * 100) : 0;
            trends.errorRate.push({ hour, errorRate });
        });

        return trends;
    }

    /**
     * Generate performance alerts
     */
    generateAlerts() {
        const alerts = [];
        const now = Date.now();
        const last5Minutes = now - (5 * 60 * 1000);

        // High error rate alert
        const recentErrors = Array.from(this.metrics.errors.values())
            .flat()
            .filter(error => error.timestamp >= last5Minutes);

        const recentRequests = Array.from(this.metrics.requests.values())
            .flat()
            .filter(req => req.timestamp >= last5Minutes);

        if (recentRequests.length > 10) {
            const errorRate = (recentErrors.length / recentRequests.length) * 100;
            if (errorRate > 10) {
                alerts.push({
                    level: 'critical',
                    type: 'high_error_rate',
                    message: `High error rate detected: ${errorRate.toFixed(1)}% in last 5 minutes`,
                    value: errorRate,
                    threshold: 10
                });
            }
        }

        // High response time alert
        const recentResponseTimes = Array.from(this.metrics.responseTime.values())
            .flat()
            .filter(rt => rt.timestamp >= last5Minutes)
            .map(rt => rt.responseTime);

        if (recentResponseTimes.length > 0) {
            const avgResponseTime = recentResponseTimes.reduce((sum, time) => sum + time, 0) / recentResponseTimes.length;
            if (avgResponseTime > 5000) { // 5 seconds
                alerts.push({
                    level: 'warning',
                    type: 'slow_response_time',
                    message: `Slow response time detected: ${avgResponseTime.toFixed(0)}ms average in last 5 minutes`,
                    value: avgResponseTime,
                    threshold: 5000
                });
            }
        }

        // Memory usage alert
        const memoryUsage = process.memoryUsage();
        const memoryPercent = (memoryUsage.heapUsed / memoryUsage.heapTotal) * 100;
        if (memoryPercent > 85) {
            alerts.push({
                level: 'warning',
                type: 'high_memory_usage',
                message: `High memory usage: ${memoryPercent.toFixed(1)}%`,
                value: memoryPercent,
                threshold: 85
            });
        }

        return alerts;
    }

    /**
     * Start system monitoring
     */
    startSystemMonitoring() {
        setInterval(() => {
            const memoryUsage = process.memoryUsage();
            const cpuUsage = process.cpuUsage();
            
            this.recordBusinessMetric('memory_usage', memoryUsage.heapUsed, 'bytes');
            this.recordBusinessMetric('cpu_usage_user', cpuUsage.user, 'microseconds');
            this.recordBusinessMetric('cpu_usage_system', cpuUsage.system, 'microseconds');
            
        }, 60000); // Every minute
    }

    /**
     * Export metrics for external monitoring systems
     */
    async exportMetrics(format = 'json') {
        const metrics = await this.getPerformanceMetrics('1h');
        
        switch (format) {
            case 'prometheus':
                return this.formatPrometheusMetrics(metrics);
            case 'json':
            default:
                return JSON.stringify(metrics, null, 2);
        }
    }

    /**
     * Format metrics for Prometheus
     */
    formatPrometheusMetrics(metrics) {
        let output = '';
        
        // Request metrics
        output += `# HELP http_requests_total Total number of HTTP requests\n`;
        output += `# TYPE http_requests_total counter\n`;
        output += `http_requests_total ${metrics.overview.requestCount}\n\n`;
        
        // Error metrics
        output += `# HELP http_errors_total Total number of HTTP errors\n`;
        output += `# TYPE http_errors_total counter\n`;
        output += `http_errors_total ${metrics.overview.errorCount}\n\n`;
        
        // Response time
        output += `# HELP http_response_time_ms Average response time in milliseconds\n`;
        output += `# TYPE http_response_time_ms gauge\n`;
        output += `http_response_time_ms ${metrics.overview.avgResponseTime}\n\n`;
        
        // Memory usage
        output += `# HELP memory_usage_bytes Memory usage in bytes\n`;
        output += `# TYPE memory_usage_bytes gauge\n`;
        output += `memory_usage_bytes ${metrics.system.memory.used}\n\n`;
        
        return output;
    }

    /**
     * Helper methods
     */
    getUptime() {
        return Date.now() - this.startTime;
    }

    getAverageResponseTime() {
        const allResponseTimes = Array.from(this.metrics.responseTime.values()).flat();
        if (allResponseTimes.length === 0) return 0;
        
        const recentResponseTimes = allResponseTimes
            .filter(rt => rt.timestamp >= Date.now() - (60 * 60 * 1000)) // Last hour
            .map(rt => rt.responseTime);
            
        return recentResponseTimes.length > 0 ? 
            recentResponseTimes.reduce((sum, time) => sum + time, 0) / recentResponseTimes.length : 0;
    }

    measureEventLoopLag() {
        const start = process.hrtime.bigint();
        return setImmediate(() => {
            const lag = Number(process.hrtime.bigint() - start) / 1000000; // Convert to milliseconds
            return lag;
        });
    }

    getTimeframeCutoff(timeframe) {
        const now = Date.now();
        switch (timeframe) {
            case '5m': return now - (5 * 60 * 1000);
            case '15m': return now - (15 * 60 * 1000);
            case '1h': return now - (60 * 60 * 1000);
            case '6h': return now - (6 * 60 * 60 * 1000);
            case '24h': return now - (24 * 60 * 60 * 1000);
            default: return now - (60 * 60 * 1000); // 1 hour default
        }
    }

    cleanOldMetrics() {
        const cutoff = Date.now() - (24 * 60 * 60 * 1000); // 24 hours
        
        // Clean request metrics
        for (const [key, requests] of this.metrics.requests.entries()) {
            this.metrics.requests.set(key, requests.filter(req => req.timestamp >= cutoff));
        }
        
        // Clean error metrics
        for (const [key, errors] of this.metrics.errors.entries()) {
            this.metrics.errors.set(key, errors.filter(err => err.timestamp >= cutoff));
        }
        
        // Clean response time metrics
        for (const [service, responseTimes] of this.metrics.responseTime.entries()) {
            this.metrics.responseTime.set(service, responseTimes.filter(rt => rt.timestamp >= cutoff));
        }
        
        // Clean system metrics
        for (const [key, metrics] of this.metrics.systemMetrics.entries()) {
            this.metrics.systemMetrics.set(key, metrics.filter(metric => metric.timestamp >= cutoff));
        }
    }

    /**
     * Health check endpoint
     */
    async healthCheck() {
        const health = {
            status: 'healthy',
            timestamp: new Date().toISOString(),
            uptime: this.getUptime(),
            version: process.env.npm_package_version || '1.0.0'
        };

        try {
            // Check data directory accessibility
            await fs.access(this.dataPath);
            
            // Check memory usage
            const memoryUsage = process.memoryUsage();
            const memoryPercent = (memoryUsage.heapUsed / memoryUsage.heapTotal) * 100;
            
            if (memoryPercent > 90) {
                health.status = 'degraded';
                health.warnings = ['High memory usage'];
            }
            
            // Check error rate
            const recentErrors = Array.from(this.metrics.errors.values()).flat()
                .filter(error => error.timestamp >= Date.now() - (5 * 60 * 1000));
            const recentRequests = Array.from(this.metrics.requests.values()).flat()
                .filter(req => req.timestamp >= Date.now() - (5 * 60 * 1000));
                
            if (recentRequests.length > 0) {
                const errorRate = (recentErrors.length / recentRequests.length) * 100;
                if (errorRate > 20) {
                    health.status = 'unhealthy';
                    health.errors = ['High error rate'];
                }
            }
            
        } catch (error) {
            health.status = 'unhealthy';
            health.errors = [error.message];
        }

        return health;
    }
}

module.exports = PerformanceMonitor;