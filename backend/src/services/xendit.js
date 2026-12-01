import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export function payoutConfig(env = process.env) {
  try {
    const db = new URL(env.DATABASE_URL);
    const testHost=['localhost','127.0.0.1'].includes(db.hostname) || (db.hostname===env.PAYOUT_TEST_HOST && db.hostname.endsWith('.neon.tech'));
    const replayMinutes=Number(env.PAYOUT_CONFIRMED_REPLAY_MINUTES || 0);
    if (!Number.isInteger(replayMinutes) || replayMinutes<0 || replayMinutes>60 ||
        [...db.searchParams.keys()].some(key=>!['sslmode','channel_binding'].includes(key)) ||
        env.PAYOUT_ENABLED !== 'true' || env.PAYOUT_PROVIDER !== 'xendit' || env.PAYOUT_MODE !== 'test' ||
        env.NODE_ENV === 'production' || !testHost ||
        db.pathname !== '/bank_sampah_payout_test' || !/^xnd_development_.+/.test(env.XENDIT_SECRET_KEY || '') ||
        !env.XENDIT_WEBHOOK_TOKEN || !env.XENDIT_BUSINESS_ID || !/^[a-f0-9]{64}$/i.test(env.PAYOUT_DATA_KEY || '')) return null;
    const channels = JSON.parse(env.PAYOUT_CHANNELS);
    if (!Array.isArray(channels) || !channels.length || new Set(channels.map(c=>c.code)).size!==channels.length ||
        !channels.every(c=>typeof c.label==='string' && c.label.trim() &&
        ['SWIFT','WALLET'].includes(c.type) && /^[A-Z0-9_]{3,30}$/.test(c.code) &&
        Number.isSafeInteger(c.min) && Number.isSafeInteger(c.max) && c.min>0 && c.max>=c.min &&
        Number.isInteger(c.digitsMin) && Number.isInteger(c.digitsMax) && c.digitsMin>=6 && c.digitsMin<=c.digitsMax && c.digitsMax<=24)) return null;
    const daily = Number(env.PAYOUT_DAILY_COUNT || 3);
    if (!Number.isInteger(daily) || daily<1 || daily>100) return null;
    return {channels,daily,replayMinutes,business:env.XENDIT_BUSINESS_ID,token:env.XENDIT_WEBHOOK_TOKEN,
      key:Buffer.from(env.PAYOUT_DATA_KEY,'hex'),secret:env.XENDIT_SECRET_KEY};
  } catch { return null; }
}

export function seal(key, body) {
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key,iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(body),'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');
}
export function unseal(key, text) {
  const data=Buffer.from(text,'base64'), cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
  cipher.setAuthTag(data.subarray(12,28));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString());
}

export function xenditProvider(config) {
  async function request(path,init) {
    const response=await fetch('https://api.xendit.co/v3/payouts'+path,{...init,redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Basic '+Buffer.from(config.secret+':').toString('base64'),'api-version':'2025-09-01','Content-Type':'application/json',...init.headers}});
    if (!response.ok) {
      const error = new Error('Xendit HTTP '+response.status);
      if(init.method==='POST' && response.status===400) {
        const body=await response.json().catch(()=>({}));
        if(['API_VALIDATION_ERROR','INVALID_VALUE_ERROR'].includes(body.error_code))error.rejection=body.error_code;
      }
      throw error;
    }
    return response.json();
  }
  return {create:(ref,body)=>request('',{method:'POST',headers:{'idempotency-key':ref},body:JSON.stringify(body)}),
    get:id=>request('/'+encodeURIComponent(id),{method:'GET'})};
}
