import hmac
import hashlib
import base64
import json
import uuid
import traceback
import re
import os

from decimal import Decimal, InvalidOperation

import requests

from django.conf import settings
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from django.db import transaction as db_transaction
from django.http import JsonResponse
from django.utils.html import escape
from django.views.decorators.csrf import csrf_exempt

from accounts.permissions import (
    IsCustomer,
    IsAdministrator,
)

from accounts.brevo import send_brevo_email
from products.models import Product

from rest_framework import serializers
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from rest_framework.response import Response
from rest_framework.views import APIView

from rest_framework_simplejwt.authentication import (
    JWTAuthentication,
)

from .models import (
    Order,
    OrderItem,
    OrderTracking,
    Transaction,
    ShiprocketShipment,
    SalesInvoice,
)

from .shiprocket import (
    get_shiprocket_token,
    check_serviceability,
)

from .customer_shipping import (
    calculate_shipping,
    ShippingQuoteSerializer,
    CUSTOMER_DELIVERY_CHARGE,
)


# ==========================================
# VALIDATE ORDER ITEMS
# ==========================================

def checkout_is_test_order(items):
    """Classify orders using server-controlled product IDs.

    Unset/blank: retain legacy protection for temporarily test-priced items.
    "none": no products are designated as payment-test products.
    Comma-separated positive IDs: only those products are payment-test items.
    Existing orders retain their original stored test status.
    """
    raw = os.getenv("CHECKOUT_TEST_PRODUCT_IDS", "").strip()

    if not raw:
        return any(item["price"] <= Decimal("1.00") for item in items)

    if raw.lower() == "none":
        return False

    parts = [part.strip() for part in raw.split(",")]
    if any(
        not part.isascii()
        or not part.isdigit()
        or int(part) <= 0
        for part in parts
    ):
        raise RuntimeError("Invalid CHECKOUT_TEST_PRODUCT_IDS configuration.")

    test_ids = {int(part) for part in parts}
    return any(item["id"] in test_ids for item in items)


def validate_order_items(request, items):

    if not isinstance(items, list) or not items:
        raise ValueError("Your cart is empty.")

    quantities = {}

    for item in items:

        if not isinstance(item, dict):
            raise ValueError("Invalid cart item.")

        product_id = str(item.get("id", ""))
        quantity = str(item.get("qty", 1))

        if (
            not product_id.isascii()
            or not product_id.isdigit()
        ):
            raise ValueError("Invalid product ID.")

        if (
            not quantity.isascii()
            or not quantity.isdigit()
        ):
            raise ValueError("Invalid quantity.")

        product_id = int(product_id)
        quantity = int(quantity)

        if product_id <= 0 or quantity <= 0:
            raise ValueError(
                "Invalid product or quantity."
            )

        quantities[product_id] = (
            quantities.get(product_id, 0)
            + quantity
        )

    verified_items = []
    total_amount = Decimal("0.00")

    for product_id, quantity in quantities.items():

        product = Product.objects.filter(
            id=product_id,
            is_active=True,
        ).first()

        if not product:
            raise ValueError(
                "Product is not available."
            )

        if product.stock < quantity:
            raise ValueError(
                f"Insufficient stock for {product.name}"
            )

        if (
            product.price is None
            or not product.price.is_finite()
            or product.price <= 0
        ):
            raise ValueError(
                "Invalid product price."
            )

        image_url = None

        for image in [
            product.image_1,
            product.image_2,
            product.image_3,
            product.image_4,
            product.image_5,
        ]:

            if image:

                image_url = request.build_absolute_uri(
                    image.url
                )

                break

        total_amount += product.price * quantity

        verified_items.append({

            "id": product.id,
            "name": product.name,
            "price": product.price,
            "qty": quantity,
            "image": image_url,

            "billing_snapshot": {
                "version": 1,
                "verified": False,
                "product_id": product.pk,
                "sku": product.sku,
                "hsn_code": product.hsn_code,

                "gst_rate": (
                    str(product.gst_rate)
                    if product.gst_rate is not None
                    else None
                ),

                "pricing": None,
                "supply": None,
                "unit_price": str(product.price),
                "quantity": quantity,
            },

        })

    return verified_items, total_amount


