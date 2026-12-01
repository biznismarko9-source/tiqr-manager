import { useEffect, type ReactNode } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import Layout from "./components/Layout";
import { ToastProvider } from "./lib/toast";
import { AuthProvider, useAuth } from "./lib/auth";
import { useTheme } from "./lib/theme";
import Welcome from "./pages/Welcome";
import ResetPassword from "./pages/ResetPassword";
import PendingApproval from "./pages/PendingApproval";
import DatabaseError from "./pages/DatabaseError";
import Dashboard from "./pages/Dashboard";
import Events from "./pages/Events";
import EventDetail from "./pages/EventDetail";
import Orders from "./pages/Orders";
import OrderDetail from "./pages/OrderDetail";
import Sales from "./pages/Sales";
import SaleDetail from "./pages/SaleDetail";
import PullDetail from "./pages/PullDetail";
import Pulls from "./pages/Pulls";
import Finance from "./pages/Finance";
import Notes from "./pages/Notes";
import MailIntelligence from "./pages/MailIntelligence";
import ScrapeCodes from "./pages/ScrapeCodes";
import Settings from "./pages/Settings";
import { quietly } from "./lib/diagnostics";
import { ErrorBoundary } from "./components/ErrorBoundary";

/** 2.39.0: `/tickets` was the Inventory list. Orders and Inventory were two
 *  lists over the same rows, so marko asked for one screen, keeping the name
 *  Inventory - and `/orders` is the one that survives. This keeps every old
 *  deep link working, **query string and all**: EventDetail hands off a
 *  `?code=<ticket code>` here, and Orders' own search resolves it because
 *  `orders.rs` matches ticket codes as well as order codes (its BUG #5 test).
 *
 *  `pages/Tickets.tsx` is NOT deleted - SaleDetail and OrderDetail import
 *  `DELIVERY_STATUS_OPTIONS`/`RESALE_STATUS_OPTIONS`/`TicketEditModal` from
 *  it. Only its route and its nav entry are gone. */
function TicketsRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: "/orders", search: location.search }} replace />;
}

// 2.0.44: gates the whole app behind sign-in (see Welcome.tsx + lib/auth.tsx)
// - anything not logged in gets sent to /welcome instead, no matter what
// path it was actually headed to. Every existing route below is completely
// unchanged - this only wraps them.
//
// 2.0.45: while `loading` is true, renders nothing rather than redirecting -
// real Firebase restores a persisted session ASYNCHRONOUSLY on launch, so
// `user` reads null for a brief instant even when someone really is signed
// in. Redirecting during that window would flash the Welcome screen on
// every single app launch before snapping back. A blank instant is better
// than a wrong-then-corrected screen.
//
// 2.0.71: `approved === null` gets the exact same "render nothing, don't
// flash the wrong screen" treatment as `loading` - it means the Firestore
// approval check for this `user` hasn't resolved yet (see lib/auth.tsx).
// Checked after the `!user` redirect on purpose: there is nothing to check
// approval FOR until someone is actually signed in.
//
// 2.0.72: `dbError`/`dbReady` are checked last, after `approved` is
// confirmed true - there is nothing to switch a database for until then (see
// lib/auth.tsx's `switchDatabaseFor`), so a still-pending account can never
// reach either of these checks.
function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, approved, dbReady, dbError } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/welcome" replace />;
  if (approved === null) return null;
  if (!approved) return <PendingApproval />;
  if (dbError) return <DatabaseError />;
  if (!dbReady) return null;
  return <>{children}</>;
}

