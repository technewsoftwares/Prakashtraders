import React, { useEffect, useRef, useState } from "react";
import { Truck, RefreshCw, CheckCircle } from "lucide-react";
import axiosInstance from "../axiosInstance";
import toast from "react-hot-toast";

const BASE = "/api/admin/shiprocket/";
const blank = { weight: "", length: "", breadth: "", height: "" };
const fields = [["weight", "Weight (kg)"], ["length", "Length (cm)"], ["breadth", "Breadth (cm)"], ["height", "Height (cm)"]];
const panel = "bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4";
const input = "w-full bg-slate-100 rounded-xl p-3 mt-1";
const button = "bg-indigo-600 text-white px-4 py-3 rounded-xl font-bold disabled:opacity-40";
const money = v => v == null ? "—" : `₹${v}`;
const errorText = e => { const d = e.response?.data; return typeof d?.error === "string" ? d.error : typeof d?.detail === "string" ? d.detail : d && typeof d === "object" ? JSON.stringify(d) : e.message || "Request failed"; };
const safeUrl = v => { try { const u = new URL(v); return u.protocol === "https:" ? u.href : null; } catch { return null; } };
const dimensions = f => Object.fromEntries(fields.map(([k]) => [k, f[k]]));
function PackageFields({ value, change, disabled }) {
  return <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{fields.map(([k, label]) => <label key={k} className="text-sm font-semibold">{label}<input className={input} type="number" required min={k === "weight" ? "0.001" : "0.01"} step={k === "weight" ? "0.001" : "0.01"} value={value[k]} disabled={disabled} onChange={e => change(k, e.target.value)} /></label>)}</div>;
}
function CourierTable({ rows }) {
  return <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-100"><tr>{["Courier", "Charge", "Days", "Estimated delivery"].map(x => <th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{rows.map((c,i) => <tr key={i} className="border-b"><td className="p-3">{c.courier_name}</td><td className="p-3 text-emerald-700">{money(c.shipping_charge)}</td><td className="p-3">{c.estimated_delivery_days || "—"}</td><td className="p-3">{c.estimated_delivery_date || "—"}</td></tr>)}</tbody></table>{!rows.length && <p className="p-3 text-slate-500">No couriers available.</p>}</div>;
}
export default function ShiprocketView() {
  const [busy,setBusy] = useState(false), lock = useRef(false);
  const [connected,setConnected] = useState(false), [error,setError] = useState("");
  const [orders,setOrders] = useState([]), [shipments,setShipments] = useState([]), [loaded,setLoaded] = useState(false);
  const [quote,setQuote] = useState({...blank,pincode:""}), [quoteResult,setQuoteResult] = useState(null);
  const [orderId,setOrderId] = useState(""), [pkg,setPkg] = useState({...blank}), [preview,setPreview] = useState(null);
  const [selected,setSelected] = useState(""), [couriers,setCouriers] = useState([]), [courierId,setCourierId] = useState("");
  const [tracking,setTracking] = useState(null), [documents,setDocuments] = useState({});
  const [allowLive,setAllowLive] = useState(false);
  const shipment = shipments.find(s => s.order_id === selected);
  const eligible = orders.filter(o => String(o.status).toUpperCase() === "PAID" && Number(o.total_amount) > 1 && !shipments.some(s => s.order_id === o.order_id));
  const order = eligible.find(o => o.order_id === orderId);
  const closed = !shipment?.shipment_id || ["CANCELLED","CANCELLATION_REQUESTED","DELIVERED","REVIEW_REQUIRED","CREATING"].includes(shipment.shipping_status);
  const live = allowLive && !busy && loaded;
  async function refresh() {
    setLoaded(false); setPreview(null); setCouriers([]); setCourierId("");
    const [o,s] = await Promise.all([axiosInstance.get("/api/admin-orders/"),axiosInstance.get(BASE+"shipments/")]);
    if (!Array.isArray(o.data) || !Array.isArray(s.data)) throw new Error("Unexpected list response");
    setOrders(o.data); setShipments(s.data); setLoaded(true);
  }
  async function run(fn, reconcile = false) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await fn(); } catch(e) { const msg = errorText(e); setError(msg); toast.error(msg); if (reconcile) { setAllowLive(false); try { await refresh(); } catch { setLoaded(false); } } }
    finally { lock.current = false; setBusy(false); }
  }
  useEffect(() => { run(refresh); }, []);
  function selectShipment(id) { setSelected(id); setCouriers([]); setCourierId(""); setTracking(null); setDocuments({}); }
  const manage = (action, payload = {}) => axiosInstance.post(BASE+`manage/${encodeURIComponent(selected)}/${action}/`,payload);
  function perform(action, label, extra = {}) {
    if (!live || closed || !window.confirm(`${label} for ${selected}? This sends a live request to Shiprocket.`)) return;
    run(async () => {
      const {data} = await manage(action,{...extra,confirm:true});
      if (data.success !== true || !data.shipment) throw new Error("Operation not confirmed. Review Shiprocket before retrying.");
      setShipments(old => old.map(s => s.order_id === selected ? data.shipment : s));
      const result = data.result || {};
      setDocuments(old => ({...old,...Object.fromEntries(["label_url","invoice_url","manifest_url"].filter(k => safeUrl(result[k])).map(k => [k,result[k]]))}));
      setCouriers([]); setCourierId("");
      toast.success(action === "cancel" ? "Cancellation requested; verify in Shiprocket" : `${label} confirmed by backend`);
    },true);
  }
  return <div className="space-y-6">
    <section className={panel}><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><Truck className="text-indigo-600" size={30}/><div><h2 className="text-xl font-black">Shiprocket Management</h2><p className="text-sm text-slate-500">Prakash Traders Shipping Dashboard</p></div></div><div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={() => run(async()=>{setConnected(false); const {data}=await axiosInstance.post(BASE+"test/",{}); if(!data.success) throw new Error("Connection not confirmed"); setConnected(true); toast.success("Connected");})}>Test Connection</button><button className={button} disabled={busy} onClick={()=>run(refresh)}><RefreshCw className="inline mr-2" size={16}/>Refresh lists</button></div></div>{connected && <p className="text-emerald-700"><CheckCircle className="inline mr-2" size={18}/>Shiprocket connected successfully</p>}{error && <p role="alert" className="text-red-700 bg-red-50 p-3 rounded-xl break-words">{error}</p>}{busy && <p role="status">Processing request…</p>}<label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={allowLive} disabled={busy || !loaded} onChange={e=>setAllowLive(e.target.checked)}/> Enable live action buttons for this session</label><p className="text-xs text-slate-500">Keep Render SHIPROCKET_LIVE_ENABLED=false during testing. This checkbox does not change server configuration.</p></section>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[["Total shipments",shipments.length],["AWB assigned",shipments.filter(s=>s.awb_code).length],["Pickup scheduled",shipments.filter(s=>s.pickup_scheduled).length],["Delivered (local status)",shipments.filter(s=>s.shipping_status==="DELIVERED").length]].map(([label,n])=><div key={label} className={panel}><p className="text-sm text-slate-500">{label}</p><p className="text-2xl font-black">{loaded?n:"—"}</p></div>)}</div>
    <section className={panel}><h3 className="font-black text-lg">Courier Serviceability</h3><form className="space-y-4" onSubmit={e=>{e.preventDefault();run(async()=>{setQuoteResult(null);const {data}=await axiosInstance.post(BASE+"serviceability/",{pincode:quote.pincode,...dimensions(quote)});setQuoteResult(data);});}}><div className="grid grid-cols-2 gap-3"><label>Pickup PIN<input className={input} value="635109" readOnly/></label><label>Delivery PIN<input className={input} required pattern="[1-9][0-9]{5}" maxLength={6} inputMode="numeric" disabled={busy} value={quote.pincode} onChange={e=>{setQuote(q=>({...q,pincode:e.target.value}));setQuoteResult(null);}}/></label></div><PackageFields value={quote} disabled={busy} change={(k,v)=>{setQuote(q=>({...q,[k]:v}));setQuoteResult(null);}}/><button className={button} disabled={busy}>Check Available Couriers</button></form>{quoteResult && <CourierTable rows={quoteResult.available_couriers || []}/>}</section>
    <section className={panel}><h3 className="font-black text-lg">Prepare paid order shipment</h3><p className="text-sm text-slate-500">Paid orders above ₹1 without a shipment are shown. The backend checks payment and delivery details again. Use actual packed dimensions.</p><form className="space-y-4" onSubmit={e=>{e.preventDefault();run(async()=>{setPreview(null);const {data}=await axiosInstance.post(BASE+`create/${encodeURIComponent(orderId)}/`,{...dimensions(pkg),confirm:false});if(!data.preview)throw new Error("Preview not confirmed");setPreview(data);});}}><select className={input} required disabled={busy || !loaded} value={orderId} onChange={e=>{setOrderId(e.target.value);setPkg({...blank});setPreview(null);}}><option value="">Select paid order</option>{eligible.map(o=><option key={o.order_id} value={o.order_id}>{o.order_id} — {o.name} — {money(o.total_amount)}</option>)}</select>{loaded&&!eligible.length&&<p className="text-sm text-slate-500">No eligible paid orders. ₹1 test orders are excluded.</p>}{order&&<p className="text-sm">Delivery: {order.city || ""} {order.state || ""} {order.pincode}</p>}<PackageFields value={pkg} disabled={busy} change={(k,v)=>{setPkg(p=>({...p,[k]:v}));setPreview(null);}}/><button className={button} disabled={busy || !loaded || !order}>Preview shipment (no booking)</button></form>{preview&&<><p className="font-semibold">Preview: {preview.order_id} · {money(preview.total_amount)}</p><CourierTable rows={preview.couriers || []}/><button className={button} disabled={!live || !order || preview.order_id!==orderId} onClick={()=>{if(!window.confirm(`Create live shipment for ${orderId}?`))return;run(async()=>{const {data}=await axiosInstance.post(BASE+`create/${encodeURIComponent(orderId)}/`,{...dimensions(pkg),confirm:true});if(!data.success || !data.shipment)throw new Error("Creation not confirmed; review Shiprocket");setPreview(null);selectShipment(data.shipment.order_id);await refresh();toast.success("Shipment created");},true);}}>Create shipment</button></>}</section>
    <section className={panel}><h3 className="font-black text-lg">Shipment list</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-100"><tr>{["Order","Shipment ID","AWB","Courier","Status","Charge","Action"].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{shipments.map(s=><tr key={s.order_id} className="border-b">{[s.order_id,s.shipment_id,s.awb_code,s.courier_name,s.shipping_status,money(s.shipping_charge)].map((x,i)=><td key={i} className="p-3">{x||"—"}</td>)}<td className="p-3"><button className={button} disabled={busy} onClick={()=>selectShipment(s.order_id)}>Manage</button></td></tr>)}</tbody></table></div>{loaded&&!shipments.length&&<p>No shipments created yet.</p>}</section>
    {shipment&&<section className={panel}><h3 className="font-black text-lg">Manage {selected}</h3><p>Status: {shipment.shipping_status} · AWB: {shipment.awb_code || "Not assigned"}</p><p className="text-sm">Package: {shipment.weight} kg · {shipment.length} × {shipment.breadth} × {shipment.height} cm</p>{closed&&<p className="text-amber-700">Live operations blocked. Review this shipment in Shiprocket.</p>}<div className="flex flex-wrap gap-2"><button className={button} disabled={busy||closed||!!shipment.awb_code} onClick={()=>run(async()=>{setCouriers([]);setCourierId("");const {data}=await manage("couriers");setCouriers(data.available_couriers||[]);})}>Fetch couriers</button><button className={button} disabled={busy||!shipment.awb_code} onClick={()=>run(async()=>{setTracking(null);const {data}=await manage("track");setTracking(data);})}>Track shipment</button><button className={button} disabled={busy} onClick={()=>run(async()=>{const {data}=await axiosInstance.get(BASE+`details/${encodeURIComponent(selected)}/`);setShipments(old=>old.map(s=>s.order_id===selected?data:s));setCouriers([]);setCourierId("");})}>Refresh details</button></div>{couriers.length>0&&<><CourierTable rows={couriers}/><select className={input} disabled={busy} value={courierId} onChange={e=>setCourierId(e.target.value)}><option value="">Select courier</option>{couriers.map((c,i)=><option key={i} value={String(c.courier_id)}>{c.courier_name} — {money(c.shipping_charge)}</option>)}</select><button className={button} disabled={!live||closed||!courierId||!!shipment.awb_code} onClick={()=>perform("assign-awb","Assign AWB",{courier_id:courierId})}>Assign AWB</button></>}<div className="flex flex-wrap gap-2">{[["label","Generate label",!shipment.awb_code],["invoice","Generate invoice",false],["pickup","Schedule pickup",!shipment.awb_code||shipment.pickup_scheduled],["manifest","Generate manifest",!shipment.pickup_scheduled],["cancel","Request cancellation",shipment.pickup_scheduled]].map(([action,label,blocked])=><button key={action} className={button} disabled={!live||closed||blocked} onClick={()=>perform(action,label)}>{label}</button>)}</div><div className="flex flex-wrap gap-4">{Object.entries({...documents,label_url:documents.label_url||shipment.label_url,tracking_url:shipment.tracking_url}).filter(([,v])=>safeUrl(v)).map(([k,v])=><a key={k} href={safeUrl(v)} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">Open {k.replace("_url","")}</a>)}</div>{tracking&&<div><h4 className="font-bold">Live tracking response</h4><pre className="bg-slate-100 rounded-xl p-3 text-xs overflow-auto max-h-80 whitespace-pre-wrap break-words">{JSON.stringify(tracking,null,2)}</pre></div>}<p className="text-xs text-slate-500">Cancellation is not a payment refund. Invoice and manifest links are available for this session only. Tracking does not update local delivery status automatically.</p></section>}
  </div>;
}
