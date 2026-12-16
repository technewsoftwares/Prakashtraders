import secrets
import logging

from datetime import timedelta

from django.contrib.auth.models import User
from django.contrib.auth import authenticate
from django.conf import settings
from django.db import transaction
from django.db.models import Sum, Q
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from django.core.exceptions import ValidationError
from django.core.validators import validate_email

from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import (
    AllowAny,
    IsAuthenticated,
    IsAdminUser,
)
from rest_framework import status, viewsets
from rest_framework.throttling import ScopedRateThrottle
from .permissions import (
    IsCustomer,
    IsAdministrator,
    IsCustomerOrAdministrator,
)
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.authentication import JWTAuthentication

from .brevo import send_brevo_email

from .models import (
    OTP,
    UserProfile,
    UserAddress,
    Product,
    CorporateEnquiry,
)

from .serializers import (
    UserProfileSerializer,
    UserAddressSerializer,
    ProductSerializer,
    AdminUserListSerializer,
)

from orders.models import Order


logger = logging.getLogger(__name__)

OTP_EXPIRY_MINUTES = 5


# ==================================================
# AUTHENTICATION HELPERS
# ==================================================

def normalize_email(value):

    if not isinstance(value, str):
        raise ValidationError("Email required")

    email = value.strip().lower()

    validate_email(email)

    # Django's default username field supports 150 characters
    if len(email) > 150:
        raise ValidationError("Email address is too long")

    return email


def restricted_customer_account(email):

    return User.objects.filter(
        Q(username__iexact=email) |
        Q(email__iexact=email)
    ).filter(
        Q(is_staff=True) |
        Q(is_superuser=True) |
        Q(is_active=False)
    ).exists()


def authentication_response(user, role):

    refresh = RefreshToken.for_user(user)

    response = Response({

        "success": True,

        "access": str(refresh.access_token),

        "refresh": str(refresh),

        "role": role,

        "is_staff": user.is_staff,

        "user": {
            "id": user.id,
            "username": user.username,
            "email": user.email,
            "is_staff": user.is_staff,
            "is_superuser": user.is_superuser,
        }

    }, status=status.HTTP_200_OK)

    response["Cache-Control"] = "private, no-store"

    return response


# ==================================================
# CONTACT SUPPORT
# ==================================================

class ContactSupportView(APIView):

    permission_classes = [AllowAny]

    def post(self, request):

        data = request.data

        name = str(data.get("name") or "").strip()

        user_email = str(
            data.get("email") or ""
        ).strip()

        message = str(
            data.get("message") or ""
        ).strip()

        phone = data.get("phone", "")
        company = data.get("company", "")
        enquiry_type = data.get(
            "enquiry_type", "General"
        )

        if not name or not user_email or not message:

            return Response({
                "success": False,
                "message": "Name, email and message are required."
            }, status=status.HTTP_400_BAD_REQUEST)

        try:

            validate_email(user_email)

        except ValidationError:

            return Response({
                "success": False,
                "message": "Invalid email address."
            }, status=400)

        valid_types = [
            choice[0]
            for choice in
            CorporateEnquiry.ENQUIRY_TYPE_CHOICES
        ]

        if enquiry_type not in valid_types:
            enquiry_type = "General"

        try:

            enquiry = CorporateEnquiry.objects.create(
                name=name,
                email=user_email,
                phone=phone,
                company=company,
                enquiry_type=enquiry_type,
                message=message
            )

        except Exception:

            logger.exception(
                "Corporate enquiry database error"
            )

            return Response({
                "success": False,
                "message": "Unable to save your enquiry. Please try again."
            }, status=500)

        # OWNER EMAIL

        try:

            owner_subject = (
                f"New {enquiry_type} Enquiry from {name}"
            )

            owner_message = (
                "New Business Enquiry - Prakash Traders\n\n"
                f"Enquiry ID: {enquiry.id}\n"
                f"Name: {name}\n"
                f"Email: {user_email}\n"
                f"Phone: {phone}\n"
                f"Company / Organisation: {company}\n"
                f"Enquiry Type: {enquiry_type}\n\n"
                f"Message:\n{message}"
            )

            send_brevo_email(
                to_email=settings.EMAIL_HOST_USER,
                subject=owner_subject,
                message=owner_message
            )

        except Exception:

            logger.exception(
                "Owner enquiry email failed"
            )

        # CUSTOMER ACKNOWLEDGEMENT

        try:

            user_subject = (
                "We received your enquiry - Prakash Traders"
            )

            user_message = (
                f"Dear {name},\n\n"
                "Thank you for contacting Prakash Traders.\n\n"
                "We have received your enquiry regarding "
                f"{enquiry_type}.\n\n"
                "Our team will review your requirements "
                "and get back to you shortly.\n\n"
                "Best Regards,\n"
                "Prakash Traders Team"
            )

            send_brevo_email(
                to_email=user_email,
                subject=user_subject,
                message=user_message
            )

        except Exception:

            logger.exception(
                "Customer acknowledgement email failed"
            )

        return Response({

            "success": True,

            "message": "Enquiry submitted successfully!",

            "enquiry_id": enquiry.id

        }, status=status.HTTP_201_CREATED)


