import React, {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  Truck,
  RefreshCw,
  CheckCircle,
} from "lucide-react";

import {
  adminAxios as axiosInstance,
} from "../auth/apiClients";

import toast from "react-hot-toast";


// ==========================================
// CONFIGURATION
// ==========================================

const BASE = "/api/admin/shiprocket/";

const blank = {

  weight: "",
  length: "",
  breadth: "",
  height: "",

};

const fields = [

  ["weight", "Weight (kg)"],

  ["length", "Length (cm)"],

  ["breadth", "Breadth (cm)"],

  ["height", "Height (cm)"],

];


// ==========================================
// EXISTING DASHBOARD STYLES
// ==========================================

const panel =

  "bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4";

const input =

  "w-full bg-slate-100 rounded-xl p-3 mt-1";

const button =

  "bg-indigo-600 text-white px-4 py-3 rounded-xl font-bold disabled:opacity-40";


// ==========================================
// CURRENCY FORMATTER
// ==========================================

const money = (value) => {

  if (

    value === null ||

    value === undefined ||

    String(value).trim() === "" ||

    !Number.isFinite(Number(value))

  ) {

    return "—";

  }

  return `₹${Number(value).toLocaleString(

    "en-IN",

    {

      minimumFractionDigits: 2,

      maximumFractionDigits: 2,

    }

  )}`;

};


// ==========================================
// FREE DELIVERY CHECK
// ==========================================

const isFreeDelivery = (value) => {

  return (

    value !== null

    && value !== undefined

    && String(value).trim() !== ""

    && Number(value) === 0

  );

};


// ==========================================
// CUSTOMER DELIVERY DISPLAY
// ==========================================

const customerDelivery = (value) => {

  return isFreeDelivery(value)

    ? "FREE DELIVERY"

    : money(value);

};


// ==========================================
// MERCHANT COURIER COST
// ==========================================

const merchantCharge = (shipment) => {

  if (!shipment) {

    return null;

  }

  if (shipment.merchant_courier_charge != null) {

    return shipment.merchant_courier_charge;

  }

  // Compatibility with historical shipment records.

  if (shipment.awb_code) {

    return shipment.shipping_charge ?? null;

  }

  return null;

};


// ==========================================
// ERROR MESSAGE HANDLER
// ==========================================

const errorText = (error) => {

  const data = error.response?.data;

  if (typeof data?.error === "string") {

    return data.error;

  }

  if (typeof data?.detail === "string") {

    return data.detail;

  }

  if (data && typeof data === "object") {

    return JSON.stringify(data);

  }

  return error.message || "Request failed";

};


// ==========================================
// SAFE DOCUMENT URL
// ==========================================

const safeUrl = (value) => {

  try {

    const url = new URL(value);

    return url.protocol === "https:"

      ? url.href

      : null;

  } catch {

    return null;

  }

};


// ==========================================
// PACKAGE DIMENSIONS
// ==========================================

const dimensions = (form) =>

  Object.fromEntries(

    fields.map(([key]) => [

      key,

      form[key],

    ])

  );


// ==========================================
// PACKAGE INPUT COMPONENT
// ==========================================

function PackageFields({

  value,

  change,

  disabled,

}) {

  return (

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">

      {fields.map(([key, label]) => (

        <label

          key={key}

          className="text-sm font-semibold"

        >

          {label}

          <input

            className={input}

            type="number"

            required

            min={

              key === "weight"

                ? "0.001"

                : "0.01"

            }

            step={

              key === "weight"

                ? "0.001"

                : "0.01"

            }

            value={value[key]}

            disabled={disabled}

            onChange={(event) =>

              change(

                key,

                event.target.value

              )

            }

          />

        </label>

      ))}

    </div>

  );

}


// ==========================================
// DELIVERY CHARGE SUMMARY
// ==========================================

function DeliveryCharges({

  customerCharge,

  merchantCost = null,

}) {

  return (

    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">

      {/* CUSTOMER DELIVERY CHARGE */}

      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">

        <p className="text-sm text-emerald-700">

          Customer Delivery Charge

        </p>

        <p className="text-xl font-black text-emerald-700 mt-1">

          {customerDelivery(customerCharge)}

        </p>

        {isFreeDelivery(customerCharge) && (

          <p className="text-xs text-emerald-600 mt-1">

            No delivery charge collected from customer.

          </p>

        )}

      </div>


      {/* MERCHANT DELIVERY COST */}

      <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">

        <p className="text-sm text-indigo-700">

          Estimated Merchant Courier Cost

        </p>

        <p className="text-xl font-black text-indigo-700 mt-1">

          {merchantCost == null

            ? "Pending quotation"

            : money(merchantCost)}

        </p>

        <p className="text-xs text-indigo-600 mt-1">

          Paid by Prakash Traders through Shiprocket.

        </p>

      </div>

    </div>

  );

}


// ==========================================
// AVAILABLE COURIERS TABLE
// ==========================================

