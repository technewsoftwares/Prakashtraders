import requests
from django.conf import settings


def send_brevo_email(to_email, subject, message):

    if not to_email:
        print("EMAIL SKIPPED: No recipient email")
        return False

    url = "https://api.brevo.com/v3/smtp/email"

    headers = {
        "accept": "application/json",
        "api-key": settings.BREVO_API_KEY,
        "content-type": "application/json",
    }

    payload = {
        "sender": {
            "name": "Prakash Traders",
            "email": "kabilandina11@gmail.com"
        },
        "to": [
            {"email": to_email}
        ],
        "subject": subject,
        "htmlContent": f"""
        <html>
        <body>
            {message}
        </body>
        </html>
        """
    }

    response = requests.post(
        url,
        headers=headers,
        json=payload,
        timeout=20
    )

    print("BREVO STATUS:", response.status_code)
    print("BREVO RESPONSE:", response.text)

    response.raise_for_status()

    return True
