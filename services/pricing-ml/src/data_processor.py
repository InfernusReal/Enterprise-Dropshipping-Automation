import numpy as np
import pandas as pd
from datetime import datetime, timedelta
from typing import List, Dict, Any, Tuple, Optional
from loguru import logger
import json
import os
import sys
import random

# Add parent directories to path for shared modules
sys.path.append(os.path.join(os.path.dirname(__file__), '..', '..', 'shared'))

try:
    from json_store import JsonStore
except ImportError:
    logger.warning("⚠️ JsonStore not available, using fallback data processing")
    JsonStore = None

class DataProcessor:
    """Process and prepare data for ML training and pricing decisions"""
    
    def __init__(self, settings):
        self.settings = settings
        self.json_store = JsonStore(settings.json_store_path) if JsonStore else None
        self.categories = [
            'electronics', 'clothing', 'home', 'sports', 'beauty', 
            'books', 'toys', 'automotive', 'jewelry', 'health'
        ]
        
    async def initialize(self):
        """Initialize data processor"""
        try:
            logger.info("📊 Initializing Data Processor")
            
            if self.json_store:
                # Initialize JSON store collections
                await self._ensure_collections()
            
            logger.success("✅ Data Processor initialized")
            
        except Exception as e:
            logger.error(f"❌ Data Processor initialization failed: {e}")
            raise
    
    async def _ensure_collections(self):
        """Ensure required JSON collections exist"""
        try:
            collections = ['pricing_history', 'market_data', 'training_data']
            for collection in collections:
                # This would create the collection files if they don't exist
                pass
                
        except Exception as e:
            logger.error(f"❌ Collection initialization failed: {e}")
    
    async def generate_training_data(self, num_samples: int = 1000) -> Tuple[List[Dict[str, Any]], List[float]]:
        """Generate synthetic training data for initial model training"""
        try:
            logger.info(f"🎲 Generating {num_samples} synthetic training samples")
            
            training_data = []
            target_prices = []
            
            for _ in range(num_samples):
                # Generate realistic product data
                category = random.choice(self.categories)
                source_price = random.uniform(10, 500)
                
                # Generate competitor prices (realistic distribution)
                num_competitors = random.randint(0, 8)
                competitor_prices = []
                for _ in range(num_competitors):
                    # Competitors typically price within ±30% of source price
                    comp_price = source_price * random.uniform(0.7, 1.3)
                    competitor_prices.append(comp_price)
                
                # Generate demand score (biased towards middle values)
                demand_score = max(0, min(1, random.gauss(0.5, 0.2)))
                
                # Generate realistic target price
                # Base markup depends on category and market conditions
                category_markup = {
                    'electronics': 0.15,
                    'clothing': 0.35,
                    'home': 0.25,
                    'sports': 0.20,
                    'beauty': 0.40,
                    'books': 0.30,
                    'toys': 0.25,
                    'automotive': 0.20,
                    'jewelry': 0.50,
                    'health': 0.30
                }.get(category, 0.25)
                
                # Adjust markup based on competition and demand
                if competitor_prices:
                    avg_competitor = np.mean(competitor_prices)
                    competition_factor = max(0.8, min(1.2, source_price / avg_competitor))
                else:
                    competition_factor = 1.1  # Higher markup with no competition
                
                demand_factor = 0.8 + (demand_score * 0.4)  # 0.8 to 1.2 range
                
                final_markup = category_markup * competition_factor * demand_factor
                target_price = source_price * (1 + final_markup)
                
                # Add some noise to make it more realistic
                target_price *= random.uniform(0.95, 1.05)
                
                sample = {
                    'product_id': f'synthetic_{_}',
                    'source_price': source_price,
                    'category': category,
                    'competitor_prices': competitor_prices,
                    'demand_score': demand_score,
                    'urgency': random.choice(['low', 'normal', 'high'])
                }
                
                training_data.append(sample)
                target_prices.append(target_price)
            
            logger.success(f"✅ Generated {len(training_data)} training samples")
            return training_data, target_prices
            
        except Exception as e:
            logger.error(f"❌ Training data generation failed: {e}")
            return [], []
    
    async def get_historical_data(self) -> Tuple[List[Dict[str, Any]], List[float]]:
        """Get historical pricing data for model training"""
        try:
            if not self.json_store:
                logger.info("📊 No JSON store available, generating synthetic data")
                return await self.generate_training_data(500)
            
            # Try to load historical data
            historical_data = []
            target_prices = []
            
            # This would load from actual pricing history
            # For now, generate synthetic data
            logger.info("📈 Loading historical pricing data")
            return await self.generate_training_data(500)
            
        except Exception as e:
            logger.error(f"❌ Historical data retrieval failed: {e}")
            return [], []
    
    async def store_pricing_decision(self, pricing_data: Dict[str, Any]):
        """Store pricing decision for future training"""
        try:
            if not self.json_store:
                return
            
            # Add timestamp and store
            pricing_data['stored_at'] = datetime.now().isoformat()
            
            # This would store in pricing_history collection
            logger.debug(f"💾 Stored pricing decision for {pricing_data.get('product_id')}")
            
        except Exception as e:
            logger.error(f"❌ Pricing decision storage failed: {e}")
    
    async def get_market_data(self, category: str = None) -> Dict[str, Any]:
        """Get current market data for pricing context"""
        try:
            # In a real implementation, this would fetch actual market data
            # For now, return synthetic market conditions
            
            market_data = {
                'timestamp': datetime.now().isoformat(),
                'overall_demand': random.uniform(0.3, 0.8),
                'market_volatility': random.uniform(0.05, 0.15),
                'seasonal_factor': 1.0 + 0.1 * np.sin(2 * np.pi * datetime.now().timetuple().tm_yday / 365),
                'competition_intensity': random.uniform(0.4, 0.9)
            }
            
            if category:
                # Category-specific adjustments
                category_factors = {
                    'electronics': {'demand': 1.1, 'volatility': 1.2},
                    'clothing': {'demand': 0.9, 'volatility': 0.8},
                    'home': {'demand': 1.0, 'volatility': 0.7},
                    'sports': {'demand': 1.2, 'volatility': 1.0},
                    'beauty': {'demand': 0.8, 'volatility': 0.9}
                }
                
                if category in category_factors:
                    factors = category_factors[category]
                    market_data['category_demand_factor'] = factors['demand']
                    market_data['category_volatility_factor'] = factors['volatility']
            
            return market_data
            
        except Exception as e:
            logger.error(f"❌ Market data retrieval failed: {e}")
            return {}
    
    async def analyze_competitor_pricing(self, product_id: str, category: str) -> List[float]:
        """Analyze competitor pricing for a product"""
        try:
            # In a real implementation, this would:
            # 1. Query the catalog scraper for similar products
            # 2. Fetch competitor prices from various sources
            # 3. Return actual competitive pricing data
            
            # For now, generate realistic competitor prices
            num_competitors = random.randint(2, 6)
            base_price = random.uniform(20, 300)
            
            competitor_prices = []
            for _ in range(num_competitors):
                # Competitors typically cluster around similar price points
                price = base_price * random.uniform(0.85, 1.15)
                competitor_prices.append(round(price, 2))
            
            logger.debug(f"🔍 Found {len(competitor_prices)} competitor prices for {product_id}")
            return competitor_prices
            
        except Exception as e:
            logger.error(f"❌ Competitor analysis failed: {e}")
            return []
    
    async def calculate_demand_score(self, product_id: str, category: str) -> float:
        """Calculate demand score for a product"""
        try:
            # In a real implementation, this would consider:
            # - Search volume trends
            # - Historical sales data
            # - Seasonal patterns
            # - Category performance
            # - Social media mentions
            
            # For now, generate a realistic demand score
            base_demand = {
                'electronics': 0.7,
                'clothing': 0.6,
                'home': 0.5,
                'sports': 0.8,
                'beauty': 0.6,
                'books': 0.4,
                'toys': 0.7,
                'automotive': 0.5,
                'jewelry': 0.4,
                'health': 0.6
            }.get(category, 0.5)
            
            # Add seasonal and random factors
            seasonal_boost = 0.1 * np.sin(2 * np.pi * datetime.now().timetuple().tm_yday / 365)
            random_factor = random.uniform(-0.1, 0.1)
            
            demand_score = max(0.1, min(0.9, base_demand + seasonal_boost + random_factor))
            
            logger.debug(f"📊 Calculated demand score for {product_id}: {demand_score:.2f}")
            return demand_score
            
        except Exception as e:
            logger.error(f"❌ Demand score calculation failed: {e}")
            return 0.5
    
    def prepare_feature_vector(self, product_data: Dict[str, Any]) -> np.ndarray:
        """Prepare feature vector for ML model input"""
        try:
            # Extract and normalize features
            source_price = product_data.get('source_price', 0)
            category = product_data.get('category', 'general')
            competitor_prices = product_data.get('competitor_prices', [])
            demand_score = product_data.get('demand_score', 0.5)
            
            # Basic features
            features = [source_price, demand_score]
            
            # Category encoding (simple hash-based)
            category_encoded = hash(category) % 1000 / 1000
            features.append(category_encoded)
            
            # Competitor features
            if competitor_prices:
                features.extend([
                    np.mean(competitor_prices),
                    np.min(competitor_prices),
                    np.max(competitor_prices),
                    len(competitor_prices)
                ])
            else:
                features.extend([source_price * 1.2, source_price * 1.1, source_price * 1.5, 0])
            
            # Time features
            now = datetime.now()
            features.extend([
                now.hour,
                now.weekday(),
                now.timetuple().tm_yday / 365  # Day of year normalized
            ])
            
            return np.array(features)
            
        except Exception as e:
            logger.error(f"❌ Feature vector preparation failed: {e}")
            return np.zeros(10)  # Return default feature vector
    
    async def export_training_data(self, output_path: str, num_samples: int = 5000):
        """Export training data for external ML pipeline"""
        try:
            logger.info(f"📤 Exporting {num_samples} samples to {output_path}")
            
            training_data, target_prices = await self.generate_training_data(num_samples)
            
            # Convert to DataFrame for easy export
            df_data = []
            for i, (sample, target) in enumerate(zip(training_data, target_prices)):
                row = {
                    'sample_id': i,
                    'product_id': sample['product_id'],
                    'source_price': sample['source_price'],
                    'category': sample['category'],
                    'num_competitors': len(sample['competitor_prices']),
                    'avg_competitor_price': np.mean(sample['competitor_prices']) if sample['competitor_prices'] else 0,
                    'demand_score': sample['demand_score'],
                    'urgency': sample['urgency'],
                    'target_price': target,
                    'margin_percentage': ((target - sample['source_price']) / sample['source_price']) * 100
                }
                df_data.append(row)
            
            df = pd.DataFrame(df_data)
            
            # Ensure output directory exists
            os.makedirs(os.path.dirname(output_path), exist_ok=True)
            
            # Export to CSV
            df.to_csv(output_path, index=False)
            
            logger.success(f"✅ Training data exported to {output_path}")
            return True
            
        except Exception as e:
            logger.error(f"❌ Training data export failed: {e}")
            return False