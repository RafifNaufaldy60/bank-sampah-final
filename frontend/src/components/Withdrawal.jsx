import {useEffect,useRef,useState} from 'react'
import {api,normalizeError} from '../services/api'
import {rupiah} from './pengelola/format'
import '../styles/catalog-editor.css'

import {dashboardAsset} from './pengelola/navigation'
const labels={pending:'Menunggu',processing:'Sedang diproses',pending_compliance:'Dalam pemeriksaan',unknown:'Menunggu kepastian',succeeded:'Berhasil',failed:'Gagal',reversed:'Dana dikembalikan'}
export function WithdrawalDialog({user,balance,close,saved}) {
  const dialog=useRef(null),lock=useRef(false)
  const [channels,setChannels]=useState(null),[type,setType]=useState('WALLET'),[code,setCode]=useState('')
  const [number,setNumber]=useState(''),[amount,setAmount]=useState(''),[password,setPassword]=useState('')
  const [review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const [recovered,setRecovered]=useState(null)
  const storage='withdrawal-request-'+user.id
  const available=(channels || []).filter(c=>c.type===type)
  const channel=available.find(c=>c.code===code) || available[0]
  useEffect(()=>{
    dialog.current.showModal()
    const controller=new AbortController()
    const pending=sessionStorage.getItem(storage)
    async function load(){
      if(pending){
        const lookup=await api.get('/penarikan/permintaan/'+pending,{signal:controller.signal})
        if(lookup.data.data){
          setRecovered(lookup.data.data);sessionStorage.removeItem(storage);return
        }
      }
      const {data}=await api.get('/penarikan/channel',{signal:controller.signal})
      if(controller.signal.aborted)return
      setChannels(data.data);setType(data.data[0]?.type || 'WALLET')
    }
    load().catch(e=>{if(!controller.signal.aborted)setError(normalizeError(e).message)})
    return ()=>controller.abort()
  },[storage])
  async function submit(e){
    e.preventDefault()
    if(!review){setReview(true);return}
    if(lock.current)return
    lock.current=true;setBusy(true);setError('')
    try {
      const key=sessionStorage.getItem(storage) || crypto.randomUUID()
      sessionStorage.setItem(storage,key)
      await api.post('/penarikan',{channel:channel.code,nomor:number,nama:user.nama,nominal:amount,password},{headers:{'Idempotency-Key':key}})
      sessionStorage.removeItem(storage);saved()
    }catch(e){setError(normalizeError(e).message);setPassword('')}
    finally{lock.current=false;setBusy(false)}
  }
  return <dialog ref={dialog} className="catalog-dialog withdraw-dialog" aria-labelledby="withdraw-title" onCancel={e=>busy?e.preventDefault():close()}>
    <form onSubmit={submit}><h2 id="withdraw-title">Tarik saldo digital</h2><p className="withdraw-available">Saldo tersedia <strong>{rupiah(balance)}</strong></p>
    {recovered && <p role="status">Permintaan sebelumnya telah tercatat. {rupiah(recovered.nominal)} · {labels[recovered.status]}</p>}
    {!review && !recovered && <><fieldset><legend>Pilih metode penarikan</legend>{[['WALLET','E-wallet'],['SWIFT','Transfer bank']].map(([id,label])=><label key={id}>
      <img src={dashboardAsset(id==='WALLET'?'withdraw-wallet':'withdraw-bank')} alt=""/><input type="radio" name="metode" disabled={!channels?.some(c=>c.type===id)} checked={type===id} onChange={()=>{setType(id);setCode('');setNumber('')}}/> {label}</label>)}
      <label><img src={dashboardAsset('withdraw-cash')} alt=""/><input type="radio" disabled/> Ambil tunai<small>Di luar penarikan otomatis</small></label></fieldset>
      {channels===null && !error && <p role="status">Memuat metode…</p>}
      {channels?.length===0 && <p>Penarikan Test Mode belum diaktifkan.</p>}
      {channel && <><label>Bank atau penyedia e-wallet<select value={channel.code} onChange={e=>setCode(e.target.value)}>{available.map(c=><option key={c.code} value={c.code}>{c.label}</option>)}</select></label>
      <label>Nomor tujuan<input required inputMode="numeric" pattern={'[0-9]{'+channel.digitsMin+','+channel.digitsMax+'}'} value={number} onChange={e=>setNumber(e.target.value)}/></label>
      <label>Jumlah penarikan (Rp)<input required type="number" min={channel.min} max={Math.min(channel.max,Number(balance))} value={amount} onChange={e=>setAmount(e.target.value)}/></label></>}</>}
    {review && <><p>Tujuan {channel.label} ····{number.slice(-4)} atas nama {user.nama}</p>
      <p>Nominal diterima {rupiah(amount)} · Biaya nasabah Rp0</p><strong>Total saldo dicadangkan {rupiah(amount)}</strong>
      <p>Penarikan pertama ke tujuan baru menunggu 15 menit sebelum dikirim. Periksa kembali nomor tujuan.</p>
      <label>Kata sandi akun<input autoComplete="current-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label></>}
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" disabled={busy} onClick={close}>Tutup</button>{review && <button type="button" disabled={busy} onClick={()=>setReview(false)}>Ubah</button>}
    <button disabled={!channel || busy}>{busy?'Memproses…':review?'Konfirmasi penarikan':'Lanjutkan penarikan'}</button></footer></form>
  </dialog>
}

export function WithdrawalHistory({version,onChange}) {
  const [page,setPage]=useState(1),[rows,setRows]=useState([]),[more,setMore]=useState(false),[error,setError]=useState('')
  const previous=useRef(null)
  useEffect(()=>{
    const controller=new AbortController()
    let timer
    async function read(){
      clearTimeout(timer)
      try {
        const {data}=await api.get('/penarikan',{params:{page,limit:10},signal:controller.signal})
        if(controller.signal.aborted)return
        setRows(data.data);setMore(data.more);setError('')
        const signature=JSON.stringify(data.data.map(r=>[r.ref,r.status]))
        if(previous.current && previous.current!==signature)onChange()
        previous.current=signature
        if(data.data.some(r=>!['succeeded','failed','reversed'].includes(r.status)))timer=setTimeout(read,15000)
      }catch(e){if(!controller.signal.aborted)setError(normalizeError(e).message)}
    }
    read();window.addEventListener('focus',read)
    return ()=>{controller.abort();clearTimeout(timer);window.removeEventListener('focus',read)}
  },[version,page,onChange])
  return <section className="balance-history"><header><h2>Riwayat penarikan</h2></header>
    {error && <p role="alert">{error}</p>}
    {!error && rows.length===0 && <p className="balance-message">Belum ada penarikan pada halaman ini.</p>}
    {rows.map(r=><article className="balance-message" key={r.ref}><strong>{rupiah(r.nominal)}</strong> · {r.channel} ····{r.akhir} · {labels[r.status]}<small> · {new Date(r.dibuat).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})} WIB</small></article>)}
    {(more || page>1) && <nav className="balance-pager"><button disabled={page<=1} onClick={()=>setPage(page-1)}>Sebelumnya</button><button disabled={!more} onClick={()=>setPage(page+1)}>Berikutnya</button></nav>}</section>
}
