import { useParams, Link, useNavigate } from "react-router-dom";
import { useEffect, useState, useContext } from "react";
import { ShopContext } from "../Context/Context";
import toast from "react-hot-toast";
import { API_BASE } from "../Config";

const API = API_BASE;
// --- HELPER FUNCTIONS ---
const toFullImageUrl = (img, width = 600) => {
  if (!img || typeof img !== "string") return "";

  // Cloudinary image
  if (img.includes("/upload/")) {
    const [beforeUpload, afterUpload] = img.split("/upload/");

    // Prevent duplicate transformations
    if (
      afterUpload.startsWith("f_auto") ||
      afterUpload.startsWith("q_auto") ||
      afterUpload.startsWith("w_")
    ) {
      return img;
    }

    return `${beforeUpload}/upload/f_auto,q_auto,w_${width}/${afterUpload}`;
  }

  // Other external image
  if (img.startsWith("http")) {
    return img;
  }

  // Django/local image
  const cleanPath = img.startsWith("/") ? img : `/${img}`;

  return `${API.replace(/\/$/, "")}${cleanPath}`;
};

const getFirstValidImage = (product) => {
  return [product.image_1, product.image_2, product.image_3].find(Boolean);
};

// --- SUB-COMPONENT: ProductCard ---
const ProductCard = ({ product, addToCart, addToWishlist }) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const navigate = useNavigate();

  // Extract valid images
  const productImages = [
    product.image_1,
    product.image_2,
    product.image_3,
  ].filter(Boolean);

  // 🔄 AUTO-SCROLL EFFECT (FIXED)
  useEffect(() => {
    let interval;
    // Only scroll if hovered and there is more than 1 image
    if (isHovered && productImages.length > 1) {
      interval = setInterval(() => {
        setActiveIdx((prev) => (prev + 1) % productImages.length);
      }, 1200); // Change image every 1.2 seconds
    } else {
      // Reset to first image when not hovering
      setActiveIdx(0);
    }
    return () => clearInterval(interval);
  }, [isHovered, productImages.length]);

  const handleWishlistClick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const wishlistItem = {
      ...product,
      image: toFullImageUrl(
        getFirstValidImage(product)
      ),
  };
  await addToWishlist(wishlistItem);
    if (addToWishlist(wishlistItem)) {
      toast.success("Added to Wishlist ❤️", { id: `wish-${product.id}` });
    } else {
      toast.success("Item already in Wishlist!", { id: `wish-exist-${product.id}` });
    }
  };

  const handleCartClick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const cartItem = {
      ...product,
      image: toFullImageUrl(
        getFirstValidImage(product)
      ),
    };
    await addToCart(cartItem);
    if (addToCart(cartItem)) {
      toast.success("Added to Cart 🛒", { id: `cart-${product.id}` });
    } else {
      toast.success("Item already in Cart", { id: `cart-exist-${product.id}` });
    }
  };

  const handleViewClick = (e) => {
    e.preventDefault();
    // Since the parent is a Link, we prevent default to stop the parent 
    // from triggering and handle navigation manually here to be safe, 
    // or just let the event bubble if you prefer.
    navigate(`/product/${product.id}`, { state: { product } });
  };

  return (
    <article
      className="group bg-zinc-900 rounded-xl md:rounded-2xl overflow-hidden hover:bg-zinc-800/50 transition-all duration-300 md:border md:border-zinc-800 md:hover:border-zinc-700 block h-full"
      onMouseEnter={() => setIsHovered(true)} 
      onMouseLeave={() => setIsHovered(false)} 
    >
      <div className="flex flex-col h-full">
        {/* IMAGE SECTION */}
        <div className="relative w-full aspect-square bg-white flex items-center justify-center overflow-hidden shrink-0">

          {/* Wishlist Button */}
          <button
            onClick={handleWishlistClick}
            className="absolute top-2 right-2 p-2 bg-black/40 backdrop-blur-md rounded-full text-white hover:bg-white hover:text-red-500 transition-all z-10"
            title="Add to Wishlist"
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 md:w-5 md:h-5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
            </svg>
          </button>

          <Link to={`/product/${product.id}`} state={{ product }} className="absolute inset-0 block">
          {/* Main Image */}
          <div className="absolute inset-0 flex items-center justify-center text-zinc-500 text-xs">No Image Available</div>
          {productImages.length > 0 && (
            <img
              key={productImages[activeIdx] || productImages[0]}
              src={toFullImageUrl(productImages[activeIdx] || productImages[0], 600)}
              alt={product.name || "Product image"}
              width={600}
              height={600}
              loading="lazy"
              decoding="async"
              className="relative w-full h-full object-contain p-2 sm:p-3 bg-white"
              onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
            />
          )}

          </Link>
          {/* Slider Dots */}
          {productImages.length > 1 && (
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1 z-10">
              {productImages.map((_, idx) => (
                <div
                  key={idx}
                  className={`h-1.5 rounded-full transition-all ${
                    activeIdx === idx ? "bg-emerald-400 w-3" : "bg-zinc-600 w-1.5"
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        {/* DETAILS SECTION */}
        <div className="w-full p-2 sm:p-4 flex flex-col flex-1 min-w-0 justify-between">
          <div>
            <h2 className="text-sm md:text-base font-medium line-clamp-2 h-10 md:h-12 leading-5 md:leading-6 text-zinc-200">
              <Link to={`/product/${product.id}`} state={{ product }}>{product.name}</Link>
            </h2>

            {/* Rating */}
            <div className="h-7 overflow-hidden">
            {(product.rating > 0 || product.reviews_count > 0) && (
              <div className="flex items-center mt-1.5 gap-2">
                {product.rating > 0 && (
                  <span className="bg-green-700 text-white px-1.5 py-0.5 rounded text-[10px] font-bold">
                    {product.rating} ★
                  </span>
                )}
                <span className="text-zinc-500 text-[11px]">
                  ({product.reviews_count || 0} Reviews)
                </span>
              </div>
            )}

            </div>
            {/* Description (Desktop) */}
            <div className="mt-3 hidden md:block h-[76px] overflow-hidden">
              <ul className="flex flex-col gap-2 mt-2">
                {product.description?.split("\n").filter((line) => line.trim() !== "").slice(0, 3).map((line, index) => (
                  <li key={index} className="text-[11px] text-zinc-400 flex items-start gap-2">
                    <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full mt-1 shrink-0"></div>
                    <span className="line-clamp-1">{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Price + Actions */}
          <div className="mt-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline gap-1 sm:gap-2 min-h-[48px] sm:min-h-[32px]">
              {product.original_price && Number(product.original_price) > Number(product.price) && (
                <span className="text-[10px] md:text-xs text-zinc-500 line-through">
                  ₹{Number(product.original_price).toLocaleString("en-IN")}
                </span>
              )}
              <span className="text-base md:text-xl font-bold text-white">
                ₹{Number(product.price).toLocaleString("en-IN")}
              </span>
            </div>

            <div className="flex gap-2">
              <button
                 onClick={handleViewClick}
                 className="flex-1 min-w-0 text-[10px] sm:text-[11px] h-10 px-1 rounded-lg bg-zinc-800 text-white hover:bg-zinc-700 transition z-10 relative"
              >
                View
              </button>
              <button
                onClick={handleCartClick}
                className="flex-1 min-w-0 text-[10px] sm:text-[11px] h-10 px-1 rounded-lg bg-emerald-500 text-black font-semibold hover:bg-emerald-400 transition z-10 relative"
              >
                Add to Cart
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};

// --- MAIN COMPONENT ---
const BrandProducts = () => {
  const { brandName } = useParams();
  const decodedBrand = brandName || "";
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);

  // Context
  const { addToCart, addToWishlist } = useContext(ShopContext);

  // Filter States
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [rating, setRating] = useState("");
  const [availability, setAvailability] = useState("");
  const [sortOrder, setSortOrder] = useState("");
  const [activeFilter, setActiveFilter] = useState(null);

  useEffect(() => {
    const fetchBrandProducts = async () => {
      try {
        setLoading(true);
        const res = await fetch(
             `${API}/api/products/?brand=${encodeURIComponent(decodedBrand)}`
        );
        const contentType = res.headers.get("content-type");
        if (!res.ok || !contentType || !contentType.includes("application/json")) {
          const errorText = await res.text();
          console.error("Server returned non-JSON or error:", errorText);
          setData([]);
          return;
        }
        const result = await res.json();
        setData(Array.isArray(result) ? result : result.results || result.products || []);
      } catch (error) {
        console.error("Error fetching brand products:", error);
        setData([]);
      } finally {
        setLoading(false);
      }
    };
    if (decodedBrand) {
        fetchBrandProducts();
    }
  }, [decodedBrand, API]);

  // Filter Logic
  const filteredData = data
    .filter((p) => !minPrice || p.price >= Number(minPrice))
    .filter((p) => !maxPrice || p.price <= Number(maxPrice))
    .filter((p) => !rating || (p.rating || 0) >= Number(rating))
    .filter((p) =>
      !availability
        ? true
        : availability === "in"
        ? p.in_stock === true
        : p.in_stock === false
    )
    .sort((a, b) => {
      const priceA = Number(a.price) || 0;
      const priceB = Number(b.price) || 0;
      if (sortOrder === "low-high") return priceA - priceB;
      if (sortOrder === "high-low") return priceB - priceA;
      return 0;
    });

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-zinc-100 pb-10">
      <div className="container mx-auto px-2 md:px-4">
        <h1 className="text-xl md:text-3xl font-bold text-center py-8 tracking-tight uppercase">
          {decodedBrand}
        </h1>

        {/* 🔥 HORIZONTAL FILTER BAR */}
        <div className="mb-4">
          <div className="flex gap-3 overflow-x-auto no-scrollbar pb-2 pl-4 pr-2">
            {[
              { key: "price", label: "Price" },
              { key: "rating", label: "Rating" },
              { key: "sort", label: "Sort" },
            ].map((item) => (
              <button
                key={item.key}
                onClick={() =>
                  setActiveFilter(activeFilter === item.key ? null : item.key)
                }
                className={`px-4 py-2 rounded-full text-sm whitespace-nowrap ${
                  activeFilter === item.key
                    ? "bg-zinc-700 text-white"
                    : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                }`}
              >
                {item.label} ▾
              </button>
            ))}
          </div>

          {/* FILTER CONTENT */}
          {activeFilter && (
            <div className="flex mt-3 bg-zinc-900 p-4 rounded-xl text-sm">
              {activeFilter === "price" && (
                <div className="flex gap-3">
                  <input
                    type="number"
                    placeholder="Min ₹"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    className="bg-zinc-800 p-2 rounded w-full text-white"
                  />
                  <input
                    type="number"
                    placeholder="Max ₹"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    className="bg-zinc-800 p-2 rounded w-full text-white"
                  />
                </div>
              )}
              {activeFilter === "rating" && (
                <div className="flex gap-3">
                  {[4, 3, 2].map((r) => (
                    <button
                      key={r}
                      onClick={() => setRating(r)}
                      className={`px-4 py-2 rounded-full ${
                        rating === r
                          ? "bg-emerald-500 text-black"
                          : "bg-zinc-800 text-zinc-200"
                      }`}
                    >
                      {r}★ & above
                    </button>
                  ))}
                </div>
              )}
              {activeFilter === "sort" && (
                <div className="flex gap-3">
                  <button
                    onClick={() => setSortOrder("low-high")}
                    className={`px-4 py-2 rounded-full ${sortOrder === 'low-high' ? 'bg-emerald-500 text-black' : 'bg-zinc-800'}`}
                  >
                    Price: Low → High
                  </button>
                  <button
                    onClick={() => setSortOrder("high-low")}
                    className={`px-4 py-2 rounded-full ${sortOrder === 'high-low' ? 'bg-emerald-500 text-black' : 'bg-zinc-800'}`}
                  >
                    Price: High → Low
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* --- PRODUCTS GRID --- */}
        {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 md:gap-6 items-stretch">
          {[...Array(8)].map((_, index) => (
            <div
              key={index}
              className="group bg-zinc-900 rounded-xl md:rounded-2xl overflow-hidden relative block"
            >
              <div className="flex flex-col h-full">
      
                {/* Image skeleton */}
                <div className="relative w-full aspect-square bg-zinc-800 flex items-center justify-center shrink-0">
                  <div className="w-full h-full bg-zinc-800 rounded-lg animate-pulse" />
                </div>
      
                {/* Details skeleton */}
                <div className="w-full p-2 sm:p-4 flex flex-col flex-1 min-w-0 justify-between">
      
                  <div>
                    {/* Product name */}
                    <div className="h-4 bg-zinc-800 rounded w-4/5 animate-pulse mb-2" />
                    <div className="h-4 bg-zinc-800 rounded w-3/5 animate-pulse mb-4" />
      
                    {/* Rating */}
                    <div className="flex items-center gap-2 mb-4">
                      <div className="h-5 w-12 bg-zinc-800 rounded animate-pulse" />
                      <div className="h-3 w-20 bg-zinc-800 rounded animate-pulse" />
                    </div>
      
                    {/* Description */}
                    <div className="hidden md:flex flex-col gap-2 mt-3">
                      <div className="h-3 bg-zinc-800 rounded w-full animate-pulse" />
                      <div className="h-3 bg-zinc-800 rounded w-4/5 animate-pulse" />
                      <div className="h-3 bg-zinc-800 rounded w-3/5 animate-pulse" />
                    </div>
                  </div>
      
                  {/* Price + buttons */}
                  <div className="mt-4 flex flex-col gap-3">
      
                    <div className="flex items-center gap-2">
                      <div className="h-3 bg-zinc-800 rounded w-14 animate-pulse" />
                      <div className="h-6 bg-zinc-700 rounded w-24 animate-pulse" />
                    </div>
      
                    <div className="flex gap-2">
                      <div className="flex-1 h-8 bg-zinc-800 rounded-lg animate-pulse" />
                      <div className="flex-1 h-8 bg-zinc-800 rounded-lg animate-pulse" />
                    </div>
      
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : filteredData.length === 0 ? (
          <p className="text-center text-zinc-400">
            No products found for {decodedBrand}
          </p>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 md:gap-6 items-stretch">
            {filteredData.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                addToCart={addToCart}
                addToWishlist={addToWishlist}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default BrandProducts;
