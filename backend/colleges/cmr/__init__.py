"""CMR portal package.

The authentication and attendance adapter is isolated here. Login remains
disabled until the remaining runtime routing and user-experience phases pass.
"""

from colleges.cmr.config import DEFINITION

__all__ = ["DEFINITION"]
