const winston = require('winston');
const moment = require('moment');
const crypto = require('crypto');
const axios = require('axios');
const cheerio = require('cheerio');
const { TrackingRepository } = require('../../../shared/json-store/src/repositories');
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

class OrderTracker {
    constructor() {
        // Configuration
        this.config = {
            trackingCheckInterval: parseInt(process.env.TRACKING_CHECK_INTERVAL) || 3600000, // 1 hour
            maxTrackingAttempts: parseInt(process.env.MAX_TRACKING_ATTEMPTS) || 10,
            trackingTimeout: parseInt(process.env.TRACKING_TIMEOUT) || 30000,
            enableAutoUpdate: process.env.ENABLE_AUTO_TRACKING_UPDATE !== 'false'
        };
        
        // Tracking providers and their APIs
        this.trackingProviders = {
            aliexpress: {
                name: 'AliExpress',
                baseUrl: 'https://global.cainiao.com/detail.htm?mailNoList=',
                apiUrl: 'https://global.cainiao.com/global/detail.json',
                trackingRegex: /^[A-Z]{2}[0-9]{9}[A-Z]{2}$/
            },
            cainiao: {
                name: 'Cainiao',
                baseUrl: 'https://global.cainiao.com/detail.htm?mailNoList=',
                apiUrl: 'https://global.cainiao.com/global/detail.json',
                trackingRegex: /^[A-Z]{2}[0-9]{9}[A-Z]{2}$/
            },
            chinapost: {
                name: 'China Post',
                baseUrl: 'http://www.chinapost.com.cn/n/service/zx/yjcx/',
                trackingRegex: /^[A-Z]{2}[0-9]{9}[A-Z]{2}$/
            },
            dhl: {
                name: 'DHL',
                apiUrl: 'https://api-eu.dhl.com/track/shipments',
                trackingRegex: /^[0-9]{10,11}$/
            },
            fedex: {
                name: 'FedEx',
                apiUrl: 'https://www.fedex.com/trackingCal/track',
                trackingRegex: /^[0-9]{12,14}$/
            }
        };
        
        // Tracking status mapping
        this.statusMapping = {
            // AliExpress/Cainiao statuses
            'order_created': 'processing',
            'package_picked_up': 'picked_up',
            'departed_country_of_origin': 'in_transit',
            'arrived_destination_country': 'in_transit',
            'out_for_delivery': 'out_for_delivery',
            'delivered': 'delivered',
            'delivery_failed': 'delivery_failed',
            'returned_to_sender': 'returned',
            
            // Standard statuses
            'processing': 'processing',
            'shipped': 'in_transit',
            'in_transit': 'in_transit',
            'out_for_delivery': 'out_for_delivery',
            'delivered': 'delivered',
            'failed': 'delivery_failed',
            'returned': 'returned',
            'cancelled': 'cancelled'
        };
        
        // Statistics
        this.stats = {
            totalTrackings: 0,
            activeTrackings: 0,
            deliveredOrders: 0,
            failedDeliveries: 0,
            averageDeliveryTime: 0,
            lastUpdate: null,
            successfulUpdates: 0,
            failedUpdates: 0
        };
        
        // Active tracking sessions
        this.activeTracking = new Map();
        this.trackingQueue = [];
        
        // Initialize repositories
        this.trackingRepo = new TrackingRepository();
        this.trackingHistoryRepo = new JsonStore('data/tracking_history.json');
        this.trackingEventsRepo = new JsonStore('data/tracking_events.json');
    }
    
    async initialize() {
        try {
            logger.info('🚀 Initializing Order Tracker');
            
            // Load existing tracking records
            await this._loadActiveTrackings();
            
            // Start automatic tracking updates if enabled
            if (this.config.enableAutoUpdate) {
                this._startTrackingUpdates();
            }
            
            logger.info('✅ Order Tracker initialized successfully');
            
        } catch (error) {
            logger.error('❌ Order Tracker initialization failed:', error.message);
            throw error;
        }
    }
    
