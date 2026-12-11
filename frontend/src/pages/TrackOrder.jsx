
import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";

import {
  Package,
  CheckCircle,
  Clock,
  Truck,
  MapPin,
  ArrowLeft,
  XCircle,
  RefreshCw,
  IndianRupee,
  Copy,
} from "lucide-react";

import axiosInstance from "../axiosInstance";

const TrackOrder = () => {
  const { order_id } = useParams();
  const navigate = useNavigate();

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // FETCH ORDER TRACKING

  const fetchTracking = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await axiosInstance.get(
        `/api/track/${encodeURIComponent(order_id)}/`
      );

      setOrder(response.data);

    } catch (err) {

      if (err.response?.status === 404) {
        setError("Order not found.");
      } else if (err.response?.status === 403) {
        setError("You cannot access this order.");
      } else {
        setError("Unable to load order tracking.");
      }

    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTracking();
  }, [order_id]);

  // STATUS ICONS

  const getStatusIcon = (status) => {
    switch (status) {

      case "ORDER_PLACED":
      case "PACKED":
      case "CREATED":
        return <Package size={22} />;

      case "CONFIRMED":
      case "DELIVERED":
        return <CheckCircle size={22} />;

      case "AWB_ASSIGNED":
      case "PICKUP_SCHEDULED":
      case "SHIPPED":
      case "IN_TRANSIT":
      case "OUT_FOR_DELIVERY":
        return <Truck size={22} />;

      case "CANCELLED":
        return <XCircle size={22} />;

      default:
        return <Clock size={22} />;
    }
  };

  // FORMAT DATE

  const formatDate = (date) => {

    if (!date) return "Not available";

    return new Date(date).toLocaleString("en-IN", {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  // FORMAT PRICE

  const formatPrice = (amount) => {
    return Number(amount || 0).toLocaleString(
      "en-IN",
      {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }
    );
  };

  // PAYMENT STATUS COLOR

  const paymentStatusColor = (status) => {

    switch (status) {

      case "PAID":
        return "bg-green-100 text-green-700";

      case "PENDING":
        return "bg-yellow-100 text-yellow-700";

      case "FAILED":
        return "bg-red-100 text-red-700";

      default:
        return "bg-slate-100 text-slate-700";
    }
  };

  // SHIPPING STATUS LABELS

  const statusLabels = {

    NOT_CREATED: "Awaiting Shipment",
    CREATING: "Preparing Shipment",
    CREATED: "Shipment Created",
    AWB_ASSIGNED: "Courier Assigned",
    PICKUP_SCHEDULED: "Pickup Scheduled",
    ORDER_PLACED: "Order Placed",
    CONFIRMED: "Order Confirmed",
    PACKED: "Order Packed",
    SHIPPED: "Shipped",
    IN_TRANSIT: "In Transit",
    OUT_FOR_DELIVERY: "Out for Delivery",
    DELIVERED: "Delivered",
    CANCELLED: "Cancelled",
    CANCELLATION_REQUESTED: "Cancellation Requested",
    REVIEW_REQUIRED: "Shipment Under Review",
  };

  // COPY AWB NUMBER

  const copyAWB = async (awb) => {

    if (!awb) return;

    try {

      await navigator.clipboard.writeText(
        String(awb)
      );

      alert("AWB number copied successfully.");

    } catch {

      alert("Unable to copy the AWB number.");

    }
  };

  // LOADING SCREEN

  if (loading) {

    return (

      <div className="min-h-screen bg-slate-100 flex items-center justify-center">

        <div className="text-center">

          <div className="animate-spin rounded-full h-14 w-14 border-b-4 border-indigo-600 mx-auto" />

          <p className="mt-5 font-semibold text-slate-600">
            Loading order tracking...
          </p>

        </div>

      </div>

    );
  }

  // ERROR SCREEN

  if (error || !order) {

    return (

      <div className="min-h-screen bg-slate-100 flex items-center justify-center px-4">

        <div className="bg-white rounded-2xl shadow-lg p-8 text-center max-w-md w-full">

          <XCircle
            size={60}
            className="mx-auto text-red-500"
          />

          <h2 className="text-2xl font-black text-slate-800 mt-5">

            {error || "Order information unavailable."}

          </h2>

          <div className="flex flex-wrap justify-center gap-3 mt-6">

            <button
              onClick={fetchTracking}
              className="px-6 py-3 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700"
            >
              Try Again
            </button>

            <button
              onClick={() => navigate("/orders")}
              className="px-6 py-3 rounded-xl border border-slate-300 text-slate-700 font-bold"
            >
              Back to My Orders
            </button>

          </div>

        </div>

      </div>

    );
  }

  // SHIPMENT INFORMATION

  const shipment = order.shipment || {};

  const tracking = Array.isArray(order.tracking)
    ? order.tracking
    : [];

  const latestUpdate =
    tracking[tracking.length - 1];

  const shipmentStatus =
    shipment.shipping_status || "NOT_CREATED";

  const fulfillmentStatuses = [
    "ORDER_PLACED",
    "CONFIRMED",
    "PACKED",
    "SHIPPED",
    "IN_TRANSIT",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ];

  const latestStatus = latestUpdate?.status;

  let currentStatus = shipmentStatus;

  if (
    fulfillmentStatuses.includes(latestStatus) &&
    (
      shipmentStatus === "NOT_CREATED" ||
      (
        [
          "CREATED",
          "AWB_ASSIGNED",
          "PICKUP_SCHEDULED",
        ].includes(shipmentStatus) &&
        [
          "SHIPPED",
          "IN_TRANSIT",
          "OUT_FOR_DELIVERY",
          "DELIVERED",
          "CANCELLED",
        ].includes(latestStatus)
      )
    )
  ) {
    currentStatus = latestStatus;
  }

  const deliveryStatus =
    statusLabels[currentStatus] ||
    currentStatus.replaceAll("_", " ");

  const awbNumber =
    shipment.awb_code ||
    latestUpdate?.tracking_number ||
    "";

  const courierName =
    shipment.courier_name ||
    latestUpdate?.carrier ||
    "Not Assigned";

  // MAIN PAGE

  return (

    <div className="min-h-screen bg-slate-100 py-10 px-4">

      <div className="max-w-4xl mx-auto">

        {/* NAVIGATION */}

        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">

          <button
            onClick={() => navigate("/orders")}
            className="flex items-center gap-2 text-indigo-600 font-bold hover:text-indigo-800"
          >

            <ArrowLeft size={20} />

            Back to My Orders

          </button>

          <button
            onClick={fetchTracking}
            className="flex items-center gap-2 bg-white border border-slate-200 px-4 py-3 rounded-xl text-slate-700 font-semibold hover:bg-slate-50"
          >

            <RefreshCw size={17} />

            Refresh Tracking

          </button>

        </div>

        {/* ORDER HEADER */}

        <div className="bg-white rounded-3xl shadow-lg border border-slate-200 p-6 sm:p-7 mb-6">

          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5">

            <div>

              <p className="text-xs text-slate-500 uppercase tracking-widest">
                Order ID
              </p>

              <h1 className="text-xl md:text-2xl font-black text-slate-900 mt-1 break-all">

                {order.order_id}

              </h1>

            </div>

            <div className="md:text-right">

              <p className="text-xs text-slate-500 uppercase">
                Payment Status
              </p>

              <span
                className={`inline-block mt-2 px-5 py-2 rounded-full font-black text-sm ${paymentStatusColor(
                  order.order_status
                )}`}
              >

                {order.order_status}

              </span>

            </div>

          </div>

        </div>

        {/* SHIPMENT STATUS */}

        <div className="bg-indigo-600 text-white rounded-3xl p-6 sm:p-7 mb-6 shadow-lg">

          <div className="flex items-center gap-5">

            <div className="bg-white/20 rounded-2xl p-4">

              <Truck size={34} />

            </div>

            <div>

              <p className="text-indigo-200 text-sm">
                Current Delivery Status
              </p>

              <h2 className="text-2xl font-black mt-1">

                {currentStatus === "CANCELLED"
                  ? "Cancelled"
                  : order.order_status === "PENDING"
                    ? "Awaiting Payment"
                    : order.order_status === "FAILED"
                      ? "Order Requires Attention"
                      : deliveryStatus}

              </h2>

              <p className="text-indigo-100 text-sm mt-2">

                {awbNumber
                  ? "Tracking information is available."
                  : "AWB details will appear after courier assignment."}

              </p>

            </div>

          </div>

        </div>

        {/* SHIPROCKET DETAILS */}

        <div className="bg-white rounded-3xl shadow-lg border border-slate-200 p-6 sm:p-7 mb-6">

          <div className="flex items-center gap-3 mb-6">

            <Package
              size={26}
              className="text-indigo-600"
            />

            <h2 className="text-xl font-black text-slate-900">

              Shipment Information

            </h2>

          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

            {/* COURIER PARTNER */}

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5">

              <p className="text-sm text-slate-500 mb-2">
                Courier Partner
              </p>

              <p className="text-lg font-bold text-slate-800">

                {courierName}

              </p>

            </div>

            {/* AWB NUMBER */}

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5">

              <p className="text-sm text-slate-500 mb-2">
                AWB / Tracking Number
              </p>

              <div className="flex items-center justify-between gap-2">

                <p className="text-lg font-bold text-slate-800 break-all">

                  {awbNumber || "Not Assigned"}

                </p>

                {awbNumber && (

                  <button
                    onClick={() => copyAWB(awbNumber)}
                    title="Copy AWB number"
                    aria-label="Copy AWB number"
                    className="text-indigo-600 hover:bg-indigo-100 p-2 rounded-lg"
                  >

                    <Copy size={18} />

                  </button>

                )}

              </div>

            </div>

            {/* SHIPPING CHARGE */}

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5">

              <p className="text-sm text-slate-500 mb-2">
                Shipping Charge
              </p>

              <p className="text-lg font-bold text-green-700">

                {order.shipping_charge != null
                  ? `₹${formatPrice(order.shipping_charge)}`
                  : "Not available"}

              </p>

            </div>

            {/* ORDER TOTAL */}

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5">

              <p className="text-sm text-slate-500 mb-2 flex items-center gap-1">

                <IndianRupee size={15} />

                {order.order_status === "PAID"
                  ? "Total Paid"
                  : "Order Total"}

              </p>

              <p className="text-lg font-bold text-indigo-700">

                {order.total_amount != null
                  ? `₹${formatPrice(order.total_amount)}`
                  : "Not available"}

              </p>

            </div>

          </div>

          {/* TRACKING NOTICE */}

          <div className="mt-5 bg-indigo-50 border border-indigo-100 rounded-xl p-4">

            <p className="text-sm text-indigo-700">

              Delivery updates will appear here as
              shipment information becomes available.
              Use Refresh Tracking to load the latest
              saved order information.

            </p>

          </div>

        </div>

        {/* TRACKING TIMELINE */}

        <div className="bg-white rounded-3xl shadow-lg border border-slate-200 p-6 sm:p-7">

          <div className="flex items-center gap-3 mb-8">

            <Truck
              size={30}
              className="text-indigo-600"
            />

            <div>

              <h2 className="text-2xl font-black text-slate-900">
                Order Tracking
              </h2>

              <p className="text-slate-500">
                Track the progress of your order
              </p>

            </div>

          </div>

          {tracking.length === 0 ? (

            <div className="text-center py-10">

              <Clock
                size={50}
                className="mx-auto text-slate-300"
              />

              <p className="mt-4 text-slate-500 font-semibold">

                Tracking information is not available yet.

              </p>

            </div>

          ) : (

            <div className="relative">

              {tracking.map((update, index) => {

                const isLast =
                  index === tracking.length - 1;

                const isCancelled =
                  update.status === "CANCELLED";

                const isDelivered =
                  update.status === "DELIVERED";

                return (

                  <div
                    key={`${update.status}-${index}`}
                    className="relative flex gap-5 pb-8 last:pb-0"
                  >

                    {/* TIMELINE LINE */}

                    {!isLast && (

                      <div className="absolute left-[19px] top-10 bottom-0 w-[3px] bg-indigo-200" />

                    )}

                    {/* TIMELINE ICON */}

                    <div
                      className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                        isCancelled
                          ? "bg-red-100 text-red-600"
                          : isDelivered
                            ? "bg-green-100 text-green-600"
                            : "bg-indigo-100 text-indigo-600"
                      }`}
                    >

                      {getStatusIcon(update.status)}

                    </div>

                    {/* TIMELINE CONTENT */}

                    <div className="flex-1 min-w-0">

                      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">

                        <h3 className="font-black text-lg text-slate-800">

                          {update.status_display ||
                            statusLabels[update.status] ||
                            update.status}

                        </h3>

                        <span className="text-sm text-slate-500">

                          {formatDate(update.created_at)}

                        </span>

                      </div>

                      {isLast && (

                        <span className="inline-block mt-2 bg-indigo-100 text-indigo-700 text-xs font-bold px-3 py-1 rounded-full">

                          Latest Update

                        </span>

                      )}

                      {update.message && (

                        <p className="mt-2 text-slate-600">

                          {update.message}

                        </p>

                      )}

                      {update.tracking_number && (

                        <div className="mt-3 flex items-center gap-2 text-sm text-slate-600">

                          <Truck size={17} />

                          <span className="break-all">

                            Tracking Number:

                            <strong className="ml-2 text-slate-800">

                              {update.tracking_number}

                            </strong>

                          </span>

                        </div>

                      )}

                      {update.carrier && (

                        <div className="mt-2 text-sm text-slate-600">

                          Carrier:

                          <strong className="ml-2 text-slate-800">

                            {update.carrier}

                          </strong>

                        </div>

                      )}

                      {update.location && (

                        <div className="mt-2 flex items-center gap-2 text-sm text-slate-600">

                          <MapPin size={17} />

                          <span>

                            {update.location}

                          </span>

                        </div>

                      )}

                    </div>

                  </div>

                );
              })}

            </div>

          )}

        </div>

        {/* FOOTER */}

        <p className="text-center text-slate-500 text-xs mt-8">

          Prakash Traders | Order Delivery Tracking

        </p>

      </div>

    </div>

  );
};

export default TrackOrder;
