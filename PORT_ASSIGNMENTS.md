# 🚀 **UPDATED SERVICE PORT ASSIGNMENTS**

## **📊 NEW PORT MAPPING (9000 Series)**

All services have been updated to use the 9000 port range to avoid conflicts:

### **🎯 The 8 Enterprise Microservices**

| Service | Port | Description | Tech Stack |
|---------|------|-------------|------------|
| **catalog-scraper** | `9001` | AliExpress product data extraction | Node.js + Puppeteer |
| **order-intake** | `9002` | Daraz order monitoring & fraud detection | Node.js + Puppeteer |
| **fulfillment-engine** | `9003` | Automated AliExpress purchasing | Node.js + Puppeteer |
| **analytics-api** | `9004` | Profit analytics & business intelligence | Node.js + GraphQL |
| **inventory-sync** | `9005` | Real-time stock monitoring | Node.js + Event-driven |
| **pricing-ml** | `9006` | ML-powered pricing optimization | Python + FastAPI |
| **compliance-guard** | `9007` | AI-powered content filtering | Node.js + AI |
| **listing-orchestrator** | `9008` | Automated Daraz listing creation | Node.js + Template engine |

## **🔧 SERVICE URLs**

### **Development Environment:**
```bash
catalog-scraper:       http://localhost:9001
order-intake:          http://localhost:9002  
fulfillment-engine:    http://localhost:9003
analytics-api:         http://localhost:9004
inventory-sync:        http://localhost:9005
pricing-ml:            http://localhost:9006
compliance-guard:      http://localhost:9007
listing-orchestrator:  http://localhost:9008
```

### **Health Check Endpoints:**
```bash
curl http://localhost:9001/health  # catalog-scraper
curl http://localhost:9002/health  # order-intake
curl http://localhost:9003/health  # fulfillment-engine
curl http://localhost:9004/health  # analytics-api
curl http://localhost:9005/health  # inventory-sync
curl http://localhost:9006/health  # pricing-ml
curl http://localhost:9007/health  # compliance-guard
curl http://localhost:9008/health  # listing-orchestrator
```

## **📦 MANUAL PRODUCT SELECTOR**

The manual product selector HTML has been updated to use the new catalog-scraper port:
- **URL**: `manual-product-selector.html`
- **API Base**: `http://localhost:9001`
- **Endpoint**: `http://localhost:9001/products/add-manual`

## **🚀 STARTING ALL SERVICES**

```bash
# Start the entire ecosystem
npm run dev

# This will now boot up services on ports 9001-9008
```

## **⚙️ ENVIRONMENT VARIABLES**

Update your `.env` files with the new ports:

```bash
# catalog-scraper
CATALOG_SCRAPER_PORT=9001

# order-intake  
PORT=9002

# fulfillment-engine
PORT=9003

# analytics-api
PORT=9004

# inventory-sync
PORT=9005

# pricing-ml
PORT=9006

# compliance-guard
PORT=9007

# listing-orchestrator  
PORT=9008
```

## **🔗 SERVICE COMMUNICATION**

Services communicate through the event bus, but for direct API calls:

```bash
# Manual product selection
curl -X POST http://localhost:9001/products/add-manual \
  -H "Content-Type: application/json" \
  -d '{"aliexpressUrl": "https://aliexpress.com/item/12345", "targetMargin": 100}'

# Check order queue
curl http://localhost:9002/orders/pending

# View analytics
curl http://localhost:9004/analytics/profit-summary

# Check inventory status
curl http://localhost:9005/inventory/status
```

## **✅ CHANGES MADE**

### **Files Updated:**
1. `services/catalog-scraper/src/CatalogScraperAPI.js` → Port 9001
2. `services/catalog-scraper/src/index.js` → Port 9001  
3. `services/catalog-scraper/config/.env.example` → Port 9001
4. `services/order-intake/src/index.js` → Port 9002
5. `services/order-intake/README.md` → Port 9002
6. `services/fulfillment-engine/src/index.js` → Port 9003
7. `services/analytics-api/src/index.js` → Port 9004
8. `services/inventory-sync/src/index.js` → Port 9005
9. `services/pricing-ml/src/main.py` → Port 9006
10. `services/pricing-ml/src/config.py` → Port 9006
11. `services/compliance-guard/src/index.js` → Port 9007
12. `services/listing-orchestrator/src/index.js` → Port 9008
13. `manual-product-selector.html` → Updated API base URL

### **No Conflicts:**
- All services now use unique ports in the 9000 range
- No overlap with common development ports (3000, 8000, etc.)
- Ready for production deployment with port mapping

## **🎯 TESTING THE UPDATED PORTS**

```bash
# Start services and test connectivity
npm run dev

# Test each service health endpoint
for port in {9001..9008}; do
  echo "Testing port $port..."
  curl -s http://localhost:$port/health || echo "Service on $port not responding"
done
```

**All port conflicts resolved! Your enterprise dropshipping automation system is ready to run on clean ports. 🔥**

---

*Updated: October 26, 2025*
*All 8 microservices now running on ports 9001-9008*