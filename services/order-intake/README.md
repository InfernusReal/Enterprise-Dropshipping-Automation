# Order Intake Service

A comprehensive order management service that automatically monitors Daraz for new orders, processes them intelligently, and triggers fulfillment automation.

## 🚀 Features

### Automated Order Detection
- **Real-time Monitoring**: Continuous monitoring of Daraz seller center for new orders
- **Cron-based Scheduling**: Configurable intervals for order scraping (default: every 5 minutes)
- **Webhook Support**: Direct integration with Daraz webhooks for instant order notifications
- **Batch Processing**: Efficient handling of multiple orders simultaneously

### Intelligent Order Processing
- **Data Validation**: Comprehensive validation of order data integrity
- **Status Normalization**: Standardized order status mapping across platforms
- **Duplicate Detection**: Advanced algorithms to prevent duplicate order processing
- **Event-driven Architecture**: Real-time communication with other microservices

### Advanced Fraud Detection
- **Multi-layer Security**: Risk scoring based on multiple fraud indicators
- **Pattern Recognition**: Suspicious address and customer information detection
- **Blacklist Management**: Dynamic blacklist with automated and manual entries
- **False Positive Learning**: Adaptive system that learns from manual reviews

### Enterprise Integration
- **Event Bus**: Seamless integration with other microservices
- **JSON Store**: Encrypted, atomic data persistence
- **Comprehensive Logging**: Detailed audit trails and performance monitoring
- **Health Monitoring**: Real-time service health and performance metrics

## 📁 Project Structure

```
order-intake/
├── package.json              # Dependencies and scripts
├── src/
│   ├── index.js              # Main API server and orchestration
│   ├── OrderMonitor.js       # Automated order detection and cron scheduling
│   ├── DarazScraper.js       # Puppeteer-based Daraz seller center scraping
│   ├── OrderProcessor.js     # Order validation, normalization, and processing
│   ├── FraudDetector.js      # Advanced fraud detection and risk assessment
│   └── EventIntegration.js   # Event bus integration and messaging
└── README.md                 # This documentation
```

## 🛠️ Installation

```bash
# Install dependencies
npm install

# Set up environment variables
cp .env.example .env
# Edit .env with your configuration
```

## ⚙️ Configuration

### Environment Variables

```bash
# Server Configuration
PORT=9002
NODE_ENV=production

# Daraz Credentials
DARAZ_EMAIL=your-seller-email@example.com
DARAZ_PASSWORD=your-seller-password

# Scraping Configuration
SCRAPER_TIMEOUT=30000
PUPPETEER_HEADLESS=true
ORDER_SCRAPE_INTERVAL="*/5 * * * *"  # Every 5 minutes

# Processing Configuration
ORDER_BATCH_SIZE=50
ORDER_PROCESSING_DELAY=1000
ORDER_RETRY_ATTEMPTS=3
ORDER_RETRY_DELAY=5000

# Fraud Detection
FRAUD_HIGH_VALUE_THRESHOLD=50000
FRAUD_DUPLICATE_WINDOW_HOURS=24
FRAUD_MAX_ORDERS_PER_CUSTOMER=5
FRAUD_AMOUNT_VARIANCE=100
FRAUD_BLACKLIST_CHECK=true

# Data Storage
JSON_STORE_PATH=../../../data
JSON_STORE_ENCRYPTION_KEY=your-encryption-key-here

# Event Bus
EVENT_BUS_TYPE=kafka  # or 'memory'
KAFKA_BROKERS=localhost:9092
```

## 🚀 Usage

### Starting the Service

```bash
# Start in development mode
npm run dev

# Start in production mode
npm start

# Start with monitoring
npm run start:monitor
```

### API Endpoints

#### Order Management
```bash
# Get recent orders
GET /api/orders/recent?limit=50

# Get order by ID
GET /api/orders/:orderId

# Get orders by status
GET /api/orders/status/:status

# Manual order processing
POST /api/orders/process
```

#### Webhook Integration
```bash
# Daraz webhook endpoint
POST /webhook/daraz
```

#### Manual Controls
```bash
# Trigger manual scraping
POST /api/scrape/trigger

# Process specific order manually
POST /api/orders/:orderId/process

# Override fraud detection
POST /api/orders/:orderId/approve
```

#### Fraud Management
```bash
# Get fraud alerts
GET /api/fraud/alerts

# Review fraud alert
POST /api/fraud/alerts/:alertId/review
{
  "decision": "approve|reject",
  "notes": "Review notes"
}

# Manage blacklist
GET /api/fraud/blacklist
POST /api/fraud/blacklist
DELETE /api/fraud/blacklist/:entryId
```

#### Monitoring
```bash
# Service health
GET /health

# Processing statistics
GET /api/stats

# Fraud detection metrics
GET /api/fraud/stats
```

## 🔄 Workflow

### 1. Order Detection
```mermaid
graph TD
    A[Cron Schedule] --> B[Daraz Scraper]
    B --> C[Extract Orders]
    C --> D[Validate Data]
    D --> E[Store Raw Orders]
```

