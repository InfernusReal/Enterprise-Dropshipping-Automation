# 🚀 Fulfillment Engine Service

**Automated AliExpress purchasing and order fulfillment system for dropshipping operations.**

## Overview

The Fulfillment Engine is the core automation service that handles the complete order fulfillment workflow - from receiving order notifications to automated AliExpress purchasing, tracking management, and inventory synchronization. This service operates 24/7 to ensure seamless order processing without manual intervention.

## 📋 Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [API Endpoints](#api-endpoints)
- [Core Modules](#core-modules)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [Automation Workflow](#automation-workflow)
- [Error Handling](#error-handling)
- [Monitoring](#monitoring)
- [Troubleshooting](#troubleshooting)

## ✨ Features

### **Automated Order Processing**
- 🔄 **Real-time Order Detection**: Instant processing of incoming orders from order-intake service
- 🤖 **Automated AliExpress Purchasing**: Puppeteer-powered purchasing automation with stealth browsing
- 📦 **Multi-supplier Support**: Handle orders from multiple AliExpress suppliers simultaneously
- 🔄 **Retry Logic**: Intelligent retry mechanisms for failed purchases with exponential backoff
- 🛡️ **Fraud Prevention**: Integration with fraud detection before processing orders

### **Advanced Purchasing Automation**
- 🏪 **Smart Product Selection**: Automatic product variant selection (size, color, quantity)
- 💳 **Payment Processing**: Multiple payment method support with automatic fallback
- 🎭 **Stealth Browsing**: Anti-detection measures including proxy rotation and user-agent randomization
- 📋 **Cart Management**: Intelligent cart handling with duplicate detection
- ✅ **Order Confirmation**: Automatic order confirmation and tracking number extraction

### **Comprehensive Tracking System**
- 📊 **Multi-carrier Support**: Integration with Cainiao, AliExpress Standard, DHL, FedEx, and more
- 🔄 **Real-time Updates**: Automatic tracking status updates every 4 hours
- 📧 **Customer Notifications**: Automated email notifications for shipping updates
- 📈 **Delivery Analytics**: Performance tracking for suppliers and shipping methods
- 🚨 **Delay Alerts**: Automatic alerts for delayed shipments

### **Intelligent Inventory Management**
- 📊 **Real-time Stock Monitoring**: Continuous inventory level tracking
- 🔄 **Automatic Synchronization**: Sync inventory across all sales channels
- ⚠️ **Low Stock Alerts**: Proactive notifications when inventory runs low
- 🛑 **Auto-pause Listings**: Automatically pause out-of-stock products
- 📈 **Demand Forecasting**: Predict future inventory needs based on sales patterns

### **Enterprise Integration**
- 🚌 **Event-driven Architecture**: Full integration with shared event bus
- 🔄 **Queue Management**: Robust job queue with priority handling
- 📊 **Performance Monitoring**: Comprehensive metrics and health monitoring
- 🔐 **Secure Data Handling**: Encrypted data storage and secure API communication
- 📝 **Audit Logging**: Complete audit trail for all fulfillment activities

## 🏗️ Architecture

```
fulfillment-engine/
├── src/
│   ├── index.js                    # Main API server and service orchestration
│   ├── FulfillmentOrchestrator.js  # Core workflow management and job queue
│   ├── AliExpressPurchaser.js      # Automated purchasing with Puppeteer
│   ├── OrderTracker.js             # Multi-carrier tracking and updates
│   ├── InventoryManager.js         # Stock management and synchronization
│   └── EventIntegration.js         # Event bus integration and messaging
├── package.json                    # Dependencies and service configuration
└── README.md                       # This documentation
```

### **Service Dependencies**
- **order-intake**: Receives order notifications for processing
- **catalog-scraper**: Product information and supplier details
- **shared/event-bus**: Event-driven communication
- **shared/json-store**: Encrypted data persistence
- **analytics-api**: Performance metrics and reporting

## 📡 API Endpoints

### **Order Management**
```javascript
POST   /api/fulfillment/orders          # Submit new order for fulfillment
GET    /api/fulfillment/orders/:orderId # Get order fulfillment status
PUT    /api/fulfillment/orders/:orderId # Update order details
DELETE /api/fulfillment/orders/:orderId # Cancel order fulfillment
```

### **Tracking Management**
```javascript
GET    /api/fulfillment/tracking/:orderId        # Get tracking information
POST   /api/fulfillment/tracking/:orderId/update # Force tracking update
GET    /api/fulfillment/tracking/status/:status  # Get orders by tracking status
```

### **Inventory Management**
```javascript
GET    /api/fulfillment/inventory                # Get inventory levels
POST   /api/fulfillment/inventory/sync           # Force inventory synchronization
GET    /api/fulfillment/inventory/alerts         # Get low stock alerts
PUT    /api/fulfillment/inventory/:productId     # Update product inventory
```

### **Supplier Management**
```javascript
GET    /api/fulfillment/suppliers               # Get supplier performance
GET    /api/fulfillment/suppliers/:id/orders   # Get orders by supplier
GET    /api/fulfillment/suppliers/:id/metrics  # Get supplier metrics
```

### **Queue Management**
```javascript
GET    /api/fulfillment/queue/status           # Get queue status
GET    /api/fulfillment/queue/jobs             # Get active jobs
POST   /api/fulfillment/queue/retry/:jobId     # Retry failed job
DELETE /api/fulfillment/queue/jobs/:jobId      # Cancel job
```

### **Health and Monitoring**
```javascript
GET    /api/fulfillment/health                 # Service health check
GET    /api/fulfillment/metrics                # Performance metrics
GET    /api/fulfillment/stats                  # Fulfillment statistics
```

## 🧩 Core Modules

### **1. FulfillmentOrchestrator.js**
**Main workflow coordination and job queue management**

```javascript
const orchestrator = new FulfillmentOrchestrator({
    maxConcurrentOrders: 5,
    retryAttempts: 3,
    retryDelay: 60000
});

// Process new order
await orchestrator.processOrder(orderData);

// Get queue status
const status = await orchestrator.getQueueStatus();
```

**Key Features:**
- Priority-based job queue with configurable concurrency
- Intelligent retry logic with exponential backoff
- Order status tracking through complete fulfillment lifecycle
- Resource management to prevent supplier overload
- Comprehensive error handling and recovery

### **2. AliExpressPurchaser.js**
**Automated AliExpress purchasing with stealth capabilities**

```javascript
const purchaser = new AliExpressPurchaser({
    headless: true,
    proxyPool: ['proxy1:port', 'proxy2:port'],
    userAgents: ['agent1', 'agent2'],
    maxRetries: 3
});

// Purchase product automatically
const result = await purchaser.purchaseProduct({
    productUrl: 'https://aliexpress.com/item/...',
    quantity: 2,
    variant: { color: 'Red', size: 'L' },
    shippingAddress: { ... },
    paymentMethod: 'credit_card_1'
});
```

**Key Features:**
- Stealth browsing with anti-detection measures
- Multi-payment method support with automatic fallback
- Intelligent product variant selection
- Cart management and duplicate order prevention
- Session management and cookie persistence
- CAPTCHA detection and handling

### **3. OrderTracker.js**
**Multi-carrier tracking and delivery management**

```javascript
const tracker = new OrderTracker({
    updateInterval: 4 * 60 * 60 * 1000, // 4 hours
    carriers: ['cainiao', 'aliexpress', 'dhl', 'fedex'],
    notifications: {
        email: true,
        webhook: true
    }
});

// Track order across all carriers
const trackingInfo = await tracker.trackOrder(orderId);

// Get delivery timeline
const timeline = await tracker.getDeliveryTimeline(trackingNumber);
```

**Key Features:**
- Multi-carrier API integration
- Real-time tracking status updates
- Delivery timeline and milestone tracking
- Customer notification automation
- Supplier performance analytics
- Delay detection and alerting

### **4. InventoryManager.js**
**Real-time inventory management and synchronization**

```javascript
const inventory = new InventoryManager({
    syncInterval: 30 * 60 * 1000, // 30 minutes
    lowStockThreshold: 10,
    autoRestock: true,
    channels: ['daraz', 'website', 'marketplace']
});

// Check product availability
const available = await inventory.checkAvailability(productId, quantity);

// Sync inventory across channels
await inventory.syncInventory();

// Get low stock alerts
const alerts = await inventory.getLowStockAlerts();
```

**Key Features:**
- Real-time stock level monitoring
- Multi-channel inventory synchronization
- Automated low stock alerts
- Demand forecasting and restock recommendations
- Reservation management for pending orders
- Supplier stock level tracking

### **5. EventIntegration.js**
**Event bus integration and cross-service communication**

```javascript
const eventIntegration = new EventIntegration({
    eventBus: 'kafka', // or 'memory' for development
    topics: ['orders', 'fulfillment', 'tracking', 'inventory']
});

// Listen for order events
eventIntegration.subscribe('order.received', async (orderData) => {
    await processOrder(orderData);
});

// Publish fulfillment events
await eventIntegration.publish('fulfillment.completed', {
    orderId,
    trackingNumber,
    supplier,
    cost
});
```

**Key Features:**
- Event-driven order processing
- Real-time status broadcasting
- Cross-service communication
- Event schema validation
- Reliable message delivery with retry logic

## 🚀 Installation

### **Prerequisites**
- Node.js 18+ and npm
- Shared services (event-bus, json-store)
- AliExpress seller account with API access
- Valid payment methods configured

### **Setup Steps**

1. **Install Dependencies**
```bash
cd services/fulfillment-engine
npm install
```

2. **Configure Environment**
```bash
cp .env.example .env
# Edit .env with your AliExpress credentials and settings
```

3. **Initialize Data Storage**
```bash
# Ensure data directories exist
mkdir -p ../../data ../../logs
```

4. **Start the Service**
```bash
npm start
```

## ⚙️ Configuration

### **Environment Variables**
```bash
# AliExpress Configuration
ALIEXPRESS_USERNAME=your_aliexpress_email
ALIEXPRESS_PASSWORD=your_secure_password
ALIEXPRESS_PAYMENT_METHOD=credit_card_1

# Browser Configuration
PUPPETEER_HEADLESS=true
PUPPETEER_TIMEOUT=30000
PROXY_POOL=proxy1:port,proxy2:port

# Service Configuration
MAX_CONCURRENT_ORDERS=5
RETRY_ATTEMPTS=3
RETRY_DELAY=60000

# Tracking Configuration
TRACKING_UPDATE_INTERVAL=14400000  # 4 hours
TRACKING_API_KEYS=dhl_key,fedex_key

# Email Notifications
SMTP_HOST=smtp.gmail.com
SMTP_USER=notifications@yourdomain.com
SMTP_PASS=your_app_password

# Queue Configuration
QUEUE_CONCURRENCY=10
JOB_TIMEOUT=1800000  # 30 minutes
```

### **Service Configuration (package.json)**
```json
{
  "config": {
    "fulfillment": {
      "maxConcurrentOrders": 5,
      "purchaseTimeout": 600000,
      "trackingInterval": 14400000,
      "inventorySyncInterval": 1800000,
      "retryPolicy": {
        "maxAttempts": 3,
        "backoffMultiplier": 2,
        "initialDelay": 60000
      }
    }
  }
}
```

## 📖 Usage

### **Basic Order Processing**
```javascript
const FulfillmentOrchestrator = require('./src/FulfillmentOrchestrator');

const orchestrator = new FulfillmentOrchestrator();

// Process a new order
const order = {
    id: 'ORD-12345',
    customerId: 'CUST-67890',
    items: [{
        productId: 'PROD-123',
        aliexpressUrl: 'https://aliexpress.com/item/123',
        quantity: 2,
        variant: { color: 'Red', size: 'L' },
        price: 29.99
    }],
    shippingAddress: {
        name: 'John Doe',
        address: '123 Main St',
        city: 'Karachi',
        country: 'Pakistan',
        postalCode: '12345',
        phone: '+92-300-1234567'
    },
    total: 59.98
};

try {
    const result = await orchestrator.processOrder(order);
    console.log('Order processed successfully:', result);
} catch (error) {
    console.error('Order processing failed:', error);
}
```

### **Track Order Status**
```javascript
const OrderTracker = require('./src/OrderTracker');

const tracker = new OrderTracker();

// Get comprehensive tracking information
const trackingInfo = await tracker.trackOrder('ORD-12345');
console.log('Tracking Status:', trackingInfo.status);
console.log('Current Location:', trackingInfo.currentLocation);
console.log('Estimated Delivery:', trackingInfo.estimatedDelivery);

// Get delivery timeline
const timeline = await tracker.getDeliveryTimeline('TN123456789');
timeline.events.forEach(event => {
    console.log(`${event.date}: ${event.description} (${event.location})`);
});
```

### **Inventory Management**
```javascript
const InventoryManager = require('./src/InventoryManager');

const inventory = new InventoryManager();

// Check stock before order processing
const productId = 'PROD-123';
const requestedQuantity = 5;

const availability = await inventory.checkAvailability(productId, requestedQuantity);
if (availability.available) {
    console.log(`${requestedQuantity} units available`);
    
    // Reserve inventory for order
    await inventory.reserveInventory(productId, requestedQuantity, 'ORD-12345');
} else {
    console.log(`Only ${availability.currentStock} units available`);
}

// Get low stock alerts
const alerts = await inventory.getLowStockAlerts();
alerts.forEach(alert => {
    console.log(`Low stock alert: ${alert.productName} - ${alert.currentStock} remaining`);
});
```

## 🔄 Automation Workflow

### **Complete Order Fulfillment Flow**

```mermaid
graph TD
    A[Order Received] --> B[Validate Order]
    B --> C[Check Inventory]
    C --> D[Reserve Stock]
    D --> E[Queue for Purchase]
    E --> F[Login to AliExpress]
    F --> G[Navigate to Product]
    G --> H[Select Variants]
    H --> I[Add to Cart]
    I --> J[Proceed to Checkout]
    J --> K[Enter Shipping Info]
    K --> L[Select Payment Method]
    L --> M[Complete Purchase]
    M --> N[Extract Tracking Number]
    N --> O[Update Order Status]
    O --> P[Start Tracking]
    P --> Q[Send Confirmation Email]
    Q --> R[Monitor Delivery]
    R --> S[Update Customer]
    S --> T[Complete Order]
```

### **1. Order Reception and Validation**
- Receive order from order-intake service via event bus
- Validate order data completeness and format
- Check fraud detection results and customer blacklist
- Verify product availability and pricing
- Queue order for processing based on priority

### **2. Automated AliExpress Purchase**
- Initialize stealth browser session with proxy rotation
- Navigate to AliExpress product page using cataloged URL
- Verify product details, price, and availability
- Select correct product variants (color, size, specifications)
- Add items to cart and manage duplicate prevention
- Proceed through checkout flow with shipping address
- Process payment using configured payment methods
- Extract order confirmation and tracking information

### **3. Order Tracking and Management**
- Register tracking number with multi-carrier tracking system
- Set up automated tracking updates every 4 hours
- Monitor delivery progress and milestone achievements
- Send automated email notifications to customers
- Detect delivery delays and escalate issues
- Update order status throughout delivery lifecycle

### **4. Inventory and Stock Management**
- Deduct inventory after successful purchase
- Update stock levels across all sales channels
- Monitor supplier inventory levels
- Generate low stock alerts and restock recommendations
- Handle out-of-stock scenarios with listing management
- Sync inventory data with catalog and analytics services

### **5. Performance Monitoring and Optimization**
- Track supplier performance metrics
- Monitor purchase success rates and error patterns
- Analyze delivery times and customer satisfaction
- Generate insights for supplier optimization
- Identify automation improvement opportunities

## 🚨 Error Handling

### **Purchase Error Recovery**
```javascript
// Automatic retry with exponential backoff
const retryConfig = {
    maxAttempts: 3,
    backoffMultiplier: 2,
    initialDelay: 60000,
    maxDelay: 300000
};

// Error categorization and handling
const errorHandlers = {
    'PRODUCT_NOT_FOUND': async (order) => {
        await notifySupplierIssue(order);
        await findAlternativeProduct(order);
    },
    'PAYMENT_FAILED': async (order) => {
        await tryAlternativePaymentMethod(order);
    },
    'CAPTCHA_REQUIRED': async (order) => {
        await solveCaptcha(order);
        await retryPurchase(order);
    },
    'SESSION_EXPIRED': async (order) => {
        await reestablishSession(order);
        await retryPurchase(order);
    }
};
```

### **Common Error Scenarios**

1. **Product Unavailable**
   - Automatic search for alternative suppliers
   - Customer notification with options
   - Inventory update and listing pause

2. **Payment Processing Failure**
   - Automatic fallback to secondary payment methods
   - Account balance verification
   - Manual intervention alerts

3. **Network and Session Issues**
   - Proxy rotation and IP switching
   - Session re-establishment
   - Rate limiting and delay injection

4. **Shipping Address Problems**
   - Address validation and correction
   - Customer contact for clarification
   - Alternative shipping arrangements

## 📊 Monitoring

### **Key Performance Indicators**
- **Purchase Success Rate**: Percentage of orders successfully purchased
- **Processing Time**: Average time from order receipt to purchase completion
- **Tracking Coverage**: Percentage of orders with active tracking
- **Delivery Performance**: On-time delivery rates by supplier
- **Error Rates**: Failed purchases by error category
- **Cost Efficiency**: Average purchase cost vs. expected cost

### **Health Monitoring**
```javascript
// Service health endpoint
GET /api/fulfillment/health

// Response
{
    "status": "healthy",
    "uptime": 86400000,
    "activeOrders": 23,
    "queueLength": 5,
    "errorRate": 2.1,
    "avgProcessingTime": 180000,
    "lastPurchase": "2024-01-15T10:30:00Z"
}
```

### **Alerting and Notifications**
- High error rate alerts (>10% failure rate)
- Queue backlog warnings (>50 pending orders)
- Supplier performance degradation
- Payment method failures
- System resource exhaustion

## 🔧 Troubleshooting

### **Common Issues and Solutions**

#### **Purchase Failures**
```bash
# Check service logs
tail -f ../../logs/fulfillment-engine.log

# Review failed orders
curl http://localhost:3003/api/fulfillment/queue/failed

# Retry failed order
curl -X POST http://localhost:3003/api/fulfillment/queue/retry/ORDER_ID
```

#### **Tracking Issues**
```bash
# Force tracking update
curl -X POST http://localhost:3003/api/fulfillment/tracking/ORDER_ID/update

# Check carrier API status
curl http://localhost:3003/api/fulfillment/carriers/status

# Review tracking configuration
cat .env | grep TRACKING
```

#### **Inventory Synchronization**
```bash
# Force inventory sync
curl -X POST http://localhost:3003/api/fulfillment/inventory/sync

# Check inventory alerts
curl http://localhost:3003/api/fulfillment/inventory/alerts

# Review stock levels
curl http://localhost:3003/api/fulfillment/inventory
```

#### **Performance Issues**
```bash
# Check system metrics
curl http://localhost:3003/api/fulfillment/metrics

# Review queue status
curl http://localhost:3003/api/fulfillment/queue/status

# Monitor resource usage
top -p $(pgrep -f fulfillment-engine)
```

### **Debug Mode Configuration**
```bash
# Enable debug logging
export DEBUG=fulfillment:*
export LOG_LEVEL=debug

# Disable headless browser for visual debugging
export PUPPETEER_HEADLESS=false

# Restart service with debug configuration
npm run debug
```

## 🔐 Security Considerations

- **Credential Protection**: AliExpress credentials encrypted at rest
- **Session Security**: Secure session management with token rotation
- **Payment Security**: PCI compliance for payment data handling
- **Data Encryption**: All customer data encrypted using AES-256
- **Audit Logging**: Complete audit trail for all purchase activities
- **Network Security**: VPN and proxy usage for IP protection

## 📚 Dependencies

### **Core Dependencies**
- `express`: Web framework for API endpoints
- `puppeteer`: Automated browser control for AliExpress
- `node-cron`: Scheduled tasks for tracking updates
- `winston`: Structured logging and audit trails
- `bull`: Redis-based job queue management
- `axios`: HTTP client for tracking APIs
- `nodemailer`: Email notifications for customers

### **Development Dependencies**
- `jest`: Unit testing framework
- `supertest`: API endpoint testing
- `eslint`: Code quality and style enforcement
- `nodemon`: Development server with auto-restart

## 🚀 Performance Optimization

- **Concurrent Processing**: Configurable concurrency limits
- **Connection Pooling**: Reuse browser sessions and HTTP connections
- **Caching Strategy**: Cache product information and tracking data
- **Queue Optimization**: Priority-based job processing
- **Resource Management**: Memory and CPU usage monitoring
- **Database Optimization**: Efficient JSON store operations

## 📈 Scaling Considerations

- **Horizontal Scaling**: Multiple service instances with load balancing
- **Queue Distribution**: Redis-based job distribution
- **Browser Scaling**: Multiple Puppeteer instances with session pooling
- **Rate Limiting**: Respectful supplier interaction patterns
- **Monitoring**: Comprehensive metrics for scaling decisions

---

## 🔗 Related Services

- **[order-intake](../order-intake/README.md)**: Order detection and validation
- **[catalog-scraper](../catalog-scraper/README.md)**: Product information gathering
- **[analytics-api](../analytics-api/README.md)**: Performance metrics and reporting
- **[shared/event-bus](../../shared/event-bus/README.md)**: Inter-service communication
- **[shared/json-store](../../shared/json-store/README.md)**: Data persistence layer

## 📄 License

MIT License - Automate your dropshipping fulfillment! 🚀

---

**🔥 Ready to automate your order fulfillment? This service handles everything from purchase to delivery! 💰**