'use strict';
const $=id=>document.getElementById(id),CH='ev-camera-v1',params=new URLSearchParams(location.hash.slice(1)),nonce=params.get('n')||'',parentOrigin=params.get('o')||'',peer=window.opener,mode=params.get('m')==='scan'?'scan':'photo';
let scanner=null,scannerStarted=false,libraryPromise=null,lastCode='';
let connected=false,total=0,max=mode==='scan'?40:30,stream=null,starting=false,capturing=false,pending=null,seq=0,ended=false,timer=null,helloTimer=null,timedOut=false,backupURL='';
function allowed(s){try{const u=new URL(s),h=u.hostname;return u.origin===s&&u.protocol==='https:'&&(h==='script.google.com'||h==='script.googleusercontent.com'||/^[a-z0-9-]+-script\.googleusercontent\.com$/.test(h));}catch(_){return false;}}
function send(type,extra={}){try{peer.postMessage({channel:CH,nonce,type,...extra},parentOrigin);}catch(_){}}
function message(text,cls=''){$('status').textContent=text;$('status').className=cls;}
const hd=()=>['LAYOUT','SELLO','DOCUMENTO'].includes($('kind').value);
function controls(){
 const can=connected&&!ended&&!pending&&!starting&&!capturing&&total<max;
 $('count').hidden=!connected;$('count').textContent=total+' / '+max;
 $('options').hidden=!can||mode==='scan';$('activate').hidden=!can||!!stream||scannerStarted;$('take').hidden=!can||!stream||mode==='scan';
 $('fileScan').hidden=!can||mode!=='scan'||scannerStarted;$('video').hidden=mode==='scan';$('reader').hidden=mode!=='scan'||!scanner;
 $('waitTitle').textContent=mode==='scan'?'Registrando delivery':'Guardando fotografía';
 $('viewer').classList.toggle('waiting',!!pending);$('wait').hidden=!pending;$('viewer').hidden=!stream&&!scanner&&!pending;
 $('retry').hidden=!pending||!timedOut;$('backup').hidden=!pending||!backupURL;$('finish').disabled=starting||capturing||!!pending&&!timedOut;
 $('waitText').textContent=timedOut?(mode==='scan'?'Aún no se confirma el registro. Reintenta o revisa el formulario.':'El portal aún no confirma. Reintenta o descarga el respaldo.'):(mode==='scan'?'No escanees otro código hasta que vuelva a aparecer la cámara.':'No tomes otra foto hasta que vuelva a aparecer la cámara.');
 $('quality').textContent=hd()?'Documento HD · hasta 2560 px':'Evidencia · hasta 1920 px';
}
function stop(){
 if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$('video').srcObject=null;
 const old=scanner,wasStarted=scannerStarted;scanner=null;scannerStarted=false;
 if(old){Promise.resolve().then(()=>wasStarted?old.stop():undefined).catch(()=>{}).then(()=>{try{old.clear()}catch(_){}});}
}
function loadLibrary(){
 if(window.Html5Qrcode)return Promise.resolve();
 if(libraryPromise)return libraryPromise;
 libraryPromise=new Promise((resolve,reject)=>{const elem=document.createElement('script');elem.src='https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js';elem.crossOrigin='anonymous';elem.referrerPolicy='no-referrer';elem.onload=resolve;elem.onerror=()=>reject(Error('No se cargó el lector de códigos. Usa captura manual.'));document.head.appendChild(elem);}).catch(e=>{libraryPromise=null;throw e;});
 return libraryPromise;
}
function acceptCode(raw){
 if(ended||pending||capturing||total>=max)return;
 const code=String(raw||'').trim().toUpperCase();
 if(!/^[A-Z0-9][A-Z0-9#.$_\/-]{0,79}$/.test(code)){message('Código no válido. Enfoca un delivery.','warn');return;}
 if(scannerStarted&&code===lastCode)return;
 lastCode=code;pending={seq:++seq,delivery:code};
 if(scannerStarted)try{scanner.pause(true);}catch(_){}
 transmit();controls();
}
async function startScan(){
 if(!connected||ended||pending||starting||scannerStarted||total>=max)return;
 starting=true;controls();message('Activando lector de códigos…');
 let current=null;
 try{await loadLibrary();if(ended)return;
  current=new Html5Qrcode('reader');scanner=current;$('viewer').hidden=false;$('reader').hidden=false;
  await current.start({facingMode:'environment'},{fps:12,qrbox:(w,h)=>({width:Math.max(50,Math.floor(w*.8)),height:Math.max(50,Math.floor(Math.min(h*.7,w*.43)))})},text=>{if(scannerStarted&&scanner===current)acceptCode(text);},()=>{});
  if(ended||scanner!==current){try{await current.stop();current.clear();}catch(_){}return;}
  scannerStarted=true;message('Enfoca el código QR o de barras del delivery.');
 }catch(e){stop();message('No se pudo abrir el lector. '+(e.message||e)+' Usa una foto o captura manual.','warn');}
 finally{starting=false;controls();}
}
async function scanFile(){
 const file=$('scanFile').files[0];$('scanFile').value='';
 if(!file||ended||pending||starting||scannerStarted||total>=max)return;
 starting=true;controls();let reader;
 try{await loadLibrary();if(ended)return;reader=new Html5Qrcode('reader');$('viewer').hidden=false;$('reader').hidden=false;const code=await reader.scanFile(file,true);try{reader.clear()}catch(_){}reader=null;acceptCode(code);}
 catch(e){message('No se encontró un código legible. Prueba otra foto o registra manualmente.','warn');}
 finally{if(reader)try{reader.clear()}catch(_){}starting=false;controls();}
}
async function start(){
 if(mode==='scan')return startScan();
 if(!connected||ended||starting||stream||pending||total>=max)return;
 starting=true;controls();message('Activando cámara…');
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Este navegador no permite abrir cámara.');
  const next=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2160}}});
  if(ended){next.getTracks().forEach(t=>t.stop());return;}
  stream=next;$('video').srcObject=stream;$('viewer').hidden=false;await $('video').play();message('Enfoca la evidencia y captura.');
 }catch(e){stop();message('No se pudo iniciar la cámara: '+(e.message||e)+'. Revisa permisos de este sitio o sube fotos desde tu teléfono en el portal.','warn');}
 finally{starting=false;controls();}
}
function blob(c,q){return new Promise((r,j)=>c.toBlob(b=>b?r(b):j(Error('No se pudo crear imagen.')),'image/jpeg',q));}
async function resize(source,w,h,limit,q,maxB){
 const k=Math.min(1,limit/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));const ctx=c.getContext('2d',{alpha:false});ctx.drawImage(source,0,0,c.width,c.height);
 let b=await blob(c,q);while(b.size>maxB&&q>.35){q-=.1;b=await blob(c,q);}if(b.size>maxB)throw Error('Imagen demasiado grande.');return b;
}
function clearBackup(){if(backupURL)URL.revokeObjectURL(backupURL);backupURL='';$('backup').removeAttribute('href');}
async function take(){
 if(!connected||ended||pending||capturing||!stream||total>=max)return;
 const video=$('video'),active=stream,kind=$('kind').value,doc=hd();if(video.readyState<2)return message('Espera a que aparezca la imagen.','warn');
 capturing=true;controls();let bitmap=null;
 try{
  let src=video;
  if(typeof ImageCapture==='function')try{const original=await new ImageCapture(active.getVideoTracks()[0]).takePhoto();bitmap=await createImageBitmap(original);src=bitmap;}catch(_){}
  if(ended||stream!==active)return;
  const w=bitmap?bitmap.width:video.videoWidth,h=bitmap?bitmap.height:video.videoHeight;if(!w||!h)throw Error('No hay imagen disponible.');
  const image=await resize(src,w,h,doc?2560:1920,doc?.92:.85,3*1024*1024),thumb=await resize(src,w,h,360,.72,160*1024);
  if(ended||stream!==active)return;
  pending={seq:++seq,kind,image,thumb};backupURL=URL.createObjectURL(image);$('backup').href=backupURL;$('backup').download='evidencia-'+Date.now()+'.jpg';transmit();
 }catch(e){message(e.message,'warn');}finally{bitmap?.close();capturing=false;controls();}
}
function transmit(){if(!pending||ended)return;timedOut=false;message(mode==='scan'?'Registrando '+pending.delivery+'…':'Guardando fotografía en el portal…');send(mode,pending);clearTimeout(timer);timer=setTimeout(()=>{if(!pending)return;timedOut=true;message('Esperando confirmación. Si el teléfono pausó el portal, cambia a esa pestaña sin cerrarla y regresa aquí.','warn');controls();},8000);controls();}
function finish(notify=true){if(ended)return;ended=true;clearTimeout(timer);clearInterval(helloTimer);if(notify)send('finish');stop();clearBackup();pending=null;controls();message('Listo. Regresa a la pestaña del portal.','ok');try{peer?.focus();window.close()}catch(_){}}
window.addEventListener('message',e=>{
 if(e.source!==peer||e.origin!==parentOrigin)return;const d=e.data;if(!d||d.channel!==CH||d.nonce!==nonce)return;
 if(d.type==='init'&&!connected){if((d.mode||'photo')!==mode||!Number.isInteger(d.total)||d.total<0||d.total>max||d.max!==max)return;connected=true;total=d.total;clearInterval(helloTimer);controls();if(total<max)start();else message('Límite alcanzado.','ok');return;}
 if(d.type==='cancel'){finish(false);return;}
 if(d.type!=='ack'||!pending||d.seq!==pending.seq||typeof d.ok!=='boolean')return;
 clearTimeout(timer);
 if(!d.ok){
 if(mode==='scan'){pending=null;lastCode='';timedOut=false;if(scannerStarted)try{scanner.resume();}catch(_){}message(String(d.message||'No se registró el delivery.'),'warn');controls();return;}
 timedOut=true;message(String(d.message||'No se confirmó la fotografía.')+' Reintenta o descarga el respaldo.','warn');controls();return;
 }
 if(!Number.isInteger(d.total)||d.total<0||d.total>max){timedOut=true;message('Respuesta inesperada; revisa el portal.','warn');controls();return;}
 pending=null;timedOut=false;clearBackup();total=d.total;try{navigator.vibrate?.(70)}catch(_){}
 if(total>=max){stop();message('✓ Límite de '+max+' '+(mode==='scan'?'deliveries':'fotografías')+' alcanzado. Termina y vuelve al portal.','ok');}
 else if(mode==='scan'){if(scannerStarted)try{scanner.resume();}catch(_){}message((d.duplicate?'⚠ ':'✓ ')+String(d.message||'Delivery registrado.')+' Escanea el siguiente.',d.duplicate?'warn':'ok');}
 else message('✓ Fotografía guardada. Puedes tomar otra.','ok');
 controls();
});
$('title').textContent=mode==='scan'?'Escaneo continuo de deliveries':'Captura continua';$('finish').textContent=mode==='scan'?'Terminar escaneo y volver':'Terminar fotos y volver';$('fileScan').onclick=()=>$('scanFile').click();$('scanFile').onchange=scanFile;
$('activate').onclick=start;$('take').onclick=take;$('retry').onclick=transmit;$('kind').onchange=controls;
$('finish').onclick=()=>{if(!pending){finish();return;}if(timedOut)$('confirm').showModal();};$('stay').onclick=()=>$('confirm').close();$('leave').onclick=()=>{const d=$('confirm');d.close();finish();};
window.addEventListener('pagehide',stop);
if(window.top!==window.self||!peer||!allowed(parentOrigin)||!(/^[a-f0-9]{32}$/.test(nonce))){
 message('Abre la cámara desde el Portal de Evidencias. Este sitio no registra cargas por sí solo.','warn');$('finish').onclick=()=>window.close();
}else{send('hello');helloTimer=setInterval(()=>{if(!connected)send('hello');},2500);}
