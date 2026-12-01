import { Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import { InstallProvider } from "./context/InstallContext.jsx";
import { ThemeProvider } from "./context/ThemeContext.jsx";
import { DataProvider } from "./lib/store.jsx";
import { ToastProvider } from "./components/Toast.jsx";
import SyncToasts from "./components/SyncToasts.jsx";
import Nav from "./components/Nav.jsx";
import OfflineBanner from "./components/OfflineBanner.jsx";
import InstallAppModal from "./components/InstallAppModal.jsx";
import { PageSkeleton } from "./components/Skeleton.jsx";
import Landing from "./pages/Landing.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Transactions from "./pages/Transactions.jsx";
import Business from "./pages/Business.jsx";
import CustomerProfile from "./pages/CustomerProfile.jsx";
import Budgets from "./pages/Budgets.jsx";
import Savings from "./pages/Savings.jsx";
import Reports from "./pages/Reports.jsx";
import Coach from "./pages/Coach.jsx";
import Categories from "./pages/Categories.jsx";
import Settings from "./pages/Settings.jsx";
import Admin from "./pages/Admin.jsx";

function AuthenticatedGate() {
  const { user, authReady } = useAuth();
  const location = useLocation();

  if (!authReady) return <PageSkeleton />;
  if (!user) {
    if (location.pathname === "/") return <Landing />;
    return <Navigate to="/login" replace />;
  }

  return (
    <DataProvider>
      <Nav />
      <OfflineBanner />
      <SyncToasts />
      <main className="app-main"><Outlet /></main>
      <footer className="app-footer">
        <div className="app-footer__inner">
          <div className="app-footer__brand">
            <strong>Datamesolution Finance</strong>
            <span>A product of Datamesolution Technologies</span>
          </div>
          <nav className="app-footer__links" aria-label="Footer">
            <Link to="/reports">Reports</Link>
            <Link to="/coach">AI Coach</Link>
            <Link to="/settings">Settings</Link>
            {user?.role === "admin" && <Link to="/admin">Admin</Link>}
            <a href="https://datamesolution.ng" target="_blank" rel="noopener noreferrer">datamesolution.ng</a>
          </nav>
        </div>
      </footer>
    </DataProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <InstallProvider>
        <AuthProvider>
          <ToastProvider>
            <div className="app-shell">
              <Routes>
                <Route path="/landing" element={<Landing />} />
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route element={<AuthenticatedGate />}>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/transactions" element={<Transactions />} />
                  <Route path="/business" element={<Business />} />
                  <Route path="/business/:businessId/customers/:customerId" element={<CustomerProfile />} />
                  <Route path="/budgets" element={<Budgets />} />
                  <Route path="/savings" element={<Savings />} />
                  <Route path="/reports" element={<Reports />} />
                  <Route path="/coach" element={<Coach />} />
                  <Route path="/categories" element={<Categories />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/admin" element={<Admin />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              <InstallAppModal />
            </div>
          </ToastProvider>
        </AuthProvider>
      </InstallProvider>
    </ThemeProvider>
  );
}
