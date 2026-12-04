import { lazy } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { StoreLayout } from '@/components/layout/StoreLayout';
import { RequireAuth, RequireStaff } from '@/components/shared/Guards';
import Home from '@/routes/Home';
import NotFound from '@/routes/NotFound';

// Code-split everything that isn't the landing page.
const Shop = lazy(() => import('@/routes/Shop'));
const Sitemap = lazy(() => import('@/routes/Sitemap'));
const ProductPage = lazy(() => import('@/routes/ProductPage'));
const Compare = lazy(() => import('@/routes/Compare'));
const Cart = lazy(() => import('@/routes/Cart'));
const Checkout = lazy(() => import('@/routes/Checkout'));
const OrderPage = lazy(() => import('@/routes/Order'));
const Contact = lazy(() => import('@/routes/Info').then((m) => ({ default: m.Contact })));
const Faq = lazy(() => import('@/routes/Info').then((m) => ({ default: m.Faq })));
const CmsPage = lazy(() => import('@/routes/Info').then((m) => ({ default: m.CmsPage })));
const Unsubscribe = lazy(() => import('@/routes/Info').then((m) => ({ default: m.Unsubscribe })));
const AccountReviews = lazy(() => import('@/routes/account/AccountEngage').then((m) => ({ default: m.AccountReviews })));
const AccountSupport = lazy(() => import('@/routes/account/AccountEngage').then((m) => ({ default: m.AccountSupport })));
const AccountSupportThread = lazy(() => import('@/routes/account/AccountEngage').then((m) => ({ default: m.AccountSupportThread })));
const AccountDownloads = lazy(() => import('@/routes/account/AccountEngage').then((m) => ({ default: m.AccountDownloads })));
const AccountOrders = lazy(() => import('@/routes/account/AccountShop').then((m) => ({ default: m.AccountOrders })));
const AccountWishlist = lazy(() => import('@/routes/account/AccountShop').then((m) => ({ default: m.AccountWishlist })));
const AccountAddresses = lazy(() => import('@/routes/account/AccountShop').then((m) => ({ default: m.AccountAddresses })));
const Login = lazy(() => import('@/routes/auth/Login'));
const Register = lazy(() => import('@/routes/auth/Register'));
const ForgotPassword = lazy(() => import('@/routes/auth/PasswordRecovery').then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('@/routes/auth/PasswordRecovery').then((m) => ({ default: m.ResetPassword })));
const VerifyEmail = lazy(() => import('@/routes/auth/PasswordRecovery').then((m) => ({ default: m.VerifyEmail })));
const AccountLayout = lazy(() => import('@/routes/account/Account').then((m) => ({ default: m.AccountLayout })));
const AccountOverview = lazy(() => import('@/routes/account/Account').then((m) => ({ default: m.AccountOverview })));
const AccountProfile = lazy(() => import('@/routes/account/Account').then((m) => ({ default: m.AccountProfile })));
const AccountSecurity = lazy(() => import('@/routes/account/Account').then((m) => ({ default: m.AccountSecurity })));
const AdminLayout = lazy(() => import('@/routes/admin/Admin').then((m) => ({ default: m.AdminLayout })));
const AdminDashboard = lazy(() => import('@/routes/admin/Dashboard'));
const AdminProducts = lazy(() => import('@/routes/admin/Products'));
const AdminProductEditor = lazy(() => import('@/routes/admin/ProductEditor'));
const AdminCategories = lazy(() => import('@/routes/admin/Categories').then((m) => ({ default: m.Categories })));
const AdminBrands = lazy(() => import('@/routes/admin/Categories').then((m) => ({ default: m.Brands })));
const AdminInventory = lazy(() => import('@/routes/admin/Inventory'));
const AdminCustomers = lazy(() => import('@/routes/admin/People').then((m) => ({ default: m.Customers })));
const AdminStaff = lazy(() => import('@/routes/admin/People').then((m) => ({ default: m.Staff })));
const AdminSettings = lazy(() => import('@/routes/admin/Settings').then((m) => ({ default: m.Settings })));
const AdminDelivery = lazy(() => import('@/routes/admin/Settings').then((m) => ({ default: m.Delivery })));
const AdminMarketing = lazy(() => import('@/routes/admin/Marketing').then((m) => ({ default: m.Marketing })));
const AdminNewsletter = lazy(() => import('@/routes/admin/Marketing').then((m) => ({ default: m.Newsletter })));
const AdminReviews = lazy(() => import('@/routes/admin/Content').then((m) => ({ default: m.Reviews })));
const AdminSupport = lazy(() => import('@/routes/admin/Content').then((m) => ({ default: m.Support })));
const AdminFaq = lazy(() => import('@/routes/admin/Content').then((m) => ({ default: m.FaqAdmin })));
const AdminPages = lazy(() => import('@/routes/admin/Content').then((m) => ({ default: m.Pages })));
const AdminDigital = lazy(() => import('@/routes/admin/Content').then((m) => ({ default: m.Digital })));
const AdminReports = lazy(() => import('@/routes/admin/Reports'));
const AdminOrders = lazy(() => import('@/routes/admin/Orders').then((m) => ({ default: m.Orders })));
const AdminOrderDetail = lazy(() => import('@/routes/admin/Orders').then((m) => ({ default: m.OrderDetail })));
const AdminRoles = lazy(() => import('@/routes/admin/Admin').then((m) => ({ default: m.AdminRoles })));
const AdminAuditLog = lazy(() => import('@/routes/admin/Admin').then((m) => ({ default: m.AdminAuditLog })));