# ==================================================
# CUSTOMER ADDRESS
# ==================================================


class UserAddressView(APIView):

    authentication_classes = [JWTAuthentication]

    permission_classes = [IsCustomer]

    def get(self, request, pk=None):

        addresses = UserAddress.objects.filter(
            user=request.user
        )

        if pk is not None:

            address = addresses.filter(pk=pk).first()

            if address is None:

                return Response({
                    "success": False,
                    "message": "Address not found."
                }, status=404)

            return Response(
                UserAddressSerializer(address).data
            )

        serializer = UserAddressSerializer(
            addresses,
            many=True
        )

        return Response(serializer.data)

    def post(self, request, pk=None):

        if pk is not None:

            return Response({
                "success": False,
                "message": "Use the address collection endpoint."
            }, status=405)

        serializer = UserAddressSerializer(
            data=request.data
        )

        if serializer.is_valid():

            serializer.save(
                user=request.user
            )

            return Response({
                "success": True
            })

        return Response(
            serializer.errors,
            status=400
        )

    def delete(self, request, pk=None):

        if pk is None:

            return Response({
                "success": False,
                "message": "Address ID required."
            }, status=400)

        address = UserAddress.objects.filter(
            pk=pk,
            user=request.user
        ).first()

        if address is None:

            return Response({
                "success": False,
                "message": "Address not found."
            }, status=404)

        address.delete()

        return Response({
            "success": True
        })



# ==================================================
# CUSTOMER PROFILE
# ==================================================


class UserProfileView(APIView):

    authentication_classes = [JWTAuthentication]

    permission_classes = [IsCustomer]

    def get(self, request):

        profile, _ = UserProfile.objects.get_or_create(
            user=request.user
        )

        serializer = UserProfileSerializer(
            profile
        )

        response = Response(
            serializer.data
        )

        response["Cache-Control"] = "private, no-store"

        return response

    def post(self, request):

        profile, _ = UserProfile.objects.get_or_create(
            user=request.user
        )

        serializer = UserProfileSerializer(
            profile,
            data=request.data,
            partial=True
        )

        if serializer.is_valid():

            serializer.save(
                user=request.user
            )

            response = Response({
                "success": True
            })

            response["Cache-Control"] = "private, no-store"

            return response

        return Response(
            serializer.errors,
            status=400
        )


# ==================================================
# SEND CUSTOMER OTP
# ==================================================

