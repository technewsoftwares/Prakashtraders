import { load } from "@cashfreepayments/cashfree-js";
import React, { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { customerAxios as axiosInstance } from "../auth/apiClients";
import { readSession, isCurrentSession, decodeToken } from "../auth/sessionStorage";

const Payment = () => {
  const [identity, setIdentity] = useState(null);
  const [identityError, setIdentityError] = useState("");
  const location = useLocation();
  const navigate = useNavigate();
  // 1. Initialize State with data from Cart Page
  const [cartItems, setCartItems] = useState(() => (Array.isArray(location.state?.items) ? location.state.items : []).map(item => ({ ...item, qty: Number(item.quantity ?? item.qty ?? NaN) })));
  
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
  const checkoutKey = useRef(null);
  const [paymentError, setPaymentError] = useState("");
  const quoteLock = useRef(false);
  const pinRequest = useRef(0);
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState("");
  const pinFormatValid = /^[1-9][0-9]{5}$/.test(address.pincode);
  const localityComplete = [address.city, address.district, address.state].every(v => v.trim().length >= 2);
  const addressComplete = localityComplete && address.name.trim().length >= 3 && /^[6-9][0-9]{9}$/.test(address.mobile) && address.fullAddress.trim().length >= 10;
  const [quote, setQuote] = useState(null);
  const [selectedCourier, setSelectedCourier] = useState("");
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shippingError, setShippingError] = useState("");
  const items = cartItems.map(item => ({id: item.id, qty: Number(item.qty)}));
  const sessionId = readSession("customer")?.sessionId;
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setIdentity(null);
    setIdentityError("");
    if (!sessionId) return () => controller.abort();
    axiosInstance.get("/api/auth/session/", {
      signal: controller.signal, _authSessionId: sessionId,
    }).then(({ data }) => {
      if (!active || !isCurrentSession("customer", sessionId)) return;
      const claims = decodeToken(readSession("customer")?.accessToken);
      if (data.authenticated !== true || data.role !== "user" ||
          data.is_staff !== false || data.is_superuser !== false ||
          String(data.user_id) !== String(claims?.user_id ?? claims?.sub) ||
          typeof data.email !== "string" || !data.email.trim()) {
        throw new Error("Invalid customer identity");
      }
      setIdentity({ sessionId, email: data.email });
    }).catch(() => {
      if (active && !controller.signal.aborted) setIdentityError("Unable to verify customer account. Please sign in again.");
    });
    return () => { active = false; controller.abort(); };
  }, [sessionId]);
  const identityReady = identity?.sessionId === sessionId && Boolean(sessionId);
  const quoteKey = JSON.stringify({sessionId, pincode: address.pincode, items});
  const validPackage = items.length === 1 && Number.isSafeInteger(Number(items[0]?.id)) && Number(items[0]?.id) > 0 && items[0]?.qty === 1;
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
          const newQty = Number(item.qty) + delta;
          // Prevent quantity from going below 1
          return { ...item, qty: Math.max(1, Math.min(100, newQty)), quantity: Math.max(1, Math.min(100, newQty)) };
        }
        return item;
      })
    );
  };

  // 3. 🔢 LIVE CALCULATIONS
  
  // Calculate Selling Price Total (What user pays)
const localSubtotal = cartItems.reduce(
  (sum, item) =>
    sum + Number(item.price || 0) * Number(item.qty),
  0
);


  // Calculate Total MRP (Original Price Total)
