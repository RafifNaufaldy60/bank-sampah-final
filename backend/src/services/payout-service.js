import { randomUUID,createHmac,timingSafeEqual } from 'node:crypto';
import { ensure } from '../utils/errors.js';
import * as v from '../utils/validation.js';
import { verifyPassword,digest } from '../utils/security.js';
import { seal,unseal } from './xendit.js';

export const publicColumns='ref,nominal,channel,akhir,status,failure_code,dibuat,diperbarui';
export async function checkTestDatabase(db,config) {
  if (!config) return false;
  const row=(await db.query("SELECT current_database()='bank_sampah_payout_test' AND current_setting('bank_sampah.test_business',true)=$1 AS ok",[config.business])).rows[0];
  return row?.ok===true;
}

export async function reserve(db,config,user,input,requestKey) {
  ensure(config,503,'PAYOUT_NONAKTIF','Penarikan uji belum tersedia.');
  v.fields(input,['nominal','channel','nomor','nama','password']);
  const key=v.uuid(requestKey), amount=Number(v.id(input.nominal,'Nominal',BigInt(Number.MAX_SAFE_INTEGER)));
  const channel=config.channels.find(c=>c.code===input.channel);
  ensure(channel && amount>=channel.min && amount<=channel.max,400,'NOMINAL_TIDAK_VALID','Periksa channel dan batas nominal.');
  const number=v.text(input.nomor,'Nomor tujuan',{min:channel.digitsMin,max:channel.digitsMax});
  ensure(/^\d+$/.test(number) && (channel.type!=='WALLET' || number.startsWith('08')),400,'TUJUAN_TIDAK_VALID','Format tujuan tidak sesuai.');
  const name=v.text(input.nama,'Nama penerima',{max:50});
  ensure(name.toLocaleLowerCase('id')===user.nama.toLocaleLowerCase('id'),400,'TUJUAN_TIDAK_VALID','Gunakan rekening atas nama sendiri.');
  const fingerprint=createHmac('sha256',config.key).update(JSON.stringify([amount,channel.code,number,name])).digest('hex');
  const password=v.password(input.password);
  const limit=await db.query(`INSERT INTO payout_rate(nasabah_id,mulai,jumlah) VALUES($1,now(),1)
    ON CONFLICT(nasabah_id) DO UPDATE SET
    jumlah=CASE WHEN payout_rate.mulai<now()-interval '15 minutes' THEN 1 ELSE payout_rate.jumlah+1 END,
    mulai=CASE WHEN payout_rate.mulai<now()-interval '15 minutes' THEN now() ELSE payout_rate.mulai END RETURNING jumlah`,[user.id]);
  ensure(limit.rows[0].jumlah<=5,429,'BATAS_PERCOBAAN','Coba kembali setelah 15 menit.');
  return db.transaction(async client=>{
    const account=(await client.query("SELECT password_hash FROM akun WHERE id=$1 AND peran='nasabah' AND aktif AND status_akun='active' AND nama=$2 AND (login_locked_until IS NULL OR login_locked_until<=now()) FOR UPDATE",[user.id,user.nama])).rows[0];
    ensure(account && await verifyPassword(password,account.password_hash),403,'SANDI_SALAH','Verifikasi kata sandi gagal.');
    const previous=(await client.query(`SELECT ${publicColumns},payload_hash FROM penarikan_saldo WHERE nasabah_id=$1 AND kunci=$2`,[user.id,key])).rows[0];
    if(previous){const {payload_hash,...publicRow}=previous;ensure(payload_hash===fingerprint,409,'KUNCI_BERBEDA_ISI','Permintaan ulang berbeda.');return publicRow;}
    const stats=(await client.query(`SELECT count(*) AS jumlah FROM penarikan_saldo WHERE nasabah_id=$1 AND dibuat>now()-interval '24 hours'`,[user.id])).rows[0];
    ensure(Number(stats.jumlah)<config.daily,429,'BATAS_PENARIKAN','Batas penarikan harian tercapai.');
    const balance=(await client.query('SELECT saldo_rp FROM v_saldo_nasabah WHERE nasabah_id=$1',[user.id])).rows[0];
    ensure(BigInt(balance.saldo_rp)>=BigInt(amount),422,'SALDO_KURANG','Saldo tersedia tidak mencukupi.');
    // A first payout to a destination waits before dispatch. Compare a keyed digest, never the masked suffix.
    const destination=createHmac('sha256',config.key).update(JSON.stringify([channel.code,number,name])).digest('hex');
    const ref=randomUUID();
    const parts=name.split(/\s+/);
    const body={reference_id:ref,recipient:{type:'INDIVIDUAL',given_name:parts.shift(),...(parts.length?{surname:parts.join(' ')}:{}),relationship:'CUSTOMER',
      account_details:{currency:'IDR',account_country:'ID',account_holder_name:name,account_number:number,routing_type_1:channel.type,routing_value_1:channel.code}},
      payout_details:{source_currency:'IDR',destination_currency:'IDR',source_amount:amount},source_of_fund:'BUSINESS_REVENUE',purpose_code:'OTHER',description:'Tarik saldo'};
    return (await client.query(`INSERT INTO penarikan_saldo(ref,nasabah_id,kunci,payload_hash,nominal,channel,tujuan,akhir,tujuan_hash,business_id,berikutnya)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN EXISTS(SELECT 1 FROM penarikan_saldo WHERE nasabah_id=$2 AND tujuan_hash=$9 AND status='succeeded') THEN now() ELSE now()+interval '15 minutes' END)
      RETURNING ${publicColumns}`,[ref,user.id,key,fingerprint,amount,channel.code,seal(config.key,body),number.slice(-4),destination,config.business])).rows[0];
  });
}

