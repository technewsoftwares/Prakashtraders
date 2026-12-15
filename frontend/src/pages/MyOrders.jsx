
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  Package,
  Calendar,
  IndianRupee,
  ShoppingBag,
  Truck,
  MapPin,
  RefreshCw,
} from "lucide-react";

import axiosInstance from "../axiosInstance";
import InvoiceActions from "../Components/InvoiceActions";

const MyOrders = () => {

  const navigate = useNavigate();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // FETCH CUSTOMER ORDERS

  const fetchOrders = async () => {

    setLoading(true);
    setError("");

    try {

      const response = await axiosInstance.get(
        "/api/my-orders/"
      );

      setOrders(
        Array.isArray(response.data)
          ? response.data
          : []
      );

    } catch (error) {

      console.error("FETCH ORDERS ERROR:", error);

      setError(
        "Unable to load your orders. Please try again."
      );

    } finally {

      setLoading(false);

    }

  };

  useEffect(() => {
    fetchOrders();
  }, []);

  // PRICE FORMAT

  const formatPrice = (amount) => {

    return Number(amount || 0).toLocaleString(
      "en-IN",
      {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }
    );

  };

  // DATE FORMAT

  const formatDate = (date) => {

    if (!date) return "Not available";

    return new Date(date).toLocaleDateString(
      "en-IN",
      {
        day: "numeric",
        month: "long",
        year: "numeric",
      }
    );

  };

  // PAYMENT STATUS COLOR

  const statusColor = (status) => {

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

  // CUSTOMER FRIENDLY SHIPPING STATUS

  const shippingStatus = (order) => {

    const status = order.shipment?.shipping_status;

    if (order.status === "PENDING") {
      return "Awaiting Payment";
    }

    if (order.status === "FAILED") {
      return "Order Requires Attention";
    }

    const labels = {

      NOT_CREATED: "Awaiting Shipment",

      CREATING: "Preparing Shipment",

      CREATED: "Shipment Created",

      AWB_ASSIGNED: "Courier Assigned",

      PICKUP_SCHEDULED: "Pickup Scheduled",

      SHIPPED: "Shipped",

      IN_TRANSIT: "In Transit",

      OUT_FOR_DELIVERY: "Out for Delivery",

      DELIVERED: "Delivered",

      CANCELLED: "Cancelled",

      CANCELLATION_REQUESTED:
        "Cancellation Requested",

      REVIEW_REQUIRED:
        "Shipment Under Review",

    };

    return (
      labels[status] ||
      status?.replaceAll("_", " ") ||
      "Awaiting Shipment"
    );

  };

  // LOADING SCREEN

  if (loading) {

    return (

      <div className="min-h-screen bg-slate-50 flex items-center justify-center">

        <div className="text-center">

          <div className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin mx-auto mb-4" />

          <p className="text-slate-600 font-semibold">
            Loading your orders...
          </p>

        </div>

      </div>

    );

  }

  // ERROR SCREEN

  if (error) {

    return (

      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">

        <div className="bg-white rounded-2xl shadow-sm p-8 text-center">

          <p className="text-red-600 font-semibold mb-5">
            {error}
          </p>

          <button
            type="button"
            onClick={fetchOrders}
            className="bg-indigo-600 text-white px-6 py-3 rounded-xl"
          >
            Try Again
          </button>

        </div>

      </div>

    );

  }

  // EMPTY ORDERS

  if (orders.length === 0) {

    return (

      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-4">

        <ShoppingBag
          size={72}
          className="text-indigo-300 mb-6"
        />

        <h1 className="text-3xl font-bold text-slate-800 mb-3">
          No Orders Yet
        </h1>

        <p className="text-slate-500 mb-6 text-center">
          Your purchased products will appear here.
        </p>

        <button
          type="button"
          onClick={() =>
            navigate("/products/all-products")
          }
          className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-8 py-3 rounded-xl"
        >
          Start Shopping
        </button>

      </div>

    );

  }

  // MAIN PAGE

  return (

    <div className="min-h-screen bg-slate-50 py-10 px-4 sm:px-6">

      <div className="max-w-6xl mx-auto">

        {/* PAGE HEADER */}

        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">

          <div>

            <h1 className="text-3xl md:text-4xl font-black text-slate-800">
              My Orders
            </h1>

            <p className="text-slate-500 mt-2">
              View and track your purchased products
            </p>

          </div>

          <button
            type="button"
            onClick={fetchOrders}
            className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 px-4 py-3 rounded-xl hover:bg-slate-100"
          >

            <RefreshCw size={17} />

            Refresh Orders

          </button>

        </div>

        {/* ORDER LIST */}

        <div className="space-y-6">

          {orders.map((order) => (

            <div
              key={order.order_id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
            >

              {/* ORDER HEADER */}

              <div className="bg-slate-50 border-b border-slate-200 p-5 sm:p-6">

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">

                  {/* ORDER ID */}

                  <div>

                    <p className="text-xs text-slate-500 mb-1 flex items-center gap-2">

                      <Package size={15} />

                      Order ID

                    </p>

                    <p className="font-bold text-slate-800 break-all">

                      {order.order_id}

                    </p>

                  </div>

                  {/* ORDER DATE */}

                  <div>

                    <p className="text-xs text-slate-500 mb-1 flex items-center gap-2">

                      <Calendar size={15} />

                      Order Date

                    </p>

                    <p className="font-semibold text-slate-800">

                      {formatDate(order.created_at)}

                    </p>

                  </div>

                  {/* ORDER TOTAL */}

                  <div>

                    <p className="text-xs text-slate-500 mb-1 flex items-center gap-2">

                      <IndianRupee size={15} />

                      Order Total

                    </p>

                    <p className="font-bold text-indigo-700">

                      ₹{formatPrice(order.total_amount)}

                    </p>

                  </div>

                  {/* PAYMENT STATUS */}

                  <div>

                    <p className="text-xs text-slate-500 mb-2">

                      Payment Status

                    </p>

                    <span
                      className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${statusColor(
                        order.status
                      )}`}
                    >

                      {order.status}

                    </span>

                  </div>

                </div>

              </div>

              {/* ORDER PRODUCTS */}

              <div className="p-5 sm:p-6 space-y-5">

                {(order.items || []).map(
                  (item, index) => (

                    <div
                      key={`${order.order_id}-${index}`}
                      className="flex flex-col sm:flex-row items-center gap-5 border-b border-slate-100 pb-5 last:border-b-0 last:pb-0"
                    >

                      {/* PRODUCT IMAGE */}

                      <div className="w-28 h-28 bg-white border border-slate-200 rounded-xl flex items-center justify-center overflow-hidden shrink-0">

                        {item.product_image ? (

                          <img
                            src={item.product_image}
                            alt={item.product_name}
                            className="w-full h-full object-contain p-2"
                            loading="lazy"
                          />

                        ) : (

                          <Package
                            size={40}
                            className="text-slate-300"
                          />

                        )}

                      </div>

                      {/* PRODUCT DETAILS */}

                      <div className="flex-1 w-full">

                        <h3 className="font-bold text-lg text-slate-800">

                          {item.product_name}

                        </h3>

                        <p className="text-slate-500 text-sm mt-2">

                          Quantity: {item.quantity}

                        </p>

                        <p className="text-indigo-600 font-semibold mt-2">

                          ₹{formatPrice(item.price)}

                        </p>

                      </div>

                      {/* ITEM TOTAL */}

                      <div className="text-right">

                        <p className="text-xs text-slate-500">

                          Item Total

                        </p>

                        <p className="font-bold text-slate-800">

                          ₹{formatPrice(
                            Number(item.price) *
                            Number(item.quantity)
                          )}

                        </p>

                      </div>

                    </div>

                  )
                )}

              </div>

              {/* SHIPROCKET SHIPPING DETAILS */}

              <div className="bg-indigo-50 border-t border-indigo-100 p-5 sm:p-6">

                <h3 className="flex items-center gap-2 text-lg font-bold text-slate-800 mb-5">

                  <Truck
                    size={22}
                    className="text-indigo-600"
                  />

                  Shipping Details

                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">

                  {/* COURIER PARTNER */}

                  <div className="bg-white rounded-xl p-4">

                    <p className="text-xs text-slate-500 mb-2">

                      Courier Partner

                    </p>

                    <p className="font-bold text-slate-800">

                      {order.shipment?.courier_name ||
                        "Not Assigned"}

                    </p>

                  </div>

                  {/* AWB NUMBER */}

                  <div className="bg-white rounded-xl p-4">

                    <p className="text-xs text-slate-500 mb-2">

                      AWB Number

                    </p>

                    <p className="font-bold text-slate-800 break-all">

                      {order.shipment?.awb_code ||
                        "Not Assigned"}

                    </p>

                  </div>

                  {/* SHIPPING CHARGE */}

                  <div className="bg-white rounded-xl p-4">

                    <p className="text-xs text-slate-500 mb-2">

                      Shipping Charge

                    </p>

                    <p className="font-bold text-green-700">

                      ₹{formatPrice(
                        order.shipping_charge
                      )}

                    </p>

                  </div>

                  {/* DELIVERY STATUS */}

                  <div className="bg-white rounded-xl p-4">

                    <p className="text-xs text-slate-500 mb-2">

                      Delivery Status

                    </p>

                    <p className="font-bold text-indigo-700">

                      {shippingStatus(order)}

                    </p>

                  </div>

                </div>

                {/* PAYMENT SUMMARY */}

                <div className="mt-5 border-t border-indigo-200 pt-5 space-y-3">

                  {/* PRODUCT SUBTOTAL */}

                  <div className="flex justify-between text-sm">

                    <span className="text-slate-600">

                      Product Subtotal

                    </span>

                    <span className="font-semibold text-slate-800">

                      ₹{formatPrice(
                        order.product_subtotal ??
                        (
                          Number(order.total_amount || 0) -
                          Number(order.shipping_charge || 0)
                        )
                      )}

                    </span>

                  </div>

                  {/* SHIPPING CHARGE */}

                  <div className="flex justify-between text-sm">

                    <span className="text-slate-600">

                      Shipping Charge

                    </span>

                    <span className="font-semibold text-slate-800">

                      ₹{formatPrice(
                        order.shipping_charge
                      )}

                    </span>

                  </div>

                  {/* GRAND TOTAL */}

                  <div className="border-t border-indigo-200 pt-3 flex justify-between items-center">

                    <span className="font-bold text-slate-800">

                      {order.status === "PAID"
                        ? "Total Paid"
                        : "Order Total"}

                    </span>

                    <span className="text-xl font-black text-indigo-700">

                      ₹{formatPrice(
                        order.total_amount
                      )}

                    </span>

                  </div>

                </div>

              </div>

              {/* ORDER FOOTER */}

              <div className="border-t border-slate-200 p-5 sm:p-6 flex flex-wrap items-center justify-end gap-3">

                {/* VERIFIED CUSTOMER INVOICE */}

                {order.is_test_order === false &&
                  order.status === "PAID" && (

                    <InvoiceActions
                      orderId={order.order_id}
                      isAdmin={false}
                      isTestOrder={false}
                      isPaid={true}
                    />

                )}

                {/* CONTINUE SHOPPING */}

                <button
                  type="button"
                  onClick={() =>
                    navigate("/products/all-products")
                  }
                  className="
                    border border-slate-300
                    bg-white text-slate-700
                    font-semibold
                    px-5 py-3 rounded-xl
                    hover:bg-slate-100
                    transition-all
                  "
                >

                  Continue Shopping

                </button>

                {/* TRACK ORDER */}

                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/track-order/${order.order_id}`
                    )
                  }
                  className="
                    flex items-center gap-2
                    bg-indigo-600 hover:bg-indigo-700
                    text-white font-bold
                    px-5 py-3 rounded-xl
                    transition-all
                  "
                >

                  <MapPin size={18} />

                  Track Order

                </button>

              </div>

            </div>

          ))}

        </div>

      </div>

    </div>

  );

};

export default MyOrders;
