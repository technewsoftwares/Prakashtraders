
import React, { useState } from "react";
import { Download, FileText } from "lucide-react";
import axiosInstance from "../axiosInstance";

export default function InvoiceActions({
  orderId,
  isAdmin = false,
  isTestOrder = false,
  isPaid = false,
}) {

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  if (isTestOrder || !isPaid || !orderId) {
    return null;
  }

  const id = encodeURIComponent(orderId);

  const handleError = async (error) => {

    let data = error.response?.data;

    if (data instanceof Blob) {

      try {

        data = JSON.parse(await data.text());

      } catch {

        data = null;

      }

    }

    setMessage(
      data?.error ||
      "Invoice is currently unavailable."
    );

  };

  const downloadInvoice = async () => {

    if (busy) return;

    setBusy(true);
    setMessage("");

    try {

      const response = await axiosInstance.get(
        `/api/invoices/${id}/download/`,
        {
          responseType: "blob",
        }
      );

      const contentType =
        response.headers["content-type"] || "";

      if (!contentType.includes("application/pdf")) {

        throw new Error("Invalid invoice document.");

      }

      const blob = new Blob(
        [response.data],
        {
          type: "application/pdf",
        }
      );

      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");

      link.href = url;

      link.download = `Invoice-${orderId}.pdf`;

      document.body.appendChild(link);

      link.click();

      link.remove();

      setTimeout(
        () => URL.revokeObjectURL(url),
        1000
      );

      setMessage("Invoice downloaded.");

    } catch (error) {

      await handleError(error);

    } finally {

      setBusy(false);

    }

  };

  const issueInvoice = async () => {

    if (busy || !isAdmin) return;

    const confirmed = window.confirm(
      "Issue the verified invoice for this order?"
    );

    if (!confirmed) return;

    setBusy(true);
    setMessage("");

    try {

      const response = await axiosInstance.post(

        `/api/admin/invoices/${id}/issue/`,

        {
          confirm: true,
        }

      );

      setMessage(
        `Invoice: ${response.data.invoice_number}`
      );

    } catch (error) {

      await handleError(error);

    } finally {

      setBusy(false);

    }

  };

  return (

    <div className="space-y-2">

      <div className="flex flex-wrap gap-2">

        {isAdmin && (

          <button

            type="button"

            disabled={busy}

            onClick={issueInvoice}

            className="flex items-center gap-2 rounded-lg
                       bg-blue-600 px-3 py-2 text-sm
                       text-white disabled:opacity-50"

          >

            <FileText size={16} />

            Issue Invoice

          </button>

        )}

        <button

          type="button"

          disabled={busy}

          onClick={downloadInvoice}

          className="flex items-center gap-2 rounded-lg
                     border border-slate-300 px-3 py-2
                     text-sm disabled:opacity-50"

        >

          <Download size={16} />

          {busy ? "Please wait..." : "Download Invoice"}

        </button>

      </div>

      {message && (

        <p

          role="status"

          className="text-xs text-slate-600"

        >

          {message}

        </p>

      )}

    </div>

  );

}