    async createTrackingRecord(trackingData) {
        try {
            logger.info(`📋 Creating tracking record: ${trackingData.trackingNumber}`);
            
            // Validate tracking data
            this._validateTrackingData(trackingData);
            
            // Determine carrier from tracking number format
            const carrier = this._detectCarrier(trackingData.trackingNumber);
            
            // Create tracking record
            const trackingRecord = {
                id: this._generateTrackingId(),
                fulfillmentId: trackingData.fulfillmentId,
                orderNumber: trackingData.orderNumber,
                trackingNumber: trackingData.trackingNumber,
                carrier: carrier || trackingData.carrier || 'unknown',
                status: 'processing',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                lastChecked: null,
                checkCount: 0,
                isActive: true,
                events: []
            };
            
            // Save tracking record
            await this.trackingRepo.create(trackingRecord);
            
            // Add to active tracking
            this.activeTracking.set(trackingRecord.trackingNumber, trackingRecord);
            
            // Create initial tracking event
            await this._createTrackingEvent(trackingRecord.trackingNumber, 'tracking_created', 'Tracking record created');
            
            // Update stats
            this.stats.totalTrackings++;
            this.stats.activeTrackings = this.activeTracking.size;
            
            logger.info(`✅ Tracking record created: ${trackingRecord.trackingNumber}`);
            
            return trackingRecord;
            
        } catch (error) {
            logger.error('❌ Failed to create tracking record:', error.message);
            throw error;
        }
    }
    
    async updateTrackingStatus(updateData) {
        try {
            logger.info(`🔄 Updating tracking status: ${updateData.fulfillmentId}`);
            
            const tracking = await this.trackingRepo.findOne({ fulfillmentId: updateData.fulfillmentId });
            if (!tracking) {
                throw new Error('Tracking record not found');
            }
            
            // Update tracking record
            const updates = {
                updatedAt: new Date().toISOString()
            };
            
            if (updateData.status) {
                updates.status = this._normalizeStatus(updateData.status);
            }
            
            if (updateData.trackingNumber && updateData.trackingNumber !== tracking.trackingNumber) {
                updates.trackingNumber = updateData.trackingNumber;
                
                // Update active tracking map
                this.activeTracking.delete(tracking.trackingNumber);
                this.activeTracking.set(updateData.trackingNumber, { ...tracking, ...updates });
            }
            
            await this.trackingRepo.update(tracking.id, updates);
            
            // Create tracking event
            await this._createTrackingEvent(
                tracking.trackingNumber,
                'status_updated',
                updateData.notes || `Status updated to: ${updates.status}`
            );
            
            logger.info(`✅ Tracking status updated: ${tracking.trackingNumber}`);
            
            return { ...tracking, ...updates };
            
        } catch (error) {
            logger.error('❌ Failed to update tracking status:', error.message);
            throw error;
        }
    }
    
    async getTrackingInfo(trackingNumber) {
        try {
            // Get from database first
            const tracking = await this.trackingRepo.findOne({ trackingNumber: trackingNumber });
            if (!tracking) {
                return null;
            }
            
            // Get recent events
            const events = await this.trackingEventsRepo.find(
                { trackingNumber: trackingNumber },
                { sort: { timestamp: -1 }, limit: 50 }
            );
            
            // Get latest tracking information from carrier if possible
            let liveTracking = null;
            try {
                liveTracking = await this._fetchLiveTrackingInfo(trackingNumber, tracking.carrier);
            } catch (fetchError) {
                logger.warning(`⚠️ Failed to fetch live tracking for ${trackingNumber}:`, fetchError.message);
            }
            
            return {
                ...tracking,
                events: events,
                liveTracking: liveTracking,
                lastFetched: new Date().toISOString()
            };
            
        } catch (error) {
            logger.error('❌ Failed to get tracking info:', error.message);
            throw error;
        }
    }
    
    async _fetchLiveTrackingInfo(trackingNumber, carrier) {
        try {
            const provider = this.trackingProviders[carrier.toLowerCase()];
            if (!provider) {
                throw new Error(`No tracking provider configured for carrier: ${carrier}`);
            }
            
            logger.info(`🔍 Fetching live tracking for ${trackingNumber} via ${provider.name}`);
            
            let trackingInfo = null;
            
            if (carrier.toLowerCase() === 'aliexpress' || carrier.toLowerCase() === 'cainiao') {
                trackingInfo = await this._fetchCainiaoTracking(trackingNumber);
            } else if (provider.apiUrl) {
                trackingInfo = await this._fetchGenericTracking(trackingNumber, provider);
            } else {
                trackingInfo = await this._scrapeTrackingInfo(trackingNumber, provider);
            }
            
            return trackingInfo;
            
        } catch (error) {
            logger.error(`❌ Live tracking fetch failed for ${trackingNumber}:`, error.message);
            throw error;
        }
    }
    
