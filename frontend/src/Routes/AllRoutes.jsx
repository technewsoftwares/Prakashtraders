
import {
  Routes,
  Route,
} from "react-router-dom";

// ==========================================
// PUBLIC PAGES
// ==========================================

import Home from "../pages/Home";
import About from "../pages/About";

// ==========================================
// PRODUCT PAGES
// ==========================================

import SingleItem from "../Components/SingleItem";
import ProductList from "../Components/ProductList";
import BrandProducts from "../Components/BrandProducts";
import CategoryProducts from "../Components/CategoryProducts";

// ==========================================
// CUSTOMER AUTHENTICATION
// ==========================================

import PrivateRoute from "./PrivateRoute";

import Login from "../Components/auth/Login";

import Profile from "../Components/auth/Profile";

import UserAddress from "../Components/auth/UserAddress";

import AddAddress from "../Components/auth/AddAddress";

// ==========================================
// CUSTOMER SHOPPING
// ==========================================

import MyOrders from "../pages/MyOrders";
import TrackOrder from "../pages/TrackOrder";

import Wishlist from "../pages/Wishlist";
import Cart from "../pages/Cart";

// ==========================================
// PAYMENT
// ==========================================

import Payment from "../Components/Payment";
import Success from "../pages/Success";
import PaymentFailed from "../pages/PaymentFailed";

// ==========================================
// ADMINISTRATOR
// ==========================================

import AdminLogin from "../Components/auth/AdminLogin";

import AdminProtectedRoute from "./AdminProtectedRoute";

import Dashboard from "../Components/AdminDashboard";

// ==========================================
// INFORMATION PAGES
// ==========================================

import Contact from "../pages/info/Contact";
import BuyingGuide from "../pages/info/BuyingGuide";
import ReturnPolicy from "../pages/info/ReturnPolicy";
import Careers from "../pages/info/Careers";
import Blog from "../pages/info/Blog";
import Terms from "../pages/info/Terms";
import Privacy from "../pages/info/TermsAndConditions";
import Shipping from "../pages/info/ShippingDelivery";
import Disclaimer from "../pages/info/Disclaimer";

// ==========================================
// APPLICATION ROUTES
// ==========================================

const AllRoutes = () => {

  return (

    <Routes>

      {/* ================================== */}
      {/* PUBLIC ROUTES                      */}
      {/* ================================== */}

      <Route
        path="/"
        element={<Home />}
      />

      <Route
        path="/login"
        element={<Login />}
      />

      <Route
        path="/about"
        element={<About />}
      />

      <Route
        path="/productlist"
        element={<ProductList />}
      />

      {/* ================================== */}
      {/* PRODUCT ROUTES                     */}
      {/* ================================== */}

      <Route
        path="/product/:id"
        element={<SingleItem />}
      />

      <Route
        path="/brand/:brandName"
        element={<BrandProducts />}
      />

      <Route
        path="/products/:category"
        element={<CategoryProducts />}
      />

      {/* ================================== */}
      {/* CUSTOMER PROTECTED ROUTES          */}
      {/* ================================== */}

      <Route
        path="/profile"
        element={
          <PrivateRoute>
            <Profile />
          </PrivateRoute>
        }
      />

      <Route
        path="/address"
        element={
          <PrivateRoute>
            <UserAddress />
          </PrivateRoute>
        }
      />

      <Route
        path="/add-address"
        element={
          <PrivateRoute>
            <AddAddress />
          </PrivateRoute>
        }
      />

      <Route
        path="/cart"
        element={
          <PrivateRoute>
            <Cart />
          </PrivateRoute>
        }
      />

      <Route
        path="/wishlist"
        element={
          <PrivateRoute>
            <Wishlist />
          </PrivateRoute>
        }
      />

      <Route
        path="/orders"
        element={
          <PrivateRoute>
            <MyOrders />
          </PrivateRoute>
        }
      />

      <Route
        path="/track-order/:order_id"
        element={
          <PrivateRoute>
            <TrackOrder />
          </PrivateRoute>
        }
      />

      {/* ================================== */}
      {/* CUSTOMER PAYMENT ROUTES            */}
      {/* ================================== */}

      <Route
        path="/payment"
        element={
          <PrivateRoute>
            <Payment />
          </PrivateRoute>
        }
      />

      <Route
        path="/success"
        element={
          <PrivateRoute>
            <Success />
          </PrivateRoute>
        }
      />

      <Route
        path="/payment-failed"
        element={<PaymentFailed />}
      />

      {/* ================================== */}
      {/* ADMINISTRATOR ROUTES               */}
      {/* ================================== */}

      <Route
        path="/admin-login"
        element={<AdminLogin />}
      />

      <Route
        path="/dashboard"
        element={
          <AdminProtectedRoute>
            <Dashboard />
          </AdminProtectedRoute>
        }
      />

      {/* ================================== */}
      {/* INFORMATION ROUTES                 */}
      {/* ================================== */}

      <Route
        path="/contact"
        element={<Contact />}
      />

      <Route
        path="/buying-guide"
        element={<BuyingGuide />}
      />

      <Route
        path="/return-policy"
        element={<ReturnPolicy />}
      />

      <Route
        path="/careers"
        element={<Careers />}
      />

      <Route
        path="/blog"
        element={<Blog />}
      />

      <Route
        path="/Terms"
        element={<Terms />}
      />

      <Route
        path="/TermsAndConditions"
        element={<Privacy />}
      />

      <Route
        path="/ShippingDelivery"
        element={<Shipping />}
      />

      <Route
        path="/Disclaimer"
        element={<Disclaimer />}
      />

    </Routes>

  );

};

export default AllRoutes;
