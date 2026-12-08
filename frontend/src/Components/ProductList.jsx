
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { API_BASE } from "../Config";
import { getProductImage } from "../utils/imageUrl";

const ProductList = () => {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    const fetchProducts = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/products/`, {
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("Unable to load products");
        }

        const result = await response.json();

        if (!controller.signal.aborted) {
          setData(Array.isArray(result) ? result : result.results || []);
        }
      } catch (err) {
        if (err.name !== "AbortError") {
          console.error("Product loading error:", err);
          setError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchProducts();

    return () => controller.abort();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center">
        Loading products...
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-red-400 flex items-center justify-center">
        {error}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-zinc-100 pb-10">
      <div className="container mx-auto px-4">
        <h1 className="text-xl md:text-3xl font-bold text-center py-8 uppercase">
          All <span className="text-blue-500">Products</span>
        </h1>

        {data.length === 0 ? (
          <p className="text-center text-zinc-400">
            No products found.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {data.map((product) => (
              <Link
                key={product.id}
                to={`/product/${product.id}`}
                className="bg-zinc-900 rounded-xl border border-zinc-800 overflow-hidden p-4"
              >
                <div className="h-48 bg-white rounded-lg flex items-center justify-center">
                  <img
                    src={getProductImage(product, 500)}
                    alt={product.name || "Product"}
                    className="w-full h-full object-contain p-3"
                  />
                </div>

                <h2 className="text-white font-medium mt-4 line-clamp-2">
                  {product.name}
                </h2>

                <p className="text-xl font-bold text-white mt-2">
                  ₹{Number(product.price || 0).toLocaleString("en-IN")}
                </p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ProductList;
