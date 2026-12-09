import os
import re
import logging
import requests

from difflib import SequenceMatcher

logger = logging.getLogger(__name__)

SERPAPI_URL = "https://serpapi.com/search.json"

TARGET_STORES = [
    "amazon",
    "flipkart",
    "shopsy",
    "croma",
    "reliance digital",
]

STOP_WORDS = {
    "the", "with", "and", "for", "from",
    "new", "latest", "buy", "online",
    "price", "best", "product", "products",
    "available", "sale", "offer",
    "in", "on", "of", "by", "to",
    "a", "an", "is", "are", "this",
    "that", "your", "our", "their",
}

# All patterns use exactly two capture groups.
SPEC_PATTERNS = {
    "capacity": r"\b(\d+(?:\.\d+)?)\s*(l|litre|liter|litres|liters)\b",
    "weight": r"\b(\d+(?:\.\d+)?)\s*(kg|kgs)\b",
    "tonnage": r"\b(\d+(?:\.\d+)?)\s*(ton|tons|tr)\b",
    "screen_size": r"\b(\d+(?:\.\d+)?)\s*(inch|inches)\b",
    "star_rating": r"\b(\d+(?:\.\d+)?)\s*(star)\b",
    "power": r"\b(\d+(?:\.\d+)?)\s*(w|watt|watts|kw)\b",
    "speed": r"\b(\d+(?:\.\d+)?)\s*(rpm)\b",
    "storage": r"\b(\d+(?:\.\d+)?)\s*(gb|tb|mb)\b",
    "battery": r"\b(\d+(?:\.\d+)?)\s*(mah)\b",
}

UNIT_NORMALIZATION = {
    "litre": "l",
    "liter": "l",
    "litres": "l",
    "liters": "l",
    "kgs": "kg",
    "tons": "ton",
    "inches": "inch",
    "watt": "w",
    "watts": "w",
}


# --------------------------------
# TEXT NORMALIZATION
# --------------------------------