function CourierTable({ rows }) {

  return (

    <div className="overflow-x-auto">

      <table className="w-full text-left text-sm">

        <thead className="bg-slate-100">

          <tr>

            {[

              "Courier",

              "Merchant Courier Rate",

              "Days",

              "Estimated delivery",

            ].map((label) => (

              <th

                key={label}

                className="p-3"

              >

                {label}

              </th>

            ))}

          </tr>

        </thead>

        <tbody>

          {rows.map((courier, index) => (

            <tr

              key={`${courier.courier_id}-${index}`}

              className="border-b"

            >

              <td className="p-3">

                {courier.courier_name}

              </td>

              <td className="p-3 font-semibold text-indigo-700">

                {money(courier.shipping_charge)}

              </td>

              <td className="p-3">

                {courier.estimated_delivery_days || "—"}

              </td>

              <td className="p-3">

                {courier.estimated_delivery_date || "—"}

              </td>

            </tr>

          ))}

        </tbody>

      </table>

      {!rows.length && (

        <p className="p-3 text-slate-500">

          No couriers available.

        </p>

      )}

    </div>

  );

}


// ==========================================
// SHIPROCKET ADMIN DASHBOARD
// ==========================================

function DocumentApprovalForm({ item, busy, loaded, onQuote, onApprove }) {
  const [confirmed, setConfirmed] = useState(false);
  const [number, setNumber] = useState("");
  const [ewaybill, setEwaybill] = useState("");

  const [rates, setRates] = useState(null);
  const [choice, setChoice] = useState("");
  const selectedRate = rates?.find(row => String(row.courier_id) === choice);
  const saved = item.package_details?._fulfillment_documents;

  useEffect(() => {
    setConfirmed(false);
    setRates(null);
    setChoice("");
    setNumber(saved?.invoice_number || item.external_invoice_number || "");
    setEwaybill(saved?.ewaybill_number || "");
  }, [item, item.order_id, item.fulfillment_approved, item.external_invoice_number, saved?.invoice_number, saved?.ewaybill_number]);

  if (item.status !== "PAID" || item.is_test_order !== false || item.is_cancelled) {
    return null;
  }

  if (item.fulfillment_approved) {
    return saved?.confirmed === true ? (
      <p className="text-sm font-semibold text-emerald-700">Required documents confirmed.</p>
    ) : (
      <p className="text-sm text-amber-700">Revoke the previous approval and confirm documents again.</p>
    );
  }

  return (
    <form
      className="border rounded-xl p-3 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !loaded || !confirmed || !selectedRate) return;
        onApprove(item.order_id, {
          action: "approve",
          courier_id: choice,
          expected_courier_charge: String(selectedRate.shipping_charge),
          confirm: true,
          documents_ready: true,
          invoice_number: number.trim(),
          ewaybill_number: ewaybill.trim(),
        });
        setConfirmed(false);
      }}
    >
      <button type="button" className={button} disabled={busy || !loaded}
        onClick={() => {
          setConfirmed(false);
          setRates(null);
          setChoice("");
          onQuote(item.order_id, setRates);
        }}>
        {rates === null ? "Compare courier rates" : "Refresh courier rates"}
      </button>
      {rates?.length === 0 && <p role="status">No courier available for this package.</p>}
      {rates?.length > 0 && (
        <fieldset className="space-y-2" disabled={busy || !loaded}>
          <legend className="font-semibold">Choose courier for Prakash Traders</legend>
          <p className="text-sm text-slate-600">Estimated merchant cost, lowest first. Customer payment stays unchanged.</p>
          {rates.map((row, index) => (
            <label key={row.courier_id} className="flex items-center gap-3 border rounded-xl p-3 cursor-pointer">
              <input type="radio" name={"carrier-" + item.order_id} required
                checked={choice === String(row.courier_id)}
                onChange={() => { setChoice(String(row.courier_id)); setConfirmed(false); }} />
              <span className="flex-1">{row.courier_name}
                <span className="block text-sm text-slate-600">
                  {row.estimated_delivery_date || (row.estimated_delivery_days ? row.estimated_delivery_days + " days" : "Estimate unavailable")}
                </span>
              </span>
              <span className="font-semibold text-right">{money(row.shipping_charge)}
                {index === 0 && rates.length > 1 && <span className="block text-xs text-emerald-700">Lowest rate</span>}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <label className="flex gap-2 items-start text-sm">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} required />
        <span>I verified stock, customer address, actual packed measurements, and that all applicable shop-issued billing and transport documents are ready. I will include the required documents with the shipment.</span>
      </label>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-slate-600">Document references (only if applicable)</summary>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3">
          <label>Shop invoice number
            <input className={input} value={number} onChange={(e) => setNumber(e.target.value)} maxLength={16} />
          </label>
          <label>E-way bill number
            <input className={input} value={ewaybill} onChange={(e) => setEwaybill(e.target.value)} maxLength={12} />
          </label>
        </div>
      </details>
      <button className={button} type="submit" disabled={busy || !loaded || !confirmed || !selectedRate}>
        Approve fulfillment
      </button>
    </form>
  );
}


export default function ShiprocketView() {

  const [busy, setBusy] = useState(false);

  const lock = useRef(false);

  const [connected, setConnected] =
    useState(false);

  const [error, setError] =
    useState("");

  const [orders, setOrders] =
    useState([]);

  const [shipments, setShipments] =
    useState([]);

  const [loaded, setLoaded] =
    useState(false);

  const [quote, setQuote] = useState({

    ...blank,

    pincode: "",

  });

  const [quoteResult, setQuoteResult] =
    useState(null);

  const [orderId, setOrderId] =
    useState("");

  const [pkg, setPkg] =
    useState({ ...blank });

  const [preview, setPreview] =
    useState(null);

  const [selected, setSelected] =
    useState("");

  const [couriers, setCouriers] =
    useState([]);

  const [courierId, setCourierId] =
    useState("");

  const [tracking, setTracking] =
    useState(null);

  const [documents, setDocuments] =
    useState({});

  // Live operation buttons disabled by default

  const [allowLive, setAllowLive] =
    useState(false);


  // ==========================================
  // SELECTED SHIPMENT
  // ==========================================

  const shipment = shipments.find(

    (item) => item.order_id === selected

  );


  // ==========================================
  // ORDERS WITHOUT SHIPMENT
  // ==========================================

  const reviewable = orders.filter(

    (order) =>

      !shipments.some(

        (shipment) =>

          shipment.order_id === order.order_id

      )

  );


  // ==========================================
  // ELIGIBLE PAID ORDERS ONLY
  // ==========================================

  const blockedTest = (item) =>
    item.is_test_order === true && item.fulfillment_approved === false;
  const removed = (item) =>
    blockedTest(item) && item.package_details?._test_review_archived === true;
  const removedTests = reviewable.filter(removed);
  const visibleReviews = reviewable.filter((item) => !removed(item));

  function changeTestVisibility(item, archive) {
    if (!loaded || busy || !blockedTest(item)) return;
    if (archive && !window.confirm(
      `Remove test order ${item.order_id} from Fulfillment Approval for all admins? You can restore it later. The order and payment will be kept.`
    )) return;

    run(async () => {
      const { data } = await axiosInstance.post(
        BASE + `fulfillment/${encodeURIComponent(item.order_id)}/`,
        { action: archive ? "archive_test" : "restore_test", confirm: true }
      );
      if (data?.success !== true || data.order_id !== item.order_id || data.archived !== archive) {
        throw new Error("Could not verify the test order update. Refresh the list.");
      }
      await refresh();
      toast.success(archive ? "Test order removed from list." : "Test order restored.");
    }, true);
  }

  const eligible = reviewable.filter(

    (order) =>

      order.status === "PAID"

      && order.is_test_order === false

      && order.fulfillment_approved === true

      && !order.is_cancelled

      && order.package_details?._fulfillment_documents?.confirmed === true

      && Number.isFinite(Number(order.product_subtotal))
      && Number(order.product_subtotal) >= 1
      && Number.isFinite(Number(order.total_amount))
      && Number(order.total_amount) >= 1

  );


  const order = eligible.find(

    (item) => item.order_id === orderId

  );


  const managedOrder = orders.find(

    (item) => item.order_id === selected

  );


  // ==========================================
  // ADMIN SELECTED COURIER
  // ==========================================

  const preferredId = String(

    managedOrder?.selected_courier_id

    || shipment?.courier_id

    || ""

  );


  const preferredAvailable =

    Boolean(order?.selected_courier_id)

    && (preview?.couriers || []).some(

      (courier) =>

        String(courier.courier_id)

        === String(order.selected_courier_id)

    );


  const selectedRate = couriers.find(

    (courier) =>

      String(courier.courier_id) === courierId

  );


  // ==========================================
  // SAVED PACKAGE MEASUREMENTS
  // ==========================================

  const packageFromOrder = (item) =>

    Object.fromEntries(

      fields.map(([key]) => [

        key,

        Number(item?.package_details?.[key]) > 0

          ? String(item.package_details[key])

          : "",

      ])

    );


  // ==========================================
  // SHIPMENT SAFETY
  // ==========================================

  const closed =

    !shipment?.shipment_id

    || [

      "CANCELLED",

      "CANCELLATION_REQUESTED",

      "DELIVERED",

      "REVIEW_REQUIRED",

      "CREATING",

    ].includes(shipment.shipping_status);


  const live =

    allowLive

    && !busy

    && loaded;


  // ==========================================
  // REFRESH ORDERS AND SHIPMENTS
  // ==========================================

  async function refresh() {

    setLoaded(false);

    setAllowLive(false);

    setPreview(null);

    setCouriers([]);

    setCourierId("");


    const [orderResponse, shipmentResponse] =

      await Promise.all([

        axiosInstance.get(

          "/api/admin-orders/"

        ),

        axiosInstance.get(

          BASE + "shipments/"

        ),

      ]);


    if (

      !Array.isArray(orderResponse.data)

      || !Array.isArray(shipmentResponse.data)

    ) {

      throw new Error(

        "Unexpected list response"

      );

    }


    setOrders(orderResponse.data);

    setShipments(shipmentResponse.data);

    setLoaded(true);

  }


  // ==========================================
  // PROTECT AGAINST DUPLICATE REQUESTS
  // ==========================================

  async function run(fn, reconcile = false) {

    if (lock.current) {

      return;

    }

    lock.current = true;

    setBusy(true);

    setError("");


    try {

      await fn();


    } catch (error) {

      const message = errorText(error);

      setError(message);

      toast.error(message);


      if (reconcile) {

        setAllowLive(false);

        try {

          await refresh();

        } catch {

          setLoaded(false);

        }

      }


    } finally {

      lock.current = false;

      setBusy(false);

    }

  }


  // ==========================================
  // INITIAL DATA LOADING
  // ==========================================

  useEffect(() => {

    run(refresh);

  }, []);


  // ==========================================
  // SELECT SHIPMENT FOR MANAGEMENT
  // ==========================================

  function selectShipment(id) {

    setSelected(id);

    setCouriers([]);

    setCourierId("");

    setTracking(null);

    setDocuments({});

  }


  // ==========================================
  // SHIPMENT MANAGEMENT REQUEST
  // ==========================================

  const manage = (action, payload = {}) =>

    axiosInstance.post(

      BASE +

        `manage/${encodeURIComponent(selected)}/${action}/`,

      payload

    );


  // ==========================================
  // LIVE SHIPROCKET ACTION
  // ==========================================

  function perform(action, label, extra = {}) {

    if (!live || closed) {

      return;

    }

    // Invoice generation remains disabled

    if (action === "invoice") {

      return;

    }


    if (

      !window.confirm(

        `${label} for ${selected}? This sends a live request to Shiprocket.`

      )

    ) {

      return;

    }


    run(async () => {

      const { data } = await manage(

        action,

        {

          ...extra,

          confirm: true,

        }

      );


      if (

        data.success !== true

        || !data.shipment

      ) {

        throw new Error(

          "Operation not confirmed. Review Shiprocket before retrying."

        );

      }


      setShipments((previous) =>

        previous.map((item) =>

          item.order_id === selected

            ? data.shipment

            : item

        )

      );


      const result = data.result || {};


      setDocuments((previous) => ({

        ...previous,

        ...Object.fromEntries(

          [

            "label_url",

            "invoice_url",

            "manifest_url",

          ]

            .filter((key) =>

              safeUrl(result[key])

            )

            .map((key) => [

              key,

              result[key],

            ])

        ),

      }));


      setCouriers([]);

      setCourierId("");


      toast.success(

        action === "cancel"

          ? "Cancellation requested; verify in Shiprocket"

          : `${label} confirmed by backend`

      );

    }, true);

  }


  // ==========================================
  // DASHBOARD UI
  // ==========================================

  return (

    <div className="space-y-6">


      {/* ============================== */}
      {/* DASHBOARD HEADER */}
      {/* ============================== */}

      <section className={panel}>

        <div className="flex flex-wrap items-center justify-between gap-3">

          <div className="flex items-center gap-3">

            <Truck

              className="text-indigo-600"

              size={30}

            />

            <div>

              <h2 className="text-xl font-black">

                Shiprocket Management

              </h2>

              <p className="text-sm text-slate-500">

                Prakash Traders Shipping Dashboard

              </p>

            </div>

          </div>


          <div className="flex flex-wrap gap-2">

            {/* TEST CONNECTION */}

            <button

              className={button}

              disabled={busy}

              onClick={() =>

                run(async () => {

                  setConnected(false);

                  const { data } =

                    await axiosInstance.post(

                      BASE + "test/",

                      {}

                    );

                  if (!data.success) {

                    throw new Error(

                      "Connection not confirmed"

                    );

                  }

                  setConnected(true);

                  toast.success("Connected");

                })

              }

            >

              Test Connection

            </button>


            {/* REFRESH BUTTON */}

            <button

              className={button}

              disabled={busy}

              onClick={() => run(refresh)}

            >

              <RefreshCw

                className="inline mr-2"

                size={16}

              />

              Refresh lists

            </button>

          </div>

        </div>


        {connected && (

          <p className="text-emerald-700">

            <CheckCircle

              className="inline mr-2"

              size={18}

            />

            Shiprocket connected successfully

          </p>

        )}


        {error && (

          <p

            role="alert"

            className="text-red-700 bg-red-50 p-3 rounded-xl break-words"

          >

            {error}

          </p>

        )}


        {busy && (

          <p role="status">

            Processing request...

          </p>

        )}


        {/* LIVE ACTION SAFETY */}

        <label className="flex gap-2 items-center text-sm">

          <input

            type="checkbox"

            checked={allowLive}

            disabled={busy || !loaded}

            onChange={(event) =>

              setAllowLive(event.target.checked)

            }

          />

          Enable live action buttons for this session

        </label>


        <p className="text-xs text-slate-500">

          Keep Render SHIPROCKET_LIVE_ENABLED=false

          during testing. This checkbox does not change

          server configuration.

        </p>


        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">

          <p className="font-bold text-emerald-700">

            Free Delivery for New Customer Orders

          </p>

          <p className="text-sm text-emerald-600 mt-1">

            Customers pay the product price only.

            Courier costs are handled by Prakash Traders.

          </p>

        </div>

      </section>


      {/* ============================== */}
      {/* DASHBOARD STATISTICS */}
      {/* ============================== */}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">

        {[

          [

            "Total shipments",

            shipments.length,

          ],

          [

            "AWB assigned",

            shipments.filter(

              (item) => item.awb_code

            ).length,

          ],

          [

            "Pickup scheduled",

            shipments.filter(

              (item) => item.pickup_scheduled

            ).length,

          ],

          [

            "Delivered (local status)",

            shipments.filter(

              (item) =>

                item.shipping_status === "DELIVERED"

            ).length,

          ],

        ].map(([label, count]) => (

          <div

            key={label}

            className={panel}

          >

            <p className="text-sm text-slate-500">

              {label}

            </p>

            <p className="text-2xl font-black">

              {loaded ? count : "—"}

            </p>

          </div>

        ))}

      </div>


      {/* ============================== */}
      {/* COURIER SERVICEABILITY */}
      {/* ============================== */}

      <section className={panel}>

        <h3 className="font-black text-lg">

          Courier Serviceability

        </h3>

        <p className="text-sm text-slate-500">

          Check the estimated courier cost payable

          by Prakash Traders.

        </p>


        <form

          className="space-y-4"

          onSubmit={(event) => {

            event.preventDefault();

            run(async () => {

              setQuoteResult(null);

              const { data } =

                await axiosInstance.post(

                  BASE + "serviceability/",

                  {

                    pincode: quote.pincode,

                    ...dimensions(quote),

                  }

                );

              setQuoteResult(data);

            });

          }}

        >

          <div className="grid grid-cols-2 gap-3">

            <label>

              Pickup PIN

              <input

                className={input}

                value={

                  quoteResult?.pickup_pincode

                  || "635109"

                }

                readOnly

              />

            </label>

            <label>

              Delivery PIN

              <input

                className={input}

                required

                pattern="[1-9][0-9]{5}"

                maxLength={6}

                inputMode="numeric"

                disabled={busy}

                value={quote.pincode}

                onChange={(event) => {

                  setQuote((previous) => ({

                    ...previous,

                    pincode: event.target.value

                      .replace(/\D/g, "")

                      .slice(0, 6),

                  }));

                  setQuoteResult(null);

                }}

              />

            </label>

          </div>


          <PackageFields

            value={quote}

            disabled={busy}

            change={(key, value) => {

              setQuote((previous) => ({

                ...previous,

                [key]: value,

              }));

              setQuoteResult(null);

            }}

          />


          <button

            className={button}

            disabled={busy}

          >

            Check Available Couriers

          </button>

        </form>


        {quoteResult && (

          <CourierTable

            rows={

              quoteResult.available_couriers || []

            }

          />

        )}

      </section>


      {/* ============================== */}
      {/* FULFILLMENT APPROVAL */}
      {/* ============================== */}

      <section className={panel}>

        <h3 className="font-black text-lg">

          Fulfillment Approval

        </h3>


        <p className="text-sm">

          Review stock, customer address, actual package,

          genuine payment and courier before approving.

          Confirm that the applicable shop-issued billing and transport documents are ready.
          Any refund record blocks approval.

          Mark test is permanent in this UI.

        </p>


        <div className="space-y-3">

          {removedTests.length > 0 && (
            <details className="rounded-xl border bg-slate-50 p-3 text-sm">
              <summary className="cursor-pointer font-semibold">
                Removed test orders ({removedTests.length})
              </summary>
              <p className="my-2">Restoring a card keeps the order blocked from shipping.</p>
              {removedTests.map((item) => (
                <div key={item.order_id} className="flex items-center justify-between gap-3 border-t py-2">
                  <span className="break-all">{item.order_id} · {money(item.total_amount)}</span>
                  <button type="button" disabled={busy || !loaded}
                    className="rounded-lg border bg-white px-3 py-2 font-semibold text-indigo-700 disabled:opacity-50"
                    onClick={() => changeTestVisibility(item, false)}>
                    Restore
                  </button>
                </div>
              ))}
            </details>
          )}
          {loaded && !visibleReviews.length && (
            <p className="text-sm text-slate-500">No orders to review.</p>
          )}
          {visibleReviews.map((item) => (

            <div

              key={item.order_id}

              className="border rounded-xl p-3 space-y-3"

            >

              <p className="font-bold">

                {item.order_id}

                {" · "}

                {money(item.total_amount)}

                {" · "}

                {item.status}

              </p>


              <p className="text-sm">

                {item.name}

                {" · "}

                {item.address}

                {" · "}

                {item.city}

                {" · "}

                {item.pincode}

              </p>


              <p className="text-sm">

                {(item.items || [])

                  .map(

                    (product) =>

                      `${product.product_name} × ${product.quantity}`

                  )

                  .join(", ")}

                {" · "}

                {item.selected_courier_name || "Awaiting admin selection"}

              </p>


              <p className="text-sm">

                Customer Delivery Charge:{" "}

                <strong className="text-emerald-700">

                  {customerDelivery(item.shipping_charge)}

                </strong>

              </p>


              <p className="text-sm">

                Package:{" "}

                {fields

                  .map(([key]) =>

                    `${key}: ${item.package_details?.[key] ?? "—"}`

                  )

                  .join(" · ")}

              </p>


              <p>

                {item.is_test_order

                  ? "TEST — blocked"

                  : item.is_cancelled

                    ? "Cancelled"

                    : item.fulfillment_approved

                      ? "Approved"

                      : "Not approved"}

              </p>


              <DocumentApprovalForm
                item={item}
                busy={busy}
                loaded={loaded}
                onQuote={(id, receive) => run(async () => {
                  const { data } = await axiosInstance.post(
                    BASE + `fulfillment/${encodeURIComponent(id)}/`,
                    { action: "quote_couriers" }
                  );
                  if (data?.success !== true || data.order_id !== id || !Array.isArray(data.available_couriers)) {
                    throw new Error("Could not verify rates for this order.");
                  }
                  receive(data.available_couriers);
                })}
                onApprove={(id, data) => run(async () => {
                  await axiosInstance.post(
                    BASE + `fulfillment/${encodeURIComponent(id)}/`,
                    data
                  );
                  await refresh();
                  toast.success("Fulfillment approved.");
                }, true)}
              />

              <div className="flex flex-wrap gap-2">

                {[

                  [

                    "revoke",

                    "Revoke approval",

                    !item.fulfillment_approved,

                  ],

                  [

                    "mark_test",

                    "Mark test order",

                    item.is_test_order !== false,

                  ],

                ].map(([action, label, blocked]) => (

                  <button

                    key={action}

                    className={button}

                    disabled={

                      busy

                      || !loaded

                      || blocked

                    }

                    onClick={() => {

                      if (

                        !window.confirm(

                          `${label} for ${item.order_id}?`

                        )

                      ) {

                        return;

                      }


                      run(async () => {

                        await axiosInstance.post(

                          BASE +

                            `fulfillment/${encodeURIComponent(item.order_id)}/`,

                          {

                            action,

                            confirm: true,

                          }

                        );

                        await refresh();

                        toast.success(

                          label + " completed"

                        );

                      }, true);

                    }}

                  >

                    {label}

                  </button>

                ))}
                {blockedTest(item) && (
                  <button type="button" disabled={busy || !loaded}
                    className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                    onClick={() => changeTestVisibility(item, true)}>
                    Remove from list
                  </button>
                )}

              </div>

            </div>

          ))}

        </div>

      </section>


      {/* ============================== */}
      {/* PREPARE PAID ORDER SHIPMENT */}
      {/* ============================== */}

      <section className={panel}>

        <h3 className="font-black text-lg">

          Prepare Paid Order Shipment

        </h3>


        <p className="text-sm text-slate-500">

          Only approved genuine paid orders without a shipment

          are shown. The backend verifies the payment and

          delivery details again.

        </p>


        <form

          className="space-y-4"

          onSubmit={(event) => {

            event.preventDefault();

            if (!order) {

              return;

            }

            run(async () => {

              setPreview(null);

              const { data } =

                await axiosInstance.post(

                  BASE +

                    `create/${encodeURIComponent(orderId)}/`,

                  {

                    ...dimensions(pkg),

                    confirm: false,

                  }

                );

              if (

                data.preview !== true

                || data.order_id !== orderId

              ) {

                throw new Error(

                  "Preview not confirmed"

                );

              }

              setPreview(data);

            });

          }}

        >

          {/* SELECT ORDER */}

          <select

            className={input}

            required

            disabled={busy || !loaded}

            value={orderId}

            onChange={(event) => {

              const id = event.target.value;

              setOrderId(id);

              setPkg(

                packageFromOrder(

                  eligible.find(

                    (item) => item.order_id === id

                  )

                )

              );

              setPreview(null);

            }}

          >

            <option value="">

              Select paid order

            </option>

            {eligible.map((item) => (

              <option

                key={item.order_id}

                value={item.order_id}

              >

                {item.order_id}

                {" — "}

                {item.name}

                {" — "}

                {money(item.total_amount)}

              </option>

            ))}

          </select>


          {loaded && !eligible.length && (

            <p className="text-sm text-slate-500">

              No approved eligible paid orders.

              Test orders are excluded.

            </p>

          )}


          {order && (

            <>

              <p className="text-sm">

                Delivery: {order.city || ""}

                {" "}

                {order.state || ""}

                {" "}

                {order.pincode}

              </p>


              <div className="bg-indigo-50 rounded-xl p-4 space-y-2 text-sm">

                <p>

                  Admin-selected courier:{" "}

                  <strong>

                    {order.selected_courier_name

                      || "Not recorded"}

                  </strong>

                </p>


                <p>

                  Product subtotal:{" "}

                  <strong>

                    {money(order.product_subtotal)}

                  </strong>

                </p>


                <p>

                  Customer payment:{" "}

                  <strong>

                    {money(order.total_amount)}

                  </strong>

                </p>


                <p>

                  Verify actual packed measurements against

                  the saved checkout package. If different,

                  stop and reconcile before shipping.

                </p>

              </div>


              <DeliveryCharges

                customerCharge={order.shipping_charge}

                merchantCost={

                  preview?.order_id === orderId

                    ? preview.merchant_courier_charge

                    : null

                }

              />

            </>

          )}


          <PackageFields

            value={pkg}

            disabled={busy}

            change={(key, value) => {

              setPkg((previous) => ({

                ...previous,

                [key]: value,

              }));

              setPreview(null);

            }}

          />


          <button

            className={button}

            disabled={

              busy

              || !loaded

              || !order

            }

          >

            Preview Shipment (No Booking)

          </button>

        </form>


        {/* ============================== */}
        {/* SHIPMENT PREVIEW */}
        {/* ============================== */}

        {preview && order && (

          <>

            <p className="font-semibold">

              Preview: {preview.order_id}

              {" · "}

              Customer paid {money(preview.total_amount)}

            </p>


            <DeliveryCharges

              customerCharge={

                preview.customer_shipping_charge

                ?? order.shipping_charge

              }

              merchantCost={

                preview.merchant_courier_charge

              }

            />


            <CourierTable

              rows={preview.couriers || []}

            />


            {!preferredAvailable && (

              <p className="text-red-700">

                Admin-selected courier unavailable.

                Refresh rates and review fulfillment approval before booking.

              </p>

            )}


            <button

              className={button}

              disabled={

                !live

                || !order

                || !preferredAvailable

                || preview.order_id !== orderId

                || preview.merchant_courier_charge == null

              }

              onClick={() => {

                if (

                  !window.confirm(

                    `Create live shipment for ${orderId}? ` +

                    `Estimated merchant courier cost: ` +

                    `${money(preview.merchant_courier_charge)}`

                  )

                ) {

                  return;

                }


                run(async () => {

                  const { data } =

                    await axiosInstance.post(

                      BASE +

                        `create/${encodeURIComponent(orderId)}/`,

                      {

                        ...dimensions(pkg),

                        confirm: true,
                        courier_id: String(order.selected_courier_id),
                        expected_courier_charge: String(preview.merchant_courier_charge),

                      }

                    );

                  if (

                    !data.success

                    || !data.shipment

                  ) {

                    throw new Error(

                      "Creation not confirmed; review Shiprocket"

                    );

                  }

                  setPreview(null);

                  selectShipment(data.shipment.order_id);

                  await refresh();

                  toast.success("Shipment created");

                }, true);

              }}

            >

              Create Shipment

            </button>

          </>

        )}

      </section>


      {/* ============================== */}
      {/* SHIPMENT LIST */}
      {/* ============================== */}

      <section className={panel}>

        <h3 className="font-black text-lg">

          Shipment List

        </h3>


        <div className="overflow-x-auto">

          <table className="w-full text-left text-sm">

            <thead className="bg-slate-100">

              <tr>

                {[

                  "Order",

                  "Shipment ID",

                  "AWB",

                  "Courier",

                  "Status",

                  "Customer Delivery",

                  "Merchant Courier Cost",

                  "Action",

                ].map((label) => (

                  <th

                    className="p-3"

                    key={label}

                  >

                    {label}

                  </th>

                ))}

              </tr>

            </thead>


            <tbody>

              {shipments.map((item) => {

                const customerOrder = orders.find(

                  (order) =>

                    order.order_id === item.order_id

                );

                const customerCharge =

                  item.customer_shipping_charge

                  ?? customerOrder?.shipping_charge;

                const courierCost = merchantCharge(item);


                return (

                  <tr

                    key={item.order_id}

                    className="border-b"

                  >

                    <td className="p-3">

                      {item.order_id}

                    </td>

                    <td className="p-3">

                      {item.shipment_id || "—"}

                    </td>

                    <td className="p-3">

                      {item.awb_code || "—"}

                    </td>

                    <td className="p-3">

                      {item.courier_name || "—"}

                    </td>

                    <td className="p-3">

                      {item.shipping_status}

                    </td>

                    <td className="p-3 font-bold text-emerald-700">

                      {customerDelivery(customerCharge)}

                    </td>

                    <td className="p-3 font-semibold text-indigo-700">

                      {courierCost == null

                        ? "Pending"

                        : money(courierCost)}

                    </td>

                    <td className="p-3">

                      <button

                        className={button}

                        disabled={busy}

                        onClick={() =>

                          selectShipment(item.order_id)

                        }

                      >

                        Manage

                      </button>

                    </td>

                  </tr>

                );

              })}

            </tbody>

          </table>

        </div>


        {loaded && !shipments.length && (

          <p>

            No shipments created yet.

          </p>

        )}

      </section>


      {/* ============================== */}
      {/* MANAGE SELECTED SHIPMENT */}
      {/* ============================== */}

      {shipment && (

        <section className={panel}>

          <h3 className="font-black text-lg">

            Manage {selected}

          </h3>


          <p>

            Status: {shipment.shipping_status}

            {" · "}

            AWB: {shipment.awb_code || "Not assigned"}

          </p>


          <p className="text-sm">

            Package: {shipment.weight} kg

            {" · "}

            {shipment.length}

            {" × "}

            {shipment.breadth}

            {" × "}

            {shipment.height} cm

          </p>


          {/* DELIVERY COST SUMMARY */}

          <DeliveryCharges

            customerCharge={

              shipment.customer_shipping_charge

              ?? managedOrder?.shipping_charge

            }

            merchantCost={

              merchantCharge(shipment)

              ?? selectedRate?.shipping_charge

              ?? null

            }

          />


          {closed && (

            <p className="text-amber-700">

              Live operations blocked.

              Review this shipment in Shiprocket.

            </p>

          )}


          <div className="flex flex-wrap gap-2">

            {/* FETCH COURIERS */}

            <button

              className={button}

              disabled={

                busy

                || closed

                || Boolean(shipment.awb_code)

              }

              onClick={() =>

                run(async () => {

                  setCouriers([]);

                  setCourierId("");

                  const { data } =

                    await manage("couriers");

                  const rows = Array.isArray(

                    data.available_couriers

                  )

                    ? data.available_couriers

                    : [];

                  setCouriers(rows);

                  setCourierId(

                    rows.some(

                      (courier) =>

                        String(courier.courier_id)

                        === preferredId

                    )

                      ? preferredId

                      : ""

                  );

                })

              }

            >

              Fetch Couriers

            </button>


            {/* TRACK SHIPMENT */}

            <button

              className={button}

              disabled={

                busy

                || !shipment.awb_code

              }

              onClick={() =>

                run(async () => {

                  setTracking(null);

                  const { data } =

                    await manage("track");

                  setTracking(data);

                })

              }

            >

              Track Shipment

            </button>


            {/* REFRESH SHIPMENT DETAILS */}

            <button

              className={button}

              disabled={busy}

              onClick={() =>

                run(async () => {

                  const { data } =

                    await axiosInstance.get(

                      BASE +

                        `details/${encodeURIComponent(selected)}/`

                    );

                  setShipments((previous) =>

                    previous.map((item) =>

                      item.order_id === selected

                        ? data

                        : item

                    )

                  );

                  setCouriers([]);

                  setCourierId("");

                })

              }

            >

              Refresh Details

            </button>

          </div>


          {/* CUSTOMER ORDER INFORMATION */}

          {managedOrder && (

            <div className="bg-indigo-50 rounded-xl p-4 text-sm space-y-2">

              <p>

                Admin-selected courier:{" "}

                <strong>

                  {managedOrder.selected_courier_name

                    || "Not recorded"}

                </strong>

              </p>


              <p>

                Customer payment:{" "}

                <strong>

                  {money(managedOrder.total_amount)}

                </strong>

              </p>


              <p>

                Customer delivery charge:{" "}

                <strong className="text-emerald-700">

                  {customerDelivery(

                    managedOrder.shipping_charge

                  )}

                </strong>

              </p>


              {selectedRate && (

                <p>

                  Current estimated merchant courier rate:{" "}

                  <strong>

                    {money(selectedRate.shipping_charge)}

                  </strong>

                  . Do not add this cost to the customer payment.

                </p>

              )}

            </div>

          )}


          {/* ============================== */}
          {/* SELECT COURIER AND ASSIGN AWB */}
          {/* ============================== */}

          {couriers.length > 0 && (

            <>

              <CourierTable rows={couriers}/>


              <select

                className={input}

                disabled={busy}

                value={courierId}

                onChange={(event) =>

                  setCourierId(event.target.value)

                }

              >

                <option value="">

                  Select courier

                </option>

                {couriers

                  .filter(

                    (courier) =>

                      Boolean(preferredId)

                      && String(courier.courier_id)

                      === preferredId

                  )

                  .map((courier, index) => (

                    <option

                      key={index}

                      value={String(courier.courier_id)}

                    >

                      {courier.courier_name}

                      {" — "}

                      {money(courier.shipping_charge)}

                    </option>

                  ))}

              </select>


              <button

                className={button}

                disabled={

                  !live

                  || closed

                  || !courierId

                  || !selectedRate

                  || Boolean(shipment.awb_code)

                  || !preferredId

                  || courierId !== preferredId

                }

                onClick={() =>

                  perform(

                    "assign-awb",

                    `Assign AWB — merchant rate ${money(selectedRate.shipping_charge)}`,

                    {

                      courier_id: courierId,
                      expected_courier_charge: String(selectedRate.shipping_charge),

                    }

                  )

                }

              >

                Assign AWB

              </button>

            </>

          )}


          {/* ============================== */}
          {/* SHIPMENT OPERATIONS */}
          {/* ============================== */}

          <div className="flex flex-wrap gap-2">

            {[

              [

                "label",

                "Generate Label",

                !shipment.awb_code,

              ],

              [

                "invoice",

                "Tax invoice issued by shop",

                true,

              ],

              [

                "pickup",

                "Schedule Pickup",

                !shipment.awb_code

                || shipment.pickup_scheduled

                || shipment.shipping_status !== "AWB_ASSIGNED",

              ],

              [

                "manifest",

                "Generate Manifest",

                !shipment.pickup_scheduled,

              ],

              [

                "cancel",

                "Request Cancellation",

                shipment.pickup_scheduled,

              ],

            ].map(([action, label, blocked]) => (

              <button

                key={action}

                className={button}

                disabled={

                  !live

                  || closed

                  || blocked

                }

                onClick={() =>

                  perform(action, label)

                }

              >

                {label}

              </button>

            ))}

          </div>


          {/* ============================== */}
          {/* SHIPPING DOCUMENT LINKS */}
          {/* ============================== */}

          <div className="flex flex-wrap gap-4">

            {Object.entries({

              ...documents,

              label_url:

                documents.label_url

                || shipment.label_url,

              tracking_url:

                shipment.tracking_url,

            })

              .filter(([, value]) =>

                safeUrl(value)

              )

              .map(([key, value]) => (

                <a

                  key={key}

                  href={safeUrl(value)}

                  target="_blank"

                  rel="noopener noreferrer"

                  className="text-indigo-700 underline"

                >

                  Open {key.replace("_url", "")}

                </a>

              ))}

          </div>


          {/* ============================== */}
          {/* LIVE TRACKING RESPONSE */}
          {/* ============================== */}

          {tracking && (

            <div>

              <h4 className="font-bold">

                Live Tracking Response

              </h4>

              <pre className="bg-slate-100 rounded-xl p-3 text-xs overflow-auto max-h-80 whitespace-pre-wrap break-words">

                {JSON.stringify(tracking, null, 2)}

              </pre>

            </div>

          )}


          <p className="text-xs text-slate-500">

            Cancellation is not a payment refund.

            The website sends a payment receipt. Official invoices are issued
            separately by Prakash Traders; do not generate a duplicate courier invoice.

            Merchant courier costs are estimates and may

            change after courier billing.

            Manifest links are available for this session only.

            Saved tracking status updates depend on verified

            webhook delivery.

          </p>


        </section>

      )}


    </div>

  );

}
