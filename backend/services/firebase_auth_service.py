import os
import logging
from pathlib import Path

import firebase_admin
from firebase_admin import auth, credentials


class FirebaseAuthError(Exception):
    pass


logger = logging.getLogger(__name__)


_DEFAULT_SERVICE_ACCOUNT_FILE = Path(__file__).resolve().parent.parent / "firebase-service-account.json"


def _service_account_project(path: Path) -> str | None:
    try:
        import json
        return json.loads(path.read_text()).get("project_id")
    except Exception:
        return None


def _resolve_credentials_path(
    project_id: str | None = None,
    default_file: Path = _DEFAULT_SERVICE_ACCOUNT_FILE,
) -> str | None:
    explicit_path = os.getenv("FIREBASE_SERVICE_ACCOUNT_FILE", "").strip()
    if explicit_path:
        return explicit_path

    google_app_credentials = os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "").strip()
    if google_app_credentials:
        return google_app_credentials

    # The deploy guide copies the service account to backend/firebase-service-account.json,
    # but neither env var above is set on the server. Use that file only if it
    # belongs to the same Firebase project as the web app: a key for another
    # project makes every Google login fail with an "incorrect aud" error.
    if default_file.exists():
        file_project = _service_account_project(default_file)
        if project_id and file_project and file_project != project_id:
            logger.error(
                "Firebase service account file is for project %s, but FIREBASE_PROJECT_ID is %s; "
                "not using it. FCM push needs a service account for %s.",
                file_project, project_id, project_id,
            )
            return None
        return str(default_file)
    return None


def initialize_firebase() -> None:
    if firebase_admin._apps:
        return

    # Must match the web app's Firebase config (VITE_FIREBASE_PROJECT_ID).
    project_id = os.getenv("FIREBASE_PROJECT_ID", "").strip() or None
    options = {"projectId": project_id} if project_id else None
    credentials_path = _resolve_credentials_path(project_id)
    if credentials_path:
        path = Path(credentials_path).expanduser().resolve()
        if not path.exists():
            logger.error("Firebase credentials file not found at path=%s", path)
            raise FirebaseAuthError("Firebase credentials file not found")

        cred = credentials.Certificate(str(path))
        firebase_admin.initialize_app(cred, options)
        logger.info("Firebase Admin initialized with service account path=%s", path)
        return

    if project_id:
        # Verifying Google sign-in tokens only needs the project ID (Google's
        # public signing keys are fetched without credentials). Sending FCM
        # pushes still needs a service account for this project.
        firebase_admin.initialize_app(options=options)
        logger.warning(
            "Firebase Admin initialized for project %s without a service account: "
            "Google login works; FCM push sending needs a service account for this project.",
            project_id,
        )
        return

    # Fallback: rely on default environment credentials if available.
    try:
        firebase_admin.initialize_app()
        logger.info("Firebase Admin initialized with default application credentials")
    except Exception as exc:
        logger.exception("Firebase Admin SDK initialization failed")
        raise FirebaseAuthError("Unable to initialize Firebase Admin SDK") from exc


def verify_firebase_id_token(id_token: str) -> dict:
    token = (id_token or "").strip()
    if not token:
        raise FirebaseAuthError("id_token is required")

    initialize_firebase()

    try:
        decoded = auth.verify_id_token(token)
    except Exception as exc:
        logger.warning("Firebase ID token verification failed: %s", exc)
        raise FirebaseAuthError("Invalid Firebase ID token") from exc

    return {
        "firebase_uid": decoded.get("uid"),
        "email": decoded.get("email"),
        "display_name": decoded.get("name") or decoded.get("email") or decoded.get("uid"),
    }
