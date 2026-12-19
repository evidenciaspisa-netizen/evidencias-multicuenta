'use strict';
const $=id=>document.getElementById(id),CH='ev-camera-v1',params=new URLSearchParams(location.hash.slice(1)),nonce=params.get('n')||'',parentOrigin=params.get('o')||'',peer=window.opener;
let connected=false,total=0,max=30,stream=null,starting=false,capturing=false,pending=null,seq=0,ended=false,timer=null,helloTimer=null,timedOut=false,backupURL='';
function allowed(s){try{const u=new URL(s),h=u.hostname;return u.origin===s&&u.protocol==='https:'&&(h==='script.google.com'||h==='script.googleusercontent.com'||/^[a-z0-9-]+-script\.googleusercontent\.com$/.test(h));}catch(_){return false;}}
function send(type,extra={}){try{peer.postMessage({channel:CH,nonce,type,...extra},parentOrigin);}catch(_){}}
function message(text,cls=''){$('status').textContent=text;$('status').className=cls;}
const hd=()=>['LAYOUT','SELLO','DOCUMENTO'].includes($('kind').value);
function controls(){
 const can=connected&&!ended&&!pending&&!starting&&!capturing&&total<max;
 $('count').hidden=!connected;$('count').textContent=total+' / '+max;
 $('options').hidden=!can;$('activate').hidden=!can||!!stream;$('take').hidden=!can||!stream;
 $('viewer').classList.toggle('waiting',!!pending);$('wait').hidden=!pending;$('viewer').hidden=!stream&&!pending;
 $('retry').hidden=!pending||!timedOut;$('backup').hidden=!pending||!backupURL;$('finish').disabled=starting||capturing||!!pending&&!timedOut;
 $('waitText').textContent=timedOut?'El portal aún no confirma. Reintenta o descarga el respaldo.':'No tomes otra foto hasta que vuelva a aparecer la cámara.';
 $('quality').textContent=hd()?'Documento HD · hasta 2560 px':'Evidencia · hasta 1920 px';
}
function stop(){if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$('video').srcObject=null;}
async function start(){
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
function transmit(){if(!pending||ended)return;timedOut=false;message('Guardando fotografía en el portal…');send('photo',pending);clearTimeout(timer);timer=setTimeout(()=>{if(!pending)return;timedOut=true;message('Esperando confirmación. Si el teléfono pausó el portal, cambia a esa pestaña sin cerrarla y regresa aquí.','warn');controls();},8000);controls();}
function finish(notify=true){if(ended)return;ended=true;clearTimeout(timer);clearInterval(helloTimer);if(notify)send('finish');stop();clearBackup();pending=null;controls();message('Listo. Regresa a la pestaña del portal.','ok');try{peer?.focus();window.close()}catch(_){}}
window.addEventListener('message',e=>{
 if(e.source!==peer||e.origin!==parentOrigin)return;const d=e.data;if(!d||d.channel!==CH||d.nonce!==nonce)return;
 if(d.type==='init'&&!connected){if(!Number.isInteger(d.total)||d.total<0||d.total>30||d.max!==30)return;connected=true;total=d.total;clearInterval(helloTimer);controls();if(total<max)start();else message('Máximo de fotografías alcanzado.','ok');return;}
 if(d.type==='cancel'){finish(false);return;}
 if(d.type!=='ack'||!pending||d.seq!==pending.seq||typeof d.ok!=='boolean')return;
 clearTimeout(timer);
 if(!d.ok){timedOut=true;message(String(d.message||'No se confirmó la fotografía.')+' Reintenta o descarga el respaldo.','warn');controls();return;}
 if(!Number.isInteger(d.total)||d.total<0||d.total>max){timedOut=true;message('Respuesta inesperada; revisa el portal.','warn');controls();return;}
 pending=null;timedOut=false;clearBackup();total=d.total;try{navigator.vibrate?.(70)}catch(_){}
 if(total>=max){stop();message('✓ Límite de 30 fotografías alcanzado. Termina y vuelve al portal.','ok');}else message('✓ Fotografía guardada. Puedes tomar otra.','ok');
 controls();
});
$('activate').onclick=start;$('take').onclick=take;$('retry').onclick=transmit;$('kind').onchange=controls;
$('finish').onclick=()=>{if(!pending){finish();return;}if(timedOut)$('confirm').showModal();};$('stay').onclick=()=>$('confirm').close();$('leave').onclick=()=>{const d=$('confirm');d.close();finish();};
window.addEventListener('pagehide',stop);
if(window.top!==window.self||!peer||!allowed(parentOrigin)||!(/^[a-f0-9]{32}$/.test(nonce))){
 message('Abre la cámara desde el Portal de Evidencias. Este sitio no registra cargas por sí solo.','warn');$('finish').onclick=()=>window.close();
}else{send('hello');helloTimer=setInterval(()=>{if(!connected)send('hello');},2500);}
