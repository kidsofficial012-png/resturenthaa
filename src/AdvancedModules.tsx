
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { supabase } from './lib/supabase';
import { Palette, CalendarCheck, ChefHat, Boxes, Users, CreditCard, BarChart3, Save, Plus, RefreshCw } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';

type Props = { restaurant: {id:string;name:string;slug:string}; notify:(s:string)=>void; fail:(s:string)=>void };
type Tab = 'editor'|'reservations'|'kitchen'|'inventory'|'staff'|'payments'|'analytics';

const cash = (n:number) => new Intl.NumberFormat('en-PK', {style:'currency',currency:'PKR',maximumFractionDigits:0}).format(Number(n||0));

const tabs:{id:Tab;label:string;icon:any}[] = [
  {id:'editor',label:'Website editor',icon:Palette},
  {id:'reservations',label:'Reservations',icon:CalendarCheck},
  {id:'kitchen',label:'Kitchen display',icon:ChefHat},
  {id:'inventory',label:'Inventory',icon:Boxes},
  {id:'staff',label:'Staff & roles',icon:Users},
  {id:'payments',label:'Payments',icon:CreditCard},
  {id:'analytics',label:'Analytics',icon:BarChart3}
];

export default function AdvancedModules({restaurant,notify,fail}:Props) {
  const [tab,setTab] = useState<Tab>('editor');
  const [loading,setLoading] = useState(false);

  const [reservations,setReservations] = useState<any[]>([]);
  const [kitchen,setKitchen] = useState<any[]>([]);
  const [stock,setStock] = useState<any[]>([]);
  const [staff,setStaff] = useState<any[]>([]);
  const [orders,setOrders] = useState<any[]>([]);

  const [branding,setBranding] = useState({
    tagline:'Freshly made · made with care',
    hero_title:'Good food. Good moments.',
    hero_description:'Explore our menu and order your favourites online.',
    about_text:'Made fresh with care, using quality ingredients.',
    primary_color:'#283027',
    accent_color:'#e6c58d',
    logo_url:'',
    cover_image_url:'',
    phone:'',
    address:'',
    currency:'PKR'
  });

  const [stockDraft,setStockDraft] = useState({
    name:'',
    unit:'pcs',
    quantity:'0',
    low_stock_at:'5',
    cost_per_unit:'0'
  });

  const [invite,setInvite] = useState({email:'',role:'cashier'});

  const [payment,setPayment] = useState({
    provider:'stripe',
    enabled:false,
    publishable_key:'',
    currency:'PKR',
    instructions:'Online card payments are not enabled yet.'
  });

  async function load() {
    if (!supabase) return;

    setLoading(true);

    const [r,k,i,s,o,b,p] = await Promise.all([
      supabase.from('reservations').select('*').eq('restaurant_id',restaurant.id).order('reserved_for',{ascending:true}).limit(200),
      supabase.from('orders').select('id,order_number,customer_name,order_type,status,total,created_at,order_items(item_name,quantity,instructions)').eq('restaurant_id',restaurant.id).in('status',['new','confirmed','preparing','ready']).order('created_at',{ascending:true}).limit(100),
      supabase.from('inventory_items').select('*').eq('restaurant_id',restaurant.id).order('name'),
      supabase.from('restaurant_members').select('id,user_id,role,created_at').eq('restaurant_id',restaurant.id),
      supabase.from('orders').select('id,total,status,created_at,payment_status').eq('restaurant_id',restaurant.id).order('created_at',{ascending:false}).limit(500),
      supabase.from('restaurants').select('tagline,hero_title,hero_description,about_text,primary_color,accent_color,logo_url,cover_image_url,phone,address,currency').eq('id',restaurant.id).maybeSingle(),
      supabase.from('payment_settings').select('*').eq('restaurant_id',restaurant.id).maybeSingle()
    ]);

    if (r.error) fail(r.error.message);
    else setReservations(r.data||[]);

    if (k.error) fail(k.error.message);
    else setKitchen(k.data||[]);

    if (i.error && i.error.code!=='42P01') fail(i.error.message);
    else setStock(i.data||[]);

    if (s.error) fail(s.error.message);
    else setStaff(s.data||[]);

    setOrders(o.data||[]);

    if (b.data) setBranding(v=>({...v,...b.data}));
    if (p.data) setPayment(v=>({...v,...p.data}));

    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [restaurant.id,tab]);

  // Fixed Supabase null error in the realtime subscription.
  useEffect(() => {
    if (!supabase || tab !== 'kitchen') return;

    const client = supabase;

    const channel = client
      .channel(`kitchen-${restaurant.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `restaurant_id=eq.${restaurant.id}`
        },
        () => load()
      )
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, [restaurant.id,tab]);

  async function uploadAsset(file:File,field:'logo_url'|'cover_image_url') {
    if (!supabase) return;

    if (file.size > 5*1024*1024) {
      fail('Please choose an image smaller than 5 MB.');
      return;
    }

    const ext = file.name.split('.').pop()||'jpg';
    const path = `${restaurant.id}/${field}-${Date.now()}.${ext}`;

    const {error} = await supabase.storage.from('restaurant-assets').upload(path,file,{
      upsert:true,
      contentType:file.type
    });

    if (error) {
      fail(error.message);
      return;
    }

    const {data} = supabase.storage.from('restaurant-assets').getPublicUrl(path);

    setBranding(v=>({...v,[field]:data.publicUrl}));
    notify('Image uploaded. Save website settings to publish it.');
  }

  async function saveBranding(e:FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const {error} = await supabase.from('restaurants').update(branding).eq('id',restaurant.id);

    if (error) fail(error.message);
    else notify('Website design settings saved.');
  }

  async function reservationStatus(id:string,status:string) {
    if (!supabase) return;

    const {error} = await supabase.from('reservations').update({status}).eq('id',id).eq('restaurant_id',restaurant.id);

    if (error) fail(error.message);
    else {
      notify(`Reservation ${status}.`);
      load();
    }
  }

  async function orderStatus(id:string,status:string) {
    if (!supabase) return;

    const {error} = await supabase.from('orders').update({status}).eq('id',id).eq('restaurant_id',restaurant.id);

    if (error) fail(error.message);
    else {
      notify('Kitchen order updated.');
      load();
    }
  }

  async function addStock(e:FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const {error} = await supabase.from('inventory_items').insert({
      ...stockDraft,
      restaurant_id:restaurant.id,
      quantity:Number(stockDraft.quantity),
      low_stock_at:Number(stockDraft.low_stock_at),
      cost_per_unit:Number(stockDraft.cost_per_unit)
    });

    if (error) fail(error.message);
    else {
      const {data:item} = await supabase.from('inventory_items').select('id').eq('restaurant_id',restaurant.id).eq('name',stockDraft.name).maybeSingle();

      if (item) {
        await supabase.from('inventory_movements').insert({
          restaurant_id:restaurant.id,
          inventory_item_id:item.id,
          delta:Number(stockDraft.quantity),
          reason:'Initial stock'
        });
      }

      setStockDraft({name:'',unit:'pcs',quantity:'0',low_stock_at:'5',cost_per_unit:'0'});
      notify('Inventory item added.');
      load();
    }
  }

  async function adjustStock(item:any,delta:number) {
    if (!supabase) return;

    const next = Math.max(0,Number(item.quantity)+delta);

    const {error} = await supabase.from('inventory_items').update({quantity:next}).eq('id',item.id).eq('restaurant_id',restaurant.id);

    if (error) fail(error.message);
    else {
      await supabase.from('inventory_movements').insert({
        restaurant_id:restaurant.id,
        inventory_item_id:item.id,
        delta:next-Number(item.quantity),
        reason:'Manual stock adjustment'
      });
      load();
    }
  }

  async function savePayment(e:FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const {error} = await supabase.from('payment_settings').upsert({
      ...payment,
      restaurant_id:restaurant.id
    },{onConflict:'restaurant_id'});

    if (error) fail(error.message);
    else notify('Payment settings saved. Add server secrets before accepting live payments.');
  }

  async function changeRole(member:any,role:string) {
    if (!supabase) return;

    const {error} = await supabase.from('restaurant_members').update({role}).eq('id',member.id).eq('restaurant_id',restaurant.id);

    if (error) fail(error.message);
    else {
      notify('Staff role updated.');
      load();
    }
  }

  async function inviteStaff(e:FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const {data:{session}} = await supabase.auth.getSession();

    const {data,error} = await supabase.functions.invoke('invite-staff',{
      body:{
        restaurant_id:restaurant.id,
        email:invite.email,
        role:invite.role
      },
      headers:session?.access_token ? {
        Authorization:`Bearer ${session.access_token}`
      } : {}
    });

    if (error) fail(error.message);
    else if (data?.error) fail(data.error);
    else {
      notify('Invitation sent.');
      setInvite({email:'',role:'cashier'});
      load();
    }
  }

  const stats = useMemo(() => {
    const now = new Date();

    const days = Array.from({length:7},(_,i) => {
      const d = new Date(now);
      d.setDate(now.getDate()-6+i);

      const key = d.toDateString();

      const dayOrders = orders.filter(o =>
        new Date(o.created_at).toDateString()===key &&
        o.status!=='cancelled'
      );

      return {
        day:d.toLocaleDateString('en',{weekday:'short'}),
        orders:dayOrders.length,
        revenue:dayOrders.reduce((a,o)=>a+Number(o.total),0)
      };
    });

    return {
      days,
      revenue:orders.filter(o=>o.status!=='cancelled').reduce((a,o)=>a+Number(o.total),0),
      count:orders.length,
      paid:orders.filter(o=>o.payment_status==='paid').length
    };
  },[orders]);

  return (
    <section className="panel advanced-panel">
      <div className="panel-head">
        <div>
          <h3>Restaurant operations</h3>
          <p className="muted">Manage your website, team, kitchen and business operations.</p>
        </div>
        <button className="secondary compact" onClick={load}>
          <RefreshCw size={14}/>Refresh
        </button>
      </div>

      <div className="module-tabs">
        {tabs.map(t=>(
          <button key={t.id} className={tab===t.id?'module-tab active':'module-tab'} onClick={()=>setTab(t.id)}>
            <t.icon size={15}/>{t.label}
          </button>
        ))}
      </div>

      {loading&&<p className="muted">Refreshing data…</p>}

      {tab==='editor'&&(
        <form className="module-form" onSubmit={saveBranding}>
          <div className="module-intro">
            <h3>Website appearance</h3>
            <p>Change the public restaurant website branding. Saved settings are used on the customer-facing page.</p>
          </div>

          <label>Restaurant tagline
            <input value={branding.tagline} onChange={e=>setBranding({...branding,tagline:e.target.value})}/>
          </label>

          <label>Hero heading
            <input value={branding.hero_title} onChange={e=>setBranding({...branding,hero_title:e.target.value})}/>
          </label>

          <label className="wide">Hero description
            <textarea value={branding.hero_description} onChange={e=>setBranding({...branding,hero_description:e.target.value})}/>
          </label>

          <label className="wide">About section
            <textarea value={branding.about_text} onChange={e=>setBranding({...branding,about_text:e.target.value})}/>
          </label>

          <label>Primary colour
            <input type="color" value={branding.primary_color} onChange={e=>setBranding({...branding,primary_color:e.target.value})}/>
          </label>

          <label>Accent colour
            <input type="color" value={branding.accent_color} onChange={e=>setBranding({...branding,accent_color:e.target.value})}/>
          </label>

          <label>Logo image URL / upload
            <input type="url" placeholder="https://…" value={branding.logo_url} onChange={e=>setBranding({...branding,logo_url:e.target.value})}/>
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={e=>e.target.files?.[0]&&uploadAsset(e.target.files[0],'logo_url')}/>
          </label>

          <label>Cover image URL / upload
            <input type="url" placeholder="https://…" value={branding.cover_image_url} onChange={e=>setBranding({...branding,cover_image_url:e.target.value})}/>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>e.target.files?.[0]&&uploadAsset(e.target.files[0],'cover_image_url')}/>
          </label>

          <label>Phone
            <input value={branding.phone} onChange={e=>setBranding({...branding,phone:e.target.value})}/>
          </label>

          <label>Address
            <input value={branding.address} onChange={e=>setBranding({...branding,address:e.target.value})}/>
          </label>

          <label>Currency
            <input value={branding.currency} onChange={e=>setBranding({...branding,currency:e.target.value.toUpperCase()})}/>
          </label>

          <div className="form-actions wide">
            <button className="primary compact">
              <Save size={15}/>Save website settings
            </button>
            <a className="secondary compact" href={`/r/${restaurant.slug}`} target="_blank" rel="noreferrer">Preview website ↗</a>
          </div>

          <div className="wide">
            <div className="brand-preview" style={{background:branding.primary_color,color:'#fff'}}>
              <small>{branding.tagline}</small>
              <h2>{branding.hero_title}</h2>
              <p>{branding.hero_description}</p>
              <span style={{background:branding.accent_color,color:'#222'}}>Preview button</span>
            </div>
          </div>
        </form>
      )}

      {tab==='reservations'&&(
        <div className="module-content">
          <h3>Reservation requests</h3>
          {reservations.length===0
            ? <p className="muted">No reservation requests yet.</p>
            : reservations.map(r=>(
              <div className="module-row" key={r.id}>
                <div>
                  <b>{r.customer_name} · {r.guests} guests</b>
                  <small>{new Date(r.reserved_for).toLocaleString()} · {r.phone}</small>
                  <small>{r.notes||'No notes'} · <strong>{r.status}</strong></small>
                </div>
                <div className="row-actions">
                  <button className="primary compact" disabled={r.status!=='pending'} onClick={()=>reservationStatus(r.id,'confirmed')}>Approve</button>
                  <button className="secondary compact" disabled={r.status!=='pending'} onClick={()=>reservationStatus(r.id,'rejected')}>Reject</button>
                </div>
              </div>
            ))
          }
        </div>
      )}

      {tab==='kitchen'&&(
        <div className="module-content">
          <h3>Kitchen display · Active orders</h3>
          <div className="kitchen-grid">
            {kitchen.map(o=>(
              <article className="kitchen-ticket" key={o.id}>
                <div className="row-between">
                  <b>#{o.order_number}</b>
                  <span className={`order-status ${o.status}`}>{o.status}</span>
                </div>
                <p>{o.customer_name} · {o.order_type}</p>

                {(o.order_items||[]).map((it:any)=>(
                  <div className="kitchen-item" key={it.item_name}>
                    <b>{it.quantity} × {it.item_name}</b>
                    {it.instructions&&<small>{it.instructions}</small>}
                  </div>
                ))}

                <div className="row-between">
                  <strong>{cash(o.total)}</strong>
                  <select value={o.status} onChange={e=>orderStatus(o.id,e.target.value)}>
                    <option value="new">New</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="preparing">Preparing</option>
                    <option value="ready">Ready</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
              </article>
            ))}
            {!kitchen.length&&<p className="muted">No active kitchen orders.</p>}
          </div>
          <p className="tiny">Refresh to load new orders. Live updates depend on enabling Supabase Realtime for the orders table.</p>
        </div>
      )}

      {tab==='inventory'&&(
        <div className="module-content">
          <h3>Inventory & stock levels</h3>

          <form className="inventory-form" onSubmit={addStock}>
            <input required placeholder="Ingredient / stock item" value={stockDraft.name} onChange={e=>setStockDraft({...stockDraft,name:e.target.value})}/>
            <input placeholder="Unit (kg, pcs…)" value={stockDraft.unit} onChange={e=>setStockDraft({...stockDraft,unit:e.target.value})}/>
            <input type="number" min="0" step="0.01" placeholder="Quantity" value={stockDraft.quantity} onChange={e=>setStockDraft({...stockDraft,quantity:e.target.value})}/>
            <input type="number" min="0" step="0.01" placeholder="Low stock at" value={stockDraft.low_stock_at} onChange={e=>setStockDraft({...stockDraft,low_stock_at:e.target.value})}/>
            <button className="primary compact"><Plus size={14}/>Add stock</button>
          </form>

          {stock.map(i=>(
            <div className="module-row" key={i.id}>
              <div>
                <b>{i.name}</b>
                <small>{Number(i.quantity)} {i.unit} · Alert at {Number(i.low_stock_at)} {i.unit} · {cash(i.cost_per_unit)} / unit</small>
              </div>
              <span className={Number(i.quantity)<=Number(i.low_stock_at)?'stock-low':'stock-ok'}>
                {Number(i.quantity)<=Number(i.low_stock_at)?'Low stock':'In stock'}
              </span>
              <div className="row-actions">
                <button className="secondary compact" onClick={()=>adjustStock(i,-1)}>−</button>
                <button className="secondary compact" onClick={()=>adjustStock(i,1)}>+</button>
              </div>
            </div>
          ))}

          {!stock.length&&<p className="muted">No stock items yet. Add your first item above.</p>}
        </div>
      )}

      {tab==='staff'&&(
        <div className="module-content">
          <h3>Team members & permissions</h3>

          <form className="inventory-form" onSubmit={inviteStaff}>
            <input required type="email" placeholder="Staff email address" value={invite.email} onChange={e=>setInvite({...invite,email:e.target.value})}/>
            <select value={invite.role} onChange={e=>setInvite({...invite,role:e.target.value})}>
              <option value="manager">Manager</option>
              <option value="cashier">Cashier</option>
              <option value="kitchen">Kitchen</option>
            </select>
            <button className="primary compact"><Plus size={14}/>Invite staff</button>
          </form>

          <p className="tiny">Invitations are sent by a Supabase Edge Function. Deploy the function and set the SUPABASE_SERVICE_ROLE_KEY secret before using this feature.</p>

          {staff.map(s=>(
            <div className="module-row" key={s.id}>
              <div>
                <b>{s.user_id}</b>
                <small>Joined {new Date(s.created_at).toLocaleDateString()}</small>
              </div>
              <select aria-label="Staff role" value={s.role} onChange={e=>changeRole(s,e.target.value)}>
                <option value="owner">Owner</option>
                <option value="manager">Manager</option>
                <option value="cashier">Cashier</option>
                <option value="kitchen">Kitchen</option>
              </select>
            </div>
          ))}
        </div>
      )}

      {tab==='payments'&&(
        <form className="module-form" onSubmit={savePayment}>
          <div className="module-intro">
            <h3>Online payment settings</h3>
            <p>Configure your payment provider. Live payment collection requires server-side provider secrets and a verified webhook.</p>
          </div>

          <label>Provider
            <select value={payment.provider} onChange={e=>setPayment({...payment,provider:e.target.value})}>
              <option value="stripe">Stripe</option>
              <option value="manual">Manual / cash only</option>
            </select>
          </label>

          <label>Currency
            <input value={payment.currency} onChange={e=>setPayment({...payment,currency:e.target.value.toUpperCase()})}/>
          </label>

          <label className="wide">Provider publishable key
            <input value={payment.publishable_key} onChange={e=>setPayment({...payment,publishable_key:e.target.value})} placeholder="Public key only"/>
          </label>

          <label className="check-label wide">
            <input type="checkbox" checked={payment.enabled} onChange={e=>setPayment({...payment,enabled:e.target.checked})}/>
            Enable online payment option after gateway setup
          </label>

          <label className="wide">Customer payment instructions
            <textarea value={payment.instructions} onChange={e=>setPayment({...payment,instructions:e.target.value})}/>
          </label>

          <div className="form-actions wide">
            <button className="primary compact"><Save size={15}/>Save payment settings</button>
          </div>

          <p className="tiny wide">Never enter a secret key here. Put gateway secret keys in Supabase Edge Function secrets. Payment is not live until checkout, webhook signature verification and provider account onboarding are completed.</p>
        </form>
      )}

      {tab==='analytics'&&(
        <div className="module-content">
          <h3>Business analytics</h3>

          <div className="stats-grid">
            <div className="stat-card">
              <span>Orders loaded</span>
              <strong>{stats.count}</strong>
            </div>
            <div className="stat-card">
              <span>Gross revenue</span>
              <strong>{cash(stats.revenue)}</strong>
            </div>
            <div className="stat-card">
              <span>Paid orders</span>
              <strong>{stats.paid}</strong>
            </div>
            <div className="stat-card">
              <span>Average order</span>
              <strong>{cash(stats.count?stats.revenue/stats.count:0)}</strong>
            </div>
          </div>

          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={stats.days}>
                <CartesianGrid strokeDasharray="3 3"/>
                <XAxis dataKey="day"/>
                <YAxis/>
                <Tooltip formatter={(v:any,n:any)=>n==='revenue'?cash(Number(v)):v}/>
                <Bar dataKey="revenue" name="Revenue" radius={[6,6,0,0]}/>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <p className="tiny">Revenue is based on the latest 500 orders returned by the database query; use a reporting view or server-side aggregation for very large restaurants.</p>
        </div>
      )}
    </section>
  );
}
