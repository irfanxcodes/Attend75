"""The attendance card's "Classes left" sets the planned total. The Courses page
is only a fallback for cards that show "TBD"."""
import logging

from scrapers.portal_scraper import PortalScraper


def _card(code, attended, sessions, left_attr, left_box):
    attr = f" data-classesleft='{left_attr}'" if left_attr is not None else ""
    return f"""
    <div class="ad-card" data-status='warning' data-attended='{attended}' data-sessions='{sessions}'{attr}>
      <div class="ad-card-top"><div>
        <div class="ad-card-code">{code}</div>
        <div class="ad-card-course">Course {code}</div>
      </div></div>
      <a class="ad-card-detail-link" href='swatt.aspx?Code={code}'>history</a>
      <div class="ad-card-stats">
        <div class="ad-card-stat-box"><div class="ad-card-stat-value">{sessions}</div><div class="ad-card-stat-label">Sessions so far</div></div>
        <div class="ad-card-stat-box"><div class="ad-card-stat-value">L</div><div class="ad-card-stat-label">Section</div></div>
        <div class="ad-card-stat-box"><div class="ad-card-stat-value">{left_box}</div><div class="ad-card-stat-label">Classes left</div></div>
      </div>
    </div>"""


HTML = "<html><body><div class='ad-grid'>" + "".join([
    _card("SHGM452", 0, 2, "46", "46"),   # attribute present
    _card("SHIS480", 0, 3, None, "45"),   # only the stat box
    _card("SHIM409", 39, 49, "", "TBD"),  # unknown on the portal
]) + "</div></body></html>"


def _scraper():
    scraper = PortalScraper.__new__(PortalScraper)
    scraper._logger = logging.getLogger("test.classes_left")
    scraper.base_url = "http://portal.test/sz"
    scraper._worker_base = None
    scraper._api_gateway_base = None
    return scraper


def test_card_classes_left_sets_planned_total():
    scraper = _scraper()
    items = scraper._parse_attendance(HTML)["attendance"]
    by_code = {item["code"]: item for item in items}
    assert by_code["SHGM452"]["classes_left"] == "46"
    assert by_code["SHIS480"]["classes_left"] == "45"
    assert by_code["SHGM452"]["section"] == "L"

    # Courses page lists another semester's courses, plus the TBD subject.
    merged = scraper._merge_attendance_with_total_sessions(items, {"SHAE403": 48, "SHIM409": 52})
    by_code = {item["code"]: item for item in merged}
    assert by_code["SHGM452"]["total_sessions"] == 48
    assert by_code["SHGM452"]["remaining_classes"] == 46
    assert by_code["SHIS480"]["total_sessions"] == 48
    assert by_code["SHIS480"]["remaining_classes"] == 45


def test_tbd_falls_back_to_courses_page():
    scraper = _scraper()
    items = scraper._parse_attendance(HTML)["attendance"]
    merged = {i["code"]: i for i in scraper._merge_attendance_with_total_sessions(items, {"SHIM409": 52})}
    assert merged["SHIM409"]["total_sessions"] == 52
    assert merged["SHIM409"]["remaining_classes"] == 3

    # No Courses-page match either: stays unknown, same as before.
    merged = {i["code"]: i for i in scraper._merge_attendance_with_total_sessions(items, {})}
    assert merged["SHIM409"]["total_sessions"] is None
    assert merged["SHIM409"]["remaining_classes"] is None
