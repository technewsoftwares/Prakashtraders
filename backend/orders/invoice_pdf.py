
from io import BytesIO
from xml.sax.saxutils import escape


def render_invoice_pdf(snapshot):

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet

    from reportlab.platypus import (
        SimpleDocTemplate,
        Paragraph,
        Spacer,
        Table,
        TableStyle,
    )

    if snapshot.get("verified") is not True:
        raise ValueError("Invoice is not verified.")

    seller = snapshot["seller"]
    customer = snapshot["customer"]
    totals = snapshot["totals"]

    buffer = BytesIO()

    styles = getSampleStyleSheet()

    def paragraph(value, style="Normal"):

        return Paragraph(
            escape(str(value)),
            styles[style]
        )

    document = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=36,
        leftMargin=36,
        topMargin=36,
        bottomMargin=36,
    )

    story = [

        paragraph(
            seller["business_name"],
            "Title"
        ),

        paragraph("TAX INVOICE", "Heading2"),

        paragraph(
            f"GSTIN: {seller['gstin']}"
        ),

        paragraph(seller["address"]),

        Spacer(1, 15),

        paragraph(
            f"Invoice: {snapshot['number']}"
        ),

        paragraph(
            f"Date: {snapshot['date']}"
        ),

        paragraph(
            f"Order: {snapshot['order_id']}"
        ),

        paragraph(
            f"Place of supply: {snapshot['place_of_supply']}"
        ),

        Spacer(1, 15),

        paragraph("Bill To", "Heading2"),

        paragraph(customer["name"]),

        paragraph(customer["address"]),

        paragraph(
            f"{customer['city']}, "
            f"{customer['state']} - "
            f"{customer['pincode']}"
        ),

        Spacer(1, 15),

    ]

    rows = [[
        "Product / HSN",
        "Qty",
        "Rate",
        "Taxable",
        "GST",
        "Total"
    ]]

    for item in snapshot["lines"]:

        rows.append([

            paragraph(
                f"{item['name']} / {item['hsn_code']}"
            ),

            str(item["quantity"]),

            f"{item['gst_rate']}%",

            item["taxable_value"],

            item["tax"],

            item["total"],

        ])

    table = Table(
        rows,
        colWidths=[170, 30, 45, 90, 75, 110],
        repeatRows=1,
    )

    table.setStyle(TableStyle([

        (
            "BACKGROUND",
            (0, 0), (-1, 0),
            colors.HexColor("#18354a")
        ),

        (
            "TEXTCOLOR",
            (0, 0), (-1, 0),
            colors.white
        ),

        (
            "GRID",
            (0, 0), (-1, -1),
            0.3,
            colors.lightgrey
        ),

        (
            "VALIGN",
            (0, 0), (-1, -1),
            "TOP"
        ),

        (
            "ALIGN",
            (1, 1), (-1, -1),
            "RIGHT"
        ),

        (
            "BOTTOMPADDING",
            (0, 0), (-1, -1),
            8
        ),

    ]))

    story.append(table)

    story.append(Spacer(1, 20))

    summary = [

        [
            "Shipping charge (inclusive)",
            snapshot["shipping"]["total"]
        ],

        [
            "Taxable value",
            totals["taxable_value"]
        ],

        ["CGST", totals["cgst"]],

        ["SGST", totals["sgst"]],

        ["IGST", totals["igst"]],

        ["Total GST", totals["tax"]],

        ["Grand total (INR)", totals["total"]],

    ]

    summary_table = Table(
        summary,
        colWidths=[350, 170]
    )

    summary_table.setStyle(TableStyle([

        (
            "ALIGN",
            (1, 0), (-1, -1),
            "RIGHT"
        ),

        (
            "LINEABOVE",
            (0, -1), (-1, -1),
            1,
            colors.black
        ),

        (
            "FONTNAME",
            (0, -1), (-1, -1),
            "Helvetica-Bold"
        ),

        (
            "BOTTOMPADDING",
            (0, 0), (-1, -1),
            8
        ),

    ]))

    story.append(summary_table)

    story.append(Spacer(1, 25))

    story.append(
        paragraph("Reverse charge: No")
    )

    story.append(
        paragraph("For " + seller["business_name"])
    )

    document.build(story)

    return buffer.getvalue()
