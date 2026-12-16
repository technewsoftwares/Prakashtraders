
import {
  IoMenuOutline,
  IoCloseOutline,
} from "react-icons/io5";

import {
  FaRegUserCircle,
  FaRegHeart,
  FaChevronRight,
  FaShoppingCart,
  FaUser,
  FaInfoCircle,
} from "react-icons/fa";

import { FaRegAddressBook } from "react-icons/fa6";
import { LuCodesandbox } from "react-icons/lu";
import { RiCustomerService2Line } from "react-icons/ri";
import { AiOutlineLogout, AiOutlineLogin } from "react-icons/ai";
import { CiSearch } from "react-icons/ci";

import {
  useContext,
  useEffect,
  useState,
} from "react";

import {
  useNavigate,
  useLocation,
  Link,
} from "react-router-dom";

import { ShopContext } from "../../Context/Context";

import { publicAxios } from "../../auth/apiClients";

import Account from "../auth/Account";
import SearchBar from "./SearchBar";

import logo from "../../assets/images/logo.png";

// ==========================================
// BRANDS
// ==========================================

const brands = [
  "Atomberg",
  "Blue Star",
  "Bosch",
  "Butterfly",
  "Crompton",
  "Daikin",
  "Dell",
  "Haier",
  "Havells",
  "HP",
  "IFB",
  "LG",
  "Milton",
  "O'General",
  "Oppo",
  "Philips",
  "Pigeon",
  "Preethi",
  "Prestige",
  "Samsung",
  "Sony",
  "Sujata",
  "TCL",
  "Usha",
  "V-Guard",
  "Vivo",
  "Whirlpool",
  "Zebronics",
];

// ==========================================
// PRODUCT CATEGORIES
// ==========================================

const categories = [
  {
    name: "Home Appliances",
    sub: [
      "Refrigerators",
      "Washing Machines",
      "Vacuum Cleaners",
      "Air Conditioners",
      "Air Coolers",
      "Water Heaters",
      "Solar Water Heaters",
      "Room Heaters",
      "Electric Kettles",
      "Sofas",
    ],
  },
  {
    name: "Kitchen Appliances",
    sub: [
      "Mixer Grinders",
      "Wet Grinders",
      "Induction Stoves",
      "Gas Stoves",
      "Water Purifiers",
      "Blenders",
      "Water Bottles",
      "Flasks",
      "Tawas",
      "Appachetties",
      "Cookers",
      "Electric Cookers",
    ],
  },
  {
    name: "Furniture",
    sub: [
      "Sofas",
      "Corner Sofas",
      "Recliners",
      "Centre Tables",
      "Dining Tables",
      "Chairs",
      "Cots",
      "Mattresses",
      "Ottomans",
      "Pillows",
      "Bed Sheets",
      "Office Tables",
      "Office Chairs",
      "Executive Chairs",
      "Plastic Chairs",
      "Dressing Tables",
      "Metal Wardrobes",
      "Wooden Wardrobes",
    ],
  },
  {
    name: "Digital Products",
    sub: [
      "Mobiles",
      "Laptops",
      "Tabs",
      "Television",
    ],
  },
];

const getCategoryLink = (subCategory) => {

  const slug = subCategory
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/'/g, "");

  return `/products/${slug}`;

};

// ==========================================
// NAVBAR COMPONENT
// ==========================================