# ==========================================
# CREATE ORDER - FREE DELIVERY
# ==========================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsCustomer])
def create_order(request):

    try:

        if not isinstance(request.data, dict):

            return JsonResponse({
                "error": "Invalid checkout data."
            }, status=400)

        data = request.data.copy()

        # ==================================
        # CUSTOMER ADDRESS VALIDATION
        # ==================================

        for field, minimum, maximum in (
            ("name", 3, 100),
            ("address", 10, 1000),
            ("city", 2, 100),
            ("district", 2, 100),
            ("state", 2, 100),
        ):

            value = data.get(field)

            if (
                not isinstance(value, str)
                or not minimum <= len(
                    value.strip()
                ) <= maximum
            ):

                return JsonResponse({
                    "error": f"Invalid {field}."
                }, status=400)

            data[field] = value.strip()

        # ==================================
        # MOBILE NUMBER VALIDATION
        # ==================================

        mobile = data.get("mobile", "")

        if (
            not isinstance(mobile, str)
            or not re.fullmatch(
                r"[6-9][0-9]{9}",
                mobile.strip(),
            )
        ):

            return JsonResponse({
                "error": (
                    "Enter a valid 10-digit "
                    "Indian mobile number."
                )
            }, status=400)

        data["mobile"] = mobile.strip()

        # ==================================
        # EMAIL VALIDATION
        # ==================================

        email = (
            data.get("email")
            or request.user.email
        )

        try:

            if (
                not isinstance(email, str)
                or len(email.strip()) > 254
            ):

                raise ValidationError(
                    "Invalid email"
                )

            validate_email(email.strip())

        except ValidationError:

            return JsonResponse({
                "error": (
                    "Enter a valid email address."
                )
            }, status=400)

        data["email"] = email.strip()

        # ==================================
        # VERIFY PRODUCTS AND DELIVERY
        # ==================================

        try:

            serializer = ShippingQuoteSerializer(
                data={
                    "pincode": data.get("pincode"),
                    "items": data.get("items", []),
                }
            )

            if not serializer.is_valid():

                return JsonResponse({
                    "error": "Invalid shipping details."
                }, status=400)

            shipping_input = serializer.validated_data

            items, product_subtotal = (
                validate_order_items(
                    request,
                    shipping_input["items"],
                )
            )

            # ==================================
            # MINIMUM PAYMENT AMOUNT
            # ==================================
            #
            # Every authenticated customer
            # can pay ₹1 or above.
            #
            # No individual customer ID
            # restriction is required.
            # ==================================

            if product_subtotal < Decimal("1.00"):

                return JsonResponse({
                    "error": (
                        "Minimum order amount is ₹1."
                    )
                }, status=400)

            # Test status is controlled by server configuration.
            # When no explicit policy is configured, keep the
            # previous low-price test protection.

            is_test_payment = checkout_is_test_order(items)

            # ==================================
            # SHIPROCKET DELIVERY VERIFICATION
            # ==================================

            quote = calculate_shipping(
                shipping_input["pincode"],
                shipping_input["items"],
            )

            selected_courier = next(
                (

                    courier

                    for courier in quote[
                        "available_couriers"
                    ]

                    if str(courier["courier_id"])
                    == str(data.get("courier_id", ""))

                ),
                None,
            )

            if not selected_courier:

                raise ValueError(
                    "Please select an available courier."
                )

            # ==================================
            # VERIFY CURRENT PRODUCT PRICE
            # ==================================

            if Decimal(
                quote["product_subtotal"]
            ) != product_subtotal:

                raise ValueError(
                    "Product price changed. "
                    "Refresh checkout."
                )

            # ==================================
            # MERCHANT COURIER COST
            # ==================================

            merchant_courier_cost = Decimal(
                selected_courier["shipping_charge"]
            )

            # ==================================
            # CUSTOMER FREE DELIVERY
            # ==================================

            shipping_charge = CUSTOMER_DELIVERY_CHARGE

            verified_amount = (
                product_subtotal + shipping_charge
            )

            # ==================================
            # VERIFY CUSTOMER PAYMENT AMOUNT
            # ==================================

            submitted_amount = Decimal(
                str(data.get("amount", 0))
            )

            if (
                not submitted_amount.is_finite()
                or submitted_amount != verified_amount
            ):

                return JsonResponse({

                    "error": (
                        "Product price changed. "
                        "Refresh checkout and check "
                        "delivery again."
                    ),

                    "verified_amount":
                        str(verified_amount),

                }, status=400)

            if verified_amount > Decimal("99999999.99"):

                raise ValueError(
                    "Order amount exceeds limit."
                )

            amount = float(verified_amount)

        except (
            ValueError,
            InvalidOperation,
            TypeError,
        ) as error:

            return JsonResponse({
                "error": str(error)
            }, status=400)

        except RuntimeError:

            return JsonResponse({
                "error": (
                    "Unable to verify delivery availability."
                )
            }, status=503)

        # ==================================
        # GENERATE ORDER ID
        # ==================================

        order_id = (
            f"ORD_{uuid.uuid4().hex[:10]}"
        )

        # ==================================
        # CASHFREE PAYMENT CONFIGURATION
        # ==================================

        payload = {

            "order_id": order_id,

            "order_amount": amount,

            "order_currency": "INR",

            "customer_details": {

                "customer_id": order_id,

                "customer_name": data.get(
                    "name",
                    "Customer",
                ),

                "customer_email": (
                    data.get("email")
                    or request.user.email
                ),

                "customer_phone": data.get(
                    "mobile",
                    "",
                ),

            },

            "order_meta": {

                "notify_url": (
                    "https://prakashtraders-backend-m7wf.onrender.com"
                    "/api/webhook/"
                ),

            },

        }

        headers = {

            "x-client-id":
                settings.CASHFREE_CLIENT_ID,

            "x-client-secret":
                settings.CASHFREE_CLIENT_SECRET,

            "x-api-version":
                "2023-08-01",

            "Content-Type":
                "application/json",

        }

        # ==================================
        # CREATE CASHFREE PAYMENT SESSION
        # ==================================

        response = requests.post(

            "https://api.cashfree.com/pg/orders",

            json=payload,

            headers=headers,

            timeout=30,

        )

        print(
            "CASHFREE STATUS:",
            response.status_code,
        )

        result = response.json()

        if response.status_code not in (200, 201):

            return JsonResponse({
                "error": (
                    "Cashfree could not create "
                    "the payment session."
                )
            }, status=502)

        if (
            not isinstance(result, dict)
            or not result.get("payment_session_id")
        ):

            return JsonResponse({
                "error": (
                    "Cashfree returned an invalid "
                    "payment session."
                )
            }, status=502)

        # ==================================
        # SAVE ORDER
        # ==================================

        with db_transaction.atomic():

            order = Order.objects.create(

                user=request.user,

                order_id=order_id,

                cashfree_order_id=order_id,

                name=data.get("name", ""),

                mobile=data.get("mobile", ""),

                email=(
                    data.get("email")
                    or request.user.email
                    or ""
                ),

                address=data.get("address", ""),

                city=data.get("city", ""),

                district=data.get("district", ""),

                state=data.get("state", ""),

                pincode=shipping_input["pincode"],

                product_subtotal=product_subtotal,

                shipping_charge=shipping_charge,

                selected_courier_id=str(
                    selected_courier["courier_id"]
                ),

                selected_courier_name=(
                    selected_courier["courier_name"]
                ),

                package_details=quote["package"],

                total_amount=verified_amount,

                status="PENDING",

                is_test_order=is_test_payment,

                fulfillment_approved=False,

            )

            # ==================================
            # CREATE ORDER TRACKING
            # ==================================

            OrderTracking.objects.create(

                order=order,

                status="ORDER_PLACED",

                message=(
                    "Your order has been "
                    "placed successfully."
                ),

            )

            # ==================================
            # SAVE ORDER PRODUCTS
            # ==================================

            for item in items:

                OrderItem.objects.create(

                    order=order,

                    billing_snapshot=(
                        item["billing_snapshot"]
                    ),

                    product_name=item.get("name", ""),

                    product_image=(
                        item.get("image")
                        or item.get("image_1")
                    ),

                    price=item.get("price", 0),

                    quantity=item.get("qty", 1),

                )

        # ==================================
        # ADMIN ORDER EMAIL
        # ==================================

        items_html = ""

        for item in items:

            items_html += f"""

                • {escape(str(item.get('name', '')))}
                <br>

                Qty: {item.get('qty', 1)}
                <br>

                Price: ₹{item.get('price')}
                <br><br>

            """

        admin_message = f"""

        <h2>New Order Received</h2>

        <b>Order ID:</b>
        {escape(order_id)}<br>

        <b>Name:</b>
        {escape(str(data.get("name", "")))}<br>

        <b>Mobile:</b>
        {escape(str(data.get("mobile", "")))}<br>

        <b>Email:</b>
        {escape(str(data.get("email", "")))}<br><br>

        <b>Address:</b><br>

        {escape(str(data.get("address", "")))}<br>

        {escape(str(data.get("city", "")))}<br>

        {escape(str(data.get("district", "")))}<br>

        {escape(str(data.get("state", "")))}<br>

        {escape(str(shipping_input["pincode"]))}
        <br><br>

        <h3>Products</h3>

        {items_html}

        <hr>

        <h3>Delivery Details</h3>

        <b>Selected Courier:</b>
        {escape(str(selected_courier["courier_name"]))}
        <br>

        <b>Customer Delivery Charge:</b>
        ₹{shipping_charge} (FREE DELIVERY)<br>

        <b>Estimated Merchant Courier Cost:</b>
        ₹{merchant_courier_cost}<br>

        <hr>

        <b>Product Amount:</b>
        ₹{product_subtotal}<br>

        <h3>Total Payable: ₹{verified_amount}</h3>

        <p>Payment Status: PENDING</p>

        """

        try:

            send_brevo_email(

                to_email="sathishns1011@gmail.com",

                subject="New Order Received",

                message=admin_message,

            )

            print("ADMIN EMAIL SENT SUCCESSFULLY")

        except Exception:

            print("ADMIN EMAIL FAILED")
            traceback.print_exc()

        # ==================================
        # RETURN PAYMENT SESSION
        # ==================================

        return JsonResponse({

            "order_id": order_id,

            "payment_session_id":
                result["payment_session_id"],

            "product_subtotal":
                str(product_subtotal),

            "shipping_charge":
                str(shipping_charge),

            "total_amount":
                str(verified_amount),

            "free_delivery": True,

        })

    except requests.RequestException:

        traceback.print_exc()

        return JsonResponse({

            "error": (
                "Payment service temporarily unavailable."
            )

        }, status=503)

    except Exception:

        print("CREATE ORDER ERROR")
        traceback.print_exc()

        return JsonResponse({

            "error": (
                "Unable to create order. Please try again."
            )

        }, status=500)