const states={ACCEPTED:'processing',ROUTING:'processing',REQUESTED:'processing',READY:'processing',LOCKED:'processing',
  PENDING_COMPLIANCE_ASSESSMENT:'pending_compliance',FAILED:'failed',REJECTED:'failed',CANCELLED:'failed',EXPIRED:'failed',SUCCEEDED:'succeeded',REVERSED:'reversed'};
export async function recordStatus(db,config,data,business) {
  ensure(data && typeof data.reference_id==='string' && /^po-[a-zA-Z0-9-]{1,80}$/.test(data.payout_id) &&
    business===config.business && (!data.business_id || data.business_id===business),422,'EVENT_TIDAK_VALID','Identitas payout tidak sesuai.');
  const ref=v.uuid(data.reference_id);
  await db.transaction(async client=>{
    const row=(await client.query('SELECT * FROM penarikan_saldo WHERE ref=$1 FOR UPDATE',[ref])).rows[0];
    ensure(row && row.business_id===business && (!row.payout_id || row.payout_id===data.payout_id),422,'REFERENSI_TIDAK_VALID','Referensi payout tidak cocok.');
    const account=unseal(config.key,row.tujuan).recipient.account_details, received=data.recipient?.account_details;
    ensure(data.source_currency==='IDR' && data.destination_currency==='IDR' && data.source_amount===Number(row.nominal) &&
      data.destination_amount===Number(row.nominal) && received && Object.keys(account).every(k=>account[k]===received[k]),
      422,'PAYOUT_TIDAK_COCOK','Nominal atau tujuan payout tidak cocok.');
    const next=states[data.status] || 'unknown';
    await client.query('INSERT INTO payout_event(ref,payout_id,status) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[ref,data.payout_id,data.status]);
    const updated=Number.isFinite(Date.parse(data.updated)) ? new Date(data.updated) : null;
    const final=['succeeded','failed','reversed'].includes(next);
    if (['reversed','failed'].includes(row.status) || (row.status==='succeeded' && next!=='reversed') ||
        (!final && row.provider_updated && (!updated || updated<row.provider_updated))) return;
    if(['succeeded','reversed'].includes(next))
      await client.query("INSERT INTO mutasi_penarikan(ref,jenis) VALUES($1,'debit') ON CONFLICT DO NOTHING",[ref]);
    if(next==='reversed') await client.query("INSERT INTO mutasi_penarikan(ref,jenis) VALUES($1,'reversal') ON CONFLICT DO NOTHING",[ref]);
    const failure=typeof data.failure_code==='string' && /^[A-Z_]{1,60}$/.test(data.failure_code) ? data.failure_code : null;
    await client.query(`UPDATE penarikan_saldo SET status=$2,payout_id=$3,failure_code=$4,provider_updated=greatest(provider_updated,$5::timestamptz),diperbarui=now(),
      berikutnya=now()+CASE WHEN $2='succeeded' THEN interval '1 day' ELSE interval '1 minute' END WHERE ref=$1`,[ref,next,data.payout_id,failure,updated]);
  });
}

export function validCallback(config,token) {
  return Boolean(config && token && timingSafeEqual(Buffer.from(digest(token)),Buffer.from(digest(config.token))));
}

export async function workOnce(db,config,provider) {
  // Claim commits before network I/O. Replay requires an explicitly confirmed provider window.
  const row=(await db.query(`WITH candidate AS (SELECT ref FROM penarikan_saldo
    WHERE business_id=$1 AND berikutnya<=now() AND status NOT IN ('failed','reversed') AND (dikirim IS NULL OR payout_id IS NOT NULL
      OR dikirim>now()-$2::integer*interval '1 minute')
    ORDER BY berikutnya LIMIT 1 FOR UPDATE SKIP LOCKED)
    UPDATE penarikan_saldo p SET percobaan=percobaan+1,dikirim=coalesce(dikirim,now()),berikutnya=now()+interval '1 minute',
    status=CASE WHEN p.status='pending' THEN 'unknown' ELSE p.status END FROM candidate WHERE p.ref=candidate.ref RETURNING p.*`,[config.business,config.replayMinutes || 0])).rows[0];
  if(!row)return;
  let result;
  try {
    result=row.payout_id ? await provider.get(row.payout_id) : await provider.create(row.ref,unseal(config.key,row.tujuan));
  } catch(error) {
    if(!row.payout_id && row.percobaan===1 && error.rejection) {
      await db.query("UPDATE penarikan_saldo SET status='failed',failure_code=$2,diperbarui=now() WHERE ref=$1 AND payout_id IS NULL AND status='unknown'",[row.ref,error.rejection]);
      return;
    }
    throw error;
  }
  await recordStatus(db,config,result,result.business_id);
}

export function startWorker(db,config,provider) {
  let timer,stopped=false;
  async function tick(){
    try{await workOnce(db,config,provider)}catch{console.error('Rekonsiliasi payout tertunda. Periksa antrian dan Dashboard Test Mode.')}
    if(!stopped)timer=setTimeout(tick,2500);
  }
  tick();
  return ()=>{stopped=true;clearTimeout(timer)};
}