class SendOTP(APIView):

    authentication_classes = []

    permission_classes = [AllowAny]

    throttle_classes = [ScopedRateThrottle]

    throttle_scope = "send_otp"

    def post(self, request):

        try:

            email = normalize_email(
                request.data.get("email")
            )

        except ValidationError:

            return Response({
                "success": False,
                "message": "Please enter a valid email address."
            }, status=400)

        # Administrator and inactive account protection

        if restricted_customer_account(email):

            return Response({
                "success": True,
                "message": "If eligible, an OTP will be sent."
            })

        # Cryptographically secure six-digit OTP

        otp = str(
            secrets.randbelow(900000) + 100000
        )

        # Replace previously issued OTPs

        with transaction.atomic():

            OTP.objects.filter(
                email__iexact=email
            ).delete()

            record = OTP.objects.create(
                email=email,
                otp=otp
            )

        try:

            send_brevo_email(

                to_email=email,

                subject="Prakash Traders - OTP Verification",

                message=f"""
                    <p>Hello,</p>

                    <p>
                        Your One-Time Password for
                        Prakash Traders is:
                    </p>

                    <div style="
                        text-align:center;
                        margin:25px 0;
                        padding:20px;
                        background-color:#f4f4f4;
                        border-radius:10px;
                    ">

                        <span style="
                            font-size:32px;
                            font-weight:bold;
                            letter-spacing:8px;
                            color:#222;
                        ">
                            {otp}
                        </span>

                    </div>

                    <p>
                        This OTP expires in
                        {OTP_EXPIRY_MINUTES} minutes.
                    </p>

                    <p>
                        <strong>Important:</strong>
                        Never share this OTP with anyone.
                    </p>

                    <p>
                        Thank you,<br>
                        <strong>Prakash Traders Team</strong>
                    </p>
                """

            )

            return Response({

                "success": True,

                "message": "OTP sent successfully"

            })

        except Exception:

            OTP.objects.filter(
                pk=record.pk
            ).delete()

            logger.error("OTP delivery failed")

            return Response({

                "success": False,

                "message": "Unable to send OTP. Please try again."

            }, status=503)


# ==================================================
# VERIFY CUSTOMER OTP
# ==================================================

class VerifyOTP(APIView):

    authentication_classes = []

    permission_classes = [AllowAny]

    throttle_classes = [ScopedRateThrottle]

    throttle_scope = "verify_otp"

    def post(self, request):

        try:

            email = normalize_email(
                request.data.get("email")
            )

        except ValidationError:

            return Response({
                "success": False,
                "message": "Invalid email address."
            }, status=400)

        raw_otp = request.data.get("otp")

        if not isinstance(raw_otp, str):

            return Response({
                "success": False,
                "message": "OTP is required."
            }, status=400)

        otp = raw_otp.strip()

        if (
            len(otp) != 6 or
            not otp.isascii() or
            not otp.isdigit()
        ):

            return Response({
                "success": False,
                "message": "Invalid OTP."
            }, status=400)

        with transaction.atomic():

            # Prevent customer OTP login for admins

            if restricted_customer_account(email):

                OTP.objects.filter(
                    email__iexact=email
                ).delete()

                return Response({
                    "success": False,
                    "message": "Customer login is unavailable for this account."
                }, status=403)

            # Lock the latest OTP

            record = (
                OTP.objects
                .select_for_update()
                .filter(email__iexact=email)
                .order_by("-created_at", "-pk")
                .first()
            )

            if not record:

                return Response({
                    "success": False,
                    "message": "Invalid or expired OTP."
                }, status=400)

            expiry_time = (
                record.created_at +
                timedelta(minutes=OTP_EXPIRY_MINUTES)
            )

            # Check expiry

            if timezone.now() >= expiry_time:

                OTP.objects.filter(
                    email__iexact=email
                ).delete()

                return Response({
                    "success": False,
                    "message": "OTP expired. Request a new OTP."
                }, status=400)

            # Compare OTP securely

            valid_otp = constant_time_compare(
                str(record.otp),
                otp
            )

            # Consume OTP after one attempt

            OTP.objects.filter(
                email__iexact=email
            ).delete()

            if not valid_otp:

                return Response({
                    "success": False,
                    "message": "Invalid OTP. Request a new OTP."
                }, status=400)

            # Find existing customer

            matches = list(

                User.objects
                .select_for_update()
                .filter(username__iexact=email)[:2]

            )

            if len(matches) > 1:

                return Response({
                    "success": False,
                    "message": "Account requires support."
                }, status=409)

            if matches:

                user = matches[0]

            else:

                user, _ = User.objects.get_or_create(

                    username=email,

                    defaults={
                        "email": email,
                        "is_staff": False,
                        "is_superuser": False,
                        "is_active": True,
                    }

                )

                if not user.has_usable_password() or not user.password:

                    user.set_unusable_password()

                    user.save(
                        update_fields=["password"]
                    )

            # Final server-side account validation

            if (
                not user.is_active or
                user.is_staff or
                user.is_superuser
            ):

                return Response({
                    "success": False,
                    "message": "Customer login denied."
                }, status=403)

            UserProfile.objects.get_or_create(
                user=user
            )

            return authentication_response(
                user,
                "user"
            )


