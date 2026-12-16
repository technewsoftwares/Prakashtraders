import { useEffect, useState, useContext } from "react";
import { Link } from "react-router-dom";
import { ShopContext } from "../Context/Context";
import toast from "react-hot-toast"; 
import { API_BASE } from "../Config";

const API = API_BASE;

// Product card loading skeleton
const ProductSkeleton = () => {
  return (
    <div className="relative shrink-0">
      <div className="relative w-[165px] sm:w-64 bg-[#000000] border border-white/20 rounded-xl sm:rounded-2xl p-2 sm:p-4 flex flex-col h-[320px] sm:h-[440px] overflow-hidden">

        {/* Wishlist + Cart skeleton buttons */}
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-2">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-zinc-800 animate-pulse" />
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-zinc-800 animate-pulse" />
        </div>

        {/* IMAGE SKELETON */}
        <div className="flex-none w-full aspect-square mb-3 sm:mb-4 flex items-center justify-center bg-zinc-900 rounded-lg animate-pulse">
          <div className="w-24 h-24 sm:w-40 sm:h-40 bg-zinc-800 rounded-lg" />
        </div>

        {/* DETAILS SKELETON */}
        <div className="flex flex-col gap-2">

          {/* Product name */}
          <div className="h-4 bg-zinc-800 rounded w-4/5 animate-pulse" />
          <div className="h-4 bg-zinc-800 rounded w-3/5 animate-pulse" />

          {/* Price */}
          <div className="flex items-center gap-2 mt-1">
            <div className="h-4 bg-zinc-800 rounded w-14 animate-pulse" />
            <div className="h-5 bg-zinc-700 rounded w-20 animate-pulse" />
          </div>

          {/* Rating */}
          <div className="flex items-center gap-1">
            {[...Array(5)].map((_, i) => (
              <div
                key={i}
                className="w-3 h-3 sm:w-4 sm:h-4 rounded-full bg-zinc-800 animate-pulse"
              />
            ))}
          </div>

          {/* Description */}
          <div className="flex flex-col gap-2 mt-1">
            <div className="h-3 bg-zinc-800 rounded w-full animate-pulse" />
            <div className="h-3 bg-zinc-800 rounded w-4/5 animate-pulse" />
            <div className="h-3 bg-zinc-800 rounded w-3/5 animate-pulse" />
          </div>

        </div>
      </div>
    </div>
  );
};