# ==========================================
# PAYMENT CONFIRMATION EMAILS
# ==========================================

def send_payment_confirmation_emails(
    order,
    transaction_id,
):

    customer_email = (
        order.user.email.strip()

        if order.user and order.user.email

        else ""
    )

    item_rows = []

    for item in order.items.all():

        item_rows.append(f"""

            <tr>

                <td>
                    {escape(item.product_name)}
                </td>

                <td>
                    {item.quantity}
                </td>

                <td>
                    ₹{item.price}
                </td>

            </tr>

        """)

    items_html = (

        "".join(item_rows)

        or "<tr><td colspan='3'>No items found</td></tr>"

    )

    delivery_display = (

        "FREE DELIVERY"

        if order.shipping_charge == Decimal("0.00")

        else f"₹{order.shipping_charge}"

    )

    message = f"""

    <html>
    <body>

        <h2>Prakash Traders — Payment Receipt</h2>
        <p>Payment acknowledgement only; not a GST tax invoice.
        Your official invoice is issued separately by Prakash Traders.</p>

        <p>
            Your payment has been
            successfully received.
        </p>

        <h3>Order Details</h3>

        <p>
            <b>Order ID:</b>
            {escape(order.order_id)}
        </p>

        <p>
            <b>Transaction ID:</b>
            {escape(str(transaction_id))}
        </p>

        <p>
            <b>Customer:</b>
            {escape(order.name)}
        </p>

        <p>
            <b>Mobile:</b>
            {escape(order.mobile)}
        </p>

        <h3>Products</h3>

        <table
            border="1"
            cellpadding="8"
            cellspacing="0"
        >

            <thead>
                <tr>
                    <th>Product</th>
                    <th>Quantity</th>
                    <th>Price</th>
                </tr>
            </thead>

            <tbody>
                {items_html}
            </tbody>

        </table>

        <p>

            <b>Delivery Charge:</b>
            {delivery_display}

        </p>

        <h3>
            Total Paid: ₹{order.total_amount}
        </h3>

        <p>
            Thank you for shopping
            with Prakash Traders!
        </p>

    </body>
    </html>

    """

    if customer_email:

        try:

            send_brevo_email(

                to_email=customer_email,

                subject=(
                    "Payment Receipt - Prakash Traders"
                ),

                message=message,

            )

            print("CUSTOMER PAYMENT EMAIL SENT")

        except Exception:

            print("CUSTOMER PAYMENT EMAIL FAILED")
            traceback.print_exc()

    else:

        print("CUSTOMER EMAIL SKIPPED")

    try:

        send_brevo_email(

            to_email="sathishns1011@gmail.com",

            subject="Payment Received - New Paid Order",

            message=message,

        )

        print("ADMIN PAYMENT EMAIL SENT")

    except Exception:

        print("ADMIN PAYMENT EMAIL FAILED")
        traceback.print_exc()


