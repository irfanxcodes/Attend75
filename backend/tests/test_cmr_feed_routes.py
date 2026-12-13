import asyncio

from fastapi.responses import RedirectResponse

from routers import notices as notices_router


def test_cmr_feed_route_returns_college_specific_payload(monkeypatch):
    captured = []

    def fake_fetch(token, force_refresh):
        captured.append((token, force_refresh))
        return {
            "posts": [{"id": "post-1", "body": "Update"}],
            "categories": ["Notification"],
            "total": 1,
            "college_id": "cmr",
        }

    monkeypatch.setattr(notices_router, "fetch_cmr_feed", fake_fetch)

    response = asyncio.run(
        notices_router.cmr_feed(token="cmr-token", force_refresh=True)
    )

    assert captured == [("cmr-token", True)]
    assert response.status == "success"
    assert response.data["college_id"] == "cmr"
    assert response.data["total"] == 1


def test_cmr_feed_document_route_redirects_without_referring_token(monkeypatch):
    document_hash = "a" * 32
    monkeypatch.setattr(
        notices_router,
        "fetch_cmr_feed_document",
        lambda token, requested_hash: {
            "url": "https://fdn.dhondi.ai/feedLoad/test/circular.pdf",
            "hash": requested_hash,
        },
    )

    response = asyncio.run(
        notices_router.cmr_feed_document(document_hash, token="cmr-token")
    )

    assert isinstance(response, RedirectResponse)
    assert response.status_code == 307
    assert response.headers["location"] == "https://fdn.dhondi.ai/feedLoad/test/circular.pdf"
    assert response.headers["referrer-policy"] == "no-referrer"
