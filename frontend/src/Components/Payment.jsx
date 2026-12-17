import React, { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { load } from "@cashfreepayments/cashfree-js";
import axiosInstance from "../axiosInstance";

const Payment = () => {
  const location = useLocation();
  const navigate = useNavigate();
  // 1. Initialize State with data from Cart Page
  const [cartItems, setCartItems] = useState(location.state?.items || []);
  
  const [address, setAddress] = useState({
    name: "",
    mobile: "",
    pincode: "",
    fullAddress: "",
    city: "",
    district: "",
    state: "",
  });
   
  const [isPincodeValid, setIsPincodeValid] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const paymentLock = useRef(false);
  const pinRequest = useRef(0);
  const [pinLoading, setPinLoading] = useState(false);
  const [quote, setQuote] = useState(null);
  const [selectedCourier, setSelectedCourier] = useState("");
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shippingError, setShippingError] = useState("");
  const items = cartItems.map(item => ({id: item.id, qty: Number(item.qty ?? 1)}));
  const quoteKey = JSON.stringify({pincode: address.pincode, items});
  useEffect(() => {
    setQuote(null);
    setSelectedCourier("");
    setShippingError("");
  }, [quoteKey]);

  useEffect(() => {
  if (!location.state || !location.state.items) {
    navigate("/cart", { replace: true });
  }
}, [location, navigate]);

  // 🚨 SAFETY CHECK
  if (!cartItems || cartItems.length === 0) {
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

  // 2. 🔄 QUANTITY HANDLER
  const updateQuantity = (id, delta) => {
    setCartItems((prevItems) =>
      prevItems.map((item) => {
        if (item.id === id) {
          const newQty = Number(item.qty || 1) + delta;
          // Prevent quantity from going below 1
          return { ...item, qty: newQty < 1 ? 1 : newQty };
        }
        return item;
      })
    );
  };

  // 3. 🔢 LIVE CALCULATIONS
  
  // Calculate Selling Price Total (What user pays)
const localSubtotal = cartItems.reduce(
  (sum, item) =>
    sum + Number(item.price || 0) * Number(item.qty || 1),
  0
);


  // Calculate Total MRP (Original Price Total)
const totalMRP = cartItems.reduce(
  (sum, item) =>
    sum +
    Number(item.original_price || item.price || 0) *
      Number(item.qty || 1),
  0
);


  const currentQuote = quote?.key === quoteKey ? quote.data : null;
  const couriers = currentQuote?.available_couriers || [];
  const activeCourier = couriers.find(c => String(c.courier_id) === selectedCourier);
  const subtotal = Number(currentQuote?.product_subtotal ?? localSubtotal);
  const shippingCharge = Number(activeCourier?.shipping_charge ?? 0);
  const totalPayable = subtotal + shippingCharge;

  
const validatePincode = async (pincode) => {
  const requestId = ++pinRequest.current;

  setIsPincodeValid(false);
  setPinLoading(false);

  setAddress(prev => ({
    ...prev,
    pincode,
    city: "",
    district: "",
    state: ""
  }));

  if (!/^[1-9][0-9]{5}$/.test(pincode)) {
    return;
  }

  setPinLoading(true);

  const urls = [
    `https://www.pincodesinfo.in/api/pincode/${pincode}`,
    `https://api.postalpincode.in/pincode/${pincode}`
  ];

  try {
    for (const url of urls) {
      const controller = new AbortController();

      const timeout = setTimeout(
        () => controller.abort(),
        8000
      );

      try {
        const response = await fetch(url, {
          signal: controller.signal
        });

        if (!response.ok) continue;

        const data = await response.json();

        if (requestId !== pinRequest.current) {
          return;
        }

        const offices = Array.isArray(data)
          ? data[0]?.PostOffice
          : data?.results;

        if (!Array.isArray(offices)) continue;

        const office = offices.find(item =>
          String(
            item.Pincode ?? item.pincode ?? ""
          ) === pincode
        );

        if (!office) continue;

        const city =
          office.Block ||
          office.block ||
          office.city ||
          office.Name ||
          office.officename ||
          office.office_name ||
          office.name;

        const district =
          office.District || office.district;

        const state =
          office.State ||
          office.state ||
          office.statename ||
          office.state_name;

        if (!city || !district || !state) {
          continue;
        }

        const validCity =
          ["NA", "N/A"].includes(city.toUpperCase())
            ? office.Name ||
              office.officename ||
              office.office_name ||
              office.name
            : city;

        if (!validCity) continue;

        setAddress(prev => ({
          ...prev,
          pincode,
          city: validCity,
          district,
          state
        }));

        setIsPincodeValid(true);

        return;

      } catch (error) {
        console.warn(
          "PIN lookup failed:",
          error.message
        );
      } finally {
        clearTimeout(timeout);
      }
    }

    if (requestId === pinRequest.current) {
      setIsPincodeValid(false);
    }

  } finally {
    if (requestId === pinRequest.current) {
      setPinLoading(false);
    }
  }
};


  const checkDelivery = async () => {
    if (!isPincodeValid || shippingLoading || paymentLock.current) return;
    setShippingLoading(true);
    setShippingError("");
    setQuote(null);
    setSelectedCourier("");
    try {
      const {data} = await axiosInstance.post("/api/shipping/quote/", {pincode: address.pincode, items});
      if (!data.available_couriers?.length) {
        setShippingError("No courier available for this package and PIN code.");
        return;
      }
      setQuote({key: quoteKey, data});
      setSelectedCourier(String(data.available_couriers[0].courier_id));
    } catch (error) {
      setShippingError(error.response?.data?.error || "Unable to check delivery. Please try again.");
    } finally {
      setShippingLoading(false);
    }
  };

  const handlePayment = async () => {

    if (!activeCourier || shippingLoading) { alert("Check delivery and select a courier first."); return; }
    if (
        address.name.trim().length < 3 ||
        address.mobile.length !== 10 ||
        !isPincodeValid ||
        address.fullAddress.trim().length < 10
    ) {
    alert("Please enter valid Name, Pincode and Address.");
    return;
   }  

  if (paymentLock.current) return;
  paymentLock.current = true;
  setIsProcessing(true);

  try {
  const res = await axiosInstance.post("/api/create-order/", {
    amount: totalPayable.toFixed(2),
    courier_id: activeCourier.courier_id,
    name: address.name,
    mobile: address.mobile,
    email: localStorage.getItem("user_email") || "",
    address: address.fullAddress,
    pincode: address.pincode,
    city: address.city,
    district: address.district,
    state: address.state,
    items: cartItems.map((item) => ({
      id: item.id,
      qty: Number(item.qty ?? 1),
    })),
  });

  const data = res.data;

 if (data.payment_session_id) {
  const cashfree = await load({ mode: "production" });

  await cashfree.checkout({
    paymentSessionId: data.payment_session_id,
  });

  // ==============================
  // VERIFY CASHFREE PAYMENT
  // ==============================

    let paymentVerified = false;
    
    for (let i = 0; i < 5; i++) {
      const verifyResponse = await axiosInstance.post(
        "/api/verify-payment/",
        {
          order_id: data.order_id,
        }
      );
    

    
      if (verifyResponse.data.status === "PAID") {
        paymentVerified = true;
        break;
      }
    
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    
    if (paymentVerified) {
      alert("Payment successful! Your order is confirmed.");
      navigate("/my-orders");
    } else {
      alert("Payment verification is still pending.");
      navigate("/my-orders");
    }

} else {
  alert("Failed to create payment");
}

} catch (error) {
  setQuote(null);
  setSelectedCourier("");
  alert(error.response?.data?.error || error.response?.data?.detail || "Unable to process payment. Please try again.");
} finally {
  paymentLock.current = false;
  setIsProcessing(false);
}
  };



  
  const isFormValid =
  address.name.trim().length >= 3 &&
  address.mobile.length === 10 &&
  isPincodeValid &&
  address.fullAddress.trim().length >= 10;

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-zinc-100 py-10">
      <div className="container mx-auto px-4 max-w-6xl">
        
        {/* HEADER */}
        <header className="mb-10 border-b border-zinc-800 pb-6">
          <h1 className="text-3xl font-bold">
            Review & <span className="text-emerald-500">Pay</span>
          </h1>
          <p className="text-zinc-500 text-sm mt-2">
            Confirm your address and delivery option
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          
          {/* LEFT SIDE: ADDRESS FORM */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-6">
              <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
                <span>📍</span> Shipping Address
              </h3>

              <div className="space-y-4">
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  placeholder="Full Name"
                  className="w-full bg-zinc-800 p-4 rounded-xl border border-transparent focus:border-emerald-500 outline-none transition-all"
                  onChange={(e) =>
                    setAddress({ ...address, name: e.target.value })
                  }
                />
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  placeholder="Pincode"
                  maxLength={6}
                  className="w-full bg-zinc-800 p-4 rounded-xl border border-transparent focus:border-emerald-500 outline-none transition-all"
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, "");
                    validatePincode(value);
                  }}
                /> 
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  placeholder="Mobile Number"
                  maxLength={10}
                  className="w-full bg-zinc-800 p-4 rounded-xl border border-transparent focus:border-emerald-500 outline-none transition-all"
                  value={address.mobile}
                  onChange={(e) =>
                    setAddress({
                      ...address,
                      mobile: e.target.value.replace(/\D/g, ""),
                    })
                  }
                />
                
                {/* ✅ PASTE HERE */}
                {address.pincode.length === 6 && (
                  <p className={`text-sm mt-1 ${isPincodeValid ? "text-green-500" : "text-red-500"}`}>
                    {pinLoading ? "Checking PIN code..." : isPincodeValid ? "Valid Pincode" : "PIN code not verified"}
                  </p>
                )}
                <textarea
                  disabled={isProcessing || shippingLoading}
                  placeholder="Full Address (House No, Street, Landmark)"
                  className="w-full bg-zinc-800 p-4 rounded-xl h-32 border border-transparent focus:border-emerald-500 outline-none transition-all resize-none"
                  onChange={(e) =>
                    setAddress({ ...address, fullAddress: e.target.value })
                  }
                />
                {isPincodeValid && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2">
    
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  value={address.city}
                  readOnly
                  placeholder="City"
                  className="w-full bg-zinc-800 p-3 rounded-xl text-zinc-400"
                />
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  value={address.district}
                  readOnly
                  placeholder="District"
                  className="w-full bg-zinc-800 p-3 rounded-xl text-zinc-400"
                />
                <input
                  disabled={isProcessing || shippingLoading}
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
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <h3 className="text-lg font-bold mb-4">Delivery Options</h3>
              <p className="text-zinc-400 text-sm mb-3">Shipping is calculated for one physical product per order. Contact Prakash Traders for multi-item delivery.</p>
              <button type="button" onClick={checkDelivery} disabled={!isPincodeValid || pinLoading || shippingLoading || isProcessing} className="w-full bg-emerald-500 text-black font-bold py-3 rounded-xl disabled:opacity-50">
                {shippingLoading ? "Checking delivery..." : "Check Available Couriers"}
              </button>
              {shippingError && <p role="alert" className="text-red-400 mt-3 text-sm">{shippingError}</p>}
              {couriers.map(c => <label key={c.courier_id} className="flex items-center gap-3 border border-zinc-700 rounded-xl p-4 mt-3 cursor-pointer">
                <input type="radio" name="courier" disabled={isProcessing} checked={selectedCourier === String(c.courier_id)} onChange={() => setSelectedCourier(String(c.courier_id))}/>
                <div className="flex-1"><p className="font-bold">{c.courier_name}</p><p className="text-xs text-zinc-400">Estimated delivery: {c.estimated_delivery_date || (c.estimated_delivery_days ? `${c.estimated_delivery_days} days` : "Not available")}</p></div>
                <span className="text-emerald-400 font-bold">₹{Number(c.shipping_charge).toFixed(2)}</span>
              </label>)}
              <p className="text-xs text-zinc-500 mt-3">Delivery dates are estimates. Rates are verified again before payment.</p>
            </div>
          </div>

          {/* RIGHT SIDE: SUMMARY & CALCULATOR */}
          <div className="lg:col-span-5">
            <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 sticky top-10">
              <h3 className="text-xl font-bold mb-6">Order Summary</h3>

              {/* PRODUCTS LIST */}
              <div className="max-h-96 overflow-y-auto pr-2 mb-6 custom-scrollbar">
                {cartItems.map((item) => {
                  const qty = item.qty || 1;
                  const unitPrice = Number(item.price);
                  const originalPrice = Number(item.original_price || 0); 
                  const itemTotal = unitPrice * qty;

                  return (
                    <div key={item.id} className="flex gap-4 mb-4 border-b border-zinc-800/50 pb-4 last:border-0">
                      {/* Product Image */}
                      <div className="w-20 h-20 bg-white rounded-lg p-1 shrink-0">
                        <img
                          src={
                            Array.isArray(item.product_image)
                              ? item.product_image[0]
                              : item.image
                          }
                          className="w-full h-full object-contain"
                          alt={item.name}
                        />
                      </div>

                      {/* Product Details */}
                      <div className="flex-1 flex flex-col justify-between">
                        <div>
                          <p className="font-semibold text-sm line-clamp-1 text-zinc-200">
                            {item.name}
                          </p>
                          
                          <div className="mt-1 flex items-center gap-2">
                            {/* Item Level Strikethrough */}
                            {originalPrice > unitPrice && (
                              <p className="text-xs text-zinc-500 line-through">
                               ₹{Number(originalPrice || 0).toLocaleString("en-IN")}
                              </p>
                            )}
                            <p className="text-sm font-bold text-emerald-400">
                        ₹{Number(unitPrice || 0).toLocaleString("en-IN")}
                            </p>
                          </div>
                        </div>

                        <div className="flex justify-between items-end mt-2">
                          {/* ➕➖ QTY BUTTONS */}
                          <div className="flex items-center gap-3 bg-zinc-800 rounded-lg px-2 py-1">
                            <button 
                              disabled={isProcessing || shippingLoading}
                              onClick={() => updateQuantity(item.id, -1)}
                              className="text-zinc-400 hover:text-white text-lg font-bold px-1"
                            >
                              −
                            </button>
                            <span className="text-sm font-bold w-4 text-center">{qty}</span>
                            <button 
                              disabled={isProcessing || shippingLoading}
                              onClick={() => updateQuantity(item.id, 1)}
                              className="text-emerald-400 hover:text-emerald-300 text-lg font-bold px-1"
                            >
                              +
                            </button>
                          </div>

                          <p className="text-white font-bold text-sm">
                            ₹{Number(itemTotal || 0).toLocaleString("en-IN")}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* BILL DETAILS */}
              <div className="space-y-3 py-4 border-y border-zinc-800 text-sm text-zinc-300">
                
                
{/* Total MRP (Strikethrough) */}
{Number(totalMRP || 0) > Number(subtotal || 0) && (
  <div className="flex justify-between text-zinc-500">
    <span>Total MRP</span>
    <span className="line-through">
      ₹{Number(totalMRP || 0).toLocaleString("en-IN")}
    </span>
  </div>
)}

{/* Selling Price Total */}
<div className="flex justify-between">
  <span>Price ({cartItems.length} items)</span>
  <span className="text-white font-medium">
    ₹{Number(subtotal || 0).toLocaleString("en-IN")}
  </span>
</div>

{/* Savings Display */}
{Number(totalMRP || 0) > Number(subtotal || 0) && (
  <div className="flex justify-between text-emerald-500">
    <span>Discount</span>
    <span>
      - ₹{Number((totalMRP || 0) - (subtotal || 0)).toLocaleString("en-IN")}
    </span>
  </div>
)}
</div>
              <div className="flex justify-between mt-4 text-sm"><span>Shipping charge</span><span>{activeCourier ? `₹${shippingCharge.toFixed(2)}` : "Not calculated"}</span></div>
              {/* TOTAL PAYABLE */}
              <div className="mt-6 flex justify-between items-center">
                <span className="text-zinc-400 text-sm">Total Payable</span>
                <span className="text-1xl font-black text-white">
        {activeCourier ? `₹${totalPayable.toLocaleString("en-IN", {minimumFractionDigits: 2, maximumFractionDigits: 2})}` : "Pending shipping quote"}
                </span>
              </div>

              {/* PAY BUTTON */}
              <button
                onClick={handlePayment}
                disabled={!isFormValid || !activeCourier || shippingLoading || isProcessing}
                className={`mt-6 w-full py-4 rounded-2xl font-black text-lg transition-all ${
                  isFormValid && activeCourier && !shippingLoading && !isProcessing
                    ? "bg-emerald-500 hover:bg-emerald-400 text-black cursor-pointer shadow-[0_0_20px_rgba(16,185,129,0.4)]"
                    : "bg-zinc-800 text-zinc-600 cursor-not-allowed"
                }`}
              >
                {isProcessing ? "PROCESSING PAYMENT..." : !isFormValid ? "ENTER ADDRESS TO PAY" : !activeCourier ? "SELECT DELIVERY OPTION" : "PROCEED TO PAY"}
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
