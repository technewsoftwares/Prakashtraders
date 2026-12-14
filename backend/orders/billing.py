"""Fail-closed billing foundation. No tax invoices are authorized yet."""
BUSINESS_NAME = "Prakash Traders"
INVOICE_PREFIX = "PT"

def require_verified_billing():
    # Intentionally unconditional until verified tax snapshots and billing rules exist.
    raise ValueError("Billing configuration is unverified. Fulfillment and invoice generation are disabled.")


from decimal import Decimal, InvalidOperation, ROUND_HALF_UP


def calculate_product_tax(*, amount, gst_rate, pricing, supply):
    """Illustrative line-total calculation only; not invoice authorization.
    amount is the extended product amount after applicable discounts.
    Shipping, cess, exemptions and place-of-supply determination are excluded.
    """
    if pricing not in ("inclusive", "exclusive") or supply not in ("intra", "inter"):
        raise ValueError("Explicit pricing and supply treatment required.")
    try:
        amount = Decimal(str(amount))
        rate = Decimal(str(gst_rate))
        if not amount.is_finite() or not rate.is_finite() or not 0 <= amount <= Decimal("99999999.99") or not 0 <= rate <= 100:
            raise ValueError("Invalid amount or GST rate.")
        cent = Decimal("0.01")
        def money(value):
            return value.quantize(cent, rounding=ROUND_HALF_UP)
        if amount != money(amount) or rate != money(rate):
            raise ValueError("Maximum two decimal places required.")
        base = money(amount / (1 + rate / 100)) if pricing == "inclusive" else amount
        tax = amount - base if pricing == "inclusive" else money(base * rate / 100)
        cgst = money(tax / 2) if supply == "intra" else Decimal("0.00")
        sgst = tax - cgst if supply == "intra" else Decimal("0.00")
        igst = tax if supply == "inter" else Decimal("0.00")
        return {"taxable_value": base, "cgst": cgst, "sgst": sgst, "igst": igst, "tax": tax, "total": base + tax}
    except (InvalidOperation, TypeError, OverflowError) as exc:
        raise ValueError("Valid amount and GST rate required.") from exc
