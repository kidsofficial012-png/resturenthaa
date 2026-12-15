import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Stripe from 'https://esm.sh/stripe@14.25.0?target=deno';
import { corsHeaders } from '../_shared/cors.ts';
Deno.serve(async (req)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
 try {
  const {order_id,slug}=await req.json(); if(!order_id||!slug) throw new Error('Order reference is required.');
  const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const [{data:order,error:oe},{data:restaurant,error:re}] = await Promise.all([
   admin.from('orders').select('id,restaurant_id,order_number,total,payment_status').eq('id',order_id).maybeSingle(),
   admin.from('restaurants').select('id,slug,name').eq('slug',slug).maybeSingle()
  ]);
  if(oe||re||!order||!restaurant||order.restaurant_id!==restaurant.id) throw new Error('Order or restaurant not found.');
  if(order.payment_status==='paid') throw new Error('This order is already paid.');
  const {data:settings}=await admin.from('payment_settings').select('enabled,provider,currency').eq('restaurant_id',restaurant.id).maybeSingle();
  if(!settings?.enabled||settings.provider!=='stripe') throw new Error('Online card payments are not enabled by the restaurant.');
  const stripe=new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!,{apiVersion:'2023-10-16'});
  const currency=(settings.currency||'USD').toLowerCase();
  const session=await stripe.checkout.sessions.create({mode:'payment',line_items:[{price_data:{currency,unit_amount:Math.round(Number(order.total)*100),product_data:{name:`Order ${order.order_number} · ${restaurant.name}`}},quantity:1}],metadata:{order_id:order.id,restaurant_id:restaurant.id},success_url:`${req.headers.get('origin')||'https://example.com'}/r/${slug}?payment=success`,cancel_url:`${req.headers.get('origin')||'https://example.com'}/r/${slug}?payment=cancelled`});
  await admin.from('payment_transactions').insert({restaurant_id:restaurant.id,order_id:order.id,provider:'stripe',provider_session_id:session.id,amount:order.total,currency,status:'pending'});
  return Response.json({url:session.url},{headers:corsHeaders});
 } catch(e) { return Response.json({error:e.message||'Could not start payment.'},{status:400,headers:corsHeaders}); }
});
