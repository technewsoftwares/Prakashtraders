
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone

from .models import InvoiceSequence
from .invoice import (
    financial_year,
    format_invoice_number,
)


def allocate_invoice_number():

    # Must run inside the same transaction
    # that creates the finalized invoice.

    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError(
            "Invoice allocation requires a transaction."
        )

    today = timezone.now().astimezone(
        ZoneInfo("Asia/Kolkata")
    ).date()

    year = financial_year(today)

    sequence, _ = (
        InvoiceSequence.objects.get_or_create(
            financial_year=year,
            defaults={"last_number": 0}
        )
    )

    sequence = (
        InvoiceSequence.objects
        .select_for_update()
        .get(pk=sequence.pk)
    )

    next_number = sequence.last_number + 1

    invoice_number = format_invoice_number(
        today,
        next_number
    )

    sequence.last_number = next_number

    sequence.save(
        update_fields=["last_number"]
    )

    return invoice_number
