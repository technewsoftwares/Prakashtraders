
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

    # Step 1: Check API key
    api_key = os.getenv("SERPAPI_API_KEY")

    if not api_key:
        raise ValueError("SERPAPI_API_KEY is missing in Render environment variables")

    # Step 2: Build product search query
    query = " ".join(
        str(value).strip()
        for value in [product.brand, product.name]
        if value
    )

    if not query:
        raise ValueError("Product name is missing")

    # Step 3: Prepare SerpApi request
    params = {
        "engine": "google_shopping",
        "q": query,
        "gl": "in",
        "hl": "en",
        "location": "India",
        "api_key": api_key,
    }

    # Step 4: Send request
        response = requests.get(
        SERPAPI_URL,
        params=params,
        timeout=30
    )

    if response.status_code == 429:
        raise RuntimeError(
            "SerpApi rate limit or search quota reached (HTTP 429)"
        )

    if response.status_code == 401:
        raise RuntimeError(
            "SerpApi authentication failed (HTTP 401)"
        )

    if not response.ok:
        raise RuntimeError(
            f"SerpApi request failed (HTTP {response.status_code})"
        )
    data = response.json()

    # SerpApi can return an API error even with HTTP 200
    if data.get("error"):
        raise ValueError(f"SerpApi error: {data['error']}")

    shopping_results = data.get("shopping_results") or []

    if not isinstance(shopping_results, list):
        raise ValueError("Invalid shopping results format from SerpApi")

    results = []

    # Step 6: Process shopping results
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
                str(raw_price).replace(",", "").replace("₹", "").strip()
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

    # Step 7: Sort prices
    results.sort(
        key=lambda x: x["price"]
    )

    return results
