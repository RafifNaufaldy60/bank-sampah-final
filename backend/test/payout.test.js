import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {isolatedDatabase} from './helpers/isolated-db.js';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {digest} from '../src/utils/security.js';
import {hashPassword} from '../src/utils/security.js';
import {todayJakarta} from '../src/utils/dates.js';
import {saveDeposit} from '../src/services/deposit-service.js';
import {reserve,workOnce,recordStatus,validCallback} from '../src/services/payout-service.js';
import {payoutConfig} from '../src/services/xendit.js';
import {saveCatalogItem} from '../src/services/catalog-service.js';
import {payoutController} from '../src/controllers/payout-controller.js';

test('Test Mode incomplete and production credentials remain disabled',()=>{
  assert.equal(payoutConfig({}),null);
  assert.equal(payoutConfig({PAYOUT_ENABLED:'true',PAYOUT_MODE:'test',XENDIT_SECRET_KEY:'production'}),null);
});

test('PostgreSQL terisolasi: katalog, setoran, reservasi, worker dan callback simulasi',async()=>{
  const {db,cleanup}=await isolatedDatabase();
  try {
    const password='Sandi-Uji-Terisolasi-123';
    const actors=(await db.query(`INSERT INTO akun(nama,email,password_hash,peran,aktif,status_akun,is_ketua) VALUES
      ('Uji Nasabah','n@example.test',$1,'nasabah',true,'active',false),
      ('Uji Ketua','k@example.test',$1,'pengelola',true,'active',true),
      ('Uji Pengelola','p@example.test',$1,'pengelola',true,'active',false) RETURNING id,nama`,[await hashPassword(password)])).rows;
    const [user,...managers]=actors;
    const server=createApp(db,{origins:[],sessionHours:24}).listen(0,'127.0.0.1');
    await once(server,'listening');
    try{
      for(const actor of actors){
        const token=randomBytes(32).toString('base64url');
        await db.query("INSERT INTO sesi_login(akun_id,token_hash,kedaluwarsa_pada) VALUES($1,$2,now()+interval '1 hour')",[actor.id,digest(token)]);
        const api=(path,options={})=>fetch('http://127.0.0.1:'+server.address().port+'/api'+path,{...options,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token}});
        const manager=actor.id!==user.id;
        assert.equal((await api('/pengelola/katalog')).status,manager?200:403);
        assert.equal((await api('/pengelola/katalog',{method:'POST',body:'{}'})).status,manager?400:403);
        assert.equal((await api('/penarikan/channel')).status,manager?403:200);
        assert.equal((await api('/penarikan',{method:'POST',body:'{}'})).status,manager?403:503);
        if(!manager)assert.equal((await api('/penarikan/'+randomUUID())).status,404);
      }
    } finally {await new Promise(resolve=>server.close(resolve))}
    const config={key:randomBytes(32),business:'mock-business',token:randomUUID(),daily:10,
      channels:[{label:'Simulasi',type:'WALLET',code:'MOCK',min:100,max:10000,digitsMin:10,digitsMax:13}]};
    const catalog={nama:'Jenis uji baru',panduan:'Bersih',kategori:'Kertas',harga_per_kg:'2500',tampil:true};
    const item=await saveCatalogItem(db,null,catalog);
    const deposit={nasabah_id:user.id,tanggal_setoran:todayJakarta(),rincian:[{jenis_sampah_id:item.id,berat_kg:'2',harga_dikonfirmasi:'2500'}]};
    const balance=async()=> (await db.query('SELECT * FROM v_saldo_nasabah WHERE nasabah_id=$1',[user.id])).rows[0];
    for(const manager of managers){
      for(const metode_penerimaan of ['tunai','tabungan']){
        const body={...deposit,metode_penerimaan,tunai_dibayar:true},key=randomUUID();
        const saved=await saveDeposit(db,body,key,manager);
        assert.equal(saved.data.metode_penerimaan,metode_penerimaan);
        assert.equal((await saveDeposit(db,body,key,manager)).replayed,true);
      }
    }
    assert.equal((await balance()).saldo_rp,'10000');
    await saveCatalogItem(db,item.id,{...catalog,revisi:item.revisi,harga_per_kg:'3500'});
    await assert.rejects(saveCatalogItem(db,item.id,{...catalog,revisi:item.revisi}),{code:'REVISI_BERUBAH'});
    await assert.rejects(saveDeposit(db,{...deposit,metode_penerimaan:'tabungan'},randomUUID(),managers[0]),{code:'HARGA_BERUBAH'});
    assert.equal((await balance()).saldo_rp,'10000');
    const input={nominal:'8000',channel:'MOCK',nomor:'08123456789',nama:user.nama,password};
    for(const nominal of ['0','-1','50','20000'])await assert.rejects(reserve(db,config,user,{...input,nominal},randomUUID()));
    await assert.rejects(reserve(db,config,user,{...input,nomor:'invalid'},randomUUID()));
    await assert.rejects(reserve(db,null,user,input,randomUUID()),{status:503});
    const key=randomUUID(), requests=await Promise.allSettled([key,key,randomUUID()].map(k=>reserve(db,config,user,input,k)));
    assert.equal((await db.query('SELECT count(*) FROM penarikan_saldo')).rows[0].count,'1');
    assert.ok(requests.some(r=>r.status==='rejected' && r.reason.code==='SALDO_KURANG'));
    const ref=requests.find(r=>r.status==='fulfilled').value.ref;
    assert.equal((await balance()).saldo_rp,'2000');
    assert.equal((await balance()).saldo_buku_rp,'10000');
    let accepted,posts=0;
    const provider={create:async(reference,body)=>{
      posts++;
      accepted={payout_id:'po-'+randomUUID(),reference_id:reference,source_currency:'IDR',destination_currency:'IDR',
        source_amount:8000,destination_amount:8000,recipient:body.recipient,business_id:config.business,status:'ACCEPTED'};
      throw new Error('Simulated timeout after acceptance');
    },get:async()=>({...accepted,status:'SUCCEEDED'})};
    await db.query("UPDATE penarikan_saldo SET berikutnya=now()");
    await assert.rejects(workOnce(db,config,provider));
    await workOnce(db,config,provider);
    assert.equal(posts,1);
    assert.equal((await balance()).dicadangkan_rp,'8000');
    assert.equal(validCallback(config,'invalid'),false);
    assert.equal(validCallback(config,config.token),true);
    const callback=payoutController(db,config,async()=>true).webhook;
    const send=(status,event,changes={},token=config.token)=>callback({get:()=>token,body:{business_id:config.business,event,data:{...accepted,status,...changes}}},{sendStatus:()=>{}});
    await assert.rejects(send('SUCCEEDED','v3_payout.succeeded',{},'wrong'),{status:403});
    await assert.rejects(send('SUCCEEDED','v3_payout.succeeded',{source_amount:1}),{status:422});
    await recordStatus(db,config,accepted,config.business);
    await db.query('UPDATE penarikan_saldo SET berikutnya=now()');
    await workOnce(db,config,provider);
    await send('SUCCEEDED','v3_payout.succeeded');
    assert.equal((await balance()).saldo_buku_rp,'2000');
    await send('REVERSED','v3_payout.reversed');
    await send('REVERSED','v3_payout.reversed');
    await send('SUCCEEDED','v3_payout.succeeded');
    assert.equal((await balance()).saldo_rp,'10000');
    assert.equal((await db.query('SELECT count(*) FROM mutasi_penarikan WHERE ref=$1',[ref])).rows[0].count,'2');
    const another=await reserve(db,config,user,input,randomUUID());
    await recordStatus(db,config,{...accepted,reference_id:another.ref,payout_id:'po-'+randomUUID(),status:'FAILED',failure_code:'INSUFFICIENT_BALANCE'},config.business);
    assert.equal((await db.query('SELECT failure_code FROM penarikan_saldo WHERE ref=$1',[another.ref])).rows[0].failure_code,'INSUFFICIENT_BALANCE');
    assert.equal((await balance()).saldo_rp,'10000');
  }finally{await cleanup()}
});
