import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor, GradientBoostingRegressor
from sklearn.linear_model import LinearRegression
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import train_test_split
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
import joblib
import mlflow
import mlflow.sklearn
from datetime import datetime
from typing import Dict, List, Tuple, Any, Optional
from loguru import logger
import os

class PricingModel:
    """ML models for pricing optimization"""
    
    def __init__(self, model_type: str = "random_forest"):
        self.model_type = model_type
        self.model = None
        self.scaler = StandardScaler()
        self.feature_columns = [
            'source_price', 'category_encoded', 'competitor_avg', 'competitor_min', 
            'competitor_max', 'demand_score', 'hour_of_day', 'day_of_week',
            'seasonal_factor', 'market_volatility'
        ]
        self.is_trained = False
        self.performance_metrics = {}
        
    def initialize_model(self):
        """Initialize the ML model based on type"""
        if self.model_type == "random_forest":
            self.model = RandomForestRegressor(
                n_estimators=100,
                max_depth=10,
                min_samples_split=5,
                min_samples_leaf=2,
                random_state=42,
                n_jobs=-1
            )
        elif self.model_type == "gradient_boosting":
            self.model = GradientBoostingRegressor(
                n_estimators=100,
                learning_rate=0.1,
                max_depth=6,
                random_state=42
            )
        elif self.model_type == "linear":
            self.model = LinearRegression()
        else:
            raise ValueError(f"Unsupported model type: {self.model_type}")
        
        logger.info(f"🤖 Initialized {self.model_type} pricing model")
    
    def prepare_features(self, data: Dict[str, Any]) -> np.ndarray:
        """Prepare features for model prediction"""
        try:
            # Extract features
            source_price = data.get('source_price', 0)
            category = data.get('category', 'general')
            competitor_prices = data.get('competitor_prices', [])
            demand_score = data.get('demand_score', 0.5)
            
            # Calculate competitor statistics
            if competitor_prices:
                competitor_avg = np.mean(competitor_prices)
                competitor_min = np.min(competitor_prices)
                competitor_max = np.max(competitor_prices)
            else:
                competitor_avg = source_price * 1.2  # Default assumption
                competitor_min = source_price * 1.1
                competitor_max = source_price * 1.5
            
            # Time-based features
            now = datetime.now()
            hour_of_day = now.hour
            day_of_week = now.weekday()
            
            # Category encoding (simple hash-based)
            category_encoded = hash(category) % 1000 / 1000
            
            # Market factors (simplified)
            seasonal_factor = 1.0 + 0.1 * np.sin(2 * np.pi * now.timetuple().tm_yday / 365)
            market_volatility = 0.1  # Default volatility
            
            features = np.array([
                source_price,
                category_encoded,
                competitor_avg,
                competitor_min,
                competitor_max,
                demand_score,
                hour_of_day,
                day_of_week,
                seasonal_factor,
                market_volatility
            ]).reshape(1, -1)
            
            return features
            
        except Exception as e:
            logger.error(f"❌ Feature preparation failed: {e}")
            raise
    
    def train(self, training_data: List[Dict[str, Any]], target_prices: List[float]) -> Dict[str, float]:
        """Train the pricing model"""
        try:
            logger.info(f"🎯 Training {self.model_type} model with {len(training_data)} samples")
            
            if not self.model:
                self.initialize_model()
            
            # Prepare features
            features_list = []
            for data_point in training_data:
                features = self.prepare_features(data_point)
                features_list.append(features.flatten())
            
            X = np.array(features_list)
            y = np.array(target_prices)
            
            # Split data
            X_train, X_test, y_train, y_test = train_test_split(
                X, y, test_size=0.2, random_state=42
            )
            
            # Scale features
            X_train_scaled = self.scaler.fit_transform(X_train)
            X_test_scaled = self.scaler.transform(X_test)
            
            # Train model
            self.model.fit(X_train_scaled, y_train)
            
            # Evaluate model
            y_pred = self.model.predict(X_test_scaled)
            
            metrics = {
                'mae': mean_absolute_error(y_test, y_pred),
                'rmse': np.sqrt(mean_squared_error(y_test, y_pred)),
                'r2': r2_score(y_test, y_pred),
                'mape': np.mean(np.abs((y_test - y_pred) / y_test)) * 100
            }
            
            self.performance_metrics = metrics
            self.is_trained = True
            
            logger.success(f"✅ Model trained successfully - R²: {metrics['r2']:.3f}, MAE: {metrics['mae']:.2f}")
            
            return metrics
            
        except Exception as e:
            logger.error(f"❌ Model training failed: {e}")
            raise
    
    def predict(self, data: Dict[str, Any]) -> Tuple[float, float]:
        """Predict optimal price and confidence"""
        try:
            if not self.is_trained:
                raise ValueError("Model not trained yet")
            
            # Prepare features
            features = self.prepare_features(data)
            features_scaled = self.scaler.transform(features)
            
            # Make prediction
            predicted_price = self.model.predict(features_scaled)[0]
            
            # Calculate confidence (simplified)
            confidence = min(0.95, max(0.5, self.performance_metrics.get('r2', 0.7)))
            
            return float(predicted_price), float(confidence)
            
        except Exception as e:
            logger.error(f"❌ Price prediction failed: {e}")
            return 0.0, 0.0
    
    def get_feature_importance(self) -> Dict[str, float]:
        """Get feature importance from the trained model"""
        try:
            if not self.is_trained or not hasattr(self.model, 'feature_importances_'):
                return {}
            
            importance_dict = {}
            for i, column in enumerate(self.feature_columns):
                importance_dict[column] = float(self.model.feature_importances_[i])
            
            return importance_dict
            
        except Exception as e:
            logger.error(f"❌ Feature importance extraction failed: {e}")
            return {}
    
    def save_model(self, model_path: str) -> bool:
        """Save trained model to disk"""
        try:
            if not self.is_trained:
                logger.warning("⚠️ Cannot save untrained model")
                return False
            
            # Create model directory
            os.makedirs(os.path.dirname(model_path), exist_ok=True)
            
            # Save model and scaler
            model_data = {
                'model': self.model,
                'scaler': self.scaler,
                'model_type': self.model_type,
                'feature_columns': self.feature_columns,
                'performance_metrics': self.performance_metrics,
                'timestamp': datetime.now().isoformat()
            }
            
            joblib.dump(model_data, model_path)
            logger.success(f"✅ Model saved to {model_path}")
            
            return True
            
        except Exception as e:
            logger.error(f"❌ Model saving failed: {e}")
            return False
    
    def load_model(self, model_path: str) -> bool:
        """Load trained model from disk"""
        try:
            if not os.path.exists(model_path):
                logger.warning(f"⚠️ Model file not found: {model_path}")
                return False
            
            model_data = joblib.load(model_path)
            
            self.model = model_data['model']
            self.scaler = model_data['scaler']
            self.model_type = model_data['model_type']
            self.feature_columns = model_data['feature_columns']
            self.performance_metrics = model_data['performance_metrics']
            self.is_trained = True
            
            logger.success(f"✅ Model loaded from {model_path}")
            return True
            
        except Exception as e:
            logger.error(f"❌ Model loading failed: {e}")
            return False

