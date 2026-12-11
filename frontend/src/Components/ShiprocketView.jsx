
import React, { useState } from "react";
import { Truck, RefreshCw, CheckCircle } from "lucide-react";
import axiosInstance from "../axiosInstance";
import toast from "react-hot-toast";

export default function ShiprocketView() {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const [form, setForm] = useState({
    delivery_pincode: "",
    weight: "",
    length: "",
    breadth: "",
    height: "",
  });

  const testConnection = async () => {
    setBusy(true);

    try {
      const res = await axiosInstance.post(
        "/api/admin/shiprocket/test/"
      );

      setConnected(res.data.success === true);
      toast.success(res.data.message);
    } catch (error) {
      setConnected(false);
      toast.error("Shiprocket connection failed");
    } finally {
      setBusy(false);
    }
  };

  const checkCouriers = async (e) => {
    e.preventDefault();
    setResult(null);
    setBusy(true);

    try {
      const res = await axiosInstance.post(
        "/api/admin/shiprocket/serviceability/",
        {
          pincode: form.delivery_pincode,
          weight: Number(form.weight),
          length: Number(form.length),
          breadth: Number(form.breadth),
          height: Number(form.height),
        }
      );

      setResult(res.data);

      if (res.data.serviceable) {
        toast.success("Couriers available");
      } else {
        toast.error("No couriers available");
      }
    } catch (error) {
      const data = error.response?.data;

      console.error(
        "Courier API Status:",
        error.response?.status
      );

      console.error(
        "Courier API Error:",
        data
      );

      toast.error(
        data?.error ||
        data?.pincode?.[0] ||
        data?.detail ||
        "Unable to check courier availability"
      );
    } finally {
        setBusy(false);
      }
    };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="bg-indigo-50 text-indigo-600 p-4 rounded-2xl">
              <Truck size={28} />
            </div>

            <div>
              <h2 className="text-xl font-black">
                Shiprocket Management
              </h2>
              <p className="text-sm text-slate-500">
                Prakash Traders Shipping Dashboard
              </p>
            </div>
          </div>

          <button
            onClick={testConnection}
            disabled={busy}
            className="flex items-center gap-2 bg-indigo-600 text-white px-5 py-3 rounded-xl font-bold disabled:opacity-50"
          >
            <RefreshCw size={16} />
            Test Connection
          </button>
        </div>

        {connected && (
          <div className="mt-5 flex items-center gap-2 text-emerald-600 font-bold">
            <CheckCircle size={18} />
            Shiprocket connected successfully
          </div>
        )}
      </div>

      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm">
        <h3 className="text-lg font-black mb-5">
          Courier Serviceability
        </h3>

        <form onSubmit={checkCouriers}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">

            <div>
              <label className="text-xs font-bold text-slate-500">
                Pickup PIN Code
              </label>
              <input
                value="635109"
                readOnly
                className="w-full bg-slate-100 rounded-xl p-3 mt-2"
              />
            </div>

            {[
              ["delivery_pincode", "Delivery PIN Code"],
              ["weight", "Package Weight (kg)"],
              ["length", "Package Length (cm)"],
              ["breadth", "Package Breadth (cm)"],
              ["height", "Package Height (cm)"],
            ].map(([key, label]) => (
              <div key={key}>
                <label className="text-xs font-bold text-slate-500">
                  {label}
                </label>

                <input
                  required
                  type={key === "delivery_pincode" ? "text" : "number"}
                  inputMode={key === "delivery_pincode" ? "numeric" : "decimal"}
                  pattern={key === "delivery_pincode" ? "[1-9][0-9]{5}" : undefined}
                  maxLength={key === "delivery_pincode" ? 6 : undefined}
                  min={key === "weight" ? "0.001" : "0.01"}
                  step={key === "weight" ? "0.001" : "0.01"}
                  value={form[key]}
                  onChange={(e) =>
                    setForm((previous) => ({
                      ...previous,
                      [key]: e.target.value,
                    }))
                  }
                  className="w-full bg-slate-100 rounded-xl p-3 mt-2"
                />
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="mt-6 bg-indigo-600 text-white px-6 py-3 rounded-xl font-bold disabled:opacity-50"
          >
            {busy ? "Please wait..." : "Check Available Couriers"}
          </button>
        </form>

        {result && (
          <div className="mt-6 overflow-x-auto">
            <h3 className="font-black mb-4">
              Available Couriers
            </h3>

            {!result.serviceable ? (
              <p className="text-slate-500">
                No courier available for this package.
              </p>
            ) : (
              <table className="w-full text-left">
                <thead className="bg-slate-100">
                  <tr>
                    <th className="p-4">Courier</th>
                    <th className="p-4">Shipping Charge</th>
                    <th className="p-4">Delivery Days</th>
                    <th className="p-4">Estimated Delivery</th>
                  </tr>
                </thead>

                <tbody>
                  {(result.available_couriers || []).map((courier, index) => (
                    <tr
                      key={`${courier.courier_id}-${index}`}
                      className="border-b"
                    >
                      <td className="p-4 font-bold">
                        {courier.courier_name}
                      </td>

                      <td className="p-4 text-emerald-600 font-bold">
                        ₹{courier.shipping_charge}
                      </td>

                      <td className="p-4">
                        {courier.estimated_delivery_days || "N/A"}
                      </td>

                      <td className="p-4">
                        {courier.estimated_delivery_date || "N/A"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
