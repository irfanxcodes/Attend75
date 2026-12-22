import os

# Tests create many sessions; don't save them to the developer's database.
# tests/test_keep_signed_in.py turns saving on with its own temporary database.
os.environ.setdefault("SESSION_PERSISTENCE_ENABLED", "false")