# ==================================================
# ADMIN LOGIN
# ==================================================

class AdminLogin(APIView):

    authentication_classes = []

    permission_classes = [AllowAny]

    throttle_classes = [ScopedRateThrottle]

    throttle_scope = "admin_login"

    def post(self, request):

        username = request.data.get("username")
        password = request.data.get("password")

        if (
            not isinstance(username, str) or
            not isinstance(password, str) or
            not username.strip() or
            not password
        ):

            return Response({
                "success": False,
                "message": "Username and password are required."
            }, status=400)

        user = authenticate(

            request=request,

            username=username.strip(),

            password=password

        )

        # Only active staff accounts may log in

        if (
            user is None or
            not user.is_active or
            not user.is_staff
        ):

            return Response({

                "success": False,

                "message": "Invalid admin credentials"

            }, status=status.HTTP_401_UNAUTHORIZED)

        return authentication_response(
            user,
            "admin"
        )


# ==================================================
# VERIFY CURRENT AUTHENTICATED SESSION
# ==================================================


class SessionVerificationView(APIView):

    authentication_classes = [JWTAuthentication]

    permission_classes = [
        IsCustomerOrAdministrator
    ]

    def get(self, request):

        user = request.user

        response = Response({

            "authenticated": True,

            "user_id": user.pk,

            "username": user.username,

            "email": user.email,

            "role": (
                "admin"
                if user.is_staff
                else "user"
            ),

            "is_staff": user.is_staff,

            "is_superuser": user.is_superuser,

        }, status=200)

        response["Cache-Control"] = (
            "private, no-store, max-age=0"
        )

        response["Pragma"] = "no-cache"

        return response



# ==================================================
# ADMIN CUSTOMER LIST
# ==================================================

class AdminCustomerListView(APIView):

    authentication_classes = [JWTAuthentication]

    permission_classes = [IsAdministrator]

    def get(self, request):

        users = User.objects.all().order_by("-id")

        data = []

        for user in users:

            profile = UserProfile.objects.filter(
                user=user
            ).first()

            full_name = user.username

            if profile:

                name_parts = [
                    profile.first_name,
                    profile.middle_name,
                    profile.last_name,
                ]

                full_name = " ".join(
                    filter(None, name_parts)
                )

                if not full_name:

                    full_name = user.username

            data.append({

                "id": user.id,

                "name": full_name,

                "email": user.email,

                "mobile": (
                    profile.mobile if profile else ""
                ),

                "gender": (
                    profile.gender if profile else ""
                ),

                "dob": (
                    profile.dob if profile else ""
                ),

            })

        return Response(data)


# ==================================================
# PRODUCT MANAGEMENT
# ==================================================

