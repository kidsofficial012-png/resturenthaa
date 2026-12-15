import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { supabase, isSupabaseConfigured } from "./lib/supabase";
import { ShoppingBag, Plus, Minus, ChefHat, Clock3, MapPin, Phone, CalendarDays, CheckCircle2, AlertCircle } from "lucide-react";

type Restaurant = { id: string; name: string; slug: string; tagline?:string; hero_title?:string; hero_description?:string; about_text?:string; primary_color?:string; accent_color?:string; logo_url?:string; cover_image_url?:string; phone?:string; address?:string; currency?:string };
type Item = { id: string; name: string; description: string | null; price: number; category: string; image_url: string | null; available: boolean; prep_minutes: number };
type CartLine = { item: Item; quantity: number; instructions: string };
const money = (n: number) => new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR", maximumFractionDigits: 0 }).format(n);

export default function PublicStorefront({ slug }: { slug: string }) {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [category, setCategory] = useState("All");
  const [view, setView] = useState<"menu" | "checkout" | "reservation">("menu");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [form, setForm] = useState({ name: "", phone: "", orderType: "delivery", address: "", notes: "", payment: "cash" });
  const [booking, setBooking] = useState({ name: "", phone: "", guests: "2", date: "", time: "", notes: "" });
  const [orderNumber, setOrderNumber] = useState("");

  useEffect(() => { loadCatalog(); }, [slug]);
  async function loadCatalog() {
    if (!supabase || !isSupabaseConfigured) return;
    setBusy(true); setError("");
    const { data, error: rpcError } = await supabase.rpc("public_restaurant_catalog", { restaurant_slug: slug });
    if (rpcError) setError(rpcError.message);
    else if (!data?.restaurant) setError("Restaurant not found or not published yet.");
    else { setRestaurant(data.restaurant); setItems(data.menu || []); }
    setBusy(false);
  }
  const categories = useMemo(() => ["All", ...Array.from(new Set(items.map(i => i.category)))], [items]);
  const visible = items.filter(i => i.available && (category === "All" || i.category === category));
  const lines = Object.values(cart);
  const subtotal = lines.reduce((sum, line) => sum + Number(line.item.price) * line.quantity, 0);
  function add(item: Item) { setCart(old => ({ ...old, [item.id]: { item, quantity: (old[item.id]?.quantity || 0) + 1, instructions: old[item.id]?.instructions || "" } })); }
  function changeQty(id: string, delta: number) { setCart(old => { const next = { ...old }; const q = (next[id]?.quantity || 0) + delta; if (q <= 0) delete next[id]; else next[id] = { ...next[id], quantity: q }; return next; }); }
  async function submitOrder(e: React.FormEvent) {
    e.preventDefault(); if (!supabase || !restaurant) return;
    if (!lines.length) { setError("Add at least one item to your cart."); return; }
    if (form.orderType === "delivery" && !form.address.trim()) { setError("Please enter your delivery address."); return; }
    setBusy(true); setError("");
    const { data, error: rpcError } = await supabase.rpc("public_create_order", {
      p_restaurant_slug: slug, p_customer_name: form.name.trim(), p_customer_phone: form.phone.trim(),
      p_order_type: form.orderType, p_delivery_address: form.orderType === "delivery" ? form.address.trim() : null,
      p_payment_method: form.payment, p_notes: form.notes.trim() || null,
      p_items: lines.map(l => ({ menu_item_id: l.item.id, quantity: l.quantity, instructions: l.instructions || null }))
    });
    if (rpcError) setError(rpcError.message);
    else if(form.payment === "card") {
      const {data:paymentData,error:paymentError}=await supabase.functions.invoke("create-payment",{body:{order_id:data?.order_id,slug}});
      if(paymentError || !paymentData?.url) setError(paymentData?.error || paymentError?.message || "Could not start online payment. Contact the restaurant or choose cash payment.");
      else window.location.assign(paymentData.url);
    } else { setOrderNumber(data?.order_number || ""); setSuccess("Your order has been sent to the restaurant."); setCart({}); setView("menu"); window.scrollTo({ top: 0, behavior: "smooth" }); }
    setBusy(false);
  }
  async function submitReservation(e: React.FormEvent) {
    e.preventDefault(); if (!supabase) return;
    setBusy(true); setError("");
    const reservedFor = new Date(`${booking.date}T${booking.time}:00`).toISOString();
    const { error: rpcError } = await supabase.rpc("public_create_reservation", {
      p_restaurant_slug: slug, p_customer_name: booking.name.trim(), p_phone: booking.phone.trim(),
      p_guests: Number(booking.guests), p_reserved_for: reservedFor, p_notes: booking.notes.trim() || null
    });
    if (rpcError) setError(rpcError.message); else { setSuccess("Reservation request sent. The restaurant will confirm it."); setView("menu"); }
    setBusy(false);
  }

  if (!isSupabaseConfigured) return <div className="store-state">Connect Supabase to publish this restaurant website.</div>;
  if (!restaurant && !error) return <div className="store-state"><div className="spinner"/>Loading restaurant menu…</div>;
  if (!restaurant) return <div className="store-state"><AlertCircle/><h2>Restaurant unavailable</h2><p>{error}</p><button className="secondary" onClick={loadCatalog}>Try again</button></div>;

  return <div className="storefront" style={{"--store-primary":restaurant.primary_color||"#283027","--store-accent":restaurant.accent_color||"#e6c58d"} as CSSProperties}>
    <header className="store-header"><a className="store-brand" href={`/r/${slug}`}><span className="store-logo">{restaurant.logo_url?<img src={restaurant.logo_url} alt=""/>:<ChefHat/>}</span><span><b>{restaurant.name}</b><small>{restaurant.tagline||"FRESHLY MADE · MADE WITH CARE"}</small></span></a><nav><button onClick={()=>setView("menu")}>Menu</button><button onClick={()=>setView("reservation")}>Reservations</button><button className="cart-nav" onClick={()=>setView("checkout")}><ShoppingBag size={17}/> Cart <i>{lines.reduce((s,l)=>s+l.quantity,0)}</i></button></nav></header>
    <section className="store-hero" style={restaurant.cover_image_url?{backgroundImage:`linear-gradient(110deg,${restaurant.primary_color||"#252e26"}dd,${restaurant.primary_color||"#41483b"}bb),url(${restaurant.cover_image_url})`,backgroundSize:"cover",backgroundPosition:"center"}:undefined}><div><p className="eyebrow">WELCOME TO {restaurant.name.toUpperCase()}</p><h1>{restaurant.hero_title||<>Good food.<br/><em>Good moments.</em></>}</h1><p>{restaurant.hero_description||"Explore our menu, choose your favourites and place your order online."}</p><button className="store-primary" onClick={()=>{setView("menu");document.getElementById("store-menu")?.scrollIntoView({behavior:"smooth"})}}>Explore the menu <span>→</span></button></div><div className="hero-art"><div className="hero-plate"><span>✦</span><ChefHat size={70}/><small>MADE FRESH</small></div><div className="hero-note">A little joy<br/>in every bite.</div></div></section>
    <div className="store-benefits"><span><Clock3/> Freshly prepared</span><span><MapPin/> Easy ordering</span><span><Phone/> Friendly service</span></div>
    <main className="store-content" id="store-menu">
      {(error||success)&&<div className={error?"store-alert error":"store-alert success"}>{error||success}{orderNumber&&<b> Order #{orderNumber}</b>}<button onClick={()=>{setError("");setSuccess("");setOrderNumber("")}}>×</button></div>}
      {view === "menu" && <><div className="store-section-heading"><div><p className="eyebrow">OUR SELECTION</p><h2>Explore the menu</h2><p>Prepared with care, just for you.</p></div><button className="store-outline" onClick={()=>setView("checkout")}><ShoppingBag size={16}/> View cart ({lines.reduce((s,l)=>s+l.quantity,0)})</button></div>
        <div className="category-pills">{categories.map(c=><button key={c} className={category===c?"selected":""} onClick={()=>setCategory(c)}>{c}</button>)}</div>
        {busy?<p className="store-muted">Loading menu…</p>:<div className="store-menu-grid">{visible.map(item=><article className="store-item" key={item.id}><div className="store-item-image">{item.image_url?<img src={item.image_url} alt={item.name}/>:<span>✦</span>}<small>{item.category}</small></div><div className="store-item-body"><div><h3>{item.name}</h3><p>{item.description || "Freshly prepared with quality ingredients."}</p></div><div className="store-item-bottom"><b>{money(Number(item.price))}</b><button onClick={()=>add(item)} aria-label={`Add ${item.name}`}><Plus size={17}/> Add</button></div></div></article>)}</div>}
        {!visible.length&&!busy&&<div className="store-empty">No items in this category yet.</div>}
      </>}
      {view === "checkout" && <><div className="store-section-heading"><div><p className="eyebrow">YOUR ORDER</p><h2>Shopping cart</h2><p>Review your items before placing your order.</p></div><button className="store-outline" onClick={()=>setView("menu")}>← Back to menu</button></div><div className="checkout-layout"><section className="checkout-card"><h3>Your items</h3>{!lines.length?<p className="store-muted">Your cart is empty. Add something delicious from the menu.</p>:lines.map(line=><div className="cart-line" key={line.item.id}><div><b>{line.item.name}</b><small>{money(Number(line.item.price))} each</small><input placeholder="Special instructions (optional)" value={line.instructions} onChange={e=>setCart(old=>({...old,[line.item.id]:{...old[line.item.id],instructions:e.target.value}}))}/></div><div className="qty-control"><button onClick={()=>changeQty(line.item.id,-1)}><Minus size={14}/></button><b>{line.quantity}</b><button onClick={()=>changeQty(line.item.id,1)}><Plus size={14}/></button></div><strong>{money(Number(line.item.price)*line.quantity)}</strong></div>)}<div className="subtotal"><span>Subtotal</span><b>{money(subtotal)}</b></div><p className="store-muted tiny-note">Final total is calculated securely by the restaurant server. Delivery charges or taxes, if any, will be confirmed by the restaurant.</p></section>
        <form className="checkout-card store-form" onSubmit={submitOrder}><h3>Customer details</h3><label>Full name<input required minLength={2} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label>Phone number<input required minLength={7} value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} placeholder="03xx xxxxxxx"/></label><label>Order type<select value={form.orderType} onChange={e=>setForm({...form,orderType:e.target.value})}><option value="delivery">Delivery</option><option value="takeaway">Takeaway</option><option value="dine_in">Dine in</option></select></label>{form.orderType==="delivery"&&<label>Delivery address<textarea required value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/></label>}<label>Payment method<select value={form.payment} onChange={e=>setForm({...form,payment:e.target.value})}><option value="cash">Cash on delivery / at counter</option><option value="card">Online card payment (if enabled)</option></select></label><label>Order notes<textarea value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} placeholder="Anything else we should know?"/></label><button className="store-primary full" disabled={busy||!lines.length}>{busy?"Sending order…":`Place order · ${money(subtotal)}`}</button></form></div></>}
      {view === "reservation" && <><div className="store-section-heading"><div><p className="eyebrow">SAVE YOUR SEAT</p><h2>Make a reservation</h2><p>Send a request and wait for the restaurant to confirm.</p></div></div><form className="reservation-card store-form" onSubmit={submitReservation}><label>Full name<input required minLength={2} value={booking.name} onChange={e=>setBooking({...booking,name:e.target.value})}/></label><label>Phone number<input required minLength={7} value={booking.phone} onChange={e=>setBooking({...booking,phone:e.target.value})}/></label><label>Number of guests<input type="number" required min="1" max="20" value={booking.guests} onChange={e=>setBooking({...booking,guests:e.target.value})}/></label><label>Date<input type="date" required min={new Date().toISOString().slice(0,10)} value={booking.date} onChange={e=>setBooking({...booking,date:e.target.value})}/></label><label>Time<input type="time" required value={booking.time} onChange={e=>setBooking({...booking,time:e.target.value})}/></label><label className="form-wide">Notes (optional)<textarea value={booking.notes} onChange={e=>setBooking({...booking,notes:e.target.value})}/></label><button className="store-primary form-wide" disabled={busy}>{busy?"Sending request…":"Request a reservation"}</button><p className="form-wide store-muted tiny-note">This is a request, not a confirmed booking. The restaurant must approve it.</p></form></>}
    </main><footer className="store-footer"><b>{restaurant.name}</b><span>{restaurant.about_text||"Good food, good moments."}</span>{restaurant.phone&&<span>{restaurant.phone}</span>}{restaurant.address&&<span>{restaurant.address}</span>}<small>Online ordering powered by RestaurantOS</small></footer>
  </div>;
}