const WeekBest = () => {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);

  const { addToCart, addToWishlist } = useContext(ShopContext);

    useEffect(() => {
    const controller = new AbortController();
  
    const fetchRandomProducts = async () => {
      try {
        const res = await fetch(`${API}/api/products/random/`, {
          signal: controller.signal,
        });
  
        if (!res.ok) {
          throw new Error("Failed to fetch products");
        }
  
        const result = await res.json();
        setData(Array.isArray(result) ? result : []);
      } catch (error) {
        if (error.name !== "AbortError") {
          console.error("Error fetching random products:", error);
          setData([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };
  
    fetchRandomProducts();
  
    return () => controller.abort();
  }, []);

  //  HELPER: Convert relative path to full URL
  const toFullImageUrl = (img) => {
    if (!img || typeof img !== "string") return "";
  
    if (img.startsWith("http")) {
      if (img.includes("res.cloudinary.com") && img.includes("/upload/")) {
        return img.replace(
          "/upload/",
          "/upload/f_auto,q_auto,w_600,h_600,c_pad,b_white/"
        );
      }
  
      return img;
    }
  
    const cleanPath = img.startsWith("/") ? img : `/${img}`;
    return `${API}${cleanPath}`;
  };

  //  HELPER: Get the first available image
  const getProductImage = (product) => {
    const rawImage = product.image_1 || product.image_2 || product.image_3;
    return toFullImageUrl(rawImage);
  };

  // Handler for Wishlist
  const handleAddToWishlist = async (e, product) => {
    e.preventDefault();
    e.stopPropagation();
    const itemToAdd = {
      ...product,
      image: getProductImage(product),
    };
    await addToWishlist(itemToAdd);
    const isAdded = addToWishlist(itemToAdd);

    if (isAdded) {
      toast.success("Added to Wishlist ❤️");
    } else {
      toast.success("Item already in Wishlist!");
    }
  };

  // Handler for Cart
  const handleAddToCart = async (e, product) => {
    e.preventDefault();
    e.stopPropagation();
    const itemToAdd = {
      ...product,
      image: getProductImage(product),
    };
    await addToCart(itemToAdd);
    const isAdded = addToCart(itemToAdd);
    if (isAdded) {
      toast.success("Added to Cart 🛒");
    } else {
      toast.success("Item already in Cart");
    }
  };

  if (loading) {
    return (
      <div className="w-full mx-auto mt-2 mb-10 px-4">
  
        {/* HEADER SKELETON */}
        <div className="flex items-center justify-center mb-3">
          <div className="h-7 w-64 bg-zinc-800 rounded animate-pulse" />
        </div>
  
        {/* PRODUCT SKELETONS */}
        <div className="flex gap-3 sm:gap-6 overflow-hidden pb-4">
          {[...Array(5)].map((_, index) => (
            <ProductSkeleton key={index} />
          ))}
        </div>
  
      </div>
    );
  }
  if (!Array.isArray(data) || data.length === 0) {
    return <div className="h-40 bg-zinc-900" />;
  }

  return (
    <>
      <style>
        {`
          .no-scrollbar::-webkit-scrollbar { display: none; }
          .no-scrollbar {
            scrollbar-width: none;
            -ms-overflow-style: none;
          }
        `}
      </style>

      <div className="w-full mx-auto mt-2 mb-10 px-4">
        {/* HEADER */} 
         <div className="flex items-center justify-center mb-3">
            <h2 className="text-2xl font-bold tracking-tight text-white uppercase">
               BEST SELLER OF THE WEEK
            </h2>
        </div>


        {/* HORIZONTAL SCROLL */}
        <div className="flex gap-3 sm:gap-6 overflow-x-auto no-scrollbar pb-4">
          {data.map((product) => {
           const {
              id,
              name,
              price,
              original_price,   //  ADD THIS
              rating = 0,
              reviews_count = 0,
              description,
            } = product;


            const displayImage = getProductImage(product);

            return (
              <div key={id} className="relative group shrink-0 snap-start">
                                    <div className="relative w-[165px] sm:w-64 bg-[#000000] border border-white/20 rounded-xl sm:rounded-2xl p-2 sm:p-4 hover:bg-black transition-all flex flex-col h-[320px] sm:h-[440px] overflow-hidden">
                    
                    <div className="absolute top-3 right-3 z-20 flex flex-col gap-2">
                      
                      {/* Wishlist Button */}
                      <button
                        type="button"
                        onClick={(e) => handleAddToWishlist(e, product)}
                        className="p-2  bg-zinc-800/80 backdrop-blur-md hover:bg-white hover:text-red-500 text-white rounded-full shadow-lg transition-all transform hover:scale-110 border border-white/10"
                        title="Add to Wishlist"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 sm:w-5 sm:h-5">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
                        </svg>
                      </button>

                      {/* Cart Button - UPDATED to bg-black */}
                      <button
                        type="button"
                        onClick={(e) => handleAddToCart(e, product)}
                        className="p-2 bg-black hover:bg-white hover:text-emerald-600 text-white rounded-full shadow-lg transition-all transform hover:scale-110 border border-white/10"
                        title="Add to Cart"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 sm:w-5 sm:h-5">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 3h1.386c.51 0 .955.343 1.087.835l.383 1.437M7.5 14.25a3 3 0 00-3 3h15.75m-12.75-3h11.218c1.121-2.3 2.1-4.684 2.924-7.138a60.114 60.114 0 00-16.536-1.84M7.5 14.25L5.106 5.272M6 20.25a.75.75 0 11-1.5 0 .75.75 0 011.5 0zm12.75 0a.75.75 0 11-1.5 0 .75.75 0 011.5 0z" />
                        </svg>
                      </button>
                    </div>

            <Link to={`/product/${id}`} className="flex flex-col flex-1 min-h-0">
            {/* IMAGE */}
            <div className="relative flex-none w-full aspect-square mb-3 sm:mb-4 flex items-center justify-center bg-white rounded-lg overflow-hidden">
              {displayImage ? (
                <img
                  src={displayImage}
                  alt={name || "Product image"}
                  width="600"
                  height="600"
                  loading="lazy"
                  decoding="async"
                  className="block w-full h-full object-contain p-2 sm:p-3 transition-transform duration-300 group-hover:scale-105"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                    e.currentTarget.nextElementSibling.style.display = "flex";
                  }}
                />
              ) : null}
              <div className="absolute inset-0 items-center justify-center text-zinc-500 text-xs bg-white" style={{ display: displayImage ? "none" : "flex" }}>
                No Image Available
              </div>
            </div>


                    {/* DETAILS */}
                    <div className="flex flex-col flex-1 min-h-0 gap-1 sm:gap-2">
                      <h1 className="h-[36px] sm:h-[44px] shrink-0 text-[12px] sm:text-[15px] leading-[18px] sm:leading-[22px] font-medium line-clamp-2 text-white/90">
                        {name}
                      </h1>

                      {/* PRICE */}
                     <div className="flex items-center gap-2">
                      {original_price && Number(original_price) > Number(price) && (
                        <span className="text-xs sm:text-sm text-zinc-400 line-through font-medium">
                          ₹{Number(original_price).toLocaleString("en-IN")}
                        </span>
                      )}

                      <span className="text-sm sm:text-xl font-bold text-white">
                        ₹{Number(price).toLocaleString("en-IN")}
                      </span>
                    </div>
                    {/*  RATING + REVIEW COUNT */}
                    <div className="flex items-center gap-1">
                    {[...Array(5)].map((_, i) => (
                        <svg
                        key={i}
                        className={`w-3 h-3 sm:w-4 sm:h-4 ${
                            i < Math.floor(rating)
                            ? "text-green-500 fill-green-500"
                            : "text-gray-600 fill-gray-600"
                        }`}
                        viewBox="0 0 20 20"
                        >
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                        </svg>
                    ))}

                    {/* 🧾 REVIEW COUNT */}
                    {reviews_count > 0 && (
                        <span className="text-[10px] sm:text-xs text-zinc-500 ml-1">
                        ({reviews_count} {reviews_count === 1 ? "Review" : "Reviews"})
                        </span>
                    )}
                    </div>

                      {/* DESCRIPTION */}
                      {description && (
                        <ul className="flex flex-col gap-1 mt-2 overflow-hidden min-h-0">
                         {String(description)
                            .split("\n")
                            .slice(0, 3)
                            .map((line, index) => (
                              <li
                                key={index}
                                className="text-[11px] text-zinc-400 flex items-start gap-2"
                              >
                                <span className="w-1.5 h-1.5 shrink-0 bg-emerald-500 rounded-full mt-1"></span>
                                <span className="line-clamp-2">{line}</span>
                              </li>
                            ))}
                        </ul>
                      )}
                    </div>
                </Link>
                  </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}; //this line was testing purpose ,  by kabilan 

export default WeekBest;