const router = createBrowserRouter([
  {
    element: <StoreLayout />,
    children: [
      { index: true, element: <Home /> },
      { path: 'shop', element: <Shop mode="shop" key="shop" /> },
      { path: 'search', element: <Shop mode="search" key="search" /> },
      { path: 'category/:slug', element: <Shop mode="category" key="category" /> },
      { path: 'product/:slug', element: <ProductPage /> },
      { path: 'compare', element: <Compare /> },
      { path: 'cart', element: <Cart /> },
      { path: 'checkout', element: <Checkout /> },
      { path: 'order/:orderNumber', element: <OrderPage /> },
      { path: 'contact', element: <Contact /> },
      { path: 'faq', element: <Faq /> },
      { path: 'sitemap', element: <Sitemap /> },
      { path: 'pages/:slug', element: <CmsPage /> },
      { path: 'newsletter/unsubscribe', element: <Unsubscribe /> },
      { path: 'login', element: <Login /> },
      { path: 'register', element: <Register /> },
      { path: 'forgot-password', element: <ForgotPassword /> },
      { path: 'reset-password', element: <ResetPassword /> },
      { path: 'verify-email', element: <VerifyEmail /> },
      {
        path: 'account',
        element: (
          <RequireAuth>
            <AccountLayout />
          </RequireAuth>
        ),
        children: [
          { index: true, element: <AccountOverview /> },
          { path: 'orders', element: <AccountOrders /> },
          { path: 'wishlist', element: <AccountWishlist /> },
          { path: 'addresses', element: <AccountAddresses /> },
          { path: 'downloads', element: <AccountDownloads /> },
          { path: 'reviews', element: <AccountReviews /> },
          { path: 'support', element: <AccountSupport /> },
          { path: 'support/:id', element: <AccountSupportThread /> },
          { path: 'profile', element: <AccountProfile /> },
          { path: 'security', element: <AccountSecurity /> },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
  {
    path: 'admin',
    element: (
      <RequireStaff>
        <AdminLayout />
      </RequireStaff>
    ),
    children: [
      { index: true, element: <AdminDashboard /> },
      { path: 'orders', element: <AdminOrders /> },
      { path: 'orders/:id', element: <AdminOrderDetail /> },
      { path: 'products', element: <AdminProducts /> },
      { path: 'products/:id', element: <AdminProductEditor key="edit" /> },
      { path: 'categories', element: <AdminCategories /> },
      { path: 'brands', element: <AdminBrands /> },
      { path: 'inventory', element: <AdminInventory /> },
      { path: 'customers', element: <AdminCustomers /> },
      { path: 'staff', element: <AdminStaff /> },
      { path: 'delivery', element: <AdminDelivery /> },
      { path: 'settings', element: <AdminSettings /> },
      { path: 'marketing', element: <AdminMarketing /> },
      { path: 'newsletter', element: <AdminNewsletter /> },
      { path: 'reviews', element: <AdminReviews /> },
      { path: 'support', element: <AdminSupport /> },
      { path: 'faq', element: <AdminFaq /> },
      { path: 'pages', element: <AdminPages /> },
      { path: 'digital', element: <AdminDigital /> },
      { path: 'reports', element: <AdminReports /> },
      { path: 'roles', element: <AdminRoles /> },
      { path: 'audit-log', element: <AdminAuditLog /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
