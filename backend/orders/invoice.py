"""Invoice foundation: no production issuance until billing rules are verified."""
from datetime import date


def financial_year(day: date):
    start = day.year if day.month >= 4 else day.year - 1
    return f"{start % 100:02d}-{(start + 1) % 100:02d}"


def format_invoice_number(day: date, sequence: int):
    if type(sequence) is not int or not 1 <= sequence <= 999999:
        raise ValueError("Invalid invoice sequence")
    return f"PT/{financial_year(day)}/{sequence:06d}"


def issue_invoice(order_id):
    from .billing import require_verified_billing
    require_verified_billing()
    # Deliberately no issuance path until approved rules and locking are implemented.
    raise ValueError("Invoice issuance is not enabled.")


def render_demo_pdf():
    """Standalone fictional layout preview; never accepts actual order data."""
    from io import BytesIO
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    buffer = BytesIO()
    styles = getSampleStyleSheet()
    story = [Paragraph("PRAKASH TRADERS", styles["Title"]), Paragraph("DEMO - NOT A TAX INVOICE", styles["Heading2"]), Paragraph("Illustrative layout only. No sale or tax liability is represented.", styles["Normal"]), Spacer(1, 20), Paragraph("Invoice number: Not allocated", styles["Normal"]), Paragraph("GSTIN / seller address: Not configured", styles["Normal"]), Spacer(1, 20)]
    table = Table([["Description", "Qty", "Amount (INR)"], ["Fictional product", "1", "1,180.00"], ["Taxable value (example)", "", "1,000.00"], ["GST (example only)", "", "180.00"], ["Illustrative total", "", "1,180.00"]], colWidths=[270,50,130])
    table.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#18354a")),("TEXTCOLOR",(0,0),(-1,0),colors.white),("BOTTOMPADDING",(0,0),(-1,-1),10),("TOPPADDING",(0,0),(-1,-1),10),("LINEBELOW",(0,0),(-1,-1),0.4,colors.lightgrey),("ALIGN",(1,1),(-1,-1),"RIGHT")]))
    story.extend([table, Spacer(1,20), Paragraph("Actual tax rates, place of supply, shipping taxes and invoice details require verification before issuance.", styles["Normal"])])
    SimpleDocTemplate(buffer, pagesize=A4).build(story)
    return buffer.getvalue()