// 2.5.2: the receiving end of "Forgot password?" - see lib/firebase.ts's
// PASSWORD_RESET_ACTION_CODE_SETTINGS for how a link in an email turns into
// an OS-level open of this app via the `tiqrmanager://` scheme. Mounted
// once, unconditionally, alongside <Routes> rather than inside any one
// route or behind RequireAuth - the whole point of a password reset is that
// it has to work while signed out, and the link can arrive at any time
// (app already open on some other page, or a cold start).
//
// Two separate cases from @tauri-apps/plugin-deep-link, both needed:
// `getCurrent()` covers a cold start (app wasn't running - the OS launched
// it because of this link), `onOpenUrl` covers the app already running
// (single-instance + the `deep-link` Cargo feature on it - see Cargo.toml's
// own comment - route it here as an event instead of a second launch).
// Only ever acts on a URL that actually carries an `oobCode` - anything
// else (there is no other kind of tiqrmanager:// link yet, but this stays
// defensive rather than assuming) is silently ignored.
function PasswordResetDeepLinkBridge() {
  const navigate = useNavigate();

  useEffect(() => {
    function handleUrls(urls: string[] | null) {
      const oobCode = extractOobCode(urls);
      if (oobCode) navigate("/reset-password", { state: { oobCode } });
    }

    let cancelled = false;
    getCurrent()
      .then((urls) => {
        if (!cancelled) handleUrls(urls);
      })
      .catch(() => {
        // No deep-link support in this build/platform, or nothing to read -
        // not an error worth surfacing, the app works fine either way.
      });

    const unlistenPromise = onOpenUrl((urls) => handleUrls(urls));
    return () => {
      cancelled = true;
      unlistenPromise.then((unlisten) => unlisten()).catch(quietly("App: unlisten"));
    };
  }, [navigate]);

  return null;
}

function extractOobCode(urls: string[] | null): string | null {
  if (!urls) return null;
  for (const raw of urls) {
    try {
      const oobCode = new URL(raw).searchParams.get("oobCode");
      if (oobCode) return oobCode;
    } catch {
      // Not a parseable URL - ignore rather than throw, this is best-effort.
    }
  }
  return null;
}

export default function App() {
  // Applies the saved theme (light/dark/system) to <html> as early as
  // possible on launch. The Settings page owns the interactive toggle.
  useTheme();

  return (
    // 2.116.0: the last line of defence - a failure outside every screen
    // still ends in a message and a way back, never a blank window.
    <ErrorBoundary area="app" root>
    <AuthProvider>
      <ToastProvider>
        <HashRouter>
          <PasswordResetDeepLinkBridge />
          <Routes>
            <Route path="/welcome" element={<Welcome />} />
            {/* 2.5.2: outside RequireAuth, same reasoning as /welcome - see
                PasswordResetDeepLinkBridge above for how you actually get
                here (never a link you'd type by hand). */}
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route
              element={
                <RequireAuth>
                  <Layout />
                </RequireAuth>
              }
            >
              <Route index element={<Dashboard />} />
              {/* 2.33.0: Calendar, Price Checker and Ticket Center were all
                  removed at marko's request. Their Rust commands and tables
                  are still there and untouched - nothing was dropped from the
                  database - so bringing any of them back is a route and a nav
                  entry, not a rebuild. */}
              <Route path="events" element={<Events />} />
              <Route path="events/:id" element={<EventDetail />} />
              <Route path="orders" element={<Orders />} />
              {/* 2.42.0 gave creating an order its own page. 2.45.0 takes
                  it back into a modal over the list, at marko's request -
                  the ROWS were what he wanted, the full page was not. There
                  is no /orders/new route any more; an old link to it simply
                  falls through to the list. */}
              <Route path="orders/:id" element={<OrderDetail />} />
              <Route path="tickets" element={<TicketsRedirect />} />
              <Route path="sales" element={<Sales />} />
              <Route path="sales/:id" element={<SaleDetail />} />
              <Route path="pulls" element={<Pulls />} />
              {/* 2.118.0: a pull's own page, like events/orders/sales. */}
              <Route path="pulls/:id" element={<PullDetail />} />
              <Route path="finance" element={<Finance />} />
              <Route path="notes" element={<Notes />} />
              {/* 2.100.0: Mail Intelligence. One screen with its own tabs,
                  same as Finance - no child routes, so nothing here needs a
                  detail path yet. */}
              <Route path="mail" element={<MailIntelligence />} />
              {/* 2.118.0: presale codes out of mailboxes over IMAP. */}
              <Route path="codes" element={<ScrapeCodes />} />
              <Route path="settings" element={<Settings />} />
              {/* 1.8.2: Settings Home (above) plus one real route per section -
                  HashRouter makes this refresh-stable with zero extra config,
                  see REDESIGN-1.8.2-REPORT.md section 5. Settings.tsx branches
                  on useParams().section to render either view - no new page
                  component, no new router. */}
              <Route path="settings/:section" element={<Settings />} />
            </Route>
          </Routes>
        </HashRouter>
      </ToastProvider>
    </AuthProvider>
    </ErrorBoundary>
  );
}
