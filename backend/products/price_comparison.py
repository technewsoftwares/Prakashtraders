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

# Specifications and their standard units
SPEC_PATTERNS = {
    "capacity": r"\b(\d+(?:\.\d+)?)\s*(l|litre|liter|litres|liters)\b",
    "weight": r"\b(\d+(?:\.\d+)?)\s*(kg|kgs)\b",
    "tonnage": r"\b(\d+(?:\.\d+)?)\s*(ton|tons|tr)\b",
    "screen_size": r"\b(\d+(?:\.\d+)?)\s*(inch|inches)\b",
    "star_rating": r"\b(\d+(?:\.\d+)?)\s*star\b",
    "power": r"\b(\d+(?:\.\d+)?)\s*(w|watt|watts|kw)\b",
    "speed": r"\b(\d+(?:\.\d+)?)\s*rpm\b",
    "storage": r"\b(\d+(?:\.\d+)?)\s*(gb|tb|mb)\b",
    "battery": r"\b(\d+(?:\.\d+)?)\s*mah\b",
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


def normalize(text):

    text = str(text or "").lower()

    text = re.sub(r"[^a-z0-9.]", " ", text)

    return re.sub(r"\s+", " ", text).strip()


def get_tokens(text):

    return {
        word
        for word in normalize(text).split()
        if len(word) > 2
        and word not in STOP_WORDS
    }


def extract_specs(text):

    text = normalize(text)

    specs = {}

    for spec_name, pattern in SPEC_PATTERNS.items():

        matches = re.findall(pattern, text)

        normalized_values = []

        for value, unit in matches:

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

    # Missing specifications in competitor title
    # are not automatically considered mismatches.
    for spec_name, required_values in required_specs.items():

        competitor_values = competitor_specs.get(spec_name)

        if not competitor_values:
            continue

        for required_value, required_unit in required_values:

            for competitor_value, competitor_unit in competitor_values:

                if required_unit != competitor_unit:
                    continue

                if required_value != competitor_value:

                    print(
                        f"[SPEC MISMATCH] {spec_name}: "
                        f"{required_value} vs {competitor_value}",
                        flush=True
                    )

                    return False

    return True


def extract_model_numbers(text):

    text = normalize(text)

    # Identify model identifiers such as GLD2256ZAPZ
    pattern = r"\b(?=[a-z0-9]*[a-z])(?=[a-z0-9]*\d)[a-z0-9]{5,}\b"

    return set(re.findall(pattern, text))


def calculate_similarity(product, competitor_title):

    brand = normalize(product.brand)

    product_name = str(product.name or "")

    category = str(product.category or "")

    description = str(product.description or "")

    competitor_text = normalize(competitor_title)

    # Combine existing database fields
    product_information = " ".join([
        product_name,
        category,
        description,
    ])

    normalized_information = normalize(product_information)

    # 1. Check model number
    model_numbers = extract_model_numbers(product_name)

    for model in model_numbers:

        if model in competitor_text.replace(" ", ""):

            return 1.0

    # 2. Extract meaningful product keywords
    product_words = get_tokens(product_information)

    competitor_words = get_tokens(competitor_title)

    brand_words = set(brand.split())

    product_words -= brand_words

    # Remove model numbers from keyword matching.
    for model in model_numbers:
        product_words.discard(model)

    if not product_words:

        # Category-only fallback
        category_words = get_tokens(category)

        category_words -= brand_words

        if not category_words:
            return 0

        matched = category_words & competitor_words

        return len(matched) / len(category_words)

    # 3. Keyword similarity
    matched_words = product_words & competitor_words

    keyword_score = (
        len(matched_words) / len(product_words)
    )

    # 4. Text similarity
    sequence_score = SequenceMatcher(
        None,
        " ".join(sorted(product_words)),
        " ".join(sorted(competitor_words))
    ).ratio()

    # 5. Weighted score
    final_score = (
        keyword_score * 0.75
        + sequence_score * 0.25
    )

    return final_score


def get_price_comparison(product):

    print("[PRICE COMPARISON] Started", flush=True)

    # ----------------------------------
    # 1. API KEY
    # ----------------------------------

    api_key = os.getenv(
        "SERPAPI_API_KEY",
        ""
    ).strip()

    if not api_key:

        raise ValueError(
            "SERPAPI_API_KEY is missing"
        )

    # ----------------------------------
    # 2. PRODUCT DETAILS
    # ----------------------------------

    brand = str(product.brand or "").strip()

    product_name = str(product.name or "").strip()

    category = str(product.category or "").strip()

    description = str(product.description or "").strip()

    if not product_name:

        raise ValueError(
            "Product name is missing"
        )

    if not brand:

        raise ValueError(
            "Product brand is missing"
        )

    # ----------------------------------
    # 3. BUILD SMART SEARCH QUERY
    # ----------------------------------

    # Use existing database information.
    # This supports model-number-only product names.

    description_words = description[:250]

    query_parts = [
        brand,
        product_name,
        category,
        description_words,
    ]

    query = " ".join(
        value
        for value in query_parts
        if value
    )

    print(
        f"[QUERY] {query}",
        flush=True
    )

    params = {
        "engine": "google_shopping",
        "q": query,
        "gl": "in",
        "hl": "en",
        "location": "India",
        "api_key": api_key,
    }

    # ----------------------------------
    # 4. SERPAPI REQUEST
    # ----------------------------------

    try:

        response = requests.get(
            SERPAPI_URL,
            params=params,
            timeout=30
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

    if data.get("error"):

        raise RuntimeError(
            "SerpApi returned an API error"
        )

    shopping_results = (
        data.get("shopping_results") or []
    )

    if not isinstance(shopping_results, list):

        return []

    print(
        f"[RESULTS] Found {len(shopping_results)} products",
        flush=True
    )

    # ----------------------------------
    # 5. PRODUCT MATCHING
    # ----------------------------------

    results = []

    normalized_brand = normalize(brand)

    brand_words = set(normalized_brand.split())

    for item in shopping_results:

        title = str(
            item.get("title") or ""
        ).strip()

        store = str(
            item.get("source") or ""
        ).strip()

        if not title or not store:
            continue

        store_lower = store.lower()

        # Check supported stores
        if not any(
            target in store_lower
            for target in TARGET_STORES
        ):

            continue

        normalized_title = normalize(title)

        competitor_words = set(
            normalized_title.split()
        )

        # ----------------------------------
        # BRAND VERIFICATION
        # ----------------------------------

        if not brand_words.issubset(competitor_words):

            print(
                f"[REJECTED] Brand mismatch: {title}",
                flush=True
            )

            continue

        # ----------------------------------
        # SPECIFICATION VERIFICATION
        # ----------------------------------

        if not check_specifications(
            " ".join([
                product_name,
                category,
                description,
            ]),
            title
        ):

            print(
                f"[REJECTED] Specification mismatch: {title}",
                flush=True
            )

            continue

        # ----------------------------------
        # SIMILARITY SCORE
        # ----------------------------------

        score = calculate_similarity(
            product,
            title
        )

        print(
            f"[MATCH SCORE] {title}: {score:.2f}",
            flush=True
        )

        # Adaptive threshold
        product_information = " ".join([
            product_name,
            category,
            description,
        ])

        product_words = get_tokens(
            product_information
        ) - brand_words

        model_numbers = extract_model_numbers(
            product_name
        )

        product_words -= model_numbers

        if len(product_words) <= 2:

            minimum_score = 0.25

        else:

            minimum_score = 0.30

        # Exact model match can bypass threshold
        exact_model_match = any(
            model in normalized_title.replace(" ", "")
            for model in model_numbers
        )

        if (
            score < minimum_score
            and not exact_model_match
        ):

            continue

        # ----------------------------------
        # PRICE EXTRACTION
        # ----------------------------------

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

        # ----------------------------------
        # SAVE RESULT
        # ----------------------------------

        results.append({

            "store": store,

            "title": title,

            "price": price,

            "image": item.get("thumbnail"),

            "link": item.get("product_link"),

            "similarity": round(
                score * 100,
                2
            ),

            "exact_model_match": exact_model_match,

        })

    # ----------------------------------
    # 6. REMOVE DUPLICATE STORES
    # ----------------------------------

    results.sort(
        key=lambda item: item["price"]
    )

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
