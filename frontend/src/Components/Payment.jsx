import React, { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { load } from "@cashfreepayments/cashfree-js";
import axiosInstance from "../axiosInstance";


// ==========================================
// FREE DELIVERY AMOUNT VALIDATION
// ==========================================

const isZeroDeliveryCharge = (value) => {
  return (
    (typeof value === "number" || typeof value === "string") &&
    String(value).trim() !== "" &&
    Number(value) === 0
  );
};


const Payment = () => {

  const location = useLocation();
  const navigate = useNavigate();


  // ==========================================
  // CART STATE
  // ==========================================

  const [cartItems, setCartItems] = useState(
    Array.isArray(location.state?.items)
      ? location.state.items
      : []
  );


  // ==========================================
  // ADDRESS STATE
  // ==========================================

  const [address, setAddress] = useState({

    name: "",
    mobile: "",
    pincode: "",
    fullAddress: "",
    city: "",
    district: "",
    state: "",

  });


  // ==========================================
  // PAYMENT AND DELIVERY STATE
  // ==========================================

  const [isPincodeValid, setIsPincodeValid] =
    useState(false);

  const [isProcessing, setIsProcessing] =
    useState(false);

  const paymentLock = useRef(false);

  const deliveryLock = useRef(false);

  const pinRequest = useRef(0);

  const [pinLoading, setPinLoading] =
    useState(false);

  const [quote, setQuote] =
    useState(null);

  const [selectedCourier, setSelectedCourier] =
    useState("");

  const [shippingLoading, setShippingLoading] =
    useState(false);

  const [shippingError, setShippingError] =
    useState("");


  // ==========================================
  // PREPARE PRODUCT ITEMS
  // ==========================================

  const items = cartItems.map((item) => ({

    id: item.id,

    qty: Number(item.qty ?? 1),

  }));


  const quoteKey = JSON.stringify({

    pincode: address.pincode,

    items,

  });


  // ==========================================
  // RESET DELIVERY WHEN CART OR PIN CHANGES
  // ==========================================

  useEffect(() => {

    setQuote(null);

    setSelectedCourier("");

    setShippingError("");

  }, [quoteKey]);


  // ==========================================
  // CHECK CHECKOUT SESSION
  // ==========================================

  useEffect(() => {

    if (!Array.isArray(location.state?.items)) {

      navigate("/cart", {
        replace: true,
      });

    }

  }, [location, navigate]);


  // ==========================================
  // EMPTY CART PROTECTION
  // ==========================================

  if (!cartItems.length) {

    return (

      <div className="min-h-screen bg-[#0a0a0a] flex flex-col items-center justify-center text-white">

        <p className="text-zinc-400 mb-4 text-lg">

          Your checkout session expired.

        </p>

        <button

          onClick={() => navigate("/cart")}

          className="bg-emerald-500 text-black px-6 py-2 rounded-full font-bold"

        >

          Return to Cart

        </button>

      </div>

    );

  }


  // ==========================================
  // UPDATE PRODUCT QUANTITY
  // ==========================================

  const updateQuantity = (id, delta) => {

    if (
      paymentLock.current ||
      deliveryLock.current
    ) {
      return;
    }

    setCartItems((previousItems) =>

      previousItems.map((item) => {

        if (item.id === id) {

          const newQty =
            Number(item.qty || 1) + delta;

          return {

            ...item,

            qty: Math.max(
              1,
              Math.min(100, newQty)
            ),

          };

        }

        return item;

      })

    );

  };


  // ==========================================
  // PRODUCT SELLING PRICE TOTAL
  // ==========================================

  const localSubtotal = cartItems.reduce(

    (sum, item) =>

      sum +

      Number(item.price || 0) *

      Number(item.qty || 1),

    0

  );


  // ==========================================
  // PRODUCT ORIGINAL PRICE TOTAL
  // ==========================================

  const totalMRP = cartItems.reduce(

    (sum, item) =>

      sum +

      Number(
        item.original_price || item.price || 0
      ) *

      Number(item.qty || 1),

    0

  );


  // ==========================================
  // VERIFIED DELIVERY QUOTATION
  // ==========================================

  const currentQuote =

    quote?.key === quoteKey

      ? quote.data

      : null;


  const couriers =

    currentQuote?.free_delivery === true

    && Array.isArray(currentQuote.available_couriers)

      ? currentQuote.available_couriers

      : [];


  const activeCourier = couriers.find(

    (courier) =>

      String(courier.courier_id) === selectedCourier

  );


  const subtotal = Number(

    currentQuote?.product_subtotal ?? localSubtotal

  );


  // ==========================================
  // FREE DELIVERY
  // ==========================================

  const shippingCharge = 0;

  const totalPayable = subtotal + shippingCharge;


  // Confirm free delivery from the backend

  const freeDeliveryVerified =

    currentQuote?.free_delivery === true

    && currentQuote?.serviceable === true

    && Boolean(activeCourier)

    && activeCourier?.free_delivery === true

    && isZeroDeliveryCharge(
      currentQuote?.shipping_charge
    )

    && isZeroDeliveryCharge(
      activeCourier?.shipping_charge
    )

    && Number.isFinite(totalPayable)

    && totalPayable > 1

    && Number(currentQuote?.total_payable) === subtotal

    && Number(activeCourier?.total_payable) === subtotal;


  // ==========================================
  // AUTOMATIC PIN CODE VALIDATION
  // ==========================================

  const validatePincode = async (pincode) => {

    const requestId = ++pinRequest.current;

    setIsPincodeValid(false);

    setPinLoading(false);

    setQuote(null);

    setSelectedCourier("");

    setShippingError("");


    setAddress((previous) => ({

      ...previous,

      pincode,

      city: "",

      district: "",

      state: "",

    }));


    if (!/^[1-9][0-9]{5}$/.test(pincode)) {

      return;

    }


    setPinLoading(true);


    try {

      const response = await axiosInstance.get(

        `/api/pincode/${pincode}/`,

        {
          timeout: 20000,
        }

      );


      if (requestId !== pinRequest.current) {

        return;

      }


      const data = response.data;


      if (

        data.success !== true ||

        String(data.pincode) !== pincode ||

        !data.city ||

        !data.district ||

        !data.state

      ) {

        return;

      }


      // Automatically populate location

      setAddress((previous) => ({

        ...previous,

        pincode,

        city: data.city,

        district: data.district,

        state: data.state,

      }));


      setIsPincodeValid(true);


    } catch (error) {

      console.error(
        "PIN verification failed:",
        error.response?.status || error.message
      );


      if (requestId === pinRequest.current) {

        setIsPincodeValid(false);

      }


    } finally {

      if (requestId === pinRequest.current) {

        setPinLoading(false);

      }

    }

  };


  // ==========================================
  // CHECK SHIPROCKET FREE DELIVERY
  // ==========================================

  const checkDelivery = async () => {

    if (

      !isPincodeValid ||

      pinLoading ||

      shippingLoading ||

      deliveryLock.current ||

      paymentLock.current

    ) {

      return;

    }


    deliveryLock.current = true;

    setShippingLoading(true);

    setShippingError("");

    setQuote(null);

    setSelectedCourier("");


    try {

      const { data } = await axiosInstance.post(

        "/api/shipping/quote/",

        {

          pincode: address.pincode,

          items,

        }

      );


      // ======================================
      // CHECK COURIER AVAILABILITY
      // ======================================

      if (

        data?.serviceable !== true ||

        !Array.isArray(data.available_couriers) ||

        !data.available_couriers.length

      ) {

        setShippingError(

          "Delivery is unavailable for this package and PIN code."

        );

        return;

      }


      // ======================================
      // VERIFY FREE DELIVERY FROM BACKEND
      // ======================================

      const verifiedSubtotal = Number(
        data.product_subtotal
      );


      if (

        data.free_delivery !== true ||

        String(data.pincode) !== address.pincode ||

        !isZeroDeliveryCharge(data.shipping_charge) ||

        !Number.isFinite(verifiedSubtotal) ||

        verifiedSubtotal <= 1 ||

        Number(data.total_payable) !== verifiedSubtotal ||

        data.available_couriers.some(

          (courier) =>

            !courier.courier_id ||

            courier.free_delivery !== true ||

            !isZeroDeliveryCharge(
              courier.shipping_charge
            ) ||

            Number(courier.total_payable) !== verifiedSubtotal

        )

      ) {

        setShippingError(

          "Free delivery could not be verified. Please try again."

        );

        return;

      }


      setQuote({

        key: quoteKey,

        data,

      });


      // Automatically select first available courier

      setSelectedCourier(

        String(data.available_couriers[0].courier_id)

      );


    } catch (error) {

      setShippingError(

        error.response?.data?.error ||

        error.response?.data?.detail ||

        "Unable to check delivery. Please try again."

      );


    } finally {

      deliveryLock.current = false;

      setShippingLoading(false);

    }

  };


  // ==========================================
  // VALIDATE CUSTOMER FORM
  // ==========================================

  const isFormValid =

    address.name.trim().length >= 3

    && /^[6-9][0-9]{9}$/.test(address.mobile)

    && isPincodeValid

    && !pinLoading

    && Boolean(address.city)

    && Boolean(address.district)

    && Boolean(address.state)

    && address.fullAddress.trim().length >= 10;


  const canProceedToPay =

    isFormValid

    && freeDeliveryVerified

    && !shippingLoading

    && !isProcessing;


  // ==========================================
  // CASHFREE PAYMENT
  // ==========================================

  const handlePayment = async () => {

    if (

      paymentLock.current ||

      deliveryLock.current

    ) {

      return;

    }


    if (!isFormValid) {

      alert(

        "Please enter valid Name, Mobile Number, PIN code and Address."

      );

      return;

    }


    if (

      !freeDeliveryVerified ||

      shippingLoading

    ) {

      alert(

        "Please check free delivery availability first."

      );

      return;

    }


    paymentLock.current = true;

    setIsProcessing(true);

    let createdOrderId = null;


    try {

      // ======================================
      // CREATE ORDER
      // ======================================

      const response = await axiosInstance.post(

        "/api/create-order/",

        {

          // Product selling price only

          amount: totalPayable.toFixed(2),

          courier_id: activeCourier.courier_id,

          name: address.name.trim(),

          mobile: address.mobile,

          email: localStorage.getItem("user_email") || "",

          address: address.fullAddress.trim(),

          pincode: address.pincode,

          city: address.city,

          district: address.district,

          state: address.state,

          items,

        }

      );


      const data = response.data;

      createdOrderId = data.order_id || null;


      // ======================================
      // VERIFY PAYMENT SESSION
      // ======================================

      if (

        !data.order_id ||

        !data.payment_session_id

      ) {

        throw new Error(

          "Cashfree payment session is unavailable."

        );

      }


      // ======================================
      // FINAL FREE DELIVERY PAYMENT CHECK
      // ======================================

      if (

        data.free_delivery !== true ||

        !isZeroDeliveryCharge(
          data.shipping_charge
        ) ||

        Number(data.total_amount) !== totalPayable ||

        Number(data.product_subtotal) !== subtotal

      ) {

        alert(

          "Payment amount could not be verified. " +

          "Please check My Orders before trying again."

        );

        navigate("/my-orders");

        return;

      }


      // ======================================
      // OPEN CASHFREE CHECKOUT
      // ======================================

      const cashfree = await load({

        mode: "production",

      });


      await cashfree.checkout({

        paymentSessionId: data.payment_session_id,

      });


      // ======================================
      // VERIFY CASHFREE PAYMENT
      // ======================================

      let paymentVerified = false;


      for (let i = 0; i < 5; i++) {

        try {

          const verifyResponse =
            await axiosInstance.post(

              "/api/verify-payment/",

              {

                order_id: data.order_id,

              }

            );


          if (

            verifyResponse.data.status === "PAID"

            && verifyResponse.data.order_id === data.order_id

          ) {

            paymentVerified = true;

            break;

          }


        } catch (error) {

          console.error(

            "Payment verification pending:",

            error.response?.status || error.message

          );

        }


        if (i < 4) {

          await new Promise((resolve) =>

            setTimeout(resolve, 3000)

          );

        }

      }


      // ======================================
      // PAYMENT RESULT
      // ======================================

      if (paymentVerified) {

        alert(

          "Payment successful! Your order is confirmed."

        );

      } else {

        alert(

          "Payment is not confirmed yet. " +

          "Please check My Orders before making another payment."

        );

      }


      navigate("/my-orders");


    } catch (error) {

      setQuote(null);

      setSelectedCourier("");


      // Prevent accidental repeat payments

      if (createdOrderId) {

        alert(

          "Your order has been created, but payment could not be confirmed. " +

          "Please check My Orders before paying again."

        );

        navigate("/my-orders");

      } else {

        alert(

          error.response?.data?.error ||

          error.response?.data?.detail ||

          "Unable to confirm the order. Please check My Orders before trying again."

        );

      }


    } finally {

      paymentLock.current = false;

      setIsProcessing(false);

    }

  };


  // ==========================================
  // PAYMENT PAGE DESIGN
  // ==========================================

  return (

    <div className="min-h-screen bg-[#0a0a0a] text-zinc-100 py-10">

      <div className="container mx-auto px-4 max-w-6xl">


        {/* HEADER */}

        <header className="mb-10 border-b border-zinc-800 pb-6">

          <h1 className="text-3xl font-bold">

            Review &{" "}

            <span className="text-emerald-500">

              Pay

            </span>

          </h1>


          <p className="text-zinc-500 text-sm mt-2">

            Confirm your address and delivery option

          </p>

        </header>


        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">


          {/* ============================== */}
          {/* LEFT SIDE - ADDRESS FORM */}
          {/* ============================== */}

          <div className="lg:col-span-7 space-y-6">


            <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-6">


              <h3 className="text-lg font-bold mb-4 flex items-center gap-2">

                <span>📍</span>

                Shipping Address

              </h3>


              <div className="space-y-4">


                {/* FULL NAME */}

                <input

                  disabled={isProcessing || shippingLoading}

                  type="text"

                  placeholder="Full Name"

                  value={address.name}

                  maxLength={100}

                  autoComplete="name"

                  className="w-full bg-zinc-800 p-4 rounded-xl border border-transparent focus:border-emerald-500 outline-none transition-all"

                  onChange={(e) =>

                    setAddress((previous) => ({

                      ...previous,

                      name: e.target.value,

                    }))

                  }

                />


                {/* PIN CODE */}

                <input

                  disabled={isProcessing || shippingLoading}

                  type="text"

                  inputMode="numeric"

                  placeholder="Pincode"

                  maxLength={6}

                  value={address.pincode}

                  autoComplete="postal-code"

                  className="w-full bg-zinc-800 p-4 rounded-xl border border-transparent focus:border-emerald-500 outline-none transition-all"

                  onChange={(e) => {

                    const value = e.target.value

                      .replace(/\D/g, "")

                      .slice(0, 6);

                    validatePincode(value);

                  }}

                />


                {/* MOBILE NUMBER */}

                <input

                  disabled={isProcessing || shippingLoading}

                  type="text"

                  inputMode="numeric"

                  placeholder="Mobile Number"

                  maxLength={10}

                  value={address.mobile}

                  autoComplete="tel-national"

                  className="w-full bg-zinc-800 p-4 rounded-xl border border-transparent focus:border-emerald-500 outline-none transition-all"

                  onChange={(e) =>

                    setAddress((previous) => ({

                      ...previous,

                      mobile: e.target.value

                        .replace(/\D/g, "")

                        .slice(0, 10),

                    }))

                  }

                />


                {/* PIN CODE VERIFICATION STATUS */}

                {address.pincode.length === 6 && (

                  <p

                    className={`text-sm mt-1 ${

                      pinLoading

                        ? "text-zinc-400"

                        : isPincodeValid

                          ? "text-green-500"

                          : "text-red-500"

                    }`}

                  >

                    {pinLoading

                      ? "Checking PIN code..."

                      : isPincodeValid

                        ? "Valid Pincode"

                        : "PIN code not verified"}

                  </p>

                )}


                {/* FULL ADDRESS */}

                <textarea

                  disabled={isProcessing || shippingLoading}

                  placeholder="Full Address (House No, Street, Landmark)"

                  value={address.fullAddress}

                  maxLength={1000}

                  autoComplete="street-address"

                  className="w-full bg-zinc-800 p-4 rounded-xl h-32 border border-transparent focus:border-emerald-500 outline-none transition-all resize-none"

                  onChange={(e) =>

                    setAddress((previous) => ({

                      ...previous,

                      fullAddress: e.target.value,

                    }))

                  }

                />


                {/* AUTOMATIC LOCATION */}

                {isPincodeValid && (

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2">


                    {/* CITY */}

                    <input

                      type="text"

                      value={address.city}

                      readOnly

                      placeholder="City"

                      className="w-full bg-zinc-800 p-3 rounded-xl text-zinc-400"

                    />


                    {/* DISTRICT */}

                    <input

                      type="text"

                      value={address.district}

                      readOnly

                      placeholder="District"

                      className="w-full bg-zinc-800 p-3 rounded-xl text-zinc-400"

                    />


                    {/* STATE */}

                    <input

                      type="text"

                      value={address.state}

                      readOnly

                      placeholder="State"

                      className="w-full bg-zinc-800 p-3 rounded-xl text-zinc-400"

                    />


                  </div>

                )}


              </div>

            </div>


            {/* ============================== */}
            {/* FREE DELIVERY OPTIONS */}
            {/* ============================== */}

            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">


              <h3 className="text-lg font-bold mb-4">

                Delivery Options

              </h3>


              <p className="text-emerald-400 text-sm font-semibold mb-2">

                Enjoy Free Delivery

              </p>


              <p className="text-zinc-400 text-sm mb-3">

                Check delivery availability for your PIN code.

              </p>


              <p className="text-zinc-500 text-xs mb-4">

                Contact Prakash Traders for multi-item delivery.

              </p>


              {/* CHECK DELIVERY BUTTON */}

              <button

                type="button"

                onClick={checkDelivery}

                disabled={

                  !isPincodeValid ||

                  pinLoading ||

                  shippingLoading ||

                  isProcessing

                }

                className="w-full bg-emerald-500 text-black font-bold py-3 rounded-xl disabled:opacity-50"

              >

                {shippingLoading

                  ? "Checking delivery..."

                  : "Check Delivery Availability"}

              </button>


              {/* DELIVERY ERROR */}

              {shippingError && (

                <p

                  role="alert"

                  className="text-red-400 mt-3 text-sm"

                >

                  {shippingError}

                </p>

              )}


              {/* AVAILABLE COURIERS */}

              {couriers.map((courier) => (

                <label

                  key={courier.courier_id}

                  className="flex items-center gap-3 border border-zinc-700 rounded-xl p-4 mt-3 cursor-pointer"

                >


                  <input

                    type="radio"

                    name="courier"

                    disabled={isProcessing || shippingLoading}

                    checked={

                      selectedCourier === String(courier.courier_id)

                    }

                    onChange={() =>

                      setSelectedCourier(

                        String(courier.courier_id)

                      )

                    }

                  />


                  <div className="flex-1">


                    <p className="font-bold">

                      {courier.courier_name}

                    </p>


                    <p className="text-xs text-zinc-400">

                      Estimated delivery:{" "}

                      {

                        courier.estimated_delivery_date ||

                        (

                          courier.estimated_delivery_days

                            ? `${courier.estimated_delivery_days} days`

                            : "Not available"

                        )

                      }

                    </p>


                  </div>


                  <span className="text-emerald-400 font-bold">

                    FREE

                  </span>


                </label>

              ))}


              {freeDeliveryVerified && (

                <p className="text-emerald-500 text-xs mt-4">

                  Free delivery confirmed for your PIN code.

                </p>

              )}


              <p className="text-xs text-zinc-500 mt-3">

                Delivery dates are estimates.

              </p>


            </div>

          </div>


          {/* ============================== */}
          {/* RIGHT SIDE - ORDER SUMMARY */}
          {/* ============================== */}

          <div className="lg:col-span-5">


            <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 sticky top-10">


              <h3 className="text-xl font-bold mb-6">

                Order Summary

              </h3>


              {/* PRODUCTS LIST */}

              <div className="max-h-96 overflow-y-auto pr-2 mb-6 custom-scrollbar">


                {cartItems.map((item) => {


                  const qty = item.qty || 1;

                  const unitPrice = Number(item.price);

                  const originalPrice = Number(

                    item.original_price || 0

                  );

                  const itemTotal = unitPrice * qty;


                  return (

                    <div

                      key={item.id}

                      className="flex gap-4 mb-4 border-b border-zinc-800/50 pb-4 last:border-0"

                    >


                      {/* PRODUCT IMAGE */}

                      <div className="w-20 h-20 bg-white rounded-lg p-1 shrink-0">


                        <img

                          src={

                            Array.isArray(item.product_image)

                              ? item.product_image[0]

                              : item.image || item.product_image

                          }

                          className="w-full h-full object-contain"

                          alt={item.name}

                        />


                      </div>


                      {/* PRODUCT DETAILS */}

                      <div className="flex-1 flex flex-col justify-between">


                        <div>


                          <p className="font-semibold text-sm line-clamp-1 text-zinc-200">

                            {item.name}

                          </p>


                          <div className="mt-1 flex items-center gap-2">


                            {originalPrice > unitPrice && (

                              <p className="text-xs text-zinc-500 line-through">

                                ₹{

                                  Number(originalPrice)

                                    .toLocaleString("en-IN")

                                }

                              </p>

                            )}


                            <p className="text-sm font-bold text-emerald-400">

                              ₹{

                                Number(unitPrice || 0)

                                  .toLocaleString("en-IN")

                              }

                            </p>


                          </div>


                        </div>


                        {/* QUANTITY CONTROLS */}

                        <div className="flex justify-between items-end mt-2">


                          <div className="flex items-center gap-3 bg-zinc-800 rounded-lg px-2 py-1">


                            <button

                              type="button"

                              disabled={

                                isProcessing ||

                                shippingLoading

                              }

                              onClick={() =>

                                updateQuantity(item.id, -1)

                              }

                              className="text-zinc-400 hover:text-white text-lg font-bold px-1"

                            >

                              −

                            </button>


                            <span className="text-sm font-bold w-4 text-center">

                              {qty}

                            </span>


                            <button

                              type="button"

                              disabled={

                                isProcessing ||

                                shippingLoading

                              }

                              onClick={() =>

                                updateQuantity(item.id, 1)

                              }

                              className="text-emerald-400 hover:text-emerald-300 text-lg font-bold px-1"

                            >

                              +

                            </button>


                          </div>


                          <p className="text-white font-bold text-sm">

                            ₹{

                              Number(itemTotal || 0)

                                .toLocaleString("en-IN")

                            }

                          </p>


                        </div>


                      </div>


                    </div>

                  );

                })}


              </div>


              {/* ============================== */}
              {/* BILL DETAILS */}
              {/* ============================== */}

              <div className="space-y-3 py-4 border-y border-zinc-800 text-sm text-zinc-300">


                {/* TOTAL MRP */}

                {totalMRP > subtotal && (

                  <div className="flex justify-between text-zinc-500">


                    <span>

                      Total MRP

                    </span>


                    <span className="line-through">

                      ₹{

                        Number(totalMRP)

                          .toLocaleString("en-IN")

                      }

                    </span>


                  </div>

                )}


                {/* PRODUCT SELLING PRICE */}

                <div className="flex justify-between">


                  <span>

                    Price ({cartItems.length} items)

                  </span>


                  <span className="text-white font-medium">

                    ₹{

                      Number(subtotal || 0)

                        .toLocaleString("en-IN")

                    }

                  </span>


                </div>


                {/* DISCOUNT */}

                {totalMRP > subtotal && (

                  <div className="flex justify-between text-emerald-500">


                    <span>

                      Discount

                    </span>


                    <span>

                      - ₹{

                        Number(totalMRP - subtotal)

                          .toLocaleString("en-IN")

                      }

                    </span>


                  </div>

                )}


              </div>


              {/* ============================== */}
              {/* FREE DELIVERY CHARGE */}
              {/* ============================== */}

              <div className="flex justify-between mt-4 text-sm">


                <span>

                  Delivery Charge

                </span>


                <span

                  className={

                    freeDeliveryVerified

                      ? "text-emerald-400 font-bold"

                      : "text-zinc-400"

                  }

                >

                  {freeDeliveryVerified

                    ? "FREE DELIVERY"

                    : "Check availability"}

                </span>


              </div>


              {/* ============================== */}
              {/* TOTAL PAYABLE */}
              {/* ============================== */}

              <div className="mt-6 flex justify-between items-center">


                <span className="text-zinc-400 text-sm">

                  Total Payable

                </span>


                <span className="text-xl font-black text-white">

                  {

                    freeDeliveryVerified

                      ? `₹${totalPayable.toLocaleString(

                          "en-IN",

                          {

                            minimumFractionDigits: 2,

                            maximumFractionDigits: 2,

                          }

                        )}`

                      : "Pending delivery check"

                  }

                </span>


              </div>


              {/* ============================== */}
              {/* PAY BUTTON */}
              {/* ============================== */}

              <button

                type="button"

                onClick={handlePayment}

                disabled={!canProceedToPay}

                className={`mt-6 w-full py-4 rounded-2xl font-black text-lg transition-all ${

                  canProceedToPay

                    ? "bg-emerald-500 hover:bg-emerald-400 text-black cursor-pointer shadow-[0_0_20px_rgba(16,185,129,0.4)]"

                    : "bg-zinc-800 text-zinc-600 cursor-not-allowed"

                }`}

              >

                {

                  isProcessing

                    ? "PROCESSING PAYMENT..."

                    : !isFormValid

                      ? "ENTER ADDRESS TO PAY"

                      : !freeDeliveryVerified

                        ? "CHECK DELIVERY AVAILABILITY"

                        : "PROCEED TO PAY"

                }

              </button>


              <p className="text-center text-zinc-600 text-xs mt-4">

                Secured by Cashfree

              </p>


            </div>


          </div>


        </div>


      </div>


    </div>

  );

};


export default Payment;