def normalize(text):
    text = str(text or "").lower()
    text = re.sub(r"[^a-z0-9.]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def get_tokens(text):
    return {
        word
        for word in normalize(text).split()
        if len(word) > 2 and word not in STOP_WORDS
    }


# --------------------------------
# SPECIFICATION EXTRACTION
# --------------------------------

def extract_specs(text):
    text = normalize(text)
    specs = {}

    for spec_name, pattern in SPEC_PATTERNS.items():

        matches = re.findall(pattern, text)
        normalized_values = []

        for match in matches:

            if not isinstance(match, tuple) or len(match) != 2:
                continue

            value, unit = match

            unit = UNIT_NORMALIZATION.get(unit, unit)

            normalized_values.append(
                (float(value), unit)
            )

        if normalized_values:
            specs[spec_name] = normalized_values

    return specs


def check_specifications(product_text, competitor_title):

    required_specs = extract_specs(product_text)
    competitor_specs = extract_specs(competitor_title)

    for spec_name, required_values in required_specs.items():

        competitor_values = competitor_specs.get(spec_name)

        # Missing specifications are treated as unknown.
        if not competitor_values:
            continue

        # Reject only when the competitor explicitly provides
        # a conflicting value for the same specification.
        matching = any(
            required_value == competitor_value
            and required_unit == competitor_unit

            for required_value, required_unit in required_values

            for competitor_value, competitor_unit in competitor_values
        )

        if not matching:

            print(
                f"[SPEC MISMATCH] {spec_name}: "
                f"Required {required_values}, "
                f"Found {competitor_values}",
                flush=True
            )

            return False

    return True


# --------------------------------
# MODEL NUMBER EXTRACTION
# --------------------------------

def extract_model_numbers(text):

    text = normalize(text)

    pattern = (
        r"\b(?=[a-z0-9]*[a-z])"
        r"(?=[a-z0-9]*\d)"
        r"[a-z0-9]{5,}\b"
    )

    return set(re.findall(pattern, text))


# --------------------------------
# PRODUCT SIMILARITY
# --------------------------------

def calculate_similarity(product, competitor_title):

    brand = normalize(product.brand)

    product_name = str(product.name or "")
    category = str(product.category or "")
    description = str(product.description or "")

    competitor_text = normalize(competitor_title)

    # Check exact model number first.
    model_numbers = extract_model_numbers(product_name)

    competitor_compact = competitor_text.replace(" ", "")

    for model in model_numbers:

        if model in competitor_compact:
            return 1.0

    # Use product name and category as the main matching fields.
    # Description is used as supporting information.
    product_words = get_tokens(
        f"{product_name} {category}"
    )

    competitor_words = get_tokens(competitor_title)

    brand_words = set(brand.split())

    product_words -= brand_words
    product_words -= model_numbers

    if not product_words:
        return 0

    matched_words = product_words & competitor_words

    keyword_score = (
        len(matched_words) / len(product_words)
    )

    sequence_score = SequenceMatcher(
        None,
        " ".join(sorted(product_words)),
        " ".join(sorted(competitor_words))
    ).ratio()

    return (
        keyword_score * 0.75
        + sequence_score * 0.25
    )


# --------------------------------
# MAIN PRICE COMPARISON
# --------------------------------

def get_price_comparison(product):

    print("[PRICE COMPARISON] Started", flush=True)

    # --------------------------------
    # 1. API KEY
    # --------------------------------

    api_key = os.getenv(
        "SERPAPI_API_KEY",
        ""
    ).strip()

    if not api_key:
        raise ValueError("SERPAPI_API_KEY is missing")

    # --------------------------------
    # 2. PRODUCT INFORMATION
    # --------------------------------

    brand = str(product.brand or "").strip()
    product_name = str(product.name or "").strip()
    category = str(product.category or "").strip()

    if not product_name:
        raise ValueError("Product name is missing")

    if not brand:
        raise ValueError("Product brand is missing")

    print(
        f"[PRODUCT] {brand} {product_name}",
        flush=True
    )

    # --------------------------------
    # 3. SEARCH QUERY
    # --------------------------------

    query_parts = [
        brand,
        product_name,
        category,
    ]

    query = " ".join(
        value for value in query_parts if value
    )

    print(f"[QUERY] {query}", flush=True)

    params = {
        "engine": "google_shopping",
        "q": query,
        "gl": "in",
        "hl": "en",
        "location": "India",
        "api_key": api_key,
    }

    # --------------------------------
    # 4. SERPAPI REQUEST
    # --------------------------------

    try:

        response = requests.get(
            SERPAPI_URL,
            params=params,
            timeout=30
        )

        print(
            f"[SERPAPI STATUS] {response.status_code}",
            flush=True
        )

        response.raise_for_status()

        data = response.json()

    except requests.exceptions.Timeout:

        logger.exception("SerpApi timeout")

        raise RuntimeError(
            "SerpApi connection timeout"
        ) from None

    except requests.exceptions.RequestException:

        logger.exception("SerpApi request failed")

        raise RuntimeError(
            "SerpApi connection failed"
        ) from None

    except ValueError:

        logger.exception("Invalid SerpApi JSON response")

        raise RuntimeError(
            "Invalid SerpApi JSON response"
        ) from None

    if data.get("error"):

        logger.error("SerpApi error: %s", data.get("error"))

        raise RuntimeError(
            "SerpApi returned an API error"
        )

    shopping_results = data.get("shopping_results") or []

    if not isinstance(shopping_results, list):
        return []

    print(
        f"[RESULTS] Found {len(shopping_results)} products",
        flush=True
    )

    # --------------------------------
    # 5. PRODUCT MATCHING
    # --------------------------------

    results = []

    normalized_brand = normalize(brand)

    brand_words = set(normalized_brand.split())

    model_numbers = extract_model_numbers(product_name)

    product_words = (
        get_tokens(f"{product_name} {category}")
        - brand_words
        - model_numbers
    )

    minimum_score = 0.25 if len(product_words) <= 2 else 0.30

    for item in shopping_results:

        title = str(item.get("title") or "").strip()

        store = str(item.get("source") or "").strip()

        if not title or not store:
            continue

        store_lower = store.lower()

        # --------------------------------
        # STORE FILTER
        # --------------------------------

        if not any(
            target in store_lower
            for target in TARGET_STORES
        ):
            continue

        normalized_title = normalize(title)

        competitor_words = set(normalized_title.split())

        # --------------------------------
        # BRAND MATCHING
        # --------------------------------

        if not brand_words.issubset(competitor_words):

            print(
                f"[REJECTED] Brand mismatch: {title}",
                flush=True
            )

            continue

        # --------------------------------
        # SPECIFICATION MATCHING
        # --------------------------------

        if not check_specifications(
            product_name,
            title
        ):

            print(
                f"[REJECTED] Specification mismatch: {title}",
                flush=True
            )

            continue

        # --------------------------------
        # SIMILARITY MATCHING
        # --------------------------------

        score = calculate_similarity(
            product,
            title
        )

        competitor_compact = normalized_title.replace(" ", "")

        exact_model_match = any(
            model in competitor_compact
            for model in model_numbers
        )

        print(
            f"[MATCH SCORE] {title}: {score:.2f}",
            flush=True
        )

        if score < minimum_score and not exact_model_match:
            continue

        # --------------------------------
        # PRICE EXTRACTION
        # --------------------------------

        raw_price = item.get("extracted_price")

        try:

            price = float(
                str(raw_price)
                .replace(",", "")
                .replace("₹", "")
                .strip()
            )

        except (ValueError, TypeError):
            continue

        if price <= 0:
            continue

        # --------------------------------
        # SAVE RESULT
        # --------------------------------

        results.append({

            "store": store,

            "title": title,

            "price": price,

            "image": item.get("thumbnail"),

            "link": item.get("product_link"),

            "similarity": round(score * 100, 2),

            "exact_model_match": exact_model_match,

        })

    # --------------------------------
    # 6. SORT RESULTS
    # --------------------------------

    results.sort(
        key=lambda item: item["price"]
    )

    # --------------------------------
    # 7. REMOVE DUPLICATE STORES
    # --------------------------------

    unique_results = []

    seen_stores = set()

    for item in results:

        store = item["store"].lower()

        if store in seen_stores:
            continue

        seen_stores.add(store)

        unique_results.append(item)

    print(
        f"[SUCCESS] Matching products: {len(unique_results)}",
        flush=True
    )

    return unique_results