### 2. Order Processing
```mermaid
graph TD
    A[New Order] --> B[Validation]
    B --> C[Fraud Check]
    C --> D{Fraud Detected?}
    D -->|Yes| E[Create Alert]
    D -->|No| F[Process Order]
    F --> G[Trigger Fulfillment]
    G --> H[Send Events]
```

### 3. Fraud Detection
```mermaid
graph TD
    A[Order Analysis] --> B[High Value Check]
    B --> C[Duplicate Detection]
    C --> D[Pattern Analysis]
    D --> E[Blacklist Check]
    E --> F[Risk Scoring]
    F --> G{Risk Level}
    G -->|High| H[Block/Alert]
    G -->|Medium| I[Manual Review]
    G -->|Low| J[Auto Approve]
```

## 📊 Monitoring

### Key Metrics
- **Order Processing Rate**: Orders processed per minute
- **Fraud Detection Rate**: Percentage of orders flagged
- **False Positive Rate**: Incorrectly flagged legitimate orders
- **Scraping Success Rate**: Successful vs failed scraping attempts
- **Response Time**: API response times across endpoints

### Health Checks
```bash
# Basic health check
GET /health

# Detailed status
GET /health/detailed
```

### Logging
- **Structured Logging**: JSON formatted logs with timestamps
- **Log Levels**: ERROR, WARN, INFO, DEBUG
- **Performance Tracking**: Request timing and resource usage
- **Audit Trail**: Complete order processing history

## 🔗 Integration

### Event Bus Messages

#### Published Events
```javascript
// Order received
{
  "eventType": "order.received",
  "data": {
    "orderId": "ord_123",
    "orderNumber": "DZ123456",
    "amount": 2500,
    "products": [...],
    "customerInfo": "..."
  }
}

// Fulfillment trigger
{
  "eventType": "fulfillment.trigger",
  "data": {
    "orderId": "ord_123",
    "products": [...],
    "shippingAddress": "...",
    "priority": "high"
  }
}

// Fraud alert
{
  "eventType": "fraud.alert",
  "data": {
    "orderId": "ord_123",
    "severity": "high",
    "reason": "duplicate_order",
    "riskScore": 85
  }
}
```

#### Subscribed Events
```javascript
// Fulfillment completed
{
  "eventType": "fulfillment.completed",
  "data": {
    "orderNumber": "DZ123456",
    "trackingNumber": "TN123456789",
    "shippedAt": "2024-01-15T10:30:00Z"
  }
}

// Fulfillment failed
{
  "eventType": "fulfillment.failed",
  "data": {
    "orderNumber": "DZ123456",
    "error": "Out of stock",
    "retryable": true
  }
}
```

## 🛡️ Security

### Data Protection
- **Encryption**: All sensitive data encrypted at rest
- **Secure Credentials**: Environment-based credential management
- **Access Logging**: Complete audit trail of data access
- **Rate Limiting**: Protection against abuse and automated attacks

### Fraud Prevention
- **Multi-factor Detection**: Multiple fraud indicators combined
- **Dynamic Blacklisting**: Real-time threat response
- **Pattern Learning**: Adaptive fraud detection algorithms
- **Manual Override**: Human review for edge cases

## 🔧 Development

### Running Tests
```bash
# Run all tests
npm test

# Run with coverage
npm run test:coverage

# Run specific test suite
npm run test:unit
npm run test:integration
```

### Code Quality
```bash
# Linting
npm run lint

# Format code
npm run format

# Type checking
npm run typecheck
```

## 📈 Performance

### Optimization Features
- **Batch Processing**: Efficient handling of multiple orders
- **Connection Pooling**: Optimized database connections
- **Caching**: Intelligent caching of frequently accessed data
- **Rate Limiting**: Controlled API usage to prevent overload

### Scalability
- **Horizontal Scaling**: Multiple service instances supported
- **Queue Management**: Background job processing
- **Resource Monitoring**: Automatic resource usage tracking
- **Performance Metrics**: Real-time performance monitoring

## 🚨 Troubleshooting

### Common Issues

#### Scraping Failures
```bash
# Check Daraz credentials
curl -X GET http://localhost:3003/api/scrape/status

# Verify browser automation
# Check puppeteer logs in console output
```

#### Processing Delays
```bash
# Check queue status
curl -X GET http://localhost:3003/api/stats

# Monitor event bus connection
curl -X GET http://localhost:3003/health/detailed
```

#### Fraud Detection Issues
```bash
# Review false positives
curl -X GET http://localhost:3003/api/fraud/stats

# Adjust risk weights
curl -X POST http://localhost:3003/api/fraud/config \
  -H "Content-Type: application/json" \
  -d '{"riskWeights": {"highValue": 25}}'
```

## 📞 Support

For technical support and feature requests:
- Check the troubleshooting section above
- Review service logs for detailed error information
- Monitor the `/health` endpoint for service status
- Use the fraud management APIs for order review

---

**Order Intake Service** - Part of the AutomatingDropshipping microservices ecosystem 🚀