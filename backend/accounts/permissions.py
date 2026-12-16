
from rest_framework.permissions import BasePermission


class IsCustomer(BasePermission):

    message = "An active customer account is required."

    def has_permission(self, request, view):

        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and not user.is_staff
            and not user.is_superuser
        )


class IsAdministrator(BasePermission):

    message = "Administrator access is required."

    def has_permission(self, request, view):

        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.is_staff
        )


class IsCustomerOrAdministrator(BasePermission):

    message = "An active authenticated account is required."

    def has_permission(self, request, view):

        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and (
                user.is_staff
                or not user.is_superuser
            )
        )
