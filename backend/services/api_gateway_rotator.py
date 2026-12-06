"""
AWS API Gateway rotator for Fireprox endpoints.
Provides rotating IPs through AWS infrastructure (different IP per region).
"""

import logging
import os
from datetime import datetime, timedelta

logger = logging.getLogger(__name__)


class APIGatewayRotator:
    """
    Rotates through AWS API Gateway endpoints (Fireprox) across multiple regions.
    Each endpoint provides a different AWS IP pool for accessing the portal.
    """

    def __init__(self):
        # Parse comma-separated gateway URLs from environment
        endpoints_str = os.getenv("AWS_API_GATEWAY_ENDPOINTS", "")
        self._endpoints: list[str] = [
            url.strip() for url in endpoints_str.split(",") if url.strip()
        ]
        
        if not self._endpoints:
            logger.warning("[APIGatewayRotator] No AWS_API_GATEWAY_ENDPOINTS configured")
        else:
            logger.info(f"[APIGatewayRotator] Loaded {len(self._endpoints)} API Gateway endpoints")

        # Rotation settings
        self._rotate_every = max(int(os.getenv("AWS_API_GATEWAY_ROTATE_EVERY", "10")), 1)
        self._cooldown_seconds = max(int(os.getenv("AWS_API_GATEWAY_COOLDOWN_SECONDS", "3600")), 60)
        self._session_cooldown_seconds = max(int(os.getenv("AWS_API_GATEWAY_SESSION_COOLDOWN_SECONDS", "300")), 60)
        
        # State tracking
        self._current_index = 0
        self._usage_count = 0
        self._blocked_until: dict[int, datetime] = {}  # index -> unblock time

    def get_gateway_url(self) -> str | None:
        """Return the lowest-latency available region in configured order.

        The first endpoint is Mumbai, followed by Singapore and Virginia. Each
        API Gateway already rotates its own outbound IP, so cross-region
        round-robin only adds latency. Confirmed failures still block an endpoint
        and automatically move login to the next region.
        """
        if not self._endpoints:
            return None

        for index in range(len(self._endpoints)):
            if self._is_blocked(index):
                continue
            self._current_index = index
            self._usage_count += 1
            gateway_url = self._endpoints[index]
            logger.debug(
                "[APIGatewayRotator] Using preferred gateway %d: %s",
                index,
                gateway_url,
            )
            return gateway_url

        logger.error("[APIGatewayRotator] All API Gateways are blocked")
        return None

    def mark_current_blocked(self, is_session_issue: bool = False) -> None:
        """
        Mark the current gateway as blocked. It will be unavailable for cooldown period.
        
        Args:
            is_session_issue: If True, uses shorter session cooldown (5 min).
                            If False, uses full IP block cooldown (1 hour).
        """
        if not self._endpoints:
            return
        
        cooldown = self._session_cooldown_seconds if is_session_issue else self._cooldown_seconds
        unblock_at = datetime.utcnow() + timedelta(seconds=cooldown)
        self._blocked_until[self._current_index] = unblock_at
        
        gateway_url = self._endpoints[self._current_index]
        block_reason = "session issue" if is_session_issue else "IP block"
        logger.warning(
            f"[APIGatewayRotator] Gateway {self._current_index} ({gateway_url}) blocked "
            f"due to {block_reason} until {unblock_at.isoformat()}Z (~{cooldown}s cooldown)"
        )
        
        # Reset usage count and move to next gateway
        self._usage_count = 0
        self._current_index = (self._current_index + 1) % len(self._endpoints)

    def _is_blocked(self, index: int) -> bool:
        """Check if a gateway index is currently blocked."""
        if index not in self._blocked_until:
            return False
        
        unblock_time = self._blocked_until[index]
        if datetime.utcnow() >= unblock_time:
            # Cooldown expired, remove block
            del self._blocked_until[index]
            logger.info(f"[APIGatewayRotator] Gateway {index} cooldown expired, now available")
            return False
        
        return True

    def any_available(self) -> bool:
        """Return True if at least one gateway endpoint is currently unblocked."""
        if not self._endpoints:
            return False
        return any(not self._is_blocked(i) for i in range(len(self._endpoints)))

    def get_status(self) -> dict:
        """Return current rotation status for monitoring."""
        if not self._endpoints:
            return {
                "configured": False,
                "total_endpoints": 0,
                "endpoints": [],
                "current_index": None,
                "current_url": None,
                "usage_count": 0,
                "blocked_count": 0,
            }

        return {
            "configured": True,
            "total_endpoints": len(self._endpoints),
            "endpoints": list(self._endpoints),
            "current_index": self._current_index,
            "current_url": self._endpoints[self._current_index] if not self._is_blocked(self._current_index) else None,
            "usage_count": self._usage_count,
            "rotate_every": self._rotate_every,
            "blocked_count": len([i for i in range(len(self._endpoints)) if self._is_blocked(i)]),
            "blocked_until": {
                i: self._blocked_until[i].isoformat() + "Z"
                for i in range(len(self._endpoints))
                if i in self._blocked_until
            },
        }


# Global singleton instance
api_gateway_rotator = APIGatewayRotator()