# ==========================================
# PROCESS SUCCESSFUL PAYMENT
# ==========================================

def process_successful_payment(
    order_id,
    payment_id,
    amount=None,
):

    if not payment_id:

        raise ValueError(
            "Cashfree payment ID is missing"
        )

    should_send_email = False

    with db_transaction.atomic():

        order = (

            Order.objects.select_for_update()

            .select_related("user")

            .get(order_id=order_id)

        )

        existing_transaction = (

            Transaction.objects.filter(
                order=order
            ).first()

        )

        already_paid = (

            order.status == "PAID"

            or (

                existing_transaction is not None

                and existing_transaction.status
                == "PAID"

            )

        )

        # ==================================
        # VALIDATE PAYMENT AMOUNT
        # ==================================

        try:

            payment_amount = Decimal(
                str(amount)
            )

        except (
            InvalidOperation,
            TypeError,
            ValueError,
        ):

            raise ValueError(
                "Invalid payment amount"
            )

        if (

            not payment_amount.is_finite()

            or payment_amount <= 0

        ):

            raise ValueError(
                "Invalid payment amount"
            )

        if payment_amount != order.total_amount:

            raise ValueError(
                "Payment amount does not match order total"
            )

        # ==================================
        # SAVE PAYMENT TRANSACTION
        # ==================================

        if existing_transaction:

            existing_transaction.transaction_id = (
                str(payment_id)
            )

            existing_transaction.amount = (
                payment_amount
            )

            existing_transaction.status = "PAID"

            existing_transaction.save(

                update_fields=[
                    "transaction_id",
                    "amount",
                    "status",
                ]

            )

            transaction_obj = existing_transaction

        else:

            transaction_obj = (

                Transaction.objects.create(

                    order=order,

                    transaction_id=str(payment_id),

                    amount=payment_amount,

                    status="PAID",

                )

            )

        # ==================================
        # UPDATE ORDER STATUS
        # ==================================

        if order.status != "PAID":

            order.status = "PAID"

            order.save(
                update_fields=["status"]
            )

        should_send_email = not already_paid

    # ==================================
    # SEND PAYMENT CONFIRMATION
    # ==================================

    if should_send_email:

        send_payment_confirmation_emails(

            order=order,

            transaction_id=(
                transaction_obj.transaction_id
            ),

        )

    # Automatic Shiprocket shipment creation
    # remains disabled.

    return order, transaction_obj


