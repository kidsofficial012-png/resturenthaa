import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Stripe from 'https://esm.sh/stripe@14.25.0?target=deno';
Deno.serve(async (req)=>{
 const signature=req.headers.get('stripe-signature'); if(!signature) return new Response('Missing signature',{status:400});
 const raw=await req.text(); const stripe=new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!,{apiVersion:'2023-10-16'});
 let event; try { event=stripe.webhooks.constructEvent(raw,signature,Deno.env.get('STRIPE_WEBHOOK_SECRET')!); } catch(e) { return new Response(`Webhook signature verification failed: ${e.message}`,{status:400}); }
 if(event.type==='checkout.session.completed'){
  const session=event.data.object as Stripe.Checkout.Session; const orderId=session.metadata?.order_id;
  if(orderId){const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);const {data:order}=await admin.from('orders').select('id,total,restaurant_id').eq('id',orderId).maybeSingle();const {data:tx}=await admin.from('payment_transactions').select('amount,currency,restaurant_id').eq('provider_session_id',session.id).maybeSingle();if(order&&tx&&order.restaurant_id===tx.restaurant_id&&Math.round(Number(order.total)*100)===session.amount_total&&String(tx.currency).toLowerCase()===String(session.currency).toLowerCase()){await admin.from('orders').update({payment_status:'paid',payment_method:'stripe'}).eq('id',orderId);await admin.from('payment_transactions').update({status:'paid'}).eq('provider_session_id',session.id);}}
 }
 return new Response('ok',{status:200});
});
