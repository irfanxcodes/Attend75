"""City Clash places: the curated Hyderabad spots students can check in to.

Pins were matched against OpenStreetMap or Wikipedia coordinates. The spots
around the IBS campus use the Google Maps pins students shared, because
OpenStreetMap has no cafés mapped there yet. Spots a short walk apart are
merged into one capture point, because phone GPS cannot reliably tell places
about 50 m apart. Places of worship, pubs, colleges and offices are
deliberately left out.

Rarity follows distance from the main IBS campus in Donthanpally: the further
the trip, the rarer the spot and the more XP a visit earns.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

# Main IBS / ICFAI campus, Donthanpally (OpenStreetMap campus centre).
CAMPUS_CENTER = (17.42221, 78.21822)

CATEGORIES: dict[str, str] = {
    "cafe": "Cafés",
    "food": "Food trail",
    "heritage": "Heritage",
    "nature": "Lakes & parks",
    "fun": "Fun & culture",
    "trip": "Day trips",
}

RARITY_XP: dict[str, int] = {"common": 10, "rare": 15, "epic": 25, "legendary": 50}


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in metres."""
    radius = 6_371_000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(a))


def rarity_for_distance(distance_km: float) -> str:
    if distance_km <= 17:
        return "common"
    if distance_km <= 23:
        return "rare"
    if distance_km <= 33:
        return "epic"
    return "legendary"


@dataclass(frozen=True)
class Place:
    id: str
    name: str
    area: str
    category: str
    emoji: str
    lat: float
    lng: float
    radius_m: int
    blurb: str
    includes: tuple[str, ...] = field(default_factory=tuple)

    @property
    def distance_from_campus_km(self) -> float:
        return haversine_m(CAMPUS_CENTER[0], CAMPUS_CENTER[1], self.lat, self.lng) / 1000

    @property
    def rarity(self) -> str:
        return rarity_for_distance(self.distance_from_campus_km)

    @property
    def visit_xp(self) -> int:
        return RARITY_XP[self.rarity]


