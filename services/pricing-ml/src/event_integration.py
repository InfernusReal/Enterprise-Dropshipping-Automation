import asyncio
import json
import os
import sys
from typing import Dict, Any, Optional
from datetime import datetime
from loguru import logger

# Add parent directories to path for shared modules
sys.path.append(os.path.join(os.path.dirname(__file__), '..', '..', 'shared'))

try:
    from event_bus import InMemoryEventBus, KafkaEventBus
except ImportError:
    logger.warning("⚠️ Event bus modules not available, using fallback")
    InMemoryEventBus = None
    KafkaEventBus = None

class EventBusClient:
    """Client for interacting with the event bus system"""
    
    def __init__(self, settings):
        self.settings = settings
        self.event_bus = None
        self.is_connected = False
        
    async def connect(self):
        """Connect to the event bus"""
        try:
            if not InMemoryEventBus:
                logger.warning("⚠️ Event bus not available, running in isolation mode")
                return
            
            bus_type = self.settings.event_bus_type
            
            if bus_type == "kafka" and KafkaEventBus:
                self.event_bus = KafkaEventBus()
                logger.info("🔗 Connecting to Kafka event bus")
            else:
                self.event_bus = InMemoryEventBus()
                logger.info("🔗 Connecting to in-memory event bus")
            
            await self.event_bus.initialize()
            self.is_connected = True
            logger.success("✅ Event bus connected")
            
        except Exception as e:
            logger.error(f"❌ Event bus connection failed: {e}")
            self.is_connected = False
    
    async def disconnect(self):
        """Disconnect from the event bus"""
        try:
            if self.event_bus and hasattr(self.event_bus, 'close'):
                await self.event_bus.close()
            self.is_connected = False
            logger.info("🔌 Event bus disconnected")
            
        except Exception as e:
            logger.error(f"❌ Event bus disconnection failed: {e}")
    
    async def emit(self, event_type: str, data: Dict[str, Any]):
        """Emit an event to the event bus"""
        try:
            if not self.is_connected or not self.event_bus:
                logger.debug(f"📤 Event bus not available, skipping emit: {event_type}")
                return
            
            event_data = {
                'type': event_type,
                'data': data,
                'timestamp': datetime.now().isoformat(),
                'source': 'pricing-ml'
            }
            
            await self.event_bus.emit(event_type, event_data)
            logger.debug(f"📤 Emitted event: {event_type}")
            
        except Exception as e:
            logger.error(f"❌ Event emission failed: {e}")
    
    async def subscribe(self, event_type: str, handler):
        """Subscribe to an event type"""
        try:
            if not self.is_connected or not self.event_bus:
                logger.debug(f"📥 Event bus not available, skipping subscription: {event_type}")
                return
            
            await self.event_bus.subscribe(event_type, handler)
            logger.info(f"📥 Subscribed to event: {event_type}")
            
        except Exception as e:
            logger.error(f"❌ Event subscription failed: {e}")
    
    async def unsubscribe(self, event_type: str):
        """Unsubscribe from an event type"""
        try:
            if not self.is_connected or not self.event_bus:
                return
            
            await self.event_bus.unsubscribe(event_type)
            logger.info(f"📤 Unsubscribed from event: {event_type}")
            
        except Exception as e:
            logger.error(f"❌ Event unsubscription failed: {e}")