    async _fetchCainiaoTracking(trackingNumber) {
        try {
            const apiUrl = `https://global.cainiao.com/global/detail.json?mailNos=${trackingNumber}&lang=en`;
            
            const response = await axios.get(apiUrl, {
                timeout: this.config.trackingTimeout,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'application/json',
                    'Referer': 'https://global.cainiao.com/'
                }
            });
            
            if (response.data && response.data.module && response.data.module.length > 0) {
                const trackingData = response.data.module[0];
                
                const events = (trackingData.detailList || []).map(event => ({
                    timestamp: event.time,
                    location: event.standerdDesc || event.desc,
                    description: event.desc,
                    status: this._mapCainiaoStatus(event.status)
                }));
                
                return {
                    trackingNumber: trackingNumber,
                    carrier: 'Cainiao',
                    currentStatus: this._mapCainiaoStatus(trackingData.status),
                    lastUpdate: trackingData.lastUpdate,
                    events: events.reverse(), // Show oldest first
                    rawData: trackingData
                };
            }
            
            throw new Error('No tracking data found');
            
        } catch (error) {
            logger.error('Cainiao tracking fetch failed:', error.message);
            throw error;
        }
    }
    
    async _fetchGenericTracking(trackingNumber, provider) {
        try {
            // Generic API-based tracking (for DHL, FedEx, etc.)
            const response = await axios.get(provider.apiUrl, {
                params: {
                    trackingNumber: trackingNumber
                },
                timeout: this.config.trackingTimeout,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            });
            
            // This would need to be customized for each carrier's API format
            return {
                trackingNumber: trackingNumber,
                carrier: provider.name,
                currentStatus: 'unknown',
                events: [],
                rawData: response.data
            };
            
        } catch (error) {
            logger.error(`Generic tracking fetch failed for ${provider.name}:`, error.message);
            throw error;
        }
    }
    
    async _scrapeTrackingInfo(trackingNumber, provider) {
        try {
            // Web scraping based tracking
            const trackingUrl = `${provider.baseUrl}${trackingNumber}`;
            
            const response = await axios.get(trackingUrl, {
                timeout: this.config.trackingTimeout,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            });
            
            const $ = cheerio.load(response.data);
            
            // Extract tracking information (this would need to be customized per provider)
            const events = [];
            $('.tracking-event, .track-item').each((index, element) => {
                const $el = $(element);
                const timestamp = $el.find('.date, .time').text().trim();
                const location = $el.find('.location').text().trim();
                const description = $el.find('.description, .status').text().trim();
                
                if (timestamp && description) {
                    events.push({
                        timestamp: timestamp,
                        location: location,
                        description: description,
                        status: 'unknown'
                    });
                }
            });
            
            return {
                trackingNumber: trackingNumber,
                carrier: provider.name,
                currentStatus: 'unknown',
                events: events,
                rawData: response.data
            };
            
        } catch (error) {
            logger.error(`Scraping tracking fetch failed for ${provider.name}:`, error.message);
            throw error;
        }
    }
    
    _mapCainiaoStatus(status) {
        const statusMap = {
            'ACCEPT': 'processing',
            'TRANSPORT': 'in_transit',
            'DELIVERY': 'out_for_delivery',
            'SUCCESS': 'delivered',
            'FAILED': 'delivery_failed'
        };
        
        return statusMap[status] || 'unknown';
    }
    
    _detectCarrier(trackingNumber) {
        for (const [carrierId, provider] of Object.entries(this.trackingProviders)) {
            if (provider.trackingRegex && provider.trackingRegex.test(trackingNumber)) {
                return carrierId;
            }
        }
        return null;
    }
    
    _normalizeStatus(status) {
        const normalized = status.toLowerCase().trim();
        return this.statusMapping[normalized] || normalized;
    }
    
    _validateTrackingData(data) {
        if (!data.trackingNumber) throw new Error('Tracking number is required');
        if (!data.fulfillmentId) throw new Error('Fulfillment ID is required');
        if (!data.orderNumber) throw new Error('Order number is required');
    }
    
    async _createTrackingEvent(trackingNumber, eventType, description) {
        try {
            await this.trackingEventsRepo.create({
                id: this._generateEventId(),
                trackingNumber: trackingNumber,
                eventType: eventType,
                description: description,
                timestamp: new Date().toISOString()
            });
        } catch (error) {
            logger.error('Failed to create tracking event:', error.message);
        }
    }
    
    async _loadActiveTrackings() {
        try {
            const activeTrackings = await this.trackingRepo.find({ isActive: true });
            
            for (const tracking of activeTrackings) {
                this.activeTracking.set(tracking.trackingNumber, tracking);
            }
            
            this.stats.activeTrackings = this.activeTracking.size;
            logger.info(`📋 Loaded ${activeTrackings.length} active tracking records`);
            
        } catch (error) {
            logger.error('Failed to load active trackings:', error.message);
        }
    }
    
    _startTrackingUpdates() {
        logger.info('⏰ Starting automatic tracking updates');
        
        setInterval(async () => {
            try {
                await this._updateAllActiveTrackings();
            } catch (error) {
                logger.error('Automatic tracking update failed:', error.message);
            }
        }, this.config.trackingCheckInterval);
    }
    
    async _updateAllActiveTrackings() {
        try {
            logger.info(`🔄 Updating ${this.activeTracking.size} active trackings`);
            
            let updateCount = 0;
            let errorCount = 0;
            
            for (const [trackingNumber, tracking] of this.activeTracking) {
                try {
                    // Skip if recently checked (within last hour)
                    if (tracking.lastChecked) {
                        const lastChecked = moment(tracking.lastChecked);
                        const hoursSinceCheck = moment().diff(lastChecked, 'hours');
                        if (hoursSinceCheck < 1) {
                            continue;
                        }
                    }
                    
                    // Fetch latest tracking info
                    const liveTracking = await this._fetchLiveTrackingInfo(trackingNumber, tracking.carrier);
                    
                    // Update if status changed
                    if (liveTracking.currentStatus !== tracking.status) {
                        await this.trackingRepo.update(tracking.id, {
                            status: liveTracking.currentStatus,
                            lastChecked: new Date().toISOString(),
                            checkCount: (tracking.checkCount || 0) + 1,
                            updatedAt: new Date().toISOString()
                        });
                        
                        await this._createTrackingEvent(
                            trackingNumber,
                            'status_updated',
                            `Status automatically updated to: ${liveTracking.currentStatus}`
                        );
                        
                        updateCount++;
                    }
                    
                    // Mark as inactive if delivered or failed
                    if (['delivered', 'delivery_failed', 'returned', 'cancelled'].includes(liveTracking.currentStatus)) {
                        await this.trackingRepo.update(tracking.id, { isActive: false });
                        this.activeTracking.delete(trackingNumber);
                        
                        if (liveTracking.currentStatus === 'delivered') {
                            this.stats.deliveredOrders++;
                        } else {
                            this.stats.failedDeliveries++;
                        }
                    }
                    
                    // Add delay to avoid rate limiting
                    await this._delay(2000);
                    
                } catch (trackingError) {
                    errorCount++;
                    logger.warning(`⚠️ Failed to update tracking ${trackingNumber}:`, trackingError.message);
                }
            }
            
            // Update stats
            this.stats.successfulUpdates += updateCount;
            this.stats.failedUpdates += errorCount;
            this.stats.lastUpdate = new Date().toISOString();
            this.stats.activeTrackings = this.activeTracking.size;
            
            logger.info(`✅ Tracking update complete: ${updateCount} updated, ${errorCount} errors`);
            
        } catch (error) {
            logger.error('Bulk tracking update failed:', error.message);
        }
    }
    
    // Public API methods
    async getTrackingHistory(filters = {}, limit = 100) {
        const query = {};
        
        if (filters.status) query.status = filters.status;
        if (filters.carrier) query.carrier = filters.carrier;
        if (filters.startDate) query.createdAt = { $gte: filters.startDate };
        if (filters.endDate) {
            query.createdAt = query.createdAt || {};
            query.createdAt.$lte = filters.endDate;
        }
        
        return await this.trackingRepo.find(query, {
            sort: { createdAt: -1 },
            limit: limit
        });
    }
    
    async getActiveTrackings() {
        return Array.from(this.activeTracking.values());
    }
    
    async getTrackingsByStatus(status) {
        return await this.trackingRepo.find({ status: status });
    }
    
    async getStats() {
        return {
            ...this.stats,
            totalProviders: Object.keys(this.trackingProviders).length,
            supportedCarriers: Object.keys(this.trackingProviders)
        };
    }
    
    async getHealth() {
        return {
            status: 'healthy',
            activeTrackings: this.activeTracking.size,
            autoUpdateEnabled: this.config.enableAutoUpdate,
            stats: this.stats
        };
    }
    
    async shutdown() {
        try {
            logger.info('🛑 Shutting down Order Tracker');
            
            // Stop automatic updates (intervals will be cleared by Node.js)
            
            logger.info('✅ Order Tracker shutdown complete');
            
        } catch (error) {
            logger.error('❌ Order Tracker shutdown error:', error.message);
        }
    }
    
    async _delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
    
    _generateTrackingId() {
        return `track_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    
    _generateEventId() {
        return `evt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
}

module.exports = OrderTracker;