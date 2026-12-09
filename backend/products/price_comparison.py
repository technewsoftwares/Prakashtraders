
import os
import requests

SERPAPI_URL = "https://serpapi.com/search.json"

TARGET_STORES = [
    "amazon",
    "flipkart",
    "croma",
    "reliance digital",
]


def get_price_comparison(product):

    print("[PRICE COMPARISON] Started", flush=True)

    # 1. Check API key
    api_key = os.getenv("SERPAPI_API_KEY", "").strip()

    if not api_key:
        print("[ERROR] SERPAPI_API_KEY is missing", flush=True)
        raise ValueError("SERPAPI_API_KEY is missing")

    print("[SUCCESS] API key is configured", flush=True)

    # 2. Build search query
    query = " ".join(
        str(value).strip()
        for value in [product.brand, product.name]
        if value
    )

    if not query:
        raise ValueError("Product name is missing")

    print(f"[QUERY] {query}", flush=True)

    # 3. Prepare request
    params = {
        "engine": "google_shopping",
        "q": query,
        "gl": "in",
        "hl": "en",
        "location": "India",
        "api_key": api_key,
    }

    # 4. Send request
    try:
        print("[REQUEST] Connecting to SerpApi", flush=True)

        response = requests.get(
            SERPAPI_URL,
            params=params,
            timeout=30
        )

    except requests.exceptions.Timeout:
        print("[ERROR] SerpApi connection timeout", flush=True)
        raise RuntimeError("SerpApi connection timeout") from None

    except requests.exceptions.RequestException as exc:
        print(
            f"[ERROR] Connection failed: {type(exc).__name__}",
            flush=True
        )
        raise RuntimeError("SerpApi connection failed") from None

    print(
        f"[HTTP STATUS] {response.status_code}",
        flush=True
    )

    if response.status_code == 401:
        raise RuntimeError("Invalid SerpApi API key")

    if response.status_code == 429:
        raise RuntimeError("SerpApi search quota or rate limit reached")

    if not response.ok:
        raise RuntimeError(
            f"SerpApi HTTP error: {response.status_code}"
        )

    # 5. Parse response
    try:
        data = response.json()
    except ValueError:
        print("[ERROR] Invalid JSON response", flush=True)
        raise RuntimeError("Invalid SerpApi JSON response") from None

    if data.get("error"):
        print("[ERROR] SerpApi returned an API error", flush=True)
        raise RuntimeError("SerpApi returned an API error")

    shopping_results = data.get("shopping_results") or []

    if not isinstance(shopping_results, list):
        raise ValueError("Invalid shopping results format")

    print(
        f"[RESULTS] Shopping results: {len(shopping_results)}",
        flush=True
    )

    results = []

    # 6. Process competitor results
    for item in shopping_results:

        store = str(item.get("source") or "").strip()
        store_lower = store.lower()

        if not any(
            target in store_lower
            for target in TARGET_STORES
        ):
            continue

        raw_price = item.get("extracted_price")

        if raw_price is None:
            continue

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

        results.append({
            "store": store,
            "title": item.get("title") or product.name,
            "price": price,
            "image": item.get("thumbnail"),
            "link": item.get("product_link"),
        })

    results.sort(key=lambda x: x["price"])

    print(
        f"[SUCCESS] Competitor results: {len(results)}",
        flush=True
    )

    return results
