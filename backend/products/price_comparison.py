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
    "a", "an", "is", "are",
}

GENERIC_WORDS = {
    "double", "single", "door", "doors",
    "frost", "free", "freezer",
    "refrigerator", "refrigerators",
    "fridge", "fridges",
    "washing", "machine", "machines",
    "automatic", "semi", "fully",
    "star", "rating",
}


def normalize(text):
    text = str(text or "").lower()
    text = re.sub(r"[^a-z0-9.]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def get_tokens(text):

    return {
        word
        for word in normalize(text).split()
        if len(word) > 1 and word not in STOP_WORDS
    }


def extract_specs(text):

    text = normalize(text)

    patterns = [
        r"\b\d+(?:\.\d+)?\s*(?:l|litre|liter|litres|liters)\b",
        r"\b\d+(?:\.\d+)?\s*(?:kg|kgs)\b",
        r"\b\d+(?:\.\d+)?\s*(?:ton|tons|tr)\b",
        r"\b\d+(?:\.\d+)?\s*(?:inch|inches)\b",
        r"\b\d+(?:\.\d+)?\s*(?:star)\b",
        r"\b\d+(?:\.\d+)?\s*(?:w|watt|watts|kw)\b",
        r"\b\d+(?:\.\d+)?\s*(?:rpm)\b",
        r"\b\d+(?:\.\d+)?\s*(?:gb|tb|mb)\b",
        r"\b\d+(?:\.\d+)?\s*(?:mah)\b",
    ]

    specs = set()

    for pattern in patterns:

        matches = re.findall(pattern, text)

        for match in matches:
            specs.add(normalize(match))

    return specs


def check_specifications(product_name, competitor_title):

    required_specs = extract_specs(product_name)
    competitor_specs = extract_specs(competitor_title)

    if not required_specs:
        return True

    # Reject conflicting specifications of the same type.
    for required in required_specs:

        required_value = re.search(
            r"\d+(?:\.\d+)?",
            required
        )

        required_unit = re.sub(
            r"\d+(?:\.\d+)?",
            "",
            required
        ).strip()

        if not required_value:
            continue

        for competitor in competitor_specs:

            competitor_unit = re.sub(
                r"\d+(?:\.\d+)?",
                "",
                competitor
            ).strip()

            if competitor_unit == required_unit:

                competitor_value = re.search(
                    r"\d+(?:\.\d+)?",
                    competitor
                )

                if (
                    competitor_value
                    and competitor_value.group()
                    != required_value.group()
                ):
                    return False

    return True


def calculate_similarity(product_name, competitor_title, brand):

    product_text = normalize(product_name)
    competitor_text = normalize(competitor_title)
    normalized_brand = normalize(brand)

    # Remove brand from product-name matching
    product_words = get_tokens(product_text)
    competitor_words = get_tokens(competitor_text)

    brand_words = set(normalized_brand.split())

    required_words = product_words - brand_words

    if not required_words:
        return 0

    matched_words = required_words & competitor_words

    keyword_score = (
        len(matched_words) / len(required_words)
    )

    sequence_score = SequenceMatcher(
        None,
        product_text,
        competitor_text
    ).ratio()

    # Give more importance to keyword matching
    final_score = (
        keyword_score * 0.75
        + sequence_score * 0.25
    )

    return final_score


def get_price_comparison(product):

    print("[PRICE COMPARISON] Started", flush=True)

    # 1. API KEY
    api_key = os.getenv("SERPAPI_API_KEY", "").strip()

    if not api_key:
        raise ValueError("SERPAPI_API_KEY is missing")

    # 2. PRODUCT DETAILS
    brand = str(product.brand or "").strip()
    product_name = str(product.name or "").strip()

    if not product_name:
        raise ValueError("Product name is missing")

    if not brand:
        raise ValueError("Product brand is missing")

    # 3. SEARCH QUERY
    query = f"{brand} {product_name}"

    print(f"[QUERY] {query}", flush=True)

    params = {
        "engine": "google_shopping",
        "q": query,
        "gl": "in",
        "hl": "en",
        "location": "India",
        "api_key": api_key,
    }

    # 4. SERPAPI REQUEST
    try:

        response = requests.get(
            SERPAPI_URL,
            params=params,
            timeout=30
        )

        response.raise_for_status()

        data = response.json()

    except requests.exceptions.RequestException:

        logger.exception("SerpApi request failed")

        raise RuntimeError(
            "SerpApi connection failed"
        ) from None

    if data.get("error"):
        raise RuntimeError("SerpApi returned an API error")

    shopping_results = data.get("shopping_results") or []

    if not isinstance(shopping_results, list):
        return []

    print(
        f"[RESULTS] Found {len(shopping_results)} products",
        flush=True
    )

    results = []

    normalized_brand = normalize(brand)

    # 5. MATCH PRODUCTS
    for item in shopping_results:

        title = str(item.get("title") or "").strip()

        store = str(item.get("source") or "").strip()

        if not title or not store:
            continue

        store_lower = store.lower()

        # Check supported stores
        if not any(
            target in store_lower
            for target in TARGET_STORES
        ):
            continue

        # Brand verification
        normalized_title = normalize(title)

        if normalized_brand not in normalized_title:
            continue

        # Specification verification
        if not check_specifications(
            product_name,
            title
        ):
            print(
                f"[REJECTED] Specification mismatch: {title}",
                flush=True
            )
            continue

        # Product similarity
        score = calculate_similarity(
            product_name,
            title,
            brand
        )

        print(
            f"[MATCH SCORE] {title}: {score:.2f}",
            flush=True
        )

        # Minimum similarity threshold
        if score < 0.55:
            continue

        # Extract price
        raw_price = item.get("extracted_price")

        try:
            price = float(raw_price)
        except (ValueError, TypeError):
            continue

        if price <= 0:
            continue

        # Save result
        results.append({
            "store": store,
            "title": title,
            "price": price,
            "image": item.get("thumbnail"),
            "link": item.get("product_link"),
            "similarity": round(score * 100, 2),
        })

    # 6. SORT RESULTS
    results.sort(
        key=lambda item: item["price"]
    )

    print(
        f"[SUCCESS] Matching products: {len(results)}",
        flush=True
    )

    return results
