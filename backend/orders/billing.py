"""Fail-closed billing foundation. No tax invoices are authorized yet."""
BUSINESS_NAME = "Prakash Traders"
INVOICE_PREFIX = "PT"

def require_verified_billing():
    # Intentionally unconditional until verified tax snapshots and billing rules exist.
    raise ValueError("Billing configuration is unverified. Fulfillment and invoice generation are disabled.")