class ModelEnsemble:
    """Ensemble of multiple pricing models"""
    
    def __init__(self):
        self.models = {
            'random_forest': PricingModel('random_forest'),
            'gradient_boosting': PricingModel('gradient_boosting'),
            'linear': PricingModel('linear')
        }
        self.model_weights = {
            'random_forest': 0.5,
            'gradient_boosting': 0.3,
            'linear': 0.2
        }
        
    def train_all(self, training_data: List[Dict[str, Any]], target_prices: List[float]) -> Dict[str, Dict[str, float]]:
        """Train all models in the ensemble"""
        results = {}
        
        for model_name, model in self.models.items():
            try:
                logger.info(f"🔄 Training {model_name} model")
                metrics = model.train(training_data, target_prices)
                results[model_name] = metrics
                
            except Exception as e:
                logger.error(f"❌ Failed to train {model_name}: {e}")
                results[model_name] = {"error": str(e)}
        
        # Update weights based on performance
        self._update_weights(results)
        
        return results
    
    def predict_ensemble(self, data: Dict[str, Any]) -> Tuple[float, float]:
        """Predict using ensemble of models"""
        predictions = []
        confidences = []
        weights = []
        
        for model_name, model in self.models.items():
            if model.is_trained:
                try:
                    price, confidence = model.predict(data)
                    predictions.append(price)
                    confidences.append(confidence)
                    weights.append(self.model_weights[model_name])
                    
                except Exception as e:
                    logger.warning(f"⚠️ {model_name} prediction failed: {e}")
                    continue
        
        if not predictions:
            logger.error("❌ No models available for prediction")
            return 0.0, 0.0
        
        # Weighted average
        predictions = np.array(predictions)
        confidences = np.array(confidences)
        weights = np.array(weights)
        weights = weights / weights.sum()  # Normalize weights
        
        final_price = np.average(predictions, weights=weights)
        final_confidence = np.average(confidences, weights=weights)
        
        return float(final_price), float(final_confidence)
    
    def _update_weights(self, results: Dict[str, Dict[str, float]]):
        """Update model weights based on performance"""
        total_score = 0
        scores = {}
        
        for model_name, metrics in results.items():
            if "error" not in metrics and "r2" in metrics:
                # Use R² score for weighting (higher is better)
                score = max(0, metrics["r2"])
                scores[model_name] = score
                total_score += score
        
        if total_score > 0:
            for model_name in scores:
                self.model_weights[model_name] = scores[model_name] / total_score
            
            logger.info(f"📊 Updated model weights: {self.model_weights}")
    
    def save_ensemble(self, base_path: str) -> bool:
        """Save all models in the ensemble"""
        try:
            success_count = 0
            for model_name, model in self.models.items():
                model_path = os.path.join(base_path, f"{model_name}_model.joblib")
                if model.save_model(model_path):
                    success_count += 1
            
            # Save ensemble metadata
            metadata = {
                'model_weights': self.model_weights,
                'timestamp': datetime.now().isoformat()
            }
            metadata_path = os.path.join(base_path, "ensemble_metadata.joblib")
            joblib.dump(metadata, metadata_path)
            
            logger.success(f"✅ Ensemble saved: {success_count}/{len(self.models)} models")
            return success_count > 0
            
        except Exception as e:
            logger.error(f"❌ Ensemble saving failed: {e}")
            return False
    
    def load_ensemble(self, base_path: str) -> bool:
        """Load all models in the ensemble"""
        try:
            success_count = 0
            for model_name, model in self.models.items():
                model_path = os.path.join(base_path, f"{model_name}_model.joblib")
                if model.load_model(model_path):
                    success_count += 1
            
            # Load ensemble metadata
            metadata_path = os.path.join(base_path, "ensemble_metadata.joblib")
            if os.path.exists(metadata_path):
                metadata = joblib.load(metadata_path)
                self.model_weights = metadata.get('model_weights', self.model_weights)
            
            logger.success(f"✅ Ensemble loaded: {success_count}/{len(self.models)} models")
            return success_count > 0
            
        except Exception as e:
            logger.error(f"❌ Ensemble loading failed: {e}")
            return False