PLACES: tuple[Place, ...] = (
    # ── Around the IBS campus ────────────────────────────────────────────────
    # Shops opposite the gate stand 10-25 m apart, so each cluster is one spot.
    # The two gate clusters are about 90 m apart; 40 m radii keep them separate.
    Place("hive-pallavi", "Hive & Pallavi", "Opposite IBS gate", "cafe", "🐝",
          17.41845, 78.21873, 40, "Hive's café and kitchen, plus chai and snacks at Pallavi, opposite the gate.",
          ("Hive Cafe", "Hive Kitchen", "Pallavi Teas & Snacks")),
    Place("kadhambas-kakas", "Kadhamba's & Kaka's", "Near IBS gate", "food", "🍛",
          17.41848, 78.21787, 40, "Biryani, Chinese and family meals a minute's walk from the gate.",
          ("Kadhamba's Kitchen", "Kaka's Restaurant")),
    Place("bru-cafe-ibs", "Bru Cafe", "IBS campus", "cafe", "☕",
          17.42088, 78.21693, 45, "A coffee stop inside the IBS campus."),
    Place("maa-village", "Maa Village", "Donthanpally", "food", "🍲",
          17.42222, 78.21083, 80, "Arabian and Chinese plates on Shankarpally Road, just west of campus."),
    Place("kovfi-cafe-gelato", "KOVFI Cafe & Gelato", "Mokila", "cafe", "🍦",
          17.43636, 78.17863, 80, "Coffee, breakfast and gelato on Mokila Road."),
    # ── Near campus ──────────────────────────────────────────────────────────
    Place("gandipet-lakefront", "Gandipet Lakefront", "Osman Sagar", "nature", "🌅",
          17.37597, 78.31691, 900, "Sunset drives along the Osman Sagar reservoir."),
    Place("mrugavani-park", "Mrugavani National Park", "Chilkur", "nature", "🦌",
          17.35523, 78.33816, 900, "Spotted deer and quiet forest trails."),
    Place("dlf-food-street", "DLF Food Street", "Gachibowli", "food", "🍢",
          17.44710, 78.35575, 350, "Gachibowli's late-night street food lane."),
    Place("shah-ghouse-gachibowli", "Shah Ghouse", "Gachibowli", "food", "🍛",
          17.42960, 78.37780, 160, "Biryani and haleem opposite Biodiversity Park."),
    Place("heart-cup-coffee", "Heart Cup Coffee", "Kondapur", "cafe", "☕",
          17.45971, 78.36865, 140, "A student favourite with live-music nights."),
    Place("botanical-garden", "Botanical Garden", "Kondapur", "nature", "🌿",
          17.45477, 78.35723, 450, "Picnic lawns and walking trails in the IT corridor."),
    Place("sarath-city-amb", "Sarath City Mall & AMB Cinemas", "Kondapur", "fun", "🎬",
          17.45732, 78.36348, 230, "A giant mall with one of the city's best cinemas.",
          ("Sarath City Capital Mall", "AMB Cinemas")),
    # ── West Hyderabad ───────────────────────────────────────────────────────
    Place("ikea-hitec", "IKEA", "HITEC City", "fun", "🛋️",
          17.43876, 78.37512, 200, "Famous for its food court and cheap desserts."),
    Place("inorbit-mall", "Inorbit Mall", "Madhapur", "fun", "🛍️",
          17.43455, 78.38670, 220, "A lakeside mall at the end of the cable bridge."),
    Place("durgam-cheruvu-bridge", "Durgam Cheruvu Cable Bridge", "Madhapur", "nature", "🌉",
          17.43170, 78.39000, 380, "The bridge lights up in colour every night."),
    Place("shilparamam", "Shilparamam", "Madhapur", "fun", "🎨",
          17.45147, 78.37746, 220, "A crafts village with food stalls and fairs."),
    Place("golconda-fort", "Golconda Fort", "Golconda", "heritage", "🏰",
          17.38337, 78.40110, 450, "Climb to the top for the best view of the city."),
    Place("qutb-shahi-tombs", "Qutb Shahi Tombs", "Golconda", "heritage", "🏯",
          17.39620, 78.39830, 450, "Restored royal tombs in a sprawling garden."),
    Place("taramati-baradari", "Taramati Baradari", "Gandipet Road", "heritage", "🎶",
          17.37600, 78.37840, 250, "A hilltop pavilion that hosts open-air shows."),
    Place("jubilee-road-36", "Jubilee Hills Road No. 36", "Jubilee Hills", "cafe", "🌆",
          17.43440, 78.40380, 600, "The city's busiest café and restaurant strip."),
    Place("autumn-leaf-cafe", "Autumn Leaf Cafe", "Jubilee Hills", "cafe", "🍂",
          17.43379, 78.40201, 120, "A garden café in an old house, loved for brunch."),
    Place("concu", "Conçu", "Banjara Hills", "cafe", "🍰",
          17.42240, 78.43403, 120, "French-style pastries and desserts."),
    Place("chutneys-jubilee", "Chutneys", "Jubilee Hills", "food", "🥞",
          17.42967, 78.40961, 130, "Dosas with a row of chutneys for breakfast."),
    Place("kbr-park", "KBR National Park", "Jubilee Hills", "nature", "🦚",
          17.42018, 78.42052, 700, "Morning walks with peacocks in the city's green heart."),
    Place("lulu-mall", "Lulu Mall", "Kukatpally", "fun", "🛍️",
          17.48996, 78.39312, 250, "One of the city's newest and biggest malls."),
    # ── Central Hyderabad ────────────────────────────────────────────────────
    Place("roastery-coffee-house", "Roastery Coffee House", "Banjara Hills", "cafe", "☕",
          17.42328, 78.43155, 120, "Garden seating and coffee roasted in-house."),
    Place("lamakaan", "Lamakaan", "Banjara Hills", "fun", "🎤",
          17.42099, 78.44731, 130, "Cheap chai, open mics and plays in an open courtyard."),
    Place("cafe-niloufer", "Cafe Niloufer", "Red Hills", "cafe", "🫖",
          17.40060, 78.46285, 130, "Irani chai and Osmania biscuits at the original café."),
    Place("hussain-sagar", "Hussain Sagar & Lumbini Park", "Hussain Sagar", "nature", "⛵",
          17.40971, 78.47282, 350, "Take a boat out to the giant Buddha statue in the lake.",
          ("Lumbini Park", "Buddha Statue")),
    Place("necklace-road", "Necklace Road & Eat Street", "Necklace Road", "food", "🌃",
          17.42213, 78.46533, 300, "Lakeside food stalls and an evening breeze.",
          ("Eat Street",)),
    Place("prasads-imax", "Prasads Multiplex", "Necklace Road", "fun", "🍿",
          17.41270, 78.46575, 200, "A giant IMAX screen and a buzzing food court."),
    Place("snow-world", "Snow World", "Lower Tank Bund", "fun", "❄️",
          17.41438, 78.48083, 150, "Real snow, slides and snowball fights indoors."),
    Place("birla-science", "Birla Science Museum", "Adarsh Nagar", "fun", "🔭",
          17.40331, 78.46953, 200, "Planetarium shows and a dinosaur gallery.",
          ("Birla Planetarium",)),
    Place("nehru-zoo", "Nehru Zoological Park", "Bahadurpura", "fun", "🦁",
          17.35300, 78.44800, 750, "Safari rides and a toy train in a huge zoo."),
    Place("sudha-cars", "Sudha Cars Museum", "Bahadurpura", "fun", "🚗",
          17.35680, 78.45450, 200, "Hand-built cars shaped like burgers and cameras."),
    # ── Old City and Abids ───────────────────────────────────────────────────
    Place("charminar", "Charminar & Laad Bazaar", "Old City", "heritage", "🏛️",
          17.36180, 78.47420, 220, "The city's icon, with bangle lanes and Irani chai next door.",
          ("Laad Bazaar", "Nimrah Cafe")),
    Place("chowmahalla-palace", "Chowmahalla Palace", "Old City", "heritage", "🕰️",
          17.35758, 78.47171, 150, "The Nizams' palace of chandeliers and vintage cars."),
    Place("salar-jung-museum", "Salar Jung Museum", "Darulshifa", "heritage", "🖼️",
          17.37139, 78.48015, 200, "A vast art collection, home of the Veiled Rebecca."),
    Place("pista-house", "Pista House", "Shalibanda", "food", "🥣",
          17.35638, 78.47349, 110, "The haleem people queue for during Ramzan."),
    Place("shadab", "Shadab", "Ghansi Bazaar", "food", "🍛",
          17.36875, 78.47554, 110, "Old City biryani that locals swear by."),
    Place("hotel-nayaab", "Hotel Nayaab", "Old City", "food", "🍳",
          17.36953, 78.47686, 100, "Nihari and paya for a classic Hyderabadi breakfast."),
    Place("moazzam-jahi-market", "Moazzam Jahi Market", "Abids", "food", "🍨",
          17.38420, 78.47510, 180, "Karachi Bakery, Famous Ice Cream and Ram Ki Bandi dosas.",
          ("Karachi Bakery", "Famous Ice Cream", "Ram Ki Bandi")),
    Place("subhan-bakery", "Subhan Bakery", "Nampally", "food", "🍪",
          17.39224, 78.46513, 120, "Osmania biscuits fresh from the oven."),
    Place("gokul-chat", "Gokul Chat", "Koti", "food", "🥟",
          17.38508, 78.48617, 120, "Koti's always-crowded chaat counter."),
    Place("bawarchi", "Bawarchi", "RTC X Roads", "food", "🍛",
          17.40640, 78.49750, 130, "Big-portion biryani at RTC X Roads."),
    Place("cafe-bahar", "Cafe Bahar", "Basheerbagh", "food", "🍛",
          17.39972, 78.47858, 120, "A biryani favourite near Basheerbagh."),
    # ── Secunderabad ─────────────────────────────────────────────────────────
    Place("paradise", "Paradise", "Secunderabad", "food", "🍗",
          17.44150, 78.48725, 150, "The biryani that made Hyderabad famous."),
    Place("alpha-hotel", "Alpha Hotel", "Secunderabad", "cafe", "🫖",
          17.43382, 78.50204, 180, "Irani chai opposite Secunderabad station since 1957."),
    # ── Day trips ────────────────────────────────────────────────────────────
    Place("ananthagiri-hills", "Ananthagiri Hills", "Vikarabad", "trip", "⛰️",
          17.31400, 77.86200, 2000, "Forest treks and viewpoints west of campus."),
    Place("kotpally-reservoir", "Kotpally Reservoir", "Vikarabad", "trip", "🛶",
          17.36880, 77.75370, 2500, "Kayaking and lakeside camping."),
    Place("ramoji-film-city", "Ramoji Film City", "Abdullapurmet", "trip", "🎥",
          17.25214, 78.67982, 1500, "Walk through film sets in a giant studio city."),
    Place("wonderla", "Wonderla", "Raviryal", "trip", "🎢",
          17.21714, 78.52892, 500, "Roller coasters and water slides for a full day out."),
    Place("bhongir-fort", "Bhongir Fort", "Bhongir", "trip", "🧗",
          17.51530, 78.89250, 500, "Rock climbing and a fort on one giant boulder."),
)

PLACES_BY_ID: dict[str, Place] = {place.id: place for place in PLACES}

if len(PLACES_BY_ID) != len(PLACES):  # pragma: no cover - guards accidental duplicates
    raise RuntimeError("City Clash place ids must be unique")
