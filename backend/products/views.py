from accounts.permissions import IsCustomer, IsAdministrator, IsCustomerOrAdministrator
import random
import requests
import logging

logger = logging.getLogger(__name__)
from .price_comparison import get_price_comparison

from django.db.models import Q
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
from django.core.cache import cache
from .models import Product
from .serializers import ProductSerializer, ProductListSerializer
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework_simplejwt.authentication import JWTAuthentication

class ProductViewSet(viewsets.ModelViewSet):
    queryset = Product.objects.all()
    serializer_class = ProductSerializer
    permission_classes = [AllowAny]
    authentication_classes = [JWTAuthentication]

    def get_permissions(self):

        if self.request.method in [
            "GET", "HEAD", "OPTIONS"
        ]:
            return [AllowAny()]

        return [IsAdministrator()]
   
    # Validate shipping details for administrator writes.
    def _save_shipping_details(self, serializer):
        fields = ("weight", "length", "breadth", "height")
        data = serializer.validated_data
        instance = serializer.instance
        supplied = [field for field in fields if field in data]
        errors = {
            field: "Packed measurements must be greater than zero."
            for field in supplied if data[field] is None or data[field] <= 0
        }
        if errors:
            raise ValidationError(errors)

        changed = instance is None or any(
            data[field] != getattr(instance, field) for field in supplied
        )
        explicitly_verified = data.get("shipping_dimensions_verified") is True

        if explicitly_verified:
            if len(supplied) != len(fields):
                raise ValidationError({
                    "shipping_dimensions_verified":
                        "Supply all four actual packed measurements when verifying."
                })
            verified = True
        elif changed or data.get("shipping_dimensions_verified") is False:
            verified = False
        else:
            verified = instance.shipping_dimensions_verified

        serializer.save(shipping_dimensions_verified=verified)

    def perform_create(self, serializer):
        self._save_shipping_details(serializer)

    def perform_update(self, serializer):
        self._save_shipping_details(serializer)

    def get_queryset(self):
        if self.action in ("update", "partial_update", "destroy"):
            return Product.objects.all().order_by("id")

        qs = Product.objects.filter(is_active=True)

        brand = self.request.query_params.get("brand")
        category = self.request.query_params.get("category")
        search = self.request.query_params.get("q")

        # Main category and subcategory mapping
        category_groups = {

            "kitchen appliances": [
                "Kitchen Appliances",
                "Mixer Grinder",
                "Mixer Grinders",
                "Wet Grinder",
                "Wet Grinders",
                "Gas Stove",
                "Gas Stoves",
                "Induction Stove",
                "Induction Stoves",
                "Induction Cooktop",
                "Induction Cooktops",
                "Electric Kettle",
                "Electric Kettles",
                "Rice Cooker",
                "Rice Cookers",
                "Microwave Oven",
                "Microwave Ovens",
                "Oven",
                "Ovens",
                "Pressure Cooker",
                "Pressure Cookers",
                "Air Fryer",
                "Air Fryers",
                "Juicer",
                "Juicers",
                "Toaster",
                "Toasters",
                "Chimney",
                "Chimneys",
                "Food Processor",
                "Food Processors",
                "Cookware",
            ],

            "furniture": [
                "Furniture",
                "Sofa",
                "Sofas",
                "Sofa Set",
                "Sofa Sets",
                "Bed",
                "Beds",
                "Cot",
                "Cots",
                "Mattress",
                "Mattresses",
                "Dining Table",
                "Dining Tables",
                "Dining Set",
                "Dining Sets",
                "Chair",
                "Chairs",
                "Table",
                "Tables",
                "Wardrobe",
                "Wardrobes",
                "Cupboard",
                "Cupboards",
                "Almirah",
                "Almirahs",
                "Office Furniture",
                "TV Unit",
                "TV Units",
                "Study Table",
                "Study Tables",
                "Recliner",
                "Recliners",
                "Dressing Table",
                "Dressing Tables",
            ],

            "home appliances": [
                "Home Appliances",
                "Refrigerator",
                "Refrigerators",
                "Fridge",
                "Fridges",
                "Washing Machine",
                "Washing Machines",
                "Air Conditioner",
                "Air Conditioners",
                "AC",
                "Air Cooler",
                "Air Coolers",
                "Cooler",
                "Coolers",
                "Fan",
                "Fans",
                "Ceiling Fan",
                "Ceiling Fans",
                "Table Fan",
                "Table Fans",
                "Water Heater",
                "Water Heaters",
                "Geyser",
                "Geysers",
                "Water Purifier",
                "Water Purifiers",
                "Vacuum Cleaner",
                "Vacuum Cleaners",
                "Iron",
                "Irons",
                "Iron Box",
                "Iron Boxes",
                "Inverter",
                "Inverters",
                "Air Purifier",
                "Air Purifiers",
            ],

            "digital products": [
                "Digital Products",
                "Television",
                "Televisions",
                "TV",
                "TVs",
                "LED TV",
                "LED TVs",
                "Smart TV",
                "Smart TVs",
                "Mobile",
                "Mobiles",
                "Mobile Phone",
                "Mobile Phones",
                "Smartphone",
                "Smartphones",
                "Laptop",
                "Laptops",
                "Computer",
                "Computers",
                "Tablet",
                "Tablets",
                "Home Theatre",
                "Home Theatres",
                "Home Theater",
                "Home Theaters",
                "Speaker",
                "Speakers",
                "Soundbar",
                "Soundbars",
                "Headphone",
                "Headphones",
                "Earphones",
                "Smart Watch",
                "Smart Watches",
                "Camera",
                "Cameras",
                "Printer",
                "Printers",
                "Digital Accessories",
                "Mobile Accessories",
                "Computer Accessories",
            ],
        }
        
        # Individual category aliases
        individual_categories = [
            ["Sofa", "Sofas", "Sofa Set", "Sofa Sets"],
            ["Bed", "Beds", "Cot", "Cots"],
            ["Mattress", "Mattresses"],
            ["Dining Table", "Dining Tables", "Dining Set", "Dining Sets"],
            ["Chair", "Chairs"],
            ["Table", "Tables"],
            ["Wardrobe", "Wardrobes"],
            ["Cupboard", "Cupboards", "Almirah", "Almirahs"],
            ["TV Unit", "TV Units"],
            ["Study Table", "Study Tables"],
            ["Recliner", "Recliners"],
            ["Dressing Table", "Dressing Tables"],

            # Kitchen Appliances
            ["Mixer Grinder", "Mixer Grinders"],
            ["Wet Grinder", "Wet Grinders"],
            ["Gas Stove", "Gas Stoves"],
            ["Induction Stove", "Induction Stoves",
             "Induction Cooktop", "Induction Cooktops"],
            ["Electric Kettle", "Electric Kettles"],
            ["Rice Cooker", "Rice Cookers"],
            ["Microwave Oven", "Microwave Ovens"],
            ["Pressure Cooker", "Pressure Cookers"],
            ["Air Fryer", "Air Fryers"],
            ["Juicer", "Juicers"],
            ["Toaster", "Toasters"],
            ["Chimney", "Chimneys"],
            ["Food Processor", "Food Processors"],

            # Home Appliances
            ["Refrigerator", "Refrigerators", "Fridge", "Fridges"],
            ["Washing Machine", "Washing Machines"],
            ["Air Conditioner", "Air Conditioners", "AC"],
            ["Air Cooler", "Air Coolers", "Cooler", "Coolers"],
            ["Fan", "Fans"],
            ["Ceiling Fan", "Ceiling Fans"],
            ["Table Fan", "Table Fans"],
            ["Water Heater", "Water Heaters", "Geyser", "Geysers"],
            ["Water Purifier", "Water Purifiers"],
            ["Vacuum Cleaner", "Vacuum Cleaners"],
            ["Iron", "Irons", "Iron Box", "Iron Boxes"],
            ["Inverter", "Inverters"],
            ["Air Purifier", "Air Purifiers"],

            # Digital Products
            ["Television", "Televisions", "TV", "TVs",
             "LED TV", "LED TVs", "Smart TV", "Smart TVs"],
            ["Mobile", "Mobiles", "Mobile Phone",
             "Mobile Phones", "Smartphone", "Smartphones"],
            ["Laptop", "Laptops"],
            ["Computer", "Computers"],
            ["Tablet", "Tablets"],
            ["Home Theatre", "Home Theatres",
             "Home Theater", "Home Theaters"],
            ["Speaker", "Speakers"],
            ["Soundbar", "Soundbars"],
            ["Headphone", "Headphones"],
            ["Smart Watch", "Smart Watches"],
            ["Camera", "Cameras"],
            ["Printer", "Printers"],
        ]

        # Register every category alias
        for aliases in individual_categories:
            for alias in aliases:
                category_groups[alias.lower()] = aliases


        # Brand filtering
        if brand:
            qs = qs.filter(
                brand__iexact=brand.strip()
            )

        # Main category and individual category filtering
        if category:
            category = category.strip()
            category_key = category.lower()

            if category_key in category_groups:

                category_filter = Q()

                for name in category_groups[category_key]:
                    category_filter |= Q(
                        category__iexact=name
                    )

                qs = qs.filter(category_filter)

            else:
                qs = qs.filter(
                    category__iexact=category
                )

        # Product search
        if search:
            qs = qs.filter(
                Q(name__icontains=search) |
                Q(category__icontains=search) |
                Q(brand__icontains=search)
            )

        return qs.order_by("id")

    def get_serializer_class(self):
        # Use a smaller response for normal category/search listing
        if self.action == "list":
            return ProductListSerializer

        return ProductSerializer

    @action(detail=False, methods=["get"], url_path="random")
    def random_products(self, request):
        qs = Product.objects.filter(is_active=True)

        category = request.query_params.get("category")

        if category:
            qs = qs.filter(
                category__iexact=category.strip()
            )

        product_ids = list(
            qs.values_list("id", flat=True)
        )

        if not product_ids:
            return Response([])

        selected_ids = random.sample(
            product_ids,
            min(10, len(product_ids))
        )

        products = qs.filter(id__in=selected_ids)

        serializer = ProductSerializer(
            products,
            many=True,
            context={"request": request}
        )

        return Response(serializer.data)

    @action(detail=False, methods=["get"], url_path="best")
    def best_products(self, request):
        qs = Product.objects.filter(
            is_best_product=True,
            is_active=True
        )

        product_ids = list(
            qs.values_list("id", flat=True)
        )

        if not product_ids:
            return Response([])

        selected_ids = random.sample(
            product_ids,
            min(10, len(product_ids))
        )

        products = qs.filter(id__in=selected_ids)

        serializer = ProductSerializer(
            products,
            many=True,
            context={"request": request}
        )

        return Response(serializer.data)

    @action(detail=False, methods=["get"], url_path="debug-count")
    def debug_count(self, request):
        return Response({
            "total_products": Product.objects.count(),
            "active_products": Product.objects.filter(
                is_active=True
            ).count(),
            "inactive_products": Product.objects.filter(
                is_active=False
            ).count(),
        })

    
    @action(
        detail=True,
        methods=["get"],
        url_path="price-comparison"
    )
    def price_comparison(self, request, pk=None):

        product = self.get_object()

        own_price = float(product.price)

        # Include product price in the key so price changes
        # create a new cache entry.
        cache_key = (
            f"price_comparison_v2_{product.id}_{own_price}"
        )
        stale_cache_key = f"{cache_key}_stale"

        # 1. Check fresh cache first
        cached_results = cache.get(cache_key)

        if cached_results is not None:
            return Response(cached_results)

        try:
            # 2. Fetch from SerpApi if cache is empty
            results = get_price_comparison(product)

            filtered_results = []
            seen_stores = set()

            for item in results:

                store = str(
                    item.get("store") or ""
                ).strip().lower()

                try:
                    competitor_price = float(
                        item.get("price", 0)
                    )
                except (ValueError, TypeError):
                    continue

                if competitor_price <= own_price:
                    continue

                if not store or store in seen_stores:
                    continue

                seen_stores.add(store)
                filtered_results.append(item)

            # 3. Sort and limit results
            filtered_results.sort(
                key=lambda x: float(x["price"])
            )

            filtered_results = filtered_results[:4]

            response_data = {
                "product_id": product.id,
                "product_name": product.name,
                "prakash_traders_price": own_price,
                "comparison": filtered_results,
                "total_results": len(filtered_results),
                "cached": False,
            }

            # 4. Save successful results for one hour
            cache.set(
                cache_key,
                response_data,
                timeout=3600
            )

            # 5. Keep a backup for 24 hours
            cache.set(
                stale_cache_key,
                response_data,
                timeout=86400
            )

            return Response(response_data)

        except Exception:
            logger.exception(
                "Price comparison failed for product %s",
                product.id
            )

            # 6. Use previously saved results if SerpApi fails
            stale_results = cache.get(stale_cache_key)

            if stale_results is not None:
                stale_results["cached"] = True
                stale_results["stale"] = True

                return Response(stale_results)

            return Response({
                "error": "Price comparison temporarily unavailable",
                "comparison": [],
                "total_results": 0,
            }, status=503)