# ==========================================
# VERIFY CASHFREE PAYMENT
# ==========================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsCustomer])
def verify_payment(request):

    try:

        data = request.data

        order_id = data.get("order_id")

        if not order_id:

            return JsonResponse({
                "error": "Order ID required"
            }, status=400)

        # Verify order ownership.

        if not Order.objects.filter(

            order_id=order_id,

            user=request.user,

        ).exists():

            return JsonResponse({
                "error": "Order not found"
            }, status=404)

        headers = {

            "x-client-id":
                settings.CASHFREE_CLIENT_ID,

            "x-client-secret":
                settings.CASHFREE_CLIENT_SECRET,

            "x-api-version":
                "2023-08-01",

        }

        response = requests.get(

            (
                "https://api.cashfree.com/pg/orders/"
                f"{order_id}/payments"
            ),

            headers=headers,

            timeout=30,

        )

        response.raise_for_status()

        payments = response.json()

        if not isinstance(payments, list):

            return JsonResponse({

                "error": (
                    "Invalid payment verification response"
                )

            }, status=502)

        successful_payment = next(
            (

                payment

                for payment in payments

                if isinstance(payment, dict)

                and payment.get(
                    "payment_status"
                ) == "SUCCESS"

            ),
            None,
        )

        if not successful_payment:

            return JsonResponse({
                "status": "PENDING"
            })

        order, transaction_obj = (

            process_successful_payment(

                order_id=order_id,

                payment_id=successful_payment.get(
                    "cf_payment_id"
                ),

                amount=successful_payment.get(
                    "payment_amount"
                ),

            )

        )

        return JsonResponse({

            "status": "PAID",

            "order_id": order.order_id,

            "payment_status": "SUCCESS",

            "transaction_id":
                transaction_obj.transaction_id,

        })

    except Order.DoesNotExist:

        return JsonResponse({
            "error": "Order not found"
        }, status=404)

    except Exception:

        print("VERIFY PAYMENT ERROR")
        traceback.print_exc()

        return JsonResponse({

            "error": "Unable to verify payment."

        }, status=500)


# ==========================================
# ADMIN ORDERS
# ==========================================