class ProductViewSet(viewsets.ModelViewSet):

    queryset = Product.objects.all().order_by("-id")

    serializer_class = ProductSerializer

    authentication_classes = [
        JWTAuthentication
    ]

    permission_classes = [
        IsAdministrator
    ]


# ==================================================
# DELETE CUSTOMER
# ==================================================

class DeleteCustomerView(APIView):

    authentication_classes = [JWTAuthentication]

    permission_classes = [IsAdministrator]

    def delete(self, request, pk):

        try:

            user = User.objects.get(id=pk)

            # Protect administrator accounts

            if (
                user == request.user or
                user.is_staff or
                user.is_superuser
            ):

                return Response({

                    "success": False,

                    "message": "Administrator accounts cannot be deleted here."

                }, status=403)

            user.delete()

            return Response({

                "success": True,

                "message": "Customer deleted successfully."

            })

        except User.DoesNotExist:

            return Response({

                "success": False,

                "message": "Customer not found."

            }, status=404)


# ==================================================
# ADMIN DASHBOARD STATISTICS
# ==================================================

class AdminDashboardStats(APIView):

    authentication_classes = [JWTAuthentication]

    permission_classes = [IsAdministrator]

    def get(self, request):

        total_users = User.objects.count()

        active_orders = Order.objects.count()

        total_revenue = (

            Order.objects.aggregate(
                total=Sum("total_amount")
            )["total"] or 0

        )

        stock_units = (

            Product.objects.aggregate(
                total=Sum("stock")
            )["total"] or 0

        )

        return Response({

            "total_users": total_users,

            "active_orders": active_orders,

            "total_revenue": total_revenue,

            "stock_units": stock_units,

        })


# ==================================================
# CORPORATE ENQUIRY LIST
# ==================================================

class AdminCorporateEnquiryListView(APIView):

    authentication_classes = [JWTAuthentication]

    permission_classes = [IsAdministrator]

    def get(self, request):

        enquiries = (
            CorporateEnquiry.objects
            .all()
            .order_by("-created_at")
        )

        data = []

        for enquiry in enquiries:

            data.append({

                "id": enquiry.id,

                "name": enquiry.name,

                "email": enquiry.email,

                "phone": enquiry.phone,

                "company": enquiry.company,

                "enquiry_type": enquiry.enquiry_type,

                "message": enquiry.message,

                "status": enquiry.status,

                "created_at": enquiry.created_at,

            })

        return Response(data)


# ==================================================
# CORPORATE ENQUIRY UPDATE AND DELETE
# ==================================================

class AdminCorporateEnquiryDetailView(APIView):

    authentication_classes = [JWTAuthentication]

    permission_classes = [IsAdministrator]

    def patch(self, request, pk):

        try:

            enquiry = CorporateEnquiry.objects.get(
                pk=pk
            )

        except CorporateEnquiry.DoesNotExist:

            return Response({

                "success": False,

                "message": "Enquiry not found."

            }, status=404)

        new_status = request.data.get("status")

        valid_statuses = [

            choice[0]

            for choice in
            CorporateEnquiry.STATUS_CHOICES

        ]

        if new_status not in valid_statuses:

            return Response({

                "success": False,

                "message": "Invalid enquiry status."

            }, status=400)

        enquiry.status = new_status

        enquiry.save(
            update_fields=["status"]
        )

        return Response({

            "success": True,

            "message": "Enquiry status updated successfully.",

            "id": enquiry.id,

            "status": enquiry.status

        })

    def delete(self, request, pk):

        try:

            enquiry = CorporateEnquiry.objects.get(
                pk=pk
            )

        except CorporateEnquiry.DoesNotExist:

            return Response({

                "success": False,

                "message": "Enquiry not found."

            }, status=404)

        enquiry.delete()

        return Response({

            "success": True,

            "message": "Corporate enquiry deleted successfully."

        }, status=status.HTTP_200_OK)
