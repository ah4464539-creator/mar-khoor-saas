import express from 'express';
import { callExtras, callListExtras } from './vapi-call-log.js';
import { notifyOrderStatus, notifyPaymentStatus, proofMedia } from './whatsapp-orders.js';
import { requireAuth } from './auth.js';
import { isMissingFulfillmentSchema } from './order-fulfillment.js';
import { isAllowedImageRef } from './media-store.js';
import { ensurePaymentTables, loadPaymentSettings, sanitizePaymentSettings, publicPaymentOptions } from './payment-options.js';
import { audit, rateLimit } from './security.js';
import { validateTemplate, sendTemplateMessage } from './whatsapp-templates.js';
import { startNumber, verifyNumber, onboardingStatus, numberCodeAvailable } from './whatsapp-number-onboarding.js';
import { notifyCustomerOrderStatus } from './customer-push.js';
import { vapidKeys, saveSubscription, removeSubscription, deviceCount, pushToRestaurant, getPreferences, savePreferences } from './web-push.js';
import { getSignupConfig, completeSignup, connectionStatus, tokenForNumber, graphVersion } from './whatsapp-signup-core.js';
import { isWhatsAppMediaUrl } from './kapso-fetch.js';
import { kapsoConfigured, createSetupLink, confirmFromRedirect, kapsoStatus, unlinkNumber } from './kapso.js';
import { createRefund, decideRefund, listRefunds, refundsByOrder, notifyRefund, REASONS, METHODS } from './order-refunds.js';
import { sendText as sendWhatsAppText, money as formatMoney } from './whatsapp-orders.js';
export function operationsRouter(pool) {
 const router=express.Router();
 const access=async(req,res,next)=>{
  const id=Number(req.params.restaurantId);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Invalid restaurant'});
  try {
   if(req.user.platformRole==='super_admin'){req.restaurantId=id;req.memberRole='admin';return next();}
   const [rows]=await pool.execute("SELECT role FROM restaurant_members WHERE restaurant_id=? AND user_id=? LIMIT 1",[id,req.user.id]);
   // Staff (counter / reception) may work the live orders desk only; everything else stays admin-only.
   // /business/... is checked again (staff paths only) by the bookings router.
   const staffOk=rows[0]?.role==='staff'&&/^\/(orders|business)(\/|$)/.test(req.path);
   if(!rows.length||(rows[0].role!=='admin'&&!staffOk))return res.status(403).json({error:'Forbidden'});
   req.restaurantId=id;req.memberRole=rows[0].role;next();
  }catch{res.status(503).json({error:'Database unavailable'});}
 };
 router.use('/restaurants/:restaurantId',requireAuth,access);
 const setupServices = ['website', 'voice', 'menu'];
 router.get('/restaurants/:restaurantId/setup', async (req,res,next) => {
  try {
   const [rows] = await pool.execute('SELECT selected_services,skipped FROM restaurant_setup WHERE restaurant_id=?',[req.restaurantId]);
   const row = rows[0];
   res.json({ saved: Boolean(row), services: row ? JSON.parse(row.selected_services) : [], skipped: Boolean(row?.skipped) });
  } catch(error) { next(error); }
 });
 router.put('/restaurants/:restaurantId/setup', async (req,res,next) => {
  const { services, skipped } = req.body ?? {};
  if (!Array.isArray(services) || services.length > setupServices.length ||
      services.some(service => !setupServices.includes(service)) || typeof skipped !== 'boolean') {
   return res.status(400).json({ error: 'Invalid setup options' });
  }
  try {
   await pool.execute('INSERT INTO restaurant_setup (restaurant_id,selected_services,skipped) VALUES (?,?,?) ON DUPLICATE KEY UPDATE selected_services=VALUES(selected_services),skipped=VALUES(skipped)',
    [req.restaurantId,JSON.stringify([...new Set(services)]),skipped]);
   res.json({ saved: true });
  } catch(error) { next(error); }
 });
 router.get('/restaurants/:restaurantId/menu',async(req,res)=>{
  try{const [items]=await pool.execute('SELECT id,name,description,price_minor,active,category,image_url FROM menu_items WHERE restaurant_id=? ORDER BY id DESC',[req.restaurantId]);res.json({items});}
  catch{res.status(503).json({error:'Database unavailable'});}
 });
 router.post('/restaurants/:restaurantId/menu',async(req,res)=>{
  const {name,description='',price_minor,category='',image_url=''}=req.body||{};
  if (!validStorefrontDetails(category, image_url)) return res.status(400).json({error:'Use a category of up to 80 characters and an uploaded photo or HTTPS photo URL.'});
  if(typeof name!=='string'||!name.trim()||name.length>180||typeof description!=='string'||description.length>10000||!Number.isSafeInteger(price_minor)||price_minor<0)return res.status(400).json({error:'Invalid menu item'});
  try{const [result]=await pool.execute('INSERT INTO menu_items (restaurant_id,name,description,price_minor,category,image_url) VALUES (?,?,?,?,?,?)',[req.restaurantId,name.trim(),description,price_minor,category.trim(),image_url.trim()]);res.status(201).json({id:result.insertId});}
  catch{res.status(503).json({error:'Database unavailable'});}
 });
 router.patch('/restaurants/:restaurantId/menu/:itemId',async(req,res)=>{
  const id=Number(req.params.itemId),{name,description,price_minor,active,category,image_url}=req.body||{};
  if (!validStorefrontDetails(category ?? '', image_url ?? '')) return res.status(400).json({error:'Use a category of up to 80 characters and an uploaded photo or HTTPS photo URL.'});
  if(!Number.isSafeInteger(id)||id<1||typeof name!=='string'||!name.trim()||name.length>180||typeof description!=='string'||description.length>10000||!Number.isSafeInteger(price_minor)||price_minor<0||typeof active!=='boolean')return res.status(400).json({error:'Invalid item'});
  try{const [result]=await pool.execute('UPDATE menu_items SET name=?,description=?,price_minor=?,active=?,category=COALESCE(?,category),image_url=COALESCE(?,image_url) WHERE id=? AND restaurant_id=?',[name.trim(),description,price_minor,active,category?.trim() ?? null,image_url?.trim() ?? null,id,req.restaurantId]);if(!result.affectedRows)return res.status(404).json({error:'Item not found'});res.json({updated:true});}
  catch{res.status(503).json({error:'Database unavailable'});}
 });
 router.get('/restaurants/:restaurantId/whatsapp/messages',async(req,res)=>{
  const before=req.query.before===undefined?null:Number(req.query.before);
  if(before!==null&&(!Number.isSafeInteger(before)||before<1))return res.status(400).json({error:'Invalid cursor'});
  try{
   const sql='SELECT id,message_id,phone_number_id,sender,message_type,text_body,received_at FROM whatsapp_inbound_messages WHERE restaurant_id=?'+(before===null?'':' AND id<?')+' ORDER BY id DESC LIMIT 50';
   const args=before===null?[req.restaurantId]:[req.restaurantId,before];
   const [messages]=await pool.execute(sql,args);
   res.json({messages,next_cursor:messages.length===50?messages[messages.length-1].id:null});
  }catch{res.status(503).json({error:'WhatsApp inbox unavailable'});}
 });
 router.get('/restaurants/:restaurantId/voice-calls',async(req,res)=>{
  const before=req.query.before===undefined?null:Number(req.query.before);
  if(before!==null&&(!Number.isSafeInteger(before)||before<1))return res.status(400).json({error:'Invalid cursor'});
  try{
   const sql='SELECT c.id,c.call_id,c.status,c.ended_reason,c.started_at,c.ended_at,r.order_id FROM voice_calls c LEFT JOIN voice_order_requests r ON r.assistant_id=c.assistant_id AND r.call_id=c.call_id WHERE c.restaurant_id=?'+(before===null?'':' AND c.id<?')+' ORDER BY c.id DESC LIMIT 50';
   const args=before===null?[req.restaurantId]:[req.restaurantId,before];
   const [calls]=await pool.execute(sql,args);
   const extras=await callListExtras(pool,req.restaurantId,calls.map(c=>c.call_id));
   const rows=calls.map(c=>{const x=extras.get(c.call_id);return {...c,caller_number:x?.caller_number??null,duration_seconds:x?.duration_seconds??null,transferred_to:x?.transferred_to??null,has_summary:Boolean(x?.summary)};});
   res.json({calls:rows,next_cursor:calls.length===50?calls[calls.length-1].id:null});
  }catch{res.status(503).json({error:'Call history unavailable'});}
 });
 router.get('/restaurants/:restaurantId/voice-calls/:callRowId',async(req,res)=>{
  const id=Number(req.params.callRowId);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Invalid call'});
  try{
   const [rows]=await pool.execute('SELECT c.id,c.assistant_id,c.call_id,c.status,c.ended_reason,c.transcript,c.started_at,c.ended_at,r.order_id FROM voice_calls c LEFT JOIN voice_order_requests r ON r.assistant_id=c.assistant_id AND r.call_id=c.call_id WHERE c.id=? AND c.restaurant_id=? LIMIT 1',[id,req.restaurantId]);
   if(!rows.length)return res.status(404).json({error:'Call not found'});
   const {assistant_id:assistantId,...call}=rows[0];
   const extras=await callExtras(pool,req.restaurantId,{assistantId,callId:call.call_id});
   res.json({call:{...call,caller_number:extras.caller_number??null,duration_seconds:extras.duration_seconds??null,summary:extras.summary??null,recording_url:extras.recording_url??null,transferred_to:extras.transferred_to??null,lines:extras.lines??[]}});
  }catch{res.status(503).json({error:'Call history unavailable'});}
 });
 router.get('/restaurants/:restaurantId/whatsapp/signup',async(req,res)=>{
  const config=await getSignupConfig(pool);
  // Each business connects its own Meta account (Embedded Signup). When that is set up, the old "number + code"
  // activation on Mar-Khoor's own WhatsApp account is hidden (Meta limits how many numbers one account can hold).
  const enabled=Boolean(config.app_id&&config.config_id&&process.env.META_APP_SECRET);
  // Kapso (when configured) is the main way to connect: each business uses its own number, no Meta setup on our side.
  const kapso=kapsoConfigured();
  res.json({enabled,app_id:config.app_id,config_id:config.config_id,graph_version:graphVersion(),numbers:await connectionStatus(pool,req.restaurantId),number_code:{available:numberCodeAvailable({enabled:enabled||kapso}),status:await onboardingStatus(pool,req.restaurantId)},kapso:{enabled:kapso,numbers:kapso?await kapsoStatus(pool,req.restaurantId):[]}});
 });
 // Connect WhatsApp through Kapso: a hosted setup page for this business, then back to the dashboard.
 router.post('/restaurants/:restaurantId/whatsapp/kapso/link',rateLimit({windowMs:10*60000,max:10,name:'wa-kapso-link'}),async(req,res)=>{
  try{
   const result=await createSetupLink(pool,req.restaurantId);
   await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'whatsapp.kapso_setup_link'});
   res.json(result);
  }catch(error){
   console.warn('Kapso setup link failed for restaurant #'+req.restaurantId+': '+String(error.message).slice(0,160));
   res.status(error.status||502).json({error:error.status&&error.status<500?error.message:'Could not start WhatsApp setup. Please try again in a minute.'});
  }
 });
 router.post('/restaurants/:restaurantId/whatsapp/kapso/confirm',rateLimit({windowMs:10*60000,max:20,name:'wa-kapso-confirm'}),express.json({limit:'4kb'}),async(req,res)=>{
  try{
   const result=await confirmFromRedirect(pool,req.restaurantId,req.body||{});
   await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'whatsapp.kapso_connected:'+String(result.phone_number_id).slice(-6)});
   console.log('WhatsApp connected through Kapso for restaurant #'+req.restaurantId);
   const {restaurantId,...body}=result;
   res.json(body);
  }catch(error){
   console.warn('Kapso confirm failed for restaurant #'+req.restaurantId+': '+String(error.message).slice(0,160));
   res.status(error.status||502).json({error:error.status&&error.status<500?error.message:'Could not confirm the WhatsApp connection yet. Refresh in a minute.'});
  }
 });
 // Disconnect a number connected through Kapso (stop the AI on it, or change to another number).
 router.post('/restaurants/:restaurantId/whatsapp/kapso/unlink',rateLimit({windowMs:10*60000,max:10,name:'wa-kapso-unlink'}),express.json({limit:'4kb'}),async(req,res)=>{
  try{
   const result=await unlinkNumber(pool,req.restaurantId,req.body?.phone_number_id);
   await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'whatsapp.kapso_disconnected:'+result.phone_number_id.slice(-6)});
   console.log('WhatsApp number disconnected for restaurant #'+req.restaurantId);
   res.json(result);
  }catch(error){
   console.warn('Kapso unlink failed for restaurant #'+req.restaurantId+': '+String(error.message).slice(0,160));
   res.status(error.status||503).json({error:error.status&&error.status<500?error.message:'Could not disconnect the number. Please try again.'});
  }
 });
 // Order alerts on the owner's phone (Web Push).
 router.get('/restaurants/:restaurantId/push',async(req,res)=>{
  try{const keys=await vapidKeys(pool);res.json({public_key:keys.publicKey,devices:await deviceCount(pool,req.restaurantId),preferences:await getPreferences(pool,req.restaurantId)});}
  catch{res.status(503).json({error:'Order alerts unavailable'});}
 });
 router.post('/restaurants/:restaurantId/push/subscribe',rateLimit({windowMs:10*60000,max:20,name:'push-subscribe'}),express.json({limit:'4kb'}),async(req,res)=>{
  try{const result=await saveSubscription(pool,req.restaurantId,req.user.id,req.body?.subscription);res.status(result.status).json(result.body);}
  catch{res.status(503).json({error:'Order alerts unavailable'});}
 });
 router.put('/restaurants/:restaurantId/push/preferences',express.json({limit:'2kb'}),async(req,res)=>{
  try{res.json({preferences:await savePreferences(pool,req.restaurantId,req.body||{})});}catch{res.status(503).json({error:'Order alerts unavailable'});}
 });
 router.post('/restaurants/:restaurantId/push/unsubscribe',express.json({limit:'4kb'}),async(req,res)=>{
  try{const result=await removeSubscription(pool,req.restaurantId,req.body?.endpoint);res.status(result.status).json(result.body);}
  catch{res.status(503).json({error:'Order alerts unavailable'});}
 });
 router.post('/restaurants/:restaurantId/push/test',rateLimit({windowMs:60000,max:3,name:'push-test'}),async(req,res)=>{
  const result=await pushToRestaurant(pool,req.restaurantId,{title:'🛎️ Test alert',body:'Order alerts work on this device.',url:'/restaurant.html#order-desk',tag:'mk-test'});
  res.json(result);
 });
 // Number + code activation (no Facebook login): Meta sends a code by SMS or call.
 router.post('/restaurants/:restaurantId/whatsapp/number/start',rateLimit({windowMs:10*60000,max:5,name:'wa-number-start'}),express.json({limit:'4kb'}),async(req,res)=>{
  const signup=await getSignupConfig(pool);
  if(!numberCodeAvailable({enabled:Boolean(signup.app_id&&signup.config_id&&process.env.META_APP_SECRET)}))return res.status(409).json({error:'Connect WhatsApp with Facebook: each business uses its own Meta account.'});
  const result=await startNumber(pool,req.restaurantId,req.body||{});
  if(result.status===200)await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'whatsapp.number_code:'+String(result.body.phone).slice(-4)});
  else console.warn('WhatsApp number code failed for restaurant #'+req.restaurantId+': '+String(result.body.error).slice(0,160));
  res.status(result.status).json(result.body);
 });
 router.post('/restaurants/:restaurantId/whatsapp/number/verify',rateLimit({windowMs:10*60000,max:10,name:'wa-number-verify'}),express.json({limit:'4kb'}),async(req,res)=>{
  const result=await verifyNumber(pool,req.restaurantId,req.body||{});
  if(result.status===200){await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'whatsapp.number_connected:'+String(result.body.phone).slice(-4)});console.log('WhatsApp number connected for restaurant #'+req.restaurantId+' (number + code)');}
  else console.warn('WhatsApp number verify failed for restaurant #'+req.restaurantId+': '+String(result.body.error).slice(0,160));
  res.status(result.status).json(result.body);
 });
 router.post('/restaurants/:restaurantId/whatsapp/signup',express.json({limit:'8kb'}),async(req,res)=>{
  try{
   const result=await completeSignup(pool,req.restaurantId,req.body||{});
   await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'whatsapp.embedded_signup:'+String(req.body?.phone_number_id).slice(-6)});
   console.log('WhatsApp connected for restaurant #'+req.restaurantId+(result.registered?'':' (number registration needs attention)'));
   res.json(result);
  }catch(error){
   console.warn('WhatsApp signup failed for restaurant #'+req.restaurantId+': '+String(error.message).slice(0,160));
   res.status(error.status&&error.status<600?error.status:503).json({error:error.status?error.message:'WhatsApp connection failed. Please try again.'});
  }
 });
 router.get('/restaurants/:restaurantId/whatsapp/ai-settings',async(req,res)=>{
  try{const [rows]=await pool.execute('SELECT enabled FROM whatsapp_ai_settings WHERE restaurant_id=?',[req.restaurantId]);res.json({enabled:Boolean(rows[0]?.enabled)});}
  catch{res.status(503).json({error:'AI settings unavailable'});}
 });
 router.put('/restaurants/:restaurantId/whatsapp/ai-settings',async(req,res)=>{
  if(typeof req.body?.enabled!=='boolean')return res.status(400).json({error:'Invalid setting'});
  try{await pool.execute('INSERT INTO whatsapp_ai_settings(restaurant_id,enabled) VALUES (?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled)',[req.restaurantId,req.body.enabled]);res.json({enabled:req.body.enabled});}
  catch{res.status(503).json({error:'AI settings unavailable'});}
 });
 router.get('/restaurants/:restaurantId/whatsapp/outbound',async(req,res)=>{
  try{
   const [messages]=await pool.execute('SELECT id,message_id,recipient,text_body,status,sent_at,status_at FROM whatsapp_outbound_messages WHERE restaurant_id=? ORDER BY id DESC LIMIT 50',[req.restaurantId]);
   res.json({messages});
  }catch{res.status(503).json({error:'Outgoing history unavailable'});}
 });
 router.post('/restaurants/:restaurantId/whatsapp/replies',async(req,res)=>{
  const messageId=req.body?.message_id,text=req.body?.text;
  if(typeof messageId!=='string'||messageId.length>255||!/^wamid[.]/.test(messageId)||typeof text!=='string'||!text.trim()||text.length>4096)return res.status(400).json({error:'Invalid reply'});
  const token=process.env.WHATSAPP_ACCESS_TOKEN;
  const version=process.env.WHATSAPP_GRAPH_VERSION||'v23.0';
  if(!token||!/^v[0-9]{1,2}[.][0-9]{1,2}$/.test(version))return res.status(503).json({error:'WhatsApp sending not configured'});
  try{
   const [rows]=await pool.execute("SELECT m.phone_number_id,m.sender FROM whatsapp_inbound_messages m JOIN whatsapp_numbers w ON w.phone_number_id=m.phone_number_id AND w.restaurant_id=m.restaurant_id AND w.active=1 WHERE m.message_id=? AND m.restaurant_id=? AND m.received_at>=NOW()-INTERVAL 24 HOUR AND m.message_type='text' LIMIT 1",[messageId,req.restaurantId]);
   if(!rows.length)return res.status(409).json({error:'No eligible recent inbound message'});
   const {phone_number_id:phoneId,sender}=rows[0];
   if(!/^[0-9]{1,64}$/.test(phoneId)||!/^[0-9]{5,20}$/.test(sender))return res.status(409).json({error:'Invalid recipient'});
   const sendToken=await tokenForNumber(pool,phoneId)||token;
   const response=await fetch('https://graph.facebook.com/'+version+'/'+phoneId+'/messages',{
    method:'POST',headers:{Authorization:'Bearer '+sendToken,'Content-Type':'application/json'},
    body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:sender,type:'text',text:{body:text.trim()}}),
    signal:AbortSignal.timeout(10000)
   });
   if(!response.ok)return res.status(502).json({error:'WhatsApp provider rejected message'});
   const data=await response.json();
   const outboundId=data?.messages?.[0]?.id;
   if(typeof outboundId!=='string')return res.status(502).json({error:'WhatsApp response missing message ID'});
   try{
    await pool.execute('INSERT INTO whatsapp_outbound_messages(message_id,restaurant_id,phone_number_id,recipient,text_body) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE message_id=message_id',[outboundId,req.restaurantId,phoneId,sender,text.trim()]);
   }catch{return res.status(503).json({sent:true,message_id:outboundId,history_saved:false});}
   return res.status(200).json({sent:true,message_id:outboundId,history_saved:true});
  }catch{return res.status(503).json({error:'WhatsApp sending unavailable'});}
 });
 // Approved template message, e.g. outside the 24-hour window. Only to customers who have written to
 // this restaurant before, never to customers who opted out (STOP / band karo).
 router.post('/restaurants/:restaurantId/whatsapp/templates/send',rateLimit({windowMs:60000,max:20,name:'wa-template'}),async(req,res)=>{
  const customer=String(req.body?.customer??'').replace(/[^0-9]/g,'');
  if(!/^[0-9]{5,20}$/.test(customer))return res.status(400).json({error:'Customer WhatsApp number (digits with country code)'});
  const checked=validateTemplate(req.body?.template);
  if(checked.error)return res.status(400).json({error:checked.error});
  const token=process.env.WHATSAPP_ACCESS_TOKEN;
  try{
   const [rows]=await pool.execute('SELECT m.phone_number_id FROM whatsapp_inbound_messages m JOIN whatsapp_numbers w ON w.phone_number_id=m.phone_number_id AND w.restaurant_id=m.restaurant_id AND w.active=1 WHERE m.restaurant_id=? AND m.sender=? ORDER BY m.id DESC LIMIT 1',[req.restaurantId,customer]);
   if(!rows.length)return res.status(409).json({error:'This customer has not messaged your WhatsApp number yet'});
   const phoneId=rows[0].phone_number_id;
   const sendToken=await tokenForNumber(pool,phoneId)||token;
   if(!sendToken)return res.status(503).json({error:'WhatsApp sending not configured'});
   const result=await sendTemplateMessage(pool,{restaurantId:req.restaurantId,phoneId,customer,template:checked.value,token:sendToken});
   if(!result.sent)return res.status(result.reason==='opted_out'?409:400).json({error:result.reason==='opted_out'?'This customer opted out (sent STOP). They must send START first.':result.error||'Not sent'});
   await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'whatsapp.template:'+checked.value.name});
   res.json({sent:true,message_id:result.id});
  }catch(error){res.status(error?.metaStatus?502:503).json({error:error?.metaStatus?'WhatsApp rejected the template (check name, language and number of values in Meta)':'WhatsApp sending unavailable'});}
 });
 router.get('/restaurants/:restaurantId/analytics',async(req,res)=>{
  try{
   const [counts]=await pool.execute("SELECT COUNT(*) AS total_orders,COALESCE(SUM(CASE WHEN status='completed' THEN total_minor ELSE 0 END),0) AS completed_revenue_minor,COUNT(CASE WHEN status='pending' THEN 1 END) AS pending_orders,COUNT(CASE WHEN status='completed' THEN 1 END) AS completed_orders, COUNT(DISTINCT NULLIF(TRIM(customer_name),'')) AS customer_names_count FROM orders WHERE restaurant_id=?",[req.restaurantId]);
   const [recent]=await pool.execute("SELECT DATE(created_at) AS day,COUNT(*) AS orders,COALESCE(SUM(CASE WHEN status='completed' THEN total_minor ELSE 0 END),0) AS completed_revenue_minor FROM orders WHERE restaurant_id=? AND created_at>=CURRENT_DATE - INTERVAL 29 DAY GROUP BY DATE(created_at) ORDER BY day DESC",[req.restaurantId]);
   const [byStatus]=await pool.execute('SELECT status,COUNT(*) AS count FROM orders WHERE restaurant_id=? GROUP BY status',[req.restaurantId]);
   const [topItems]=await pool.execute("SELECT oi.name_snapshot AS name,SUM(oi.quantity) AS quantity FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.restaurant_id=? AND o.status='completed' GROUP BY oi.menu_item_id,oi.name_snapshot ORDER BY quantity DESC,oi.name_snapshot LIMIT 5",[req.restaurantId]);
   // Sales are shown net of refunds on completed orders (src/order-refunds.js).
   const summary={...counts[0],refunded_minor:0};
   try{const [r]=await pool.execute("SELECT COALESCE(SUM(r.amount_minor),0) AS refunded FROM order_refunds r JOIN orders o ON o.id=r.order_id AND o.restaurant_id=r.restaurant_id WHERE r.restaurant_id=? AND r.status='refunded' AND o.status='completed'",[req.restaurantId]);summary.refunded_minor=Number(r[0]?.refunded)||0;summary.completed_revenue_minor=Math.max(0,Number(summary.completed_revenue_minor)-summary.refunded_minor);}catch{}
   res.json({summary,last_30_days:recent,by_status:byStatus,top_items:topItems});
  }catch{res.status(503).json({error:'Analytics unavailable'});}
 });
 // Payment methods customers can choose for this restaurant.
 router.get('/restaurants/:restaurantId/payment-settings',async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  try{await ensurePaymentTables(pool);const settings=await loadPaymentSettings(pool,req.restaurantId);res.json({settings,preview:publicPaymentOptions(settings)});}
  catch{res.status(503).json({error:'Payment settings unavailable'});}
 });
 router.put('/restaurants/:restaurantId/payment-settings',async(req,res)=>{
  const settings=sanitizePaymentSettings(req.body);
  try{
   await ensurePaymentTables(pool);
   await pool.execute('INSERT INTO restaurant_payment_settings(restaurant_id,config) VALUES (?,?) ON DUPLICATE KEY UPDATE config=VALUES(config)',[req.restaurantId,JSON.stringify(settings)]);
   await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'payment_settings.update'});
   res.json({settings,preview:publicPaymentOptions(settings)});
  }catch{res.status(503).json({error:'Payment settings unavailable'});}
 });
 // Restaurant confirms (money arrived) or rejects (not found) a customer's transfer or card payment.
 router.post('/restaurants/:restaurantId/orders/:orderId/payment',async(req,res)=>{
  const orderId=Number(req.params.orderId),action=req.body?.action;
  if(!Number.isSafeInteger(orderId)||orderId<1||!['confirm','reject'].includes(action))return res.status(400).json({error:'Invalid payment action'});
  try{
   const next=action==='confirm'?'confirmed':'rejected';
   const [result]=await pool.execute("UPDATE order_payments SET status=? WHERE order_id=? AND restaurant_id=? AND status IN ('awaiting','submitted','rejected','confirmed') AND status<>?",[next,orderId,req.restaurantId,next]);
   if(!result.affectedRows)return res.status(409).json({error:'Payment already '+next});
   await pool.execute("UPDATE order_fulfillment SET payment_status=? WHERE order_id=? AND restaurant_id=?",[action==='confirm'?'paid':'unpaid',orderId,req.restaurantId]).catch(()=>{});
   await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'order_payment.'+next+':'+orderId});
   res.json({order_id:orderId,status:next});
   notifyPaymentStatus(pool,req.restaurantId,orderId,next,{tokenFor:phoneId=>tokenForNumber(pool,phoneId)}).catch(()=>{});
  }catch{res.status(503).json({error:'Payment update unavailable'});}
 });
 // Payment screenshot that a customer sent on WhatsApp (streamed from Meta; never stored by us).
 router.get('/restaurants/:restaurantId/orders/:orderId/payment-proof',async(req,res)=>{
  const orderId=Number(req.params.orderId);
  if(!Number.isSafeInteger(orderId)||orderId<1)return res.status(400).json({error:'Invalid order'});
  try{
   const proof=await proofMedia(pool,req.restaurantId,orderId);
   if(!proof)return res.status(404).json({error:'No screenshot for this order'});
   const token=(await tokenForNumber(pool,proof.phone_number_id))||process.env.WHATSAPP_ACCESS_TOKEN;
   const v=/^v[0-9]{1,2}[.][0-9]{1,2}$/.test(process.env.WHATSAPP_GRAPH_VERSION||'')?process.env.WHATSAPP_GRAPH_VERSION:'v23.0';
   const info=await fetch('https://graph.facebook.com/'+v+'/'+encodeURIComponent(proof.media_id),{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)});
   const meta=await info.json().catch(()=>({}));
   if(!info.ok||typeof meta.url!=='string'||!isWhatsAppMediaUrl(meta.url))return res.status(410).json({error:'WhatsApp no longer has this screenshot (Meta keeps media for a limited time)'});
   const file=await fetch(meta.url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(20000)});
   const type=String(meta.mime_type||proof.mime_type||'image/jpeg').split(';')[0];
   if(!file.ok||!/^image[/](jpeg|png|webp)$/.test(type))return res.status(410).json({error:'Screenshot unavailable'});
   const bytes=Buffer.from(await file.arrayBuffer());
   if(bytes.length>8*1024*1024)return res.status(413).json({error:'Screenshot too large'});
   res.set({'Content-Type':type,'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; sandbox",'X-Content-Type-Options':'nosniff'}).send(bytes);
  }catch{res.status(503).json({error:'Screenshot unavailable'});}
 });
 router.get('/restaurants/:restaurantId/orders',async(req,res)=>{
  // Fulfilment rows are joined on both order and restaurant so one tenant never sees another's details.
  const detailed='SELECT o.id,o.customer_name,o.status,o.total_minor,o.estimated_ready_epoch,o.created_at,f.order_type,f.customer_phone,f.delivery_address,f.delivery_instructions,f.payment_method,f.payment_status FROM orders o LEFT JOIN order_fulfillment f ON f.order_id=o.id AND f.restaurant_id=o.restaurant_id WHERE o.restaurant_id=? ORDER BY o.id DESC LIMIT 100';
  const legacy='SELECT id,customer_name,status,total_minor,estimated_ready_epoch,created_at FROM orders WHERE restaurant_id=? ORDER BY id DESC LIMIT 100';
  const withPayments=async orders=>{
   if(!orders.length)return orders;
   try{
    const ids=orders.map(o=>o.id);
    const [pays]=await pool.query('SELECT order_id,method_type AS payment_type,method_label AS payment_label,reference AS payment_reference,status AS payment_state FROM order_payments WHERE restaurant_id=? AND order_id IN ('+ids.map(()=>'?').join(',')+')',[req.restaurantId,...ids]);
    const map=new Map(pays.map(p=>[Number(p.order_id),p]));
    let proofs=new Set();
    try{const [rows]=await pool.query('SELECT order_id FROM whatsapp_payment_proofs WHERE restaurant_id=? AND order_id IN ('+ids.map(()=>'?').join(',')+')',[req.restaurantId,...ids]);proofs=new Set(rows.map(r=>Number(r.order_id)));}catch{}
    return orders.map(o=>{const p=map.get(Number(o.id));if(!p)return o;const {order_id,...rest}=p;return {...o,...rest,...(proofs.has(Number(o.id))?{payment_proof:true}:{})};});
   }catch{return orders;}
  };
  // What was ordered, and where the order came from (WhatsApp, phone call or the website).
  const withDetails=async orders=>{
   if(!orders.length)return orders;
   const ids=orders.map(o=>o.id),marks=ids.map(()=>'?').join(',');
   const items=new Map(),source=new Map();
   try{const [rows]=await pool.query('SELECT i.order_id,i.name_snapshot AS name,i.quantity,i.unit_price_minor FROM order_items i JOIN orders o ON o.id=i.order_id AND o.restaurant_id=? WHERE i.order_id IN ('+marks+') ORDER BY i.order_id,i.id',[req.restaurantId,...ids]);for(const r of rows){const k=Number(r.order_id);if(!items.has(k))items.set(k,[]);items.get(k).push({name:r.name,quantity:Number(r.quantity),unit_price_minor:Number(r.unit_price_minor)});}}catch{}
   try{const [rows]=await pool.query('SELECT order_id FROM whatsapp_orders WHERE restaurant_id=? AND order_id IN ('+marks+')',[req.restaurantId,...ids]);for(const r of rows)source.set(Number(r.order_id),'whatsapp');}catch{}
   try{const [rows]=await pool.query('SELECT order_id FROM voice_order_requests WHERE restaurant_id=? AND order_id IN ('+marks+')',[req.restaurantId,...ids]);for(const r of rows)if(r.order_id)source.set(Number(r.order_id),'call');}catch{}
   return orders.map(o=>({...o,items:items.get(Number(o.id))||[],source:source.get(Number(o.id))||'website'}));
  };
  // Returns / refunds recorded on each order (src/order-refunds.js).
  const withRefunds=async orders=>{const map=await refundsByOrder(pool,req.restaurantId,orders.map(o=>Number(o.id)));return orders.map(o=>({...o,...(map.get(Number(o.id))||{})}));};
  try{const [orders]=await pool.execute(detailed,[req.restaurantId]);res.json({orders:await withRefunds(await withDetails(await withPayments(orders)))});}
  catch(error){
   if(!isMissingFulfillmentSchema(error))return res.status(503).json({error:'Database unavailable'});
   try{const [orders]=await pool.execute(legacy,[req.restaurantId]);res.json({orders:await withDetails(orders)});}
   catch{res.status(503).json({error:'Database unavailable'});}
  }
 });
 // The owner controls estimated readiness. Do not infer a duration from the AI or the order state.
 router.patch('/restaurants/:restaurantId/orders/:orderId/estimate',async(req,res)=>{
  const id=Number(req.params.orderId);
  const minutes=req.body?.minutes;
  if(!Number.isSafeInteger(id)||id<1||
      !(minutes===null||(Number.isSafeInteger(minutes)&&minutes>=1&&minutes<=240)))
   return res.status(400).json({error:'Use 1-240 minutes or null to clear the estimate'});
  try {
   const [result]=await pool.execute(
    "UPDATE orders SET estimated_ready_epoch=CASE WHEN ? IS NULL THEN NULL ELSE UNIX_TIMESTAMP()+?*60 END WHERE id=? AND restaurant_id=? AND status IN ('pending','accepted','preparing')",
    [minutes,minutes,id,req.restaurantId]);
   if(!result.affectedRows)return res.status(409).json({error:'Order unavailable or already finished'});
   return res.json({updated:true,estimated_ready_epoch:minutes===null?null:Math.floor(Date.now()/1000)+minutes*60});
  }catch{return res.status(503).json({error:'Could not update the estimate'});}
 });

 router.patch('/restaurants/:restaurantId/orders/:orderId/status',async(req,res)=>{
  const id=Number(req.params.orderId),status=req.body?.status;
  if(!Number.isSafeInteger(id)||id<1||!['accepted','preparing','ready','completed','cancelled'].includes(status))return res.status(400).json({error:'Invalid status'});
  const allowed={accepted:['pending'],preparing:['accepted'],ready:['preparing'],completed:['ready'],cancelled:['pending','accepted']};
  try{const [result]=await pool.query('UPDATE orders SET status=? WHERE id=? AND restaurant_id=? AND status IN (?)',[status,id,req.restaurantId,allowed[status]]);if(!result.affectedRows)return res.status(409).json({error:'Order missing or invalid status transition'});res.json({updated:true});
   // Orders placed on WhatsApp: tell the customer about the new status (never blocks the owner).
   notifyOrderStatus(pool,req.restaurantId,id,status,{tokenFor:phoneId=>tokenForNumber(pool,phoneId)}).catch(()=>{});
   // Customers who turned on notifications on the tracking page (app or browser).
   notifyCustomerOrderStatus(pool,req.restaurantId,id,status).catch(()=>{});}
  catch{res.status(503).json({error:'Database unavailable'});}
 });
 // Returns and refunds (owner only; staff cannot give money back).
 const ownerOnly=(req,res,next)=>req.memberRole==='admin'?next():res.status(403).json({error:'Only the business owner can make refunds.'});
 const refundMessage=async(restaurantId,orderId,kind,amountMinor)=>{
  let currency='PKR';try{const [r]=await pool.execute('SELECT currency FROM restaurants WHERE id=? LIMIT 1',[restaurantId]);currency=r[0]?.currency||currency;}catch{}
  return notifyRefund(pool,{restaurantId,orderId,kind,amountText:kind==='done'?formatMoney(amountMinor,currency):''},{tokenFor:phoneId=>tokenForNumber(pool,phoneId),sendText:(token,phoneId,to,text)=>sendWhatsAppText(fetch,process.env,token,phoneId,to,text)});
 };
 router.get('/restaurants/:restaurantId/refunds',ownerOnly,async(req,res)=>{
  try{res.json({refunds:await listRefunds(pool,req.restaurantId,{status:req.query.status==='all'?'all':'requested'}),reasons:REASONS,methods:METHODS});}
  catch{res.status(503).json({error:'Refunds unavailable'});}
 });
 router.post('/restaurants/:restaurantId/orders/:orderId/returns',ownerOnly,rateLimit({windowMs:60000,max:20,name:'order-refund'}),express.json({limit:'4kb'}),async(req,res)=>{
  const orderId=Number(req.params.orderId),b=req.body||{};
  const amount=b.amount_minor===undefined||b.amount_minor===null||b.amount_minor===''?null:Number(b.amount_minor);
  if(!Number.isSafeInteger(orderId)||orderId<1)return res.status(400).json({error:'Invalid order'});
  try{
   const result=await createRefund(pool,{restaurantId:req.restaurantId,orderId,amountMinor:amount,reason:b.reason,method:b.method,note:b.note,userId:req.user.id});
   if(result.status===200){
    await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'order.refund:#'+orderId});
    result.body.customer_message=await refundMessage(req.restaurantId,orderId,'done',result.body.refund.amount_minor);
   }
   res.status(result.status).json(result.body);
  }catch{res.status(503).json({error:'Refund could not be saved. Please try again.'});}
 });
 router.post('/restaurants/:restaurantId/refunds/:refundId/decision',ownerOnly,rateLimit({windowMs:60000,max:20,name:'order-refund'}),express.json({limit:'4kb'}),async(req,res)=>{
  const refundId=Number(req.params.refundId),b=req.body||{};
  const amount=b.amount_minor===undefined||b.amount_minor===null||b.amount_minor===''?null:Number(b.amount_minor);
  if(!Number.isSafeInteger(refundId)||refundId<1)return res.status(400).json({error:'Invalid request'});
  try{
   const result=await decideRefund(pool,{restaurantId:req.restaurantId,refundId,action:b.action,amountMinor:amount,method:b.method,note:b.note,userId:req.user.id});
   if(result.status===200){
    const r=result.body.refund;
    await audit(pool,{actorUserId:req.user.id,restaurantId:req.restaurantId,action:'order.refund_'+(r.status==='refunded'?'approved':'declined')+':#'+r.order_id});
    result.body.customer_message=await refundMessage(req.restaurantId,r.order_id,r.status==='refunded'?'done':'declined',r.amount_minor);
   }
   res.status(result.status).json(result.body);
  }catch{res.status(503).json({error:'Decision could not be saved. Please try again.'});}
 });
 return router;
}

function validStorefrontDetails(category, imageUrl) {
 if (typeof category !== 'string' || category.length > 80 || typeof imageUrl !== 'string' || imageUrl.length > 2048) return false;
 if (!imageUrl.trim()) return true;
 return isAllowedImageRef(imageUrl.trim());
}
