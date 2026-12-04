/* Compact, lossless cloud transport. Legacy protected Base64 remains readable. */
(function(host){
 'use strict';
 const PREFIX='acgz1:',MAX_CODE=32*1024*1024,MAX_RAW=22*1024*1024,MAX_CLOUD_BYTES=850000;
 const encoder=new TextEncoder();
 const size=code=>encoder.encode(code).length;
 function bytesToBase64(bytes){let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return host.btoa(binary);}
 function base64Bytes(text){if(typeof text!=='string'||!text.length||text.length>MAX_CODE||text.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(text))throw Error('Invalid backup code.');const binary=host.atob(text);if(host.btoa(binary)!==text)throw Error('Invalid backup code.');return Uint8Array.from(binary,c=>c.charCodeAt(0));}
 function boundedChunks(limit){
  const chunks=[];let length=0;
  return {push(chunk){length+=chunk.length;if(length>limit)throw Error('Backup exceeds the safe decoded size.');chunks.push(chunk);},
   finish(){const result=new Uint8Array(length);let at=0;for(const chunk of chunks){result.set(chunk,at);at+=chunk.length;}return result;}};
 }
 async function stream(bytes,Constructor,limit){
  const reader=new Blob([bytes]).stream().pipeThrough(new Constructor('gzip')).getReader(),out=boundedChunks(limit);
  try{while(true){const {value,done}=await reader.read();if(done)return out.finish();out.push(value);}}
  catch(error){void reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
 }
 async function gzip(bytes){
  if(host.CompressionStream){try{return await stream(bytes,host.CompressionStream,MAX_CODE);}catch(error){if(!host.CloudGzipFallback)throw error;}}
  return host.CloudGzipFallback().gzip(bytes);
 }
 async function gunzip(bytes){
  if(bytes.length<18||bytes[0]!==31||bytes[1]!==139||bytes[2]!==8)throw Error('Invalid gzip backup code.');
  // Game saves use one member. ISIZE lets us reject huge outputs early; the
  // streaming/chunk limit independently protects against a falsified trailer.
  const expected=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(bytes.length-4,true);
  if(expected>MAX_RAW)throw Error('Backup exceeds the safe decoded size.');
  let result;
  if(host.DecompressionStream)result=await stream(bytes,host.DecompressionStream,MAX_RAW);
  else{
   const {Inflate}=host.CloudGzipFallback(),inflater=new Inflate({windowBits:31,chunkSize:32768}),out=boundedChunks(MAX_RAW);
   inflater.onData=chunk=>out.push(chunk);
   if(!inflater.push(bytes,true)||inflater.err||inflater.strm.avail_in!==0)throw Error('Invalid gzip backup code.');
   result=out.finish();
  }
  if(result.length!==expected)throw Error('Invalid gzip backup length.');
  return result;
 }
 async function pack(protectedCode){
  const raw=base64Bytes(protectedCode);if(raw.length>MAX_RAW)throw Error('Backup exceeds the safe decoded size.');
  const compact=PREFIX+bytesToBase64(await gzip(raw));return compact.length<protectedCode.length?compact:protectedCode;
 }
 async function unpack(code){
  if(typeof code!=='string'||!code.length||code.length>MAX_CODE)throw Error('Backup code exceeds the safe size.');
  if(!code.startsWith(PREFIX))return code;
  return bytesToBase64(await gunzip(base64Bytes(code.slice(PREFIX.length))));
 }
 // Synchronous, local-only transport for atomic Web Storage writes. The
 // versioned prefix is distinct from protected Cloud/backup codes.
 const LOCAL_PREFIX='aclocal1:',decoder=new TextDecoder('utf-8',{fatal:true});
 const isLocalPacked=raw=>typeof raw==='string'&&raw.startsWith(LOCAL_PREFIX);
 function packLocal(raw){
  if(isLocalPacked(raw)||raw.length<4096||!host.CloudGzipFallback)return raw;
  const bytes=encoder.encode(raw);
  if(bytes.length>MAX_RAW)return raw;
  const packed=LOCAL_PREFIX+bytesToBase64(host.CloudGzipFallback().gzip(bytes,{level:3}));
  return packed.length<raw.length?packed:raw;
 }
 function unpackLocal(raw){
  if(!isLocalPacked(raw))return raw;
  const bytes=base64Bytes(raw.slice(LOCAL_PREFIX.length));
  if(bytes.length<18||bytes[0]!==31||bytes[1]!==139||bytes[2]!==8)throw Error('Invalid local save.');
  const expected=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(bytes.length-4,true);
  if(expected>MAX_RAW)throw Error('Local save exceeds the safe decoded size.');
  const {Inflate}=host.CloudGzipFallback(),inflater=new Inflate({windowBits:31,chunkSize:32768}),out=boundedChunks(expected);
  inflater.onData=chunk=>out.push(chunk);
  if(!inflater.push(bytes,true)||inflater.err||inflater.strm.avail_in!==0)throw Error('Invalid local save.');
  const result=out.finish();
  if(result.length!==expected)throw Error('Invalid local save length.');
  return decoder.decode(result);
 }
 // One canonical integer for the stack; the image, name and lock state come
 // from the local item registry. Accept older full-stack saves without doubling.
 const INVENTORY_KEY='anime_card_rng_items_v1',TREASURE_ID='treasure_chest';
 function compactInventory(value){
  if(!value||typeof value!=='object'||!value.items||typeof value.items!=='object')return value;
  const array=Array.isArray(value.items),legacy=array?value.items.find(item=>item?.id===TREASURE_ID):value.items[TREASURE_ID];
  const raw=Object.hasOwn(value,'treasureChests')?value.treasureChests:(legacy&&typeof legacy==='object'?legacy.quantity??legacy.count:legacy);
  const n=Number(raw),treasureChests=Number.isFinite(n)?Math.min(Number.MAX_SAFE_INTEGER,Math.max(0,Math.floor(n))):0;
  const items=array?value.items.filter(item=>item?.id!==TREASURE_ID):Object.fromEntries(Object.entries(value.items).filter(([id])=>id!==TREASURE_ID));
  const compact={...value,items,treasureChests};
  // Worthiness and non-default rolls travel with the two cube counts.
  // Empty legacy/default maps need no representation on disk or on the wire.
  if(compact.statPotential&&typeof compact.statPotential==='object'&&!Array.isArray(compact.statPotential)&&!Object.keys(compact.statPotential).length)delete compact.statPotential;
  if(compact.godValleyPending===null)delete compact.godValleyPending;
  if(compact.winter&&typeof compact.winter==='object'&&!Array.isArray(compact.winter)){
    compact.winter=Object.fromEntries(Object.entries(compact.winter).filter(([,v])=>v!==0));
    if(!Object.keys(compact.winter).length)delete compact.winter;
  }
  return compact;
 }
 // Use only progression for comparison. The live clock still travels in a
 // snapshot, but changing weather/time alone must not produce a cloud write.
 function progression(bundle,summary,mainKey){const storage={...bundle.storage};if(Object.hasOwn(storage,INVENTORY_KEY))storage[INVENTORY_KEY]=compactInventory(storage[INVENTORY_KEY]);const main={...storage[mainKey]};delete main.weather;delete main.lastResultId;storage[mainKey]=main;return host.OnlineUtils.stable({storage,summary});}
 host.CloudSaveCodec=Object.freeze({pack,unpack,packLocal,unpackLocal,isLocalPacked,size,compactInventory,progression,MAX_CLOUD_BYTES,MAX_CODE});
})(window);