@api_view(["GET"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def admin_orders(request):

    orders = (

        Order.objects.all()

        .order_by("-created_at")

    )

    response = []
    external_invoices = dict(
        SalesInvoice.objects.filter(snapshot__source="external")
        .values_list("order_id", "number")
    )

    for order in orders:

        items = OrderItem.objects.filter(
            order=order
        )

        transaction = (

            Transaction.objects.filter(
                order=order
            ).first()

        )

        response.append({

            "order_id": order.order_id,

            "name": order.name,

            "mobile": order.mobile,

            "email": order.email,

            "address": order.address,

            "city": order.city,

            "district": order.district,

            "state": order.state,

            "pincode": order.pincode,

            "total_amount":
                float(order.total_amount),

            "product_subtotal": float(

                order.product_subtotal

                if order.product_subtotal is not None

                else order.total_amount

            ),

            "shipping_charge":
                float(order.shipping_charge),

            "free_delivery": (

                order.shipping_charge
                == Decimal("0.00")

            ),

            "selected_courier_id":
                order.selected_courier_id,

            "selected_courier_name":
                order.selected_courier_name,

            "package_details":
                order.package_details,

            "status": order.status,

            "external_invoice_number": external_invoices.get(order.pk),
            "is_test_order":
                order.is_test_order,

            "fulfillment_approved":
                order.fulfillment_approved,

            "is_cancelled": (

                order.tracking_updates.filter(
                    status="CANCELLED"
                ).exists()

            ),

            "created_at":
                order.created_at.isoformat(),

            "items": [

                {

                    "product_name":
                        item.product_name,

                    "price":
                        float(item.price),

                    "quantity":
                        item.quantity,

                }

                for item in items

            ],

            "transaction": {

                "transaction_id": (

                    transaction.transaction_id

                    if transaction

                    else None

                ),

                "status": (

                    transaction.status

                    if transaction

                    else "COD"

                ),

            },

        })

    return JsonResponse(
        response,
        safe=False,
    )


# ==========================================
# CASHFREE WEBHOOK SIGNATURE
# ==========================================

def verify_cashfree_signature(request):

    signature = request.headers.get(
        "x-webhook-signature",
        "",
    )

    timestamp = request.headers.get(
        "x-webhook-timestamp",
        "",
    )

    secret = settings.CASHFREE_CLIENT_SECRET

    if not signature or not timestamp or not secret:

        return False

    expected = base64.b64encode(

        hmac.new(

            secret.encode("utf-8"),

            timestamp.encode("utf-8")
            + request.body,

            hashlib.sha256,

        ).digest()

    ).decode("utf-8")

    return hmac.compare_digest(
        expected,
        signature,
    )


# ==========================================
# CASHFREE PAYMENT WEBHOOK
# ==========================================

@csrf_exempt
def payment_webhook(request):

    try:

        if request.method != "POST":

            return JsonResponse({
                "error": "POST required"
            }, status=405)

        # Reject unsigned webhooks.

        if not verify_cashfree_signature(request):

            return JsonResponse({
                "error": "Invalid webhook signature"
            }, status=401)

        data = json.loads(request.body)

        print("CASHFREE WEBHOOK RECEIVED")

        event_type = data.get("type")

        if event_type != "PAYMENT_SUCCESS_WEBHOOK":

            return JsonResponse({

                "status": "ignored",

                "event": event_type,

            }, status=200)

        webhook_data = data.get(
            "data",
            {},
        )

        order_data = webhook_data.get(
            "order",
            {},
        )

        payment_data = webhook_data.get(
            "payment",
            {},
        )

        cashfree_order_id = order_data.get(
            "order_id"
        )

        payment_status = payment_data.get(
            "payment_status"
        )

        cf_payment_id = payment_data.get(
            "cf_payment_id"
        )

        payment_amount = payment_data.get(
            "payment_amount"
        )

        if not cashfree_order_id:

            return JsonResponse({
                "error": "Cashfree order ID missing"
            }, status=400)

        # ==================================
        # FIND DJANGO ORDER
        # ==================================

        try:

            order = Order.objects.get(
                cashfree_order_id=cashfree_order_id
            )

        except Order.DoesNotExist:

            return JsonResponse({
                "error": "Local order not found"
            }, status=404)

        # ==================================
        # PROCESS PAYMENT
        # ==================================

        if payment_status == "SUCCESS":

            order, transaction_obj = (

                process_successful_payment(

                    order_id=order.order_id,

                    payment_id=cf_payment_id,

                    amount=payment_amount,

                )

            )

            print(
                "PAYMENT SUCCESS:",
                order.order_id,
            )

            return JsonResponse({

                "status": "PAID",

                "order_id": order.order_id,

                "transaction_id":
                    transaction_obj.transaction_id,

            }, status=200)

        return JsonResponse({

            "status": (
                payment_status or "UNKNOWN"
            ),

        }, status=200)

    except json.JSONDecodeError:

        return JsonResponse({

            "error": "Invalid JSON"

        }, status=400)

    except Exception:

        print("WEBHOOK ERROR")
        traceback.print_exc()

        return JsonResponse({

            "error": (
                "Unable to process payment webhook."
            )

        }, status=500)


# ==========================================
# DELETE ORDER - ADMIN ONLY
# ==========================================

@api_view(["DELETE"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def delete_order(request, order_id):

    try:

        order = Order.objects.get(
            order_id=order_id
        )

        order.delete()

        return JsonResponse({

            "success": True,

            "message": (
                "Order deleted successfully"
            ),

        })

    except Order.DoesNotExist:

        return JsonResponse({

            "error": "Order not found"

        }, status=404)

    except Exception:

        traceback.print_exc()

        return JsonResponse({

            "error": "Unable to delete order."

        }, status=500)


# ==========================================
# CUSTOMER SHIPMENT DATA
# ==========================================

def customer_shipment_data(order):

    shipment = (

        ShiprocketShipment.objects.filter(
            order=order
        ).first()

    )

    return {

        "shipping_status": (

            shipment.shipping_status

            if shipment

            else "NOT_CREATED"

        ),

        "courier_name": (

            (

                shipment.courier_name

                if shipment

                else ""

            )

            or order.selected_courier_name

        ),

        "awb_code": (

            shipment.awb_code

            if shipment

            else None

        ),

    }


# ==========================================
# CUSTOMER MY ORDERS
# ==========================================

class UserOrdersView(APIView):

    authentication_classes = [
        JWTAuthentication
    ]

    permission_classes = [
        IsCustomer
    ]

    def get(self, request):

        orders = (

            Order.objects.filter(
                user=request.user
            )

            .order_by("-created_at")

        )

        data = []

        for order in orders:

            items = OrderItem.objects.filter(
                order=order
            )

            data.append({

                "order_id": order.order_id,

                "status": order.status,

                "total_amount":
                    float(order.total_amount),

                "product_subtotal": float(

                    order.product_subtotal

                    if order.product_subtotal is not None

                    else order.total_amount

                ),

                "shipping_charge":
                    float(order.shipping_charge),

                "free_delivery": (

                    order.shipping_charge
                    == Decimal("0.00")

                ),

                "shipment":
                    customer_shipment_data(order),

                "created_at":
                    order.created_at,

                "items": [

                    {

                        "product_name":
                            item.product_name,

                        "product_image":
                            item.product_image,

                        "price":
                            float(item.price),

                        "quantity":
                            item.quantity,

                    }

                    for item in items

                ],

            })

        return Response(data)


# ==========================================
# CUSTOMER ORDER TRACKING
# ==========================================

@api_view(["GET"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsCustomer])
def track_order(request, order_id):

    try:

        order = Order.objects.get(

            order_id=order_id,

            user=request.user,

        )

        tracking_updates = (
            order.tracking_updates.all()
        )

        return Response({

            "order_id": order.order_id,

            "order_status": order.status,

            "shipment":
                customer_shipment_data(order),

            "shipping_charge":
                float(order.shipping_charge),

            "free_delivery": (

                order.shipping_charge
                == Decimal("0.00")

            ),

            "total_amount":
                float(order.total_amount),

            "tracking": [

                {

                    "status":
                        update.status,

                    "status_display":
                        update.get_status_display(),

                    "message":
                        update.message,

                    "tracking_number":
                        update.tracking_number,

                    "carrier":
                        update.carrier,

                    "location":
                        update.location,

                    "created_at":
                        update.created_at,

                }

                for update in tracking_updates

            ],

        })

    except Order.DoesNotExist:

        return Response({

            "detail": "Order not found."

        }, status=404)

    except Exception:

        print("TRACK ORDER ERROR")
        traceback.print_exc()

        return Response({

            "detail": (
                "Unable to load order tracking."
            )

        }, status=500)


# ==========================================
# UPDATE ORDER TRACKING - ADMIN ONLY
# ==========================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
@db_transaction.atomic
def update_order_tracking(request, order_id):

    try:

        if not request.user.is_staff:

            return Response({

                "detail": "Admin access required."

            }, status=403)

        try:

            order = (

                Order.objects.select_for_update()

                .get(order_id=order_id)

            )

        except Order.DoesNotExist:

            return Response({

                "detail": "Order not found."

            }, status=404)

        status_value = request.data.get(
            "status"
        )

        message = request.data.get(
            "message",
            "",
        )

        tracking_number = request.data.get(
            "tracking_number"
        )

        carrier = request.data.get(
            "carrier"
        )

        location = request.data.get(
            "location"
        )

        # ==================================
        # TRACKING STATUS VALIDATION
        # ==================================

        valid_statuses = [

            "ORDER_PLACED",

            "CONFIRMED",

            "PACKED",

            "SHIPPED",

            "OUT_FOR_DELIVERY",

            "DELIVERED",

            "CANCELLED",

        ]

        if status_value not in valid_statuses:

            return Response({

                "detail": "Invalid tracking status.",

                "valid_statuses": valid_statuses,

            }, status=400)

        # ==================================
        # CANCELLATION PROTECTION
        # ==================================

        if status_value == "CANCELLED" and (

            ShiprocketShipment.objects.filter(
                order=order
            ).exists()

            or order.tracking_updates.filter(

                status__in=[

                    "SHIPPED",

                    "OUT_FOR_DELIVERY",

                    "DELIVERED",

                ]

            ).exists()

        ):

            return Response({

                "detail": (
                    "Reconcile shipment before cancellation."
                )

            }, status=409)

        # ==================================
        # DUPLICATE TRACKING PROTECTION
        # ==================================

        if order.tracking_updates.filter(
            status=status_value
        ).exists():

            return Response({

                "detail": (
                    "This order already has the "
                    f"tracking status '{status_value}'."
                )

            }, status=400)

        # ==================================
        # TRACKING SEQUENCE
        # ==================================

        last_tracking = (

            order.tracking_updates

            .order_by("-created_at")

            .first()

        )

        allowed_next_status = {

            "ORDER_PLACED": "CONFIRMED",

            "CONFIRMED": "PACKED",

            "PACKED": "SHIPPED",

            "SHIPPED": "OUT_FOR_DELIVERY",

            "OUT_FOR_DELIVERY": "DELIVERED",

        }

        if last_tracking:

            if status_value != "CANCELLED":

                expected_status = (

                    allowed_next_status.get(
                        last_tracking.status
                    )

                )

                if (

                    expected_status

                    and status_value != expected_status

                ):

                    return Response({

                        "detail": (
                            "Next tracking status must be "
                            f"'{expected_status}'."
                        )

                    }, status=400)

                if last_tracking.status in [

                    "DELIVERED",

                    "CANCELLED",

                ]:

                    return Response({

                        "detail": (
                            "Tracking cannot be updated after "
                            f"'{last_tracking.get_status_display()}'."
                        )

                    }, status=400)

        # ==================================
        # CREATE TRACKING UPDATE
        # ==================================

        tracking = OrderTracking.objects.create(

            order=order,

            status=status_value,

            message=message,

            tracking_number=tracking_number,

            carrier=carrier,

            location=location,

        )

        if status_value == "CANCELLED":

            order.fulfillment_approved = False

            order.save(

                update_fields=[
                    "fulfillment_approved"
                ]

            )

        return Response({

            "message": (
                "Tracking status updated successfully."
            ),

            "order_id": order.order_id,

            "tracking": {

                "id":
                    tracking.id,

                "status":
                    tracking.status,

                "status_display":
                    tracking.get_status_display(),

                "message":
                    tracking.message,

                "tracking_number":
                    tracking.tracking_number,

                "carrier":
                    tracking.carrier,

                "location":
                    tracking.location,

                "created_at":
                    tracking.created_at,

            },

        }, status=201)

    except Exception:

        print("UPDATE TRACKING ERROR")
        traceback.print_exc()

        return Response({

            "detail": (
                "Unable to update order tracking."
            )

        }, status=500)


# ==========================================
# SHIPROCKET CONNECTION TEST
# ==========================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def test_shiprocket_connection(request):

    try:

        token = get_shiprocket_token(
            force_refresh=True
        )

        return Response({

            "success": True,

            "message": (
                "Shiprocket connected successfully"
            ),

            "token_received": bool(token),

        }, status=200)

    except RuntimeError as error:

        print(

            "SHIPROCKET ERROR:",

            str(error),

            flush=True,

        )

        return Response({

            "success": False,

            "message": str(error),

        }, status=503)

    except Exception:

        traceback.print_exc()

        return Response({

            "success": False,

            "message": "Unexpected Shiprocket error",

        }, status=500)


# ==========================================
# SHIPROCKET SERVICEABILITY SERIALIZER
# ==========================================

class ServiceabilityInputSerializer(
    serializers.Serializer
):

    pincode = serializers.RegexField(
        regex=r"^[1-9][0-9]{5}$"
    )

    weight = serializers.DecimalField(

        max_digits=10,

        decimal_places=3,

        min_value=Decimal("0.001"),

    )

    length = serializers.DecimalField(

        max_digits=10,

        decimal_places=2,

        min_value=Decimal("0.01"),

    )

    breadth = serializers.DecimalField(

        max_digits=10,

        decimal_places=2,

        min_value=Decimal("0.01"),

    )

    height = serializers.DecimalField(

        max_digits=10,

        decimal_places=2,

        min_value=Decimal("0.01"),

    )


# ==========================================
# SHIPROCKET SERVICEABILITY
# ==========================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def shiprocket_serviceability(request):

    serializer = ServiceabilityInputSerializer(
        data=request.data
    )

    serializer.is_valid(
        raise_exception=True
    )

    data = serializer.validated_data

    try:

        result = check_serviceability(

            delivery_pincode=data["pincode"],

            weight=float(data["weight"]),

            length=float(data["length"]),

            breadth=float(data["breadth"]),

            height=float(data["height"]),

            cod=0,

        )

        return Response(
            result,
            status=200,
        )

    except RuntimeError as error:

        return Response({

            "success": False,

            "message": str(error),

        }, status=503)

    except Exception:

        return Response({

            "success": False,

            "message": (
                "Unable to check serviceability"
            ),

        }, status=500)


# ==========================================
# CUSTOMER PIN CODE VALIDATION
# ==========================================

@api_view(["GET"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsCustomer])
def validate_pincode(request, pincode):

    if not re.fullmatch(
        r"[1-9][0-9]{5}$",
        pincode,
    ):

        return Response({

            "success": False,

            "message": "Invalid PIN code",

        }, status=400)

    try:

        response = requests.get(

            (
                "https://www.pincodesinfo.in"
                f"/api/pincode/{pincode}"
            ),

            headers={
                "Accept": "application/json"
            },

            timeout=10,

        )

        response.raise_for_status()

        data = response.json()

        if not isinstance(data, dict):

            raise ValueError(
                "Invalid postal response"
            )

        results = data.get(
            "results",
            [],
        )

        if not isinstance(results, list):

            raise ValueError(
                "Invalid postal records"
            )

        offices = [

            office

            for office in results

            if isinstance(office, dict)

            and str(office.get("pincode"))
            == pincode

        ]

        if not offices:

            return Response({

                "success": False,

                "message": "PIN code not found",

            }, status=404)

        # Prefer main or sub post office.

        office = next(
            (

                item

                for item in offices

                if str(
                    item.get("office_name", "")
                ).endswith(
                    (" S.O", " H.O")
                )

            ),

            offices[0],

        )

        city = str(

            office.get("taluk")

            or office.get("office_name")

            or ""

        )

        city = re.sub(

            r"\s+(B\.O|S\.O|H\.O|P\.O)\.?$",

            "",

            city,

        ).strip()

        district = str(

            office.get("district") or ""

        ).strip().title()

        state = str(

            office.get("state") or ""

        ).strip().title()

        if not city or not district or not state:

            return Response({

                "success": False,

                "message": (
                    "Incomplete postal information"
                ),

            }, status=503)

        return Response({

            "success": True,

            "pincode": pincode,

            "city": city,

            "district": district,

            "state": state,

        }, status=200)

    except (
        requests.RequestException,
        ValueError,
        TypeError,
    ):

        return Response({

            "success": False,

            "message": (
                "PIN code verification temporarily unavailable"
            ),

        }, status=503)