const totalMRP = cartItems.reduce(
  (sum, item) =>
    sum +
    Number(item.original_price || item.price || 0) *
      Number(item.qty),
  0
);


  const currentQuote = quote?.key === quoteKey ? quote.data : null;
  const couriers = currentQuote?.available_couriers || [];
  const activeCourier = couriers.find(c => String(c.courier_id) === selectedCourier);
  const subtotal = Number(currentQuote?.product_subtotal ?? localSubtotal);
  const shippingCharge = Number(activeCourier?.shipping_charge ?? 0);
  const totalPayable = Number(activeCourier?.total_payable ?? 0);

  const validatePincode = async (pincode) => {
    const requestId = ++pinRequest.current;
    setIsPincodeValid(false);
    setPinError("");
    setPinLoading(false);
    setAddress(prev => ({...prev, pincode, city: "", district: "", state: ""}));
    if (!/^[1-9][0-9]{5}$/.test(pincode)) return;
    setPinLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`https://api.postalpincode.in/pincode/${pincode}`, {signal: controller.signal});
      if (!res.ok) throw new Error("Postal lookup unavailable");
      const data = await res.json();
      if (requestId !== pinRequest.current) return;
      const office = data?.[0]?.PostOffice?.[0];
      if (data?.[0]?.Status !== "Success" || !office) throw new Error("Postal lookup could not confirm PIN");
      setAddress(prev => ({...prev, city: office.Block === "NA" ? office.Name : (office.Block || office.Name || ""), district: office.District || "", state: office.State || ""}));
      setIsPincodeValid(true);
    } catch {
      if (requestId === pinRequest.current) setPinError("Postal lookup could not confirm this PIN. Check the PIN and enter city, district and state manually. Delivery must still be confirmed.");
    } finally {
      clearTimeout(timer);
      if (requestId === pinRequest.current) setPinLoading(false);
    }
  };

  const checkDelivery = async () => {
    if (!pinFormatValid || pinLoading || !localityComplete || quoteLock.current || paymentLock.current) return;
    if (!identityReady) { setShippingError("Customer identity is not verified."); return; }
    if (!sessionId || !isCurrentSession("customer", sessionId)) {
      setShippingError("Please log in as a customer again.");
      return;
    }
    if (!validPackage) {
      setShippingError("Contact Prakash Traders for multi-item delivery.");
      return;
    }
    quoteLock.current = true;
    setShippingLoading(true);
    setShippingError("");
    setQuote(null);
    setSelectedCourier("");
    try {
      const { data } = await axiosInstance.post("/api/shipping/quote/", {
        pincode: address.pincode,
        items: items.map(item => ({ id: Number(item.id), qty: item.qty })),
      }, { _authSessionId: sessionId, timeout: 90000 });
      if (!isCurrentSession("customer", sessionId)) return;
      if (!Array.isArray(data?.available_couriers) || data.pincode !== address.pincode) {
        throw new Error("Invalid quotation response");
      }
      if (!data.serviceable || !data.available_couriers.length) {
        setShippingError("No courier available for this package and PIN code.");
        return;
      }
      const subtotal = Number(data.product_subtotal);
      if (data.product_subtotal == null || !Number.isFinite(subtotal) || subtotal <= 0) throw new Error("Invalid subtotal");
      const available = data.available_couriers.filter(c => c.courier_id && c.courier_name && c.shipping_charge != null && c.shipping_charge !== "" && Number.isFinite(Number(c.shipping_charge)) && Number(c.shipping_charge) >= 0 && c.total_payable != null && Number.isFinite(Number(c.total_payable)) && Math.round(Number(c.total_payable)*100) === Math.round(subtotal*100)+Math.round(Number(c.shipping_charge)*100));
      if (!available.length) throw new Error("Invalid courier rates");
      setQuote({ key: quoteKey, data: { ...data, available_couriers: available } });
      setSelectedCourier(String(available[0].courier_id));
    } catch (error) {
      if (!isCurrentSession("customer", sessionId)) return;
      const status = error.response?.status;
      const body = error.response?.data;
      const message = body?.error || body?.detail || body?.message;
      setShippingError(status === 401 || status === 403 ? "Customer session not authorized. Please log in again." : typeof message === "string" ? message : status === 400 ? "Invalid quotation request. Check the product quantity and PIN code." : status === 429 ? "Too many requests. Please try again later." : status ? `Delivery check failed (HTTP ${status}). Please try again.` : "Unable to retrieve a valid delivery quotation. Please try again.");
    } finally {
      quoteLock.current = false;
      setShippingLoading(false);
    }
  };



  const pay = async () => {
    if (paymentLock.current || !identityReady || !activeCourier || !validPackage || !isCurrentSession("customer", sessionId)) return;
    if (address.name.trim().length < 3 || !/^[6-9][0-9]{9}$/.test(address.mobile) || address.fullAddress.trim().length < 10 || !pinFormatValid || !localityComplete || pinLoading) {
      setPaymentError("Enter your complete delivery address and valid mobile number."); return;
    }
    paymentLock.current = true;
    setIsProcessing(true);
    setPaymentError("");
    try {
      const cashfree = await load({mode: "production"});
      if (!isCurrentSession("customer", sessionId)) return;
      checkoutKey.current ||= crypto.randomUUID();
      const {data} = await axiosInstance.post("/api/create-order/", {
        checkout_key: checkoutKey.current, amount: totalPayable.toFixed(2), courier_id: activeCourier.courier_id,
        name: address.name, mobile: address.mobile, address: address.fullAddress, pincode: address.pincode,
        city: address.city, district: address.district, state: address.state, items
      }, {_authSessionId: sessionId, timeout: 120000});
      if (!isCurrentSession("customer", sessionId)) return;
      if (!data.payment_session_id || !data.order_id) throw new Error("Payment session unavailable");
      await cashfree.checkout({paymentSessionId: data.payment_session_id, redirectTarget: "_modal"});
      for (let i = 0; i < 5; i++) {
        if (!isCurrentSession("customer", sessionId)) return;
        const result = await axiosInstance.post("/api/verify-payment/", {order_id: data.order_id}, {_authSessionId: sessionId});
        if (result.data.status === "PAID") { navigate("/my-orders"); return; }
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
      setPaymentError("Payment not yet confirmed. Check My Orders or contact support before paying again.");
    } catch (error) {
      setPaymentError(error.response?.data?.error || "Payment could not be confirmed. Check My Orders before retrying.");
    } finally { paymentLock.current = false; setIsProcessing(false); }
  };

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
                <div className="text-sm text-zinc-400" role="status">
                  {identityReady ? `Account email: ${identity.email}` : identityError || "Verifying customer account…"}
                </div>
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  placeholder="Full Name"
                  className="w-full bg-zinc-800 p-4 rounded-xl border border-transparent focus:border-emerald-500 outline-none transition-all"
                  onChange={(e) =>
                    setAddress(prev => ({ ...prev, name: e.target.value }))
                  }
                />
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  placeholder="Pincode"
                  value={address.pincode}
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
                    setAddress(prev => ({
                      ...prev,
                      mobile: e.target.value.replace(/\D/g, ""),
                    }))
                  }
                />
                
                {/* ✅ PASTE HERE */}
                {address.pincode.length === 6 && (
                  <p className={`text-sm mt-1 ${isPincodeValid ? "text-green-500" : "text-red-500"}`}>
                    {pinLoading ? "Checking PIN code..." : isPincodeValid ? "Postal lookup successful" : pinError || "Check PIN code"}
                  </p>
                )}
                {pinError && !pinLoading && <button type="button" disabled={isProcessing || shippingLoading} onClick={() => validatePincode(address.pincode)} className="text-emerald-400 text-sm underline">Retry PIN lookup</button>}
                <textarea
                  disabled={isProcessing || shippingLoading}
                  placeholder="Full Address (House No, Street, Landmark)"
                  className="w-full bg-zinc-800 p-4 rounded-xl h-32 border border-transparent focus:border-emerald-500 outline-none transition-all resize-none"
                  onChange={(e) =>
                    setAddress(prev => ({ ...prev, fullAddress: e.target.value }))
                  }
                />
                {pinFormatValid && !pinLoading && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2">
    
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  value={address.city}
                  onChange={e => setAddress(prev => ({...prev, city: e.target.value}))}
                  placeholder="City"
                  className="w-full bg-zinc-800 p-3 rounded-xl text-zinc-400"
                />
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  value={address.district}
                  onChange={e => setAddress(prev => ({...prev, district: e.target.value}))}
                  placeholder="District"
                  className="w-full bg-zinc-800 p-3 rounded-xl text-zinc-400"
                />
                <input
                  disabled={isProcessing || shippingLoading}
                  type="text"
                  value={address.state}
                  onChange={e => setAddress(prev => ({...prev, state: e.target.value}))}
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
              <button type="button" onClick={checkDelivery} disabled={!pinFormatValid || !localityComplete || pinLoading || shippingLoading || isProcessing || !validPackage} className="w-full bg-emerald-500 text-black font-bold py-3 rounded-xl disabled:opacity-50">
                {shippingLoading ? "Checking delivery..." : "Check Available Couriers"}
              </button>
              {!validPackage && <p className="text-amber-400 mt-3 text-sm">Only one physical product can be quoted. Return to Cart to change your selection.</p>}
              {shippingError && <p role="alert" className="text-red-400 mt-3 text-sm">{shippingError}</p>}
              {couriers.map(c => <label key={c.courier_id} className="flex items-center gap-3 border border-zinc-700 rounded-xl p-4 mt-3 cursor-pointer">
                <input type="radio" name="courier" disabled={isProcessing} checked={selectedCourier === String(c.courier_id)} onChange={() => setSelectedCourier(String(c.courier_id))}/>
                <div className="flex-1"><p className="font-bold">{c.courier_name}</p><p className="text-xs text-zinc-400">Estimated delivery: {c.estimated_delivery_date || (c.estimated_delivery_days ? `${c.estimated_delivery_days} days` : "Not available")}</p></div>
                <span className="text-emerald-400 font-bold">₹{Number(c.shipping_charge).toFixed(2)}</span>
              </label>)}
              <p className="text-xs text-zinc-500 mt-3">Delivery dates are estimates. Rates are indicative and must be verified again before payment.</p>
            </div>
          </div>

          {/* RIGHT SIDE: SUMMARY & CALCULATOR */}
          <div className="lg:col-span-5">
            <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 sticky top-10">
              <h3 className="text-xl font-bold mb-6">Order Summary</h3>

              {/* PRODUCTS LIST */}
              <div className="max-h-96 overflow-y-auto pr-2 mb-6 custom-scrollbar">
                {cartItems.map((item) => {
                  const qty = item.qty;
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
                              disabled={isProcessing || shippingLoading || qty >= 1}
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

              <button type="button" onClick={pay}
                disabled={isProcessing || shippingLoading || !activeCourier || !identityReady || !validPackage || !pinFormatValid || !addressComplete || pinLoading}
                className="mt-6 w-full py-4 rounded-2xl font-black text-lg bg-emerald-500 text-black disabled:opacity-50">
                {isProcessing ? "Processing…" : !addressComplete ? "ENTER ADDRESS TO PAY" : activeCourier ? `PAY ₹${totalPayable.toFixed(2)}` : "SELECT DELIVERY OPTION"}
              </button>
              {paymentError && <p role="alert" className="text-red-400 mt-3">{paymentError}</p>}
              <p className="text-center text-zinc-500 text-xs mt-4">Secure payment powered by Cashfree</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Payment;
