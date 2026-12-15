import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { supabase, isSupabaseConfigured } from "./lib/supabase";
import PublicStorefront from "./PublicStorefront";
import AdvancedModules from "./AdvancedModules";
import { LayoutDashboard, Utensils, ClipboardList, Settings, LogOut, Plus, Search, RefreshCw, ChefHat, Store, AlertCircle, CheckCircle2 } from "lucide-react";

type Restaurant = { id: string; name: string; slug: string };
type MenuItem = { id: string; name: string; description: string | null; price: number; category: string; available: boolean; prep_minutes: number };
type Order = { id: string; order_number: string; customer_name: string; order_type: string; status: string; total: number; created_at: string };

const money = (n: number) => new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR", maximumFractionDigits: 0 }).format(Number(n || 0));

function AdminApp() {
  const [session, setSession] = useState<any>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [page, setPage] = useState("overview");
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [restaurantName, setRestaurantName] = useState("");
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [draft, setDraft] = useState({ name: "", description: "", price: "", category: "Popular", prep_minutes: "15" });

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => { if (session?.user) loadRestaurant(); }, [session?.user?.id]);

  async function loadRestaurant() {
    if (!supabase) return;
    setLoading(true); setError("");
    const { data, error } = await supabase.from("restaurant_members")
      .select("restaurant:restaurants(id,name,slug)").eq("user_id", session.user.id).limit(1).maybeSingle();
    if (error) setError(error.message);
    else if (data?.restaurant) setRestaurant(data.restaurant as unknown as Restaurant);
    setLoading(false);
  }

  useEffect(() => { if (restaurant?.id) refreshData(); }, [restaurant?.id]);

  async function refreshData() {
    if (!supabase || !restaurant) return;
    setLoading(true); setError("");
    const [m, o] = await Promise.all([
      supabase.from("menu_items").select("id,name,description,price,category,available,prep_minutes").eq("restaurant_id", restaurant.id).order("created_at", { ascending: false }),
      supabase.from("orders").select("id,order_number,customer_name,order_type,status,total,created_at").eq("restaurant_id", restaurant.id).order("created_at", { ascending: false }).limit(100)
    ]);
    if (m.error) setError(m.error.message); else setMenu((m.data || []) as MenuItem[]);
    if (o.error) setError(o.error.message); else setOrders((o.data || []) as Order[]);
    setLoading(false);
  }

  async function signIn(e: FormEvent) {
    e.preventDefault(); if (!supabase) return;
    setLoading(true); setError("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setError(error.message);
    setLoading(false);
  }

  async function createAccount(e: FormEvent) {
    e.preventDefault(); if (!supabase) return;
    if (restaurantName.trim().length < 2) { setError("Enter a restaurant name."); return; }
    setLoading(true); setError("");
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) { setError(error.message); setLoading(false); return; }
    if (!data.user) { setError("Account created. Check your email to confirm, then sign in."); setLoading(false); return; }
    const slug = restaurantName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + Math.random().toString(36).slice(2, 6);
    const { data: r, error: re } = await supabase.from("restaurants").insert({ name: restaurantName.trim(), slug }).select().single();
    if (!re && r) {
      const { error: me } = await supabase.from("restaurant_members").insert({ restaurant_id: r.id, user_id: data.user.id, role: "owner" });
      if (me) setError(me.message); else { setRestaurant(r); setNotice("Restaurant workspace created."); }
    } else if (re) setError(re.message);
    setLoading(false);
  }

  async function addMenuItem(e: FormEvent) {
    e.preventDefault(); if (!supabase || !restaurant) return;
    const price = Number(draft.price);
    if (!draft.name.trim() || !Number.isFinite(price) || price <= 0) { setError("Enter a valid item name and price."); return; }
    setLoading(true); setError("");
    const { error } = await supabase.from("menu_items").insert({
      restaurant_id: restaurant.id, name: draft.name.trim(), description: draft.description.trim(),
      price, category: draft.category.trim() || "Other", prep_minutes: Number(draft.prep_minutes) || 15, available: true
    });
    if (error) setError(error.message);
    else { setDraft({ name: "", description: "", price: "", category: "Popular", prep_minutes: "15" }); setShowAdd(false); setNotice("Menu item saved."); await refreshData(); }
    setLoading(false);
  }

  async function toggleAvailability(item: MenuItem) {
    if (!supabase) return;
    const { error } = await supabase.from("menu_items").update({ available: !item.available }).eq("id", item.id);
    if (error) setError(error.message); else { setNotice("Availability updated."); await refreshData(); }
  }

  async function updateStatus(order: Order, status: string) {
    if (!supabase) return;
    const { error } = await supabase.from("orders").update({ status }).eq("id", order.id);
    if (error) setError(error.message); else { setNotice(`Order ${order.order_number} updated.`); await refreshData(); }
  }

  const todayOrders = useMemo(() => orders.filter(o => new Date(o.created_at).toDateString() === new Date().toDateString()), [orders]);
  const todayRevenue = todayOrders.filter(o => o.status !== "cancelled").reduce((s, o) => s + Number(o.total), 0);
  const filteredMenu = menu.filter(i => `${i.name} ${i.category}`.toLowerCase().includes(search.toLowerCase()));
  const filteredOrders = orders.filter(o => `${o.order_number} ${o.customer_name} ${o.status}`.toLowerCase().includes(search.toLowerCase()));

  if (!isSupabaseConfigured) return <SetupScreen />;
  if (!session) return <div className="auth-shell"><div className="auth-card"><div className="brand-mark"><ChefHat size={25}/></div><p className="eyebrow">RESTAURANTOS · MANAGEMENT</p><h1>Welcome back.</h1><p className="muted">Sign in to manage your restaurant, orders and menu.</p>
    <form onSubmit={signIn} className="stack"><label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label><label>Password<input type="password" required minLength={6} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters"/></label><button className="primary" disabled={loading}>{loading ? "Please wait…" : "Sign in"}</button></form>
    <div className="divider-line">NEW RESTAURANT?</div><label>Restaurant name<input value={restaurantName} onChange={e=>setRestaurantName(e.target.value)} placeholder="e.g. Royal Bites"/></label><button className="secondary full" onClick={createAccount} disabled={loading || !email || password.length < 6}>Create account & workspace</button>
    {error && <p className="error"><AlertCircle size={15}/>{error}</p>}<p className="tiny">Email confirmation may be required depending on your Supabase Auth settings.</p></div></div>;

  if (!restaurant) return <div className="center-state"><div className="spinner"/><h2>Loading your workspace</h2><p className="muted">{error || "If this takes too long, check your restaurant membership and database setup."}</p><button className="secondary" onClick={loadRestaurant}>Retry</button></div>;

  return <div className="app-shell">
    <aside className="sidebar"><div className="side-brand"><div className="brand-mark small"><ChefHat size={20}/></div><div><b>RestaurantOS</b><small>MANAGEMENT SUITE</small></div></div>
      <div className="restaurant-chip"><Store size={16}/><span>{restaurant.name}</span></div><p className="nav-label">WORKSPACE</p>
      <nav>{[{id:"overview",label:"Overview",icon:LayoutDashboard},{id:"orders",label:"Orders",icon:ClipboardList},{id:"menu",label:"Menu",icon:Utensils},{id:"operations",label:"More tools",icon:Settings},{id:"settings",label:"Settings",icon:Settings}].map(n=><button key={n.id} className={page===n.id?"nav-item active":"nav-item"} onClick={()=>{setPage(n.id);setSearch("");}}><n.icon size={18}/>{n.label}{n.id==="orders"&&orders.filter(o=>o.status==="new").length>0&&<span className="nav-count">{orders.filter(o=>o.status==="new").length}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><button className="nav-item" onClick={()=>supabase?.auth.signOut()}><LogOut size={18}/>Sign out</button><small>Restaurant workspace · v1.0</small></div>
    </aside>
    <main className="main-area"><header className="topbar"><div><p className="eyebrow">RESTAURANT WORKSPACE</p><h2>{page==="overview"?"Overview":page==="orders"?"Order management":page==="menu"?"Menu management":page==="operations"?"Restaurant operations":"Workspace settings"}</h2></div><div className="top-actions"><span className="live-dot">● Live workspace</span><button className="icon-button" onClick={refreshData} title="Refresh"><RefreshCw size={17}/></button><div className="avatar">{session.user.email?.[0]?.toUpperCase()}</div></div></header>
      {(error||notice)&&<div className={error?"alert error":"alert success"}>{error?<AlertCircle size={16}/>:<CheckCircle2 size={16}/>}<span>{error||notice}</span><button onClick={()=>{setError("");setNotice("");}}>×</button></div>}
      {page==="overview"&&<><section className="welcome-panel"><div><p className="eyebrow">YOUR BUSINESS AT A GLANCE</p><h1>Good to see you.</h1><p>Here’s what’s happening at {restaurant.name} today.</p></div><button className="secondary light" onClick={refreshData}><RefreshCw size={15}/>Refresh data</button></section>
        <section className="stats-grid"><Stat label="Today's orders" value={todayOrders.length}/><Stat label="Today's revenue" value={money(todayRevenue)}/><Stat label="All orders" value={orders.length}/><Stat label="Menu items" value={menu.length}/></section>
        <section className="panel"><div className="panel-head"><div><h3>Recent orders</h3><p className="muted">Latest orders stored in your database</p></div><button className="text-button" onClick={()=>setPage("orders")}>View all →</button></div><OrderTable orders={orders.slice(0,6)} onStatus={updateStatus}/></section>
        <section className="panel">
          <div className="panel-head"><div><h3>Menu snapshot</h3><p className="muted">Availability across your menu</p></div><button className="text-button" onClick={()=>setPage("menu")}>Manage menu →</button></div>
          <div className="mini-list">
            {menu.slice(0,4).map(i=>(<div className="mini-row" key={i.id}><div><b>{i.name}</b><small>{i.category} · {i.prep_minutes} min</small></div><b>{money(i.price)}</b><span className={i.available?"status available":"status unavailable"}>{i.available?"Available":"Unavailable"}</span></div>))}
            {menu.length===0&&<Empty text="No menu items yet. Add your first dish from Menu management."/>}
          </div>
        </section>
      </>}
      {page==="orders"&&<section className="panel"><div className="panel-head"><div><h3>All orders</h3><p className="muted">Search and update order progress</p></div><div className="searchbox"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search orders…"/></div></div><OrderTable orders={filteredOrders} onStatus={updateStatus}/></section>}
      {page==="menu"&&<section className="panel"><div className="panel-head"><div><h3>Your menu</h3><p className="muted">{menu.length} items in your restaurant menu</p></div><div className="panel-actions"><div className="searchbox"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search menu…"/></div><button className="primary compact" onClick={()=>setShowAdd(!showAdd)}><Plus size={16}/>Add item</button></div></div>
        {showAdd&&<form className="add-form" onSubmit={addMenuItem}><label>Item name<input required value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label><label>Price (PKR)<input required type="number" min="1" step="1" value={draft.price} onChange={e=>setDraft({...draft,price:e.target.value})}/></label><label>Category<input value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}/></label><label>Prep minutes<input type="number" min="1" value={draft.prep_minutes} onChange={e=>setDraft({...draft,prep_minutes:e.target.value})}/></label><label className="wide">Description<input value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label><div className="form-actions"><button className="primary compact" disabled={loading}>Save menu item</button><button type="button" className="secondary compact" onClick={()=>setShowAdd(false)}>Cancel</button></div></form>}
        <div className="menu-grid">{filteredMenu.map(i=><article className="menu-card" key={i.id}><div className="food-placeholder"><Utensils size={23}/></div><div className="menu-card-body"><div className="row-between"><span className="category-tag">{i.category}</span><b>{money(i.price)}</b></div><h4>{i.name}</h4><p>{i.description||"No description added."}</p><div className="row-between"><small>{i.prep_minutes} min preparation</small><button className={i.available?"toggle on":"toggle"} onClick={()=>toggleAvailability(i)}>{i.available?"Available":"Unavailable"}</button></div></div></article>)}{filteredMenu.length===0&&<Empty text="No menu items found. Add an item to get started."/>}</div>
      </section>}
      {page==="operations"&&<AdvancedModules restaurant={restaurant} notify={setNotice} fail={setError}/> }
      {page==="settings"&&<section className="panel"><h3>Workspace settings</h3><p className="muted">Your restaurant workspace is isolated by Supabase Row Level Security.</p><div className="settings-row"><span>Restaurant name</span><b>{restaurant.name}</b></div><div className="settings-row"><span>Public slug</span><code>{restaurant.slug}</code></div><div className="settings-row"><span>Public website</span><a href={`/r/${restaurant.slug}`} target="_blank" rel="noreferrer">Open restaurant website ↗</a></div><div className="settings-row"><span>Workspace ID</span><code>{restaurant.id}</code></div><p className="tiny">Public ordering, reservations and operations tools are available in this workspace. Payment provider secrets and Edge Functions must be configured before live card payments or staff invitations can be used.</p></section>}
      <footer className="footer">RestaurantOS <span>·</span> Built for independent restaurants</footer>
    </main>
  </div>;
}

function Stat({label,value}:{label:string;value:string|number}) { return <div className="stat-card"><span>{label}</span><strong>{value}</strong></div>; }
function Empty({text}:{text:string}) { return <div className="empty-state"><Utensils size={23}/><p>{text}</p></div>; }
function OrderTable({orders,onStatus}:{orders:Order[];onStatus:(o:Order,s:string)=>void}) {
  if (!orders.length) return <Empty text="No orders found yet. Orders created by customers will appear here."/>;
  return <div className="table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Type</th><th>Time</th><th>Total</th><th>Status</th><th>Update</th></tr></thead><tbody>{orders.map(o=><tr key={o.id}><td><b>#{o.order_number}</b></td><td>{o.customer_name}</td><td>{o.order_type}</td><td>{new Date(o.created_at).toLocaleString()}</td><td><b>{money(o.total)}</b></td><td><span className={`order-status ${o.status}`}>{o.status}</span></td><td><select value={o.status} onChange={e=>onStatus(o,e.target.value)} aria-label={`Update order ${o.order_number}`}><option value="new">New</option><option value="confirmed">Confirmed</option><option value="preparing">Preparing</option><option value="ready">Ready</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></td></tr>)}</tbody></table></div>;
}
function SetupScreen() { return <div className="auth-shell"><div className="auth-card setup-card"><div className="brand-mark"><ChefHat size={25}/></div><p className="eyebrow">RESTAURANTOS · SETUP REQUIRED</p><h1>Connect your database.</h1><p className="muted">This app uses Supabase for authentication and persistent restaurant data. Add your project credentials to enable the application.</p><ol className="setup-steps"><li>Create a project at <a href="https://supabase.com" target="_blank" rel="noreferrer">Supabase</a>.</li><li>Run <code>supabase/schema.sql</code> in the SQL Editor.</li><li>Copy <code>.env.example</code> to <code>.env</code> and add your Project URL and anon key.</li><li>Restart the development server or redeploy on Netlify.</li></ol><p className="tiny">Only the Supabase anon/public key belongs in frontend environment variables. Never put a service-role key in this app.</p></div></div>; }


export default function App() {
  const pathMatch = window.location.pathname.match(/^\/r\/([^/]+)\/?$/);
  const slug = pathMatch?.[1] || new URLSearchParams(window.location.search).get("restaurant");
  return slug ? <PublicStorefront slug={slug} /> : <AdminApp />;
}
