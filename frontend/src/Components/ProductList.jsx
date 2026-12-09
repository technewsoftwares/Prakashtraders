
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
        const response = await fetch(
          `${API_BASE}/api/products/`,
          {
            signal: controller.signal,
          }
        );

        if (!response.ok) {
          throw new Error("Unable to load products");
        }

        const result = await response.json();

        if (!controller.signal.aborted) {
          setData(
            Array.isArray(result)
              ? result
              : result.results || []
          );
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

        {/* Page Heading */}
        <h1 className="text-xl md:text-3xl font-bold text-center py-8 uppercase">
          All <span className="text-blue-500">Products</span>
        </h1>

        {data.length === 0 ? (
          <p className="text-center text-zinc-400">
            No products found.
          </p>
        ) : (

          /* Responsive Product Grid */
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 items-stretch">

            {data.map((product) => {
              const displayImage = getProductImage(product, 600);

              return (
                <Link
                  key={product.id}
                  to={`/product/${product.id}`}
                  className="group flex flex-col h-full min-w-0 bg-zinc-900 rounded-xl border border-zinc-800 hover:border-zinc-500 overflow-hidden p-2 sm:p-4 transition-all"
                >

                  {/* Uniform Product Image */}
                  <div className="relative w-full aspect-square bg-white rounded-lg flex items-center justify-center overflow-hidden shrink-0">

                    {displayImage && (
                      <img
                        key={displayImage}
                        src={displayImage}
                        alt={product.name || "Product"}
                        width={600}
                        height={600}
                        loading="lazy"
                        decoding="async"
                        className="block w-full h-full object-contain p-2 sm:p-3 transition-transform duration-300 group-hover:scale-105"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                          e.currentTarget.nextElementSibling.style.display =
                            "flex";
                        }}
                      />
                    )}

                    {/* Image Fallback */}
                    <div
                      className="absolute inset-0 bg-white items-center justify-center text-zinc-500 text-xs"
                      style={{
                        display: displayImage ? "none" : "flex",
                      }}
                    >
                      No Image Available
                    </div>

                  </div>

                  {/* Product Name */}
                  <h2 className="text-sm sm:text-base text-white font-medium mt-3 h-[40px] sm:h-[48px] leading-5 sm:leading-6 line-clamp-2 overflow-hidden">
                    {product.name}
                  </h2>

                  {/* Product Price */}
                  <p className="text-base sm:text-xl font-bold text-white mt-auto pt-2">
                    ₹{Number(product.price || 0).toLocaleString("en-IN")}
                  </p>

                </Link>
              );
            })}

          </div>
        )}

      </div>
    </div>
  );
};

export default ProductList;
