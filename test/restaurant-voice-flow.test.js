import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import crypto from 'node:crypto';

function mockControl(extra={}) {
 const handlers = new Map();
 return {disabled:false,hidden:false,dataset:{},addEventListener:(name,cb)=>handlers.set(name,cb),
  trigger(name,data){return handlers.get(name)?.(data)}, ...extra};
}
function createHarness() {
 const elements = new Map();
 const holder=mockControl({dataset:{
  menuUrl:'/api/public/restaurants/urban-cafe/menu',
  orderUrl:'/api/public/restaurants/urban-cafe/orders',
  voiceUrl:'/r/urban-cafe/assistant/voice',
 }});
 for (const selector of ['#start-voice','#stop-voice','#voice-status','#assistant-audio','#record-consent',
   '#start-recording','#stop-recording','#recording-download','#assistant-voice-orb','#orb-caption','#orb-close']) {
  elements.set(selector,mockControl());
 }
 elements.get('#start-voice').closest=()=>holder;
 elements.get('#assistant-audio').pause=()=>{};
 elements.get('#assistant-voice-orb').dataset={};
 let posts=0,menuloads=0,timer;
 const sentOrders=[],orderCards=[],notices=[],transcripts=[];
 const receiptToken='a'.repeat(48);
 const fetch=async(url,request)=>{
  if(url===holder.dataset.menuUrl){
   menuloads++;
   return {ok:true,json:async()=>({restaurant:{slug:'urban-cafe',currency:'PKR'},items:[
    {id:5,name:'Cappuccino',price_minor:42000},{id:6,name:'Mocha',price_minor:49000}
   ]})};
  }
  if(url===holder.dataset.orderUrl){
   posts++;
   sentOrders.push(JSON.parse(request.body));
   return {status:201,json:async()=>({
    order_id:123,status:'pending',total_minor:91000,tracking_token:receiptToken
   })};
  }
  throw Error('Unexpected mock network target');
 };
 const sandbox={document:{querySelector:s=>elements.get(s)},window:{
   MarKhoorAssistant:{
    upsertVoiceMessage:(role,id,text,append)=>transcripts.push({role,id,text,append}),
    showNotice:text=>notices.push(text),
    showOrder:receipt=>orderCards.push(receipt),
   },
   addEventListener:()=>{},
 },addEventListener:()=>{},navigator:{},fetch,crypto,
 AbortController,RTCPeerConnection:class{},MediaStream:class{},
 Intl,Map,Date,Number,Promise,String,JSON,Array,Error,
 clearTimeout:()=>{},setTimeout:(fn,ms)=>{if(ms===250)return setTimeout(fn,ms);timer=fn;return 1;},
 URL:{revokeObjectURL:()=>{}},speechSynthesis:{},
 };
 sandbox.globalThis=sandbox;
 const context=vm.createContext(sandbox);
 const src=readFileSync(new URL('../public/restaurant-assistant-voice.js',import.meta.url),'utf8');
 vm.runInContext(src+'\nglobalThis.voiceTools={prepareOrder,submitOrder,handleRealtime,explicitYes,finish};',context);
 const current={peer:{connectionState:'connected',close:()=>{}},
  controller:new AbortController(),requestId:'f46ed7c9-a917-471c-bac4-72e6d333ba16',
  events:mockControl({readyState:'open',send:()=>{}}),mic:{getTracks:()=>[]}};
 context.current=current;
 vm.runInContext('call=current',context);
 return {current,voice:context.voiceTools,elements,posts:()=>posts,menuloads:()=>menuloads,
  sentOrders,orderCards,notices,transcripts,finishTimer:()=>timer};
}
test('realtime voice order needs draft, explicit customer confirmation, backend receipt and final goodbye',async()=>{
 const h=createHarness();
 const order={customer_name:'Guest',order_type:'delivery',customer_phone:'0300 1234567',delivery_address:'House 12, Street 4, F-7, Islamabad',items:[{menu_item_id:5,quantity:1},{menu_item_id:6,quantity:1}]};
 await h.voice.prepareOrder(h.current,order);
 assert.equal(h.current.draft.total_minor,91000);
 assert.equal(h.posts(),0);
 assert.ok(h.notices.some(s=>s.includes('Draft order (not yet submitted)')));
 await assert.rejects(()=>h.voice.submitOrder(h.current,{confirmed:true}),/explicitly confirm/);
 assert.equal(h.posts(),0);
 h.voice.handleRealtime(h.current,{type:'conversation.item.input_audio_transcription.completed',
  item_id:'utterance1',transcript:'haan'});
 assert.ok(h.transcripts.some(e=>e.role==='user'&&e.text==='haan'));
 const placed=await h.voice.submitOrder(h.current,{confirmed:true});
 assert.equal(placed.order_id,123);
 assert.equal(h.posts(),1);
 assert.equal(h.sentOrders[0].client_request_id,h.current.requestId);
 assert.deepEqual([...h.sentOrders[0].items].map(i=>i.menu_item_id),[5,6]);
 assert.equal(h.sentOrders[0].order_type,'delivery');
 assert.equal(h.sentOrders[0].payment_method,'cod');
 assert.equal(h.sentOrders[0].customer_phone,'03001234567');
 assert.equal(h.sentOrders[0].delivery_address,'House 12, Street 4, F-7, Islamabad');
 assert.equal(h.orderCards.length,1);
 assert.equal(h.orderCards[0].tracking_token,'a'.repeat(48));
 assert.ok(h.notices.some(s=>/pending acceptance/.test(s)));
 assert.equal(h.current.closeAfterFinalReply,true);
 // An earlier audio buffer may stop after backend submission: do not end before goodbye.
 h.voice.handleRealtime(h.current,{type:'output_audio_buffer.stopped'});
 h.voice.handleRealtime(h.current,{type:'response.done',response:{output:[]}});
 assert.equal(typeof h.finishTimer(),'function');
 h.finishTimer()();
 assert.equal(h.elements.get('#voice-status').textContent,'Order submitted. Live conversation ended.');
 assert.equal(h.elements.get('#start-voice').disabled,false);
});
test('a short haan whose transcript arrives just after submit_order still places the order, and prices reach the AI as real amounts',async()=>{
 const h=createHarness();
 const draft=await h.voice.prepareOrder(h.current,{customer_name:'Guest',order_type:'pickup',customer_phone:'+923001234567',items:[{menu_item_id:5,quantity:1}]});
 assert.equal(draft.total_text,'420 rupees');
 assert.equal(draft.delivery_address,null);
 assert.equal(h.current.draft.payment_method,'cash_pickup');
 assert.equal(draft.total,420);
 assert.equal(draft.items[0].unit_price,420);
 assert.equal('total_minor' in draft,false);
 assert.equal(JSON.stringify(draft).includes('42000'),false);
 const pending=h.voice.submitOrder(h.current,{confirmed:true});
 setTimeout(()=>h.voice.handleRealtime(h.current,{type:'conversation.item.input_audio_transcription.completed',item_id:'u2',transcript:'ہاں۔'}),300);
 const placed=await pending;
 assert.equal(placed.order_id,123);
 assert.equal(h.posts(),1);
});
test('voice order asks for delivery or pickup, a phone number and a full address before the draft',async()=>{
 const h=createHarness();
 const base={customer_name:'A',items:[{menu_item_id:5,quantity:1}]};
 await assert.rejects(()=>h.voice.prepareOrder(h.current,base),/delivery or pickup/);
 await assert.rejects(()=>h.voice.prepareOrder(h.current,{...base,order_type:'delivery'}),/phone number/);
 await assert.rejects(()=>h.voice.prepareOrder(h.current,{...base,order_type:'delivery',customer_phone:'12'}),/phone number/);
 await assert.rejects(()=>h.voice.prepareOrder(h.current,{...base,order_type:'delivery',customer_phone:'03001234567'}),/full delivery address/);
 await assert.rejects(()=>h.voice.prepareOrder(h.current,{...base,order_type:'delivery',customer_phone:'03001234567',delivery_address:'abc'}),/full delivery address/);
 const ok=await h.voice.prepareOrder(h.current,{...base,order_type:'delivery',customer_phone:'03001234567',delivery_address:'Flat 3, Blue Area, Islamabad'});
 assert.equal(ok.status,'draft');
 assert.ok(h.notices.some(n=>/Delivery to: Flat 3, Blue Area/.test(n)&&/cash on delivery/.test(n)));
 assert.equal(h.posts(),0);
});
test('voice ordering blocks nonexistent items, unsafe quantities and ambiguous confirmation',async()=>{
 const h=createHarness();
 await assert.rejects(()=>h.voice.prepareOrder(h.current,{customer_name:'A',order_type:'pickup',customer_phone:'03001234567',
  items:[{menu_item_id:99,quantity:1}]}),/Invalid menu selection/);
 await assert.rejects(()=>h.voice.prepareOrder(h.current,{customer_name:'A',order_type:'pickup',customer_phone:'03001234567',
  items:[{menu_item_id:5,quantity:100}]}),/Invalid menu selection/);
 assert.equal(h.voice.explicitYes('no'),false);
 assert.equal(h.voice.explicitYes('nahin'),false);
 assert.equal(h.voice.explicitYes('haan'),true);
 assert.equal(h.voice.explicitYes('haan nahi'),false);
 assert.equal(h.voice.explicitYes('ہاں۔'),true);
 assert.equal(h.voice.explicitYes('Haan ji.'),true);
 assert.equal(h.voice.explicitYes('theek hai'),true);
 assert.equal(h.voice.explicitYes('Yes.'),true);
 assert.equal(h.voice.explicitYes('nahi theek nahi'),false);
 assert.equal(h.posts(),0);
});
