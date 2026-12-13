import {createHash} from 'node:crypto';
import {failure} from './m02-session.js';
import {headers,prepareWebIntake,registerWebIntake} from './web-intake.js';
export const publicOrigin='https://automotriz-clasa-sitio-publico.vercel.app';
const norm=v=>String(v??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().replace(/\s+/g,' ').toUpperCase();
const email=v=>String(v??'').trim().toLowerCase();
const tel=v=>{const s=String(v??'').trim(),d=s.replace(/\D/g,'');return /^\+?[0-9 ()-]{10,32}$/.test(s)&&/^(521?)?\d{10}$/.test(d)?d.slice(-10):''};
const row=r=>Array.from({length:27},(_,i)=>String(r[i]??''));
const no=()=>({ok:false,status:'NO REGISTRADO',review:true});
export function approvedProfileConfig(env){
 if(env.SOAC_PUBLIC_PROFILE_ENABLED!=='true'||env.SOAC_CUSTOMER_PORTAL_ENABLED!=='true'||env.SOAC_PUBLIC_PROFILE_ORIGIN!==publicOrigin)return null;
 const version=env.SOAC_PUBLIC_PROFILE_PRIVACY_VERSION,url=env.SOAC_PUBLIC_PROFILE_PRIVACY_URL;
 if(typeof version!=='string'||!/^[A-Za-z0-9_.-]{1,80}$/.test(version))return null;
 let u;try{u=new URL(url)}catch{return null}
 if(u.protocol!=='https:'||u.origin!==publicOrigin||u.username||u.password||u.hash||u.search||u.pathname==='/')return null;
 return {version,url:u.href};
}
export function stableProfileId(uid){
 // One retry identifier per verified Google/Firebase account, not a second customer table.
 const h=createHash('sha256').update('clasa-profile-v1:'+uid).digest('hex');
 return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);
}
export function verifiedInput(claims,input,config,now=Date.now()){
 const uid=claims?.uid||claims?.sub,age=now/1000-claims?.auth_time,mail=email(claims?.email);
 if(typeof uid!=='string'||!uid||claims?.email_verified!==true||claims?.firebase?.sign_in_provider!=='google.com'||!/^[^\s@]+@gmail\.com$/.test(mail)||!Number.isFinite(age)||age< -30||age>300)throw failure(401,'Confirma tu correo con Google.');
 if(!config||input?.privacyVersion!==config.version||input?.consent!==true||input?.operation!=='financiamiento'||email(input?.contact?.email)!==mail)throw failure(400,'Confirma tus datos y el aviso de privacidad.');
 const safe={requestId:stableProfileId(uid),operation:'financiamiento',consent:true,consentVersion:config.version,contact:{name:input.contact.name,phone:input.contact.phone,email:mail},vehicle:input.vehicle,preference:input.preference,rating:0};
 const wanted=prepareWebIntake(safe,now);return {safe,wanted,uid};
}
export function existingProfile(wanted,official,stored){
 if(!Array.isArray(official)||!Array.isArray(stored))throw failure(503,'Fuentes no verificadas.');
 const related=rs=>rs.filter(r=>email(r[18])===email(wanted[18])||tel(r[1])===wanted[1]||norm(r[0])===norm(wanted[0])||norm(r[10])===norm(wanted[10]));
 const a=related(official),b=related(stored);
 if(!a.length&&!b.length)return {mode:'create'};
 if(a.length!==1||b.length!==1)return {mode:'intake-review'};
 const x=a[0],y=b[0],folio=String(x[10]??'').trim();
 const match=r=>email(r[18])===email(wanted[18])&&tel(r[1])===wanted[1]&&norm(r[0])===norm(wanted[0])&&!!folio&&String(r[10]??'').trim()===folio&&!/POR IDENTIFICAR|SIN NOMBRE|DESCONOCIDO/.test(norm(r[0]));
 if(!match(x)||!match(y))return {mode:'review'};
 // Fail closed when the official record and BDC mirror have diverged.
 if(JSON.stringify(row(x))!==JSON.stringify(row(y)))return {mode:'review'};
 // A previously recorded profile is reused, never edited or represented as a newly saved financing request.
 if(folio===wanted[10]){
  // Reusing a stable identifier must never confirm a different commercial request.
  if(![2,3,20,21].every(i=>norm(x[i])===norm(wanted[i])))return {mode:'review'};
  return {mode:'verified'};
 }
 return {mode:'linked'};
}
export async function registerVerifiedProfile(pool,source,claims,input,config,now=Date.now(),register=registerWebIntake){
 const {safe,wanted,uid}=verifiedInput(claims,input,config,now);
 const official=await source.read();
 if(JSON.stringify(official.headers)!==JSON.stringify(headers))throw failure(503,'Fuente oficial no verificada.');
 const current=(await pool.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(r=>r.values_json);
 const state=existingProfile(wanted,official.rows,current).mode;
 if(state==='linked')return {ok:true,state:'linked',created:false}; // No operation write; do not claim updated.
 if(state==='verified')return {ok:true,state:'registered',status:'REGISTRADO Y VERIFICADO',created:false};
 if(state==='review')return no();
 // Rechecks all identity collisions under the existing BDC lock and verifies both writes.
 // Partial mirror can be recovered only with same stable ID and matching original fields.
 const result=await register(pool,'customer:'+uid,safe,source,now);
 return result.ok?{ok:true,state:'registered',status:'REGISTRADO Y VERIFICADO',created:true}:no();
}
