
import React, { useState } from "react";
import { Download, FileText } from "lucide-react";
import { customerAxios, adminAxios } from "../auth/apiClients";

const InvoiceActions = ({
  orderId,
  isAdmin = false,
  isTestOrder = true,
  isPaid = false,
}) => {

  const axiosInstance = isAdmin ? adminAxios : customerAxios;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("");

  // INVOICE SAFETY PROTECTION

  if (
    isTestOrder !== false ||
    isPaid !== true ||
    !orderId
  ) {
    return null;
  }

  const id = encodeURIComponent(orderId);

  // ERROR HANDLER

  const handleError = async (error) => {

    let data = error.response?.data;

    if (data instanceof Blob) {

      try {
        data = JSON.parse(await data.text());
      } catch {
        data = null;
      }

    }

    setMessageType("error");

    setMessage(
      data?.error ||
      data?.detail ||
      "Invoice is currently unavailable."
    );

  };

  // DOWNLOAD INVOICE

  const downloadInvoice = async () => {

    if (busy) return;

    setBusy(true);
    setMessage("");
    setMessageType("");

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

      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1000);

      setMessageType("success");
      setMessage("Invoice downloaded successfully.");

    } catch (error) {

      await handleError(error);

    } finally {

      setBusy(false);

    }

  };

  // ADMIN INVOICE ISSUANCE

  const issueInvoice = async () => {

    if (busy || !isAdmin) return;

    const confirmed = window.confirm(
      "Issue the verified invoice for this order?"
    );

    if (!confirmed) return;

    setBusy(true);
    setMessage("");
    setMessageType("");

    try {

      const response = await axiosInstance.post(
        `/api/admin/invoices/${id}/issue/`,
        {
          confirm: true,
        }
      );

      setMessageType("success");

      setMessage(
        `Invoice issued: ${response.data.invoice_number}`
      );

    } catch (error) {

      await handleError(error);

    } finally {

      setBusy(false);

    }

  };

  // INVOICE BUTTONS

  return (

    <div className="flex flex-col gap-2">

      <div className="flex flex-wrap items-center justify-end gap-2">

        {/* ADMIN ISSUE INVOICE */}

        {isAdmin && (

          <button
            type="button"
            disabled={busy}
            onClick={issueInvoice}
            className="
              inline-flex items-center justify-center gap-2
              bg-indigo-600 hover:bg-indigo-700
              !text-white
              px-5 py-3
              rounded-xl
              text-sm font-semibold
              transition-all
              disabled:opacity-50
              disabled:cursor-not-allowed
            "
            style={{
              color: "#ffffff",
            }}
          >

            <FileText size={18} />

            <span>
              {busy ? "Please wait..." : "Issue Invoice"}
            </span>

          </button>

        )}

        {/* DOWNLOAD INVOICE */}

        <button
          type="button"
          disabled={busy}
          onClick={downloadInvoice}
          className="
            inline-flex items-center justify-center gap-2
            !bg-white
            !text-slate-700
            border border-slate-300
            px-5 py-3
            rounded-xl
            text-sm font-semibold
            hover:!bg-slate-100
            transition-all
            disabled:opacity-50
            disabled:cursor-not-allowed
          "
          style={{
            color: "#334155",
            backgroundColor: "#ffffff",
          }}
        >

          <Download
            size={18}
            style={{ color: "#334155" }}
          />

          <span style={{ color: "#334155" }}>

            {busy
              ? "Please wait..."
              : "Download Invoice"}

          </span>

        </button>

      </div>

      {/* SUCCESS OR ERROR MESSAGE */}

      {message && (

        <p
          role="status"
          className={`text-xs font-medium ${
            messageType === "error"
              ? "text-red-600"
              : "text-green-600"
          }`}
        >

          {message}

        </p>

      )}

    </div>

  );

};

export default InvoiceActions;