const Navbar = () => {

  // ========================================
  // CUSTOMER AUTHENTICATION ONLY
  // ========================================

  const {
    isCustomerAuth,
    customerSessionId,
    customerLogout,
    cartItems = [],
    wishlistItems = [],
  } = useContext(ShopContext);

  const navigate = useNavigate();

  const location = useLocation();

  // ========================================
  // NAVBAR STATE
  // ========================================

  const [isOpen, setIsOpen] = useState(false);

  const [
    showProfileMenu,
    setShowProfileMenu,
  ] = useState(false);

  const [
    showPopup,
    setShowPopup,
  ] = useState(false);

  const [query, setQuery] = useState("");

  const [
    searchWindow,
    setSearchWindow,
  ] = useState(false);

  const [data, setData] = useState(null);

  const [
    mobileSearchOpen,
    setMobileSearchOpen,
  ] = useState(false);

  const [
    openCategory,
    setOpenCategory,
  ] = useState(null);

  const [
    pendingRoute,
    setPendingRoute,
  ] = useState(null);

  // ========================================
  // STYLING
  // ========================================

  const menuLinkStyle =
    "text-sm font-bold tracking-wide";

  const subMenuLinkStyle =
    "text-sm font-medium text-gray-400 hover:text-white transition-colors";

  // ========================================
  // CUSTOMER ACCOUNT MENU
  // ========================================

  const dataForSidebar = [
    {
      icon: <FaRegUserCircle className="w-5 h-5" />,
      name: "My Profile",
      link: "/profile",
      protected: true,
    },
    {
      icon: <FaRegAddressBook className="w-5 h-5" />,
      name: "My Address",
      link: "/address",
      protected: true,
    },
    {
      icon: <LuCodesandbox className="w-5 h-5" />,
      name: "My Orders",
      link: "/orders",
      protected: true,
    },
    {
      icon: <FaRegHeart className="w-5 h-5" />,
      name: "My Wishlist",
      link: "/wishlist",
      protected: true,
    },
    {
      icon: <RiCustomerService2Line className="w-5 h-5" />,
      name: "Support Center",
      link: "tel:+919663418188",
      protected: false,
    },
  ];

  // ========================================
  // CLOSE MENUS WHEN ROUTE CHANGES
  // ========================================

  useEffect(() => {

    setShowProfileMenu(false);
    setIsOpen(false);
    setOpenCategory(null);
    setMobileSearchOpen(false);
    setSearchWindow(false);

  }, [location.pathname]);

  // ========================================
  // FURNITURE CATEGORY
  // ========================================

  useEffect(() => {

    if (
      location.pathname === "/products/furnitures"
    ) {

      setIsOpen(true);
      setOpenCategory("Furniture");

    }

  }, [location.pathname]);

  // ========================================
  // CUSTOMER SESSION CHANGE
  // ========================================

  useEffect(() => {

    setShowProfileMenu(false);

  }, [customerSessionId]);

  // ========================================
  // CUSTOMER PROTECTED NAVIGATION
  // ========================================

  const openCustomerPage = (path) => {

    setShowProfileMenu(false);

    if (!isCustomerAuth) {

      setPendingRoute(path);
      setShowPopup(true);

      return;

    }

    navigate(path);

  };

  // ========================================
  // CUSTOMER LOGIN SUCCESS
  // ========================================

  const handleLoginSuccess = () => {

    setShowPopup(false);
    setShowProfileMenu(false);

    if (pendingRoute) {
      navigate(pendingRoute);
    }

    setPendingRoute(null);

  };

  // ========================================
  // CLOSE CUSTOMER LOGIN POPUP
  // ========================================

  const handleCloseLogin = () => {

    setShowPopup(false);
    setPendingRoute(null);

  };

  // ========================================
  // CUSTOMER LOGOUT ONLY
  // ========================================

  const handleLogout = () => {

    customerLogout();

    setShowPopup(false);
    setShowProfileMenu(false);
    setPendingRoute(null);

    navigate("/", {
      replace: true,
    });

  };

  // ========================================
  // PUBLIC PRODUCT SEARCH
  // ========================================

  useEffect(() => {

    const trimmedQuery = query.trim();

    if (!trimmedQuery) {

      setData(null);
      setSearchWindow(false);

      return;

    }

    let active = true;

    const controller = new AbortController();

    const delay = setTimeout(async () => {

      try {

        const response = await publicAxios.get(
          "/api/products",
          {
            params: {
              q: trimmedQuery,
            },

            signal: controller.signal,
          }
        );

        if (!active) return;

        const results =
          response.data?.product ??
          response.data?.results ??
          response.data;

        setData(
          Array.isArray(results)
            ? results
            : []
        );

      } catch (error) {

        if (
          !active ||
          controller.signal.aborted
        ) {
          return;
        }

        console.error(
          "Search API error:",
          error.message
        );

        setData([]);

      }

    }, 500);

    return () => {

      active = false;

      clearTimeout(delay);

      controller.abort();

    };

  }, [query]);

  // ========================================
  // SEARCH INPUT
  // ========================================

  const handleSearch = (value) => {

    const searchValue =
      typeof value === "string"
        ? value
        : value?.target?.value || "";

    setQuery(searchValue);

    setSearchWindow(
      Boolean(searchValue.trim())
    );

  };

  // ========================================
  // SEARCH PRODUCT SELECTION
  // ========================================

  const handleSelectProduct = (id) => {

    setSearchWindow(false);
    setMobileSearchOpen(false);
    setQuery("");
    setData(null);

    navigate(`/product/${id}`);

  };

  // ========================================
  // SEARCH RESULTS
  // ========================================

  const renderSearchResults = () => {

    if (!searchWindow) return null;

    return (

      <div className="absolute top-full left-0 bg-white text-black w-full z-50 shadow-xl max-h-[400px] overflow-y-auto rounded-b-lg">

        {data === null ? (

          <p className="p-4 text-center text-sm">
            Searching products...
          </p>

        ) : data.length > 0 ? (

          data.map((product) => (

            <button
              key={product.id}
              type="button"
              onClick={() =>
                handleSelectProduct(product.id)
              }
              className="w-full text-left p-4 border-b border-gray-200 hover:bg-gray-100"
            >

              <p className="font-semibold text-sm">
                {product.name}
              </p>

              {product.price != null && (

                <p className="text-emerald-700 text-sm mt-1">
                  ₹{Number(product.price).toLocaleString("en-IN")}
                </p>

              )}

            </button>

          ))

        ) : (

          <p className="p-4 text-center text-sm">
            No results found
          </p>

        )}

      </div>

    );

  };

  // ========================================
  // CART COUNT
  // ========================================

  const cartCount = cartItems.reduce(
    (total, item) =>
      total + (Number(item.quantity) || 1),
    0
  );

  // ========================================
  // NAVBAR UI
  // ========================================

  return (

    <>

      <header className="fixed top-0 left-0 w-full bg-black text-white z-50 shadow-lg">

        <nav className="max-w-[1600px] mx-auto h-[72px] px-4 md:px-8 flex items-center justify-between">

          {/* LEFT SECTION */}

          <div className="flex items-center gap-4">

            {/* MENU BUTTON */}

            <button
              type="button"
              aria-label="Open product menu"
              aria-expanded={isOpen}
              onClick={() => {

                setIsOpen(!isOpen);
                setShowProfileMenu(false);

              }}
              className="hover:text-teal-400 transition-colors"
            >

              {isOpen ? (

                <IoCloseOutline className="w-8 h-8" />

              ) : (

                <IoMenuOutline className="w-8 h-8" />

              )}

            </button>

            {/* WEBSITE LOGO */}

            <Link
              to="/"
              onClick={() => setIsOpen(false)}
            >

              <img
                src={logo}
                alt="Prakash Traders"
                className="h-10 md:h-12 w-auto object-contain"
              />

            </Link>

            {/* PRODUCT SIDEBAR */}

            {isOpen && (

              <div className="fixed top-[72px] left-0 w-[300px] sm:w-[340px] max-w-full h-[calc(100dvh-72px)] bg-[#111] text-white z-50 shadow-2xl border-r border-gray-800 flex flex-col">

                <div className="overflow-y-auto flex-1">

                  {/* MENU HEADER */}

                  <div className="px-6 py-5 border-b border-gray-800 flex justify-between items-center">

                    <h2 className="text-lg font-bold">
                      Shop by Menu
                    </h2>

                    <button
                      type="button"
                      aria-label="Close product menu"
                      onClick={() => setIsOpen(false)}
                    >

                      <IoCloseOutline className="w-6 h-6" />

                    </button>

                  </div>

                  <div className="p-2">

                    {/* ALL PRODUCTS */}

                    <Link
                      to="/productlist"
                      onClick={() => setIsOpen(false)}
                      className="flex justify-between items-center px-4 py-3 hover:bg-emerald-400 hover:text-black rounded-md"
                    >

                      <span className={menuLinkStyle}>
                        All Products
                      </span>

                      <FaChevronRight className="w-3 h-3" />

                    </Link>

                    {/* TOP BRANDS */}

                    <div className="border-b border-gray-800">

                      <button
                        type="button"
                        onClick={() =>
                          setOpenCategory(
                            openCategory === "Top Brands"
                              ? null
                              : "Top Brands"
                          )
                        }
                        className="w-full flex justify-between items-center px-4 py-3 hover:text-black hover:bg-emerald-400 rounded-md transition-all"
                      >

                        <span className={menuLinkStyle}>
                          Top Brands
                        </span>

                        <FaChevronRight
                          className={`w-3 h-3 transition-transform ${
                            openCategory === "Top Brands"
                              ? "rotate-90"
                              : ""
                          }`}
                        />

                      </button>

                      {openCategory === "Top Brands" && (

                        <div className="grid grid-cols-2 gap-2 p-3">

                          {brands.map((brand) => (

                            <Link
                              key={brand}
                              to={`/brand/${encodeURIComponent(brand)}`}
                              onClick={() => {

                                setIsOpen(false);
                                setOpenCategory(null);

                              }}
                              className={`px-2 py-1 rounded hover:bg-gray-800 ${subMenuLinkStyle}`}
                            >

                              {brand}

                            </Link>

                          ))}

                        </div>

                      )}

                    </div>

                    {/* CORPORATE GIFTING */}

                    <div className="border-b border-gray-800">

                      <Link
                        to="/#corporate-gifting"
                        onClick={() => {

                          setIsOpen(false);
                          setOpenCategory(null);

                        }}
                        className="w-full flex justify-between items-center px-4 py-3 hover:text-black hover:bg-emerald-400 rounded-md transition-all"
                      >

                        <span className={menuLinkStyle}>
                          Corporate Gifting
                        </span>

                        <FaChevronRight className="w-3 h-3 text-gray-500" />

                      </Link>

                    </div>

                  </div>

                  {/* CATEGORY HEADER */}

                  <div className="bg-gray-900/50 px-6 py-3 border-y border-gray-800">

                    <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest">
                      Shop by Category
                    </h3>

                  </div>

                  {/* PRODUCT CATEGORIES */}

                  <div className="p-2">

                    {categories.map((cat) => (

                      <div
                        key={cat.name}
                        className="border-b border-gray-800 last:border-0"
                      >

                        <button
                          type="button"
                          onClick={() =>
                            setOpenCategory(
                              openCategory === cat.name
                                ? null
                                : cat.name
                            )
                          }
                          className={`w-full flex justify-between items-center px-4 py-3 hover:text-black hover:bg-emerald-400 rounded-md transition-all ${
                            openCategory === cat.name
                              ? "text-teal-400"
                              : ""
                          }`}
                        >

                          <span className={menuLinkStyle}>
                            {cat.name}
                          </span>

                          <FaChevronRight
                            className={`w-3 h-3 transition-transform duration-300 ${
                              openCategory === cat.name
                                ? "rotate-90 text-teal-400"
                                : "text-gray-500"
                            }`}
                          />

                        </button>

                        {openCategory === cat.name && (

                          <div className="bg-black/40 mx-2 mb-2 rounded-md overflow-hidden py-2">

                            {cat.sub.map((sub) => (

                              <Link
                                key={sub}
                                to={getCategoryLink(sub)}
                                onClick={() => {

                                  setIsOpen(false);
                                  setOpenCategory(null);

                                }}
                                className={`block px-8 py-2 hover:bg-gray-800 ${subMenuLinkStyle}`}
                              >

                                {sub}

                              </Link>

                            ))}

                          </div>

                        )}

                      </div>

                    ))}

                  </div>

                </div>

                <div className="border-t border-gray-800 p-4 bg-black">

                  <p className="text-[10px] text-center text-gray-500 font-bold uppercase">
                    © PRAKASH TRADERS
                  </p>

                </div>

              </div>

            )}

          </div>

          {/* DESKTOP SEARCH */}

          <div className="hidden md:flex flex-1 mx-12 relative">

            <SearchBar
              handleSearch={handleSearch}
              window={searchWindow}
              data={data}
            />

            {renderSearchResults()}

          </div>

          {/* RIGHT SECTION */}

          <div className="flex items-center gap-3 md:gap-6">

            {/* MOBILE SEARCH */}

            <button
              type="button"
              aria-label="Search products"
              className="md:hidden"
              onClick={() =>
                setMobileSearchOpen(!mobileSearchOpen)
              }
            >

              <CiSearch className="w-7 h-7" />

            </button>

            {/* CUSTOMER WISHLIST */}

            <button
              type="button"
              aria-label="My wishlist"
              onClick={() =>
                openCustomerPage("/wishlist")
              }
              className="relative hover:text-teal-400 transition-colors"
            >

              <FaRegHeart className="w-5 h-5" />

              {isCustomerAuth &&
                wishlistItems.length > 0 && (

                <span className="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-bold min-w-4 h-4 px-1 flex items-center justify-center rounded-full">

                  {wishlistItems.length}

                </span>

              )}

            </button>

            {/* CUSTOMER PROFILE */}

            <div className="relative py-2">

              <button
                type="button"
                aria-label="Customer account menu"
                aria-expanded={showProfileMenu}
                onClick={() => {

                  setShowProfileMenu(!showProfileMenu);
                  setIsOpen(false);

                }}
                className="hover:text-teal-400"
              >

                <FaUser className="w-5 h-5" />

              </button>

              {showProfileMenu && (

                <div className="absolute right-0 top-full bg-[#1a1a1a] p-2 w-64 z-50 shadow-2xl border border-gray-700 rounded-md">

                  {dataForSidebar.map((item) => {

                    if (item.link.startsWith("tel:")) {

                      return (

                        <a
                          key={item.name}
                          href={item.link}
                          onClick={() =>
                            setShowProfileMenu(false)
                          }
                          className="flex items-center gap-4 p-3 hover:bg-gray-800 rounded-md transition-all text-sm"
                        >

                          {item.icon}
                          {item.name}

                        </a>

                      );

                    }

                    return (

                      <button
                        key={item.name}
                        type="button"
                        onClick={() =>
                          openCustomerPage(item.link)
                        }
                        className="flex items-center gap-4 p-3 w-full text-left hover:bg-gray-800 rounded-md transition-all text-sm"
                      >

                        {item.icon}
                        {item.name}

                      </button>

                    );

                  })}

                  <hr className="border-gray-700 my-2" />

                  {/* CUSTOMER AUTHENTICATION ONLY */}

                  {isCustomerAuth ? (

                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex items-center gap-3 w-full p-3 hover:bg-red-900/20 text-red-400 text-sm"
                    >

                      <AiOutlineLogout />

                      Logout

                    </button>

                  ) : (

                    <button
                      type="button"
                      onClick={() => {

                        setPendingRoute(null);
                        setShowProfileMenu(false);
                        setShowPopup(true);

                      }}
                      className="flex items-center gap-3 w-full p-3 hover:bg-teal-900/20 text-teal-400 text-sm font-semibold"
                    >

                      <AiOutlineLogin />

                      User Login

                    </button>

                  )}

                </div>

              )}

            </div>

            {/* CUSTOMER CART */}

            <button
              type="button"
              aria-label="Shopping cart"
              onClick={() =>
                openCustomerPage("/cart")
              }
              className="relative hover:text-teal-400 transition-colors"
            >

              <FaShoppingCart className="w-5 h-5" />

              {isCustomerAuth && cartCount > 0 && (

                <span className="absolute -top-2 -right-2 bg-emerald-500 text-white text-[10px] font-bold min-w-4 h-4 px-1 flex items-center justify-center rounded-full">

                  {cartCount}

                </span>

              )}

            </button>

            {/* ABOUT */}

            <Link
              to="/about"
              className="hover:text-teal-400 transition-colors flex items-center gap-1"
            >

              <FaInfoCircle className="w-5 h-5" />

              <span className="hidden md:block text-sm font-bold">
                About
              </span>

            </Link>

          </div>

        </nav>

      </header>

      {/* MOBILE SEARCH BAR */}

      {mobileSearchOpen && (

        <div className="md:hidden fixed top-[72px] left-0 w-full p-4 bg-black z-40 border-b border-gray-800">

          <div className="relative">

            <SearchBar
              autoFocus
              handleSearch={handleSearch}
              window={searchWindow}
              data={data}
            />

            {renderSearchResults()}

          </div>

        </div>

      )}

      {/* CUSTOMER LOGIN POPUP */}

      {showPopup && (

        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex justify-center items-center px-4">

          <Account
            onClose={handleCloseLogin}
            onSuccess={handleLoginSuccess}
          />

        </div>

      )}

      {/* FIXED HEADER SPACING */}

      <div className="pt-[72px]" />

      {/* SIDEBAR OVERLAY */}

      {isOpen && (

        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-[2px] z-40"
          onClick={() => setIsOpen(false)}
        />

      )}

    </>

  );

};

export default Navbar;
