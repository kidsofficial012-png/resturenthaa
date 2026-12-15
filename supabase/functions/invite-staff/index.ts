import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
Deno.serve(async (req) => {
 if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
 try {
  const auth=req.headers.get('Authorization')||'';
  const url=Deno.env.get('SUPABASE_URL')!; const anon=Deno.env.get('SUPABASE_ANON_KEY')!; const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const caller=createClient(url,anon,{global:{headers:{Authorization:auth}}});
  const {data:{user}}=await caller.auth.getUser(); if(!user) return Response.json({error:'Sign in required.'},{status:401,headers:corsHeaders});
  const {restaurant_id,email,role}=await req.json(); if(!restaurant_id||!email||!['manager','cashier','kitchen'].includes(role)) return Response.json({error:'Invalid invitation details.'},{status:400,headers:corsHeaders});
  const admin=createClient(url,service);
  const {data:owner}=await admin.from('restaurant_members').select('role').eq('restaurant_id',restaurant_id).eq('user_id',user.id).maybeSingle();
  if(owner?.role!=='owner') return Response.json({error:'Only the restaurant owner can invite staff.'},{status:403,headers:corsHeaders});
  const {data:invite,error}=await admin.auth.admin.inviteUserByEmail(email); if(error) throw error;
  const {error:memberError}=await admin.from('restaurant_members').upsert({restaurant_id,user_id:invite.user.id,role},{onConflict:'restaurant_id,user_id'});
  if(memberError) throw memberError;
  return Response.json({ok:true},{headers:corsHeaders});
 } catch(e) { return Response.json({error:e.message||'Invitation failed.'},{status:400,headers:corsHeaders}); }
});
