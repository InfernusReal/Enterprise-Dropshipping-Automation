import numpy as np
from datetime import datetime
from typing import Dict, List, Any, Optional, Tuple
from loguru import logger
import asyncio
import os

from ml_models import ModelEnsemble
from data_processor import DataProcessor
from config import Settings

class PricingEngine:
    """Core pricing engine with ML-powered optimization"""
    
    def __init__(self, settings: Settings):
        self.settings = settings
        self.model_ensemble = ModelEnsemble()
        self.data_processor = DataProcessor(settings)
        self.strategies = settings.strategies
        self.is_initialized = False
        
        # Performance tracking
        self.prediction_cache = {}
        self.cache_ttl = settings.cache_ttl_seconds
        
    async def initialize(self):
        """Initialize the pricing engine"""
        try:
            logger.info("🚀 Initializing Pricing Engine")
            
            # Initialize data processor
            await self.data_processor.initialize()
            
            # Try to load existing models
            models_path = self.settings.models_directory
            if os.path.exists(models_path):
                if self.model_ensemble.load_ensemble(models_path):
                    logger.success("✅ Loaded existing ML models")
                else:
                    logger.info("🔄 Training new ML models")
                    await self._train_initial_models()
            else:
                logger.info("🆕 No existing models found, training new ones")
                await self._train_initial_models()
            
            self.is_initialized = True
            logger.success("✅ Pricing Engine initialized successfully")
            
        except Exception as e:
            logger.error(f"❌ Pricing Engine initialization failed: {e}")
            raise
    
    def is_ready(self) -> bool:
        """Check if the pricing engine is ready"""
        return self.is_initialized
    
    async def calculate_optimal_price(
        self,
        product_id: str,
        source_price: float,
        category: str,
        competitor_prices: Optional[List[float]] = None,
        demand_score: Optional[float] = None,
        urgency: str = "normal",
        strategy_override: Optional[str] = None
    ) -> Dict[str, Any]:
        """Calculate optimal price using ML and business rules"""
        try:
            # Check cache first
            cache_key = f"{product_id}_{source_price}_{urgency}"
            if cache_key in self.prediction_cache:
                cached_result = self.prediction_cache[cache_key]
                if (datetime.now() - cached_result['timestamp']).seconds < self.cache_ttl:
                    logger.debug(f"🔄 Returning cached result for {product_id}")
                    return cached_result['result']
            
            # Prepare input data
            input_data = {
                'product_id': product_id,
                'source_price': source_price,
                'category': category,
                'competitor_prices': competitor_prices or [],
                'demand_score': demand_score or 0.5,
                'urgency': urgency
            }
            
            # Determine pricing strategy
            strategy = strategy_override or self._select_strategy(input_data)
            strategy_config = self.strategies.get(strategy, self.strategies['balanced'])
            
            # Get ML prediction
            ml_price, confidence = await self._get_ml_prediction(input_data)
            
            # Apply business rules and strategy
            final_price = self._apply_business_rules(
                ml_price, source_price, strategy_config, input_data
            )
            
            # Calculate margin
            margin_percentage = ((final_price - source_price) / source_price) * 100
            
            # Analyze competitors
            competitor_analysis = self._analyze_competitors(final_price, competitor_prices or [])
            
            # Generate reasoning
            reasoning = self._generate_reasoning(
                source_price, final_price, ml_price, strategy, competitor_analysis, confidence
            )
            
            result = {
                'product_id': product_id,
                'recommended_price': round(final_price, 2),
                'margin_percentage': round(margin_percentage, 2),
                'confidence_score': round(confidence, 3),
                'strategy': strategy,
                'reasoning': reasoning,
                'competitor_analysis': competitor_analysis,
                'timestamp': datetime.now()
            }
            
            # Cache result
            self.prediction_cache[cache_key] = {
                'result': result,
                'timestamp': datetime.now()
            }
            
            logger.info(f"💰 Calculated price for {product_id}: ${final_price:.2f} (margin: {margin_percentage:.1f}%)")
            
            return result
            
        except Exception as e:
            logger.error(f"❌ Price calculation failed for {product_id}: {e}")
            raise
    
    async def _get_ml_prediction(self, input_data: Dict[str, Any]) -> Tuple[float, float]:
        """Get ML model prediction"""
        try:
            if not self.model_ensemble:
                # Fallback pricing
                source_price = input_data['source_price']
                fallback_price = source_price * 1.25  # 25% markup
                return fallback_price, 0.5
            
            price, confidence = self.model_ensemble.predict_ensemble(input_data)
            return max(price, input_data['source_price'] * 1.05), confidence  # Minimum 5% markup
            
        except Exception as e:
            logger.warning(f"⚠️ ML prediction failed, using fallback: {e}")
            source_price = input_data['source_price']
            fallback_price = source_price * 1.25
            return fallback_price, 0.3
    
    def _select_strategy(self, input_data: Dict[str, Any]) -> str:
        """Select optimal pricing strategy based on input data"""
        try:
            urgency = input_data.get('urgency', 'normal')
            demand_score = input_data.get('demand_score', 0.5)
            competitor_count = len(input_data.get('competitor_prices', []))
            
            # Strategy selection logic
            if urgency == "high" or demand_score > 0.8:
                return "aggressive"
            elif competitor_count > 5:
                return "penetration"
            elif demand_score < 0.3:
                return "premium"
            else:
                return "balanced"
                
        except Exception as e:
            logger.warning(f"⚠️ Strategy selection failed: {e}")
            return "balanced"
    
    def _apply_business_rules(
        self,
        ml_price: float,
        source_price: float,
        strategy_config: Dict[str, Any],
        input_data: Dict[str, Any]
    ) -> float:
        """Apply business rules and constraints to ML prediction"""
        try:
            # Get strategy parameters
            target_margin = strategy_config.get('margin_target', 0.25)
            min_margin = 0.05  # Minimum 5% margin
            max_margin = 0.50  # Maximum 50% margin
            
            # Calculate target price based on strategy
            strategy_price = source_price * (1 + target_margin)
            
            # Blend ML prediction with strategy (60% ML, 40% strategy)
            blended_price = (ml_price * 0.6) + (strategy_price * 0.4)
            
            # Apply constraints
            min_price = source_price * (1 + min_margin)
            max_price = source_price * (1 + max_margin)
            
            final_price = max(min_price, min(max_price, blended_price))
            
            # Urgency adjustments
            urgency = input_data.get('urgency', 'normal')
            if urgency == "high":
                final_price *= 0.95  # 5% discount for urgency
            elif urgency == "low":
                final_price *= 1.05  # 5% premium for patience
            
            # Competitor adjustment
            competitor_prices = input_data.get('competitor_prices', [])
            if competitor_prices:
                avg_competitor = np.mean(competitor_prices)
                if final_price > avg_competitor * 1.2:  # More than 20% above average
                    final_price = avg_competitor * 1.15  # Reduce to 15% above average
            
            return final_price
            
        except Exception as e:
            logger.error(f"❌ Business rules application failed: {e}")
            return source_price * 1.25  # Safe fallback
    
    def _analyze_competitors(self, our_price: float, competitor_prices: List[float]) -> Dict[str, Any]:
        """Analyze competitor pricing"""
        try:
            if not competitor_prices:
                return {
                    "competitor_count": 0,
                    "position": "no_competition",
                    "price_advantage": 0.0,
                    "market_position": "unique"
                }
            
            competitor_prices = np.array(competitor_prices)
            avg_competitor = np.mean(competitor_prices)
            min_competitor = np.min(competitor_prices)
            max_competitor = np.max(competitor_prices)
            
            # Calculate position
            lower_count = np.sum(competitor_prices < our_price)
            position_percentile = (lower_count / len(competitor_prices)) * 100
            
            # Determine market position
            if position_percentile < 25:
                market_position = "budget"
            elif position_percentile < 75:
                market_position = "competitive"
            else:
                market_position = "premium"
            
            # Price advantage (negative means we're cheaper)
            price_advantage = ((our_price - avg_competitor) / avg_competitor) * 100
            
            return {
                "competitor_count": len(competitor_prices),
                "average_competitor_price": round(avg_competitor, 2),
                "min_competitor_price": round(min_competitor, 2),
                "max_competitor_price": round(max_competitor, 2),
                "position_percentile": round(position_percentile, 1),
                "market_position": market_position,
                "price_advantage": round(price_advantage, 2)
            }
            
        except Exception as e:
            logger.error(f"❌ Competitor analysis failed: {e}")
            return {"error": str(e)}
    
    def _generate_reasoning(
        self,
        source_price: float,
        final_price: float,
        ml_price: float,
        strategy: str,
        competitor_analysis: Dict[str, Any],
        confidence: float
    ) -> str:
        """Generate human-readable reasoning for the pricing decision"""
        try:
            margin = ((final_price - source_price) / source_price) * 100
            
            reasoning_parts = []
            
            # Strategy reasoning
            strategy_desc = self.strategies.get(strategy, {}).get('description', strategy)
            reasoning_parts.append(f"Applied '{strategy}' strategy ({strategy_desc})")
            
            # ML contribution
            ml_diff = abs(final_price - ml_price) / ml_price * 100
            if ml_diff < 5:
                reasoning_parts.append(f"ML model prediction closely aligned (confidence: {confidence:.1%})")
            else:
                reasoning_parts.append(f"Adjusted ML prediction by {ml_diff:.1f}% based on business rules")
            
            # Competitor analysis
            if competitor_analysis.get("competitor_count", 0) > 0:
                position = competitor_analysis.get("market_position", "unknown")
                advantage = competitor_analysis.get("price_advantage", 0)
                if advantage < -5:
                    reasoning_parts.append(f"Positioned competitively ({advantage:.1f}% below market average)")
                elif advantage > 10:
                    reasoning_parts.append(f"Premium positioning ({advantage:.1f}% above market average)")
                else:
                    reasoning_parts.append(f"Market-aligned pricing in {position} segment")
            
            # Margin reasoning
            if margin < 15:
                reasoning_parts.append("Conservative margin for market penetration")
            elif margin > 35:
                reasoning_parts.append("Premium margin targeting high-value customers")
            else:
                reasoning_parts.append("Balanced margin for sustainable profitability")
            
            return ". ".join(reasoning_parts) + "."
            
        except Exception as e:
            logger.error(f"❌ Reasoning generation failed: {e}")
            return f"Price calculated using {strategy} strategy with {margin:.1f}% margin."
    
    async def _train_initial_models(self):
        """Train initial ML models with synthetic or available data"""
        try:
            logger.info("🎯 Training initial ML models")
            
            # Generate training data (in production, this would come from historical data)
            training_data, target_prices = await self.data_processor.generate_training_data(1000)
            
            if training_data and target_prices:
                results = self.model_ensemble.train_all(training_data, target_prices)
                
                # Save trained models
                models_path = self.settings.models_directory
                os.makedirs(models_path, exist_ok=True)
                self.model_ensemble.save_ensemble(models_path)
                
                logger.success(f"✅ Initial models trained and saved: {results}")
            else:
                logger.warning("⚠️ No training data available, using fallback pricing")
                
        except Exception as e:
            logger.error(f"❌ Initial model training failed: {e}")
            # Continue without ML models (fallback pricing will be used)
    
    def get_strategy_info(self, strategy_name: str) -> Optional[Dict[str, Any]]:
        """Get information about a pricing strategy"""
        if strategy_name in self.strategies:
            return {
                "name": strategy_name,
                **self.strategies[strategy_name],
                "available": True
            }
        return None
    
    async def get_models_status(self) -> Dict[str, Any]:
        """Get status and performance metrics of ML models"""
        try:
            status = {
                "ensemble_ready": bool(self.model_ensemble),
                "models": {},
                "last_updated": datetime.now().isoformat(),
                "cache_size": len(self.prediction_cache)
            }
            
            for model_name, model in self.model_ensemble.models.items():
                status["models"][model_name] = {
                    "trained": model.is_trained,
                    "type": model.model_type,
                    "performance": model.performance_metrics,
                    "weight": self.model_ensemble.model_weights.get(model_name, 0)
                }
            
            return status
            
        except Exception as e:
            logger.error(f"❌ Models status retrieval failed: {e}")
            return {"error": str(e)}
    
    async def retrain_models(self):
        """Retrain ML models with latest data"""
        try:
            logger.info("🔄 Starting model retraining")
            
            # Get fresh training data
            training_data, target_prices = await self.data_processor.get_historical_data()
            
            if training_data and len(training_data) > 100:  # Minimum data requirement
                results = self.model_ensemble.train_all(training_data, target_prices)
                
                # Save retrained models
                models_path = self.settings.models_directory
                self.model_ensemble.save_ensemble(models_path)
                
                # Clear prediction cache
                self.prediction_cache.clear()
                
                logger.success(f"✅ Models retrained successfully: {results}")
            else:
                logger.warning("⚠️ Insufficient data for retraining")
                
        except Exception as e:
            logger.error(f"❌ Model retraining failed: {e}")
    
    async def update_market_conditions(self, market_data: Dict[str, Any]):
        """Update market conditions that affect pricing"""
        try:
            # In a real implementation, this would update market factors
            # that influence pricing decisions
            logger.info(f"📈 Market conditions updated: {market_data.get('market_segment', 'general')}")
            
            # Clear cache to force recalculation with new market conditions
            self.prediction_cache.clear()
            
        except Exception as e:
            logger.error(f"❌ Market conditions update failed: {e}")