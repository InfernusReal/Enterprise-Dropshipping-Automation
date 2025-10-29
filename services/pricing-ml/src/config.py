from pydantic_settings import BaseSettings
from typing import Optional
import os

class Settings(BaseSettings):
    """Application settings"""
    
    # Service configuration
    port: int = 9006
    host: str = "0.0.0.0"
    environment: str = "development"
    api_version: str = "v1"
    
    # MLflow configuration
    mlflow_tracking_uri: str = "http://localhost:5000"
    mlflow_experiment_name: str = "pricing_optimization"
    
    # Event bus configuration
    event_bus_type: str = "memory"
    kafka_broker: str = "localhost:9092"
    rabbitmq_url: str = "amqp://localhost:5672"
    
    # ML model configuration
    default_margin_target: float = 0.25
    competitor_weight: float = 0.6
    demand_weight: float = 0.4
    price_update_threshold: float = 0.05
    
    # Data sources
    json_store_path: str = "../../data"
    catalog_service_url: str = "http://localhost:8001"
    
    # Model paths
    models_directory: str = "./models"
    data_directory: str = "./data"
    
    # Performance settings
    batch_size: int = 100
    max_concurrent_requests: int = 50
    cache_ttl_seconds: int = 300
    
    # Pricing strategies
    strategies: dict = {
        "aggressive": {
            "margin_target": 0.15,
            "competitor_weight": 0.8,
            "description": "Low margin, high competition focus"
        },
        "balanced": {
            "margin_target": 0.25,
            "competitor_weight": 0.6,
            "description": "Balanced margin and competition"
        },
        "premium": {
            "margin_target": 0.35,
            "competitor_weight": 0.4,
            "description": "High margin, quality focus"
        },
        "penetration": {
            "margin_target": 0.10,
            "competitor_weight": 0.9,
            "description": "Market penetration pricing"
        }
    }
    
    class Config:
        env_file = ".env"
        case_sensitive = False
        extra = "ignore"  # Ignore extra fields like 'node_env'