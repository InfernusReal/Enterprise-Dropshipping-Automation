from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, validator
from typing import List, Optional, Dict, Any
from datetime import datetime
import os
import sys
import asyncio
import uvicorn
from loguru import logger

# Add parent directories to path for shared modules
sys.path.append(os.path.join(os.path.dirname(__file__), '..', '..', 'shared'))

from pricing_engine import PricingEngine
from ml_models import PricingModel
from data_processor import DataProcessor
from event_integration import EventBusClient
from config import Settings

# Configuration
settings = Settings()

# Initialize FastAPI app
app = FastAPI(
    title="Pricing ML Service",
    description="AI-powered pricing optimization for dropshipping arbitrage",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global instances
pricing_engine = None
event_client = None

# Pydantic models
class PricingRequest(BaseModel):
    product_id: str = Field(..., description="Product identifier")
    source_price: float = Field(..., gt=0, description="Original price from source")
    category: str = Field(..., description="Product category")
    competitor_prices: Optional[List[float]] = Field(default=[], description="Competitor prices")
    demand_score: Optional[float] = Field(default=0.5, ge=0, le=1, description="Demand score 0-1")
    urgency: Optional[str] = Field(default="normal", description="Pricing urgency: low, normal, high")

class PricingResponse(BaseModel):
    product_id: str
    recommended_price: float
    margin_percentage: float
    confidence_score: float
    strategy: str
    reasoning: str
    competitor_analysis: Dict[str, Any]
    timestamp: datetime

class BulkPricingRequest(BaseModel):
    products: List[PricingRequest]
    strategy_override: Optional[str] = None

class PriceUpdateEvent(BaseModel):
    product_id: str
    old_price: float
    new_price: float
    margin_change: float
    strategy: str
    timestamp: datetime

@app.on_event("startup")
async def startup_event():
    """Initialize services on startup"""
    global pricing_engine, event_client
    
    logger.info("🚀 Starting Pricing ML Service")
    
    try:
        # Initialize pricing engine
        pricing_engine = PricingEngine(settings)
        await pricing_engine.initialize()
        
        # Initialize event bus client
        event_client = EventBusClient(settings)
        await event_client.connect()
        
        # Subscribe to relevant events
        await event_client.subscribe("product.scraped", handle_product_scraped)
        await event_client.subscribe("market.updated", handle_market_update)
        
        logger.success("✅ Pricing ML Service initialized successfully")
        
    except Exception as e:
        logger.error(f"❌ Failed to initialize service: {e}")
        raise

@app.on_event("shutdown")
async def shutdown_event():
    """Cleanup on shutdown"""
    global event_client
    
    logger.info("🛑 Shutting down Pricing ML Service")
    
    if event_client:
        await event_client.disconnect()

# Health check endpoint
@app.get("/health")
async def health_check():
    """Service health check"""
    return {
        "status": "healthy",
        "service": "pricing-ml",
        "version": "1.0.0",
        "timestamp": datetime.now().isoformat(),
        "models_loaded": pricing_engine.is_ready() if pricing_engine else False
    }

# Pricing endpoints
@app.post("/price/recommend", response_model=PricingResponse)
async def recommend_price(request: PricingRequest):
    """Get AI-powered pricing recommendation for a single product"""
    try:
        if not pricing_engine:
            raise HTTPException(status_code=503, detail="Pricing engine not initialized")
        
        logger.info(f"🧠 Processing pricing request for product {request.product_id}")
        
        # Get pricing recommendation
        recommendation = await pricing_engine.calculate_optimal_price(
            product_id=request.product_id,
            source_price=request.source_price,
            category=request.category,
            competitor_prices=request.competitor_prices,
            demand_score=request.demand_score,
            urgency=request.urgency
        )
        
        # Emit pricing event
        if event_client:
            await event_client.emit("pricing.calculated", {
                "product_id": request.product_id,
                "recommended_price": recommendation["recommended_price"],
                "strategy": recommendation["strategy"],
                "timestamp": datetime.now().isoformat()
            })
        
        return PricingResponse(**recommendation)
        
    except Exception as e:
        logger.error(f"❌ Pricing calculation failed: {e}")
        raise HTTPException(status_code=500, detail=f"Pricing calculation failed: {str(e)}")

@app.post("/price/bulk", response_model=List[PricingResponse])
async def bulk_pricing(request: BulkPricingRequest):
    """Get pricing recommendations for multiple products"""
    try:
        if not pricing_engine:
            raise HTTPException(status_code=503, detail="Pricing engine not initialized")
        
        logger.info(f"🔄 Processing bulk pricing for {len(request.products)} products")
        
        results = []
        for product_request in request.products:
            try:
                recommendation = await pricing_engine.calculate_optimal_price(
                    product_id=product_request.product_id,
                    source_price=product_request.source_price,
                    category=product_request.category,
                    competitor_prices=product_request.competitor_prices,
                    demand_score=product_request.demand_score,
                    urgency=product_request.urgency,
                    strategy_override=request.strategy_override
                )
                results.append(PricingResponse(**recommendation))
                
            except Exception as e:
                logger.warning(f"⚠️ Failed to price product {product_request.product_id}: {e}")
                continue
        
        logger.success(f"✅ Bulk pricing completed: {len(results)}/{len(request.products)} successful")
        return results
        
    except Exception as e:
        logger.error(f"❌ Bulk pricing failed: {e}")
        raise HTTPException(status_code=500, detail=f"Bulk pricing failed: {str(e)}")

@app.get("/price/strategy/{strategy_name}")
async def get_strategy_info(strategy_name: str):
    """Get information about a pricing strategy"""
    try:
        if not pricing_engine:
            raise HTTPException(status_code=503, detail="Pricing engine not initialized")
        
        strategy_info = pricing_engine.get_strategy_info(strategy_name)
        if not strategy_info:
            raise HTTPException(status_code=404, detail=f"Strategy '{strategy_name}' not found")
        
        return strategy_info
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Strategy info retrieval failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/models/status")
async def get_models_status():
    """Get ML models status and performance metrics"""
    try:
        if not pricing_engine:
            raise HTTPException(status_code=503, detail="Pricing engine not initialized")
        
        return await pricing_engine.get_models_status()
        
    except Exception as e:
        logger.error(f"❌ Models status retrieval failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/models/retrain")
async def trigger_model_retrain(background_tasks: BackgroundTasks):
    """Trigger ML model retraining"""
    try:
        if not pricing_engine:
            raise HTTPException(status_code=503, detail="Pricing engine not initialized")
        
        # Run retraining in background
        background_tasks.add_task(pricing_engine.retrain_models)
        
        return {
            "message": "Model retraining initiated",
            "status": "scheduled",
            "timestamp": datetime.now().isoformat()
        }
        
    except Exception as e:
        logger.error(f"❌ Model retraining trigger failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# Event handlers
async def handle_product_scraped(event_data: Dict[str, Any]):
    """Handle product scraped events for automatic pricing"""
    try:
        logger.info(f"📦 Product scraped event received: {event_data.get('product_id')}")
        
        if pricing_engine and event_data.get("auto_price", False):
            # Automatically calculate pricing for new products
            recommendation = await pricing_engine.calculate_optimal_price(
                product_id=event_data["product_id"],
                source_price=event_data["price"],
                category=event_data.get("category", "general"),
                demand_score=event_data.get("demand_score", 0.5)
            )
            
            # Emit pricing recommendation
            if event_client:
                await event_client.emit("pricing.auto_calculated", {
                    **recommendation,
                    "auto_generated": True
                })
                
    except Exception as e:
        logger.error(f"❌ Product scraped event handling failed: {e}")

async def handle_market_update(event_data: Dict[str, Any]):
    """Handle market update events for pricing adjustments"""
    try:
        logger.info(f"📈 Market update event received: {event_data.get('market_segment')}")
        
        if pricing_engine:
            # Update market conditions in pricing engine
            await pricing_engine.update_market_conditions(event_data)
            
    except Exception as e:
        logger.error(f"❌ Market update event handling failed: {e}")

if __name__ == "__main__":
    # Configure logging
    logger.remove()
    logger.add(
        sys.stderr,
        format="<green>{time:YYYY-MM-DD HH:mm:ss}</green> | <level>{level: <8}</level> | <cyan>{name}</cyan>:<cyan>{function}</cyan>:<cyan>{line}</cyan> - <level>{message}</level>",
        level="INFO"
    )
    
    # Run the application
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", 9006)),
        reload=True,
        log_level="info"
    )