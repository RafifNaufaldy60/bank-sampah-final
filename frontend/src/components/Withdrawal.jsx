import {useEffect,useRef,useState} from 'react'
import {api,normalizeError} from '../services/api'
import {rupiah} from './pengelola/format'
import '../styles/catalog-editor.css'

import {dashboardAsset} from './pengelola/navigation'
export const labels={approved:'Disetujui',ready_for_pickup:'Siap diambil',completed:'Selesai',rejected:'Ditolak',pending:'Menunggu verifikasi',processing:'Sedang diproses',pending_compliance:'Dalam pemeriksaan',unknown:'Menunggu kepastian',succeeded:'Berhasil',failed:'Gagal',reversed:'Dana dikembalikan'}
export function WithdrawalDialog({user,balance,close,saved}) {
  const dialog=useRef(null),lock=useRef(false)
  const [type,setType]=useState('wallet'),[code,setCode]=useState('DANA'),[name,setName]=useState(user.nama)
  const [number,setNumber]=useState(''),[amount,setAmount]=useState(''),[password,setPassword]=useState('')
  const [review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const [recovered,setRecovered]=useState(null)
  const storage='withdrawal-request-'+user.id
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
      await api.post('/penarikan',{metode:type,channel:code,nomor:number,nama:name,nominal:amount,password},{headers:{'Idempotency-Key':key}})
      sessionStorage.removeItem(storage);saved()
    }catch(e){setError(normalizeError(e).message);setPassword('')}
    finally{lock.current=false;setBusy(false)}
  }
  return <dialog ref={dialog} className="catalog-dialog withdraw-dialog" aria-labelledby="withdraw-title" onCancel={e=>busy?e.preventDefault():close()}>
    <form onSubmit={submit}><h2 id="withdraw-title">Ajukan penarikan saldo</h2><p className="withdraw-available">Saldo tersedia <strong>{rupiah(balance)}</strong></p>
    {recovered && <p role="status">Permintaan sebelumnya telah tercatat. {rupiah(recovered.nominal)} · {labels[recovered.status]}</p>}
    {!review && !recovered && <><fieldset><legend>Pilih metode penarikan</legend>{[['wallet','E-wallet'],['bank','Transfer bank'],['tunai','Tunai']].map(([id,label])=><label key={id}>
      <img src={dashboardAsset('withdraw-'+({wallet:'wallet',bank:'bank',tunai:'cash'}[id]))} alt=""/><input type="radio" name="metode" checked={type===id} onChange={()=>{setType(id);setCode(id==='wallet'?'DANA':'');setNumber('')}}/> {label}</label>)}</fieldset>
      {type==='bank' && <label>Nama bank<input required maxLength={80} value={code} onChange={e=>setCode(e.target.value)}/></label>}
      {type==='wallet' && <label>Penyedia e-wallet<select value={code} onChange={e=>setCode(e.target.value)}>{['DANA','OVO','GoPay'].map(c=><option key={c}>{c}</option>)}</select></label>}
      {type==='tunai'?<p>Ambil di loket bank sampah setelah status Siap diambil.</p>:<><label>Nomor tujuan<input required inputMode="numeric" pattern={type==='bank'?'[0-9]{6,24}':'08[0-9]{7,12}'} value={number} onChange={e=>setNumber(e.target.value)}/></label><label>Nama pemilik<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label></>}
      <label>Jumlah penarikan (Rp)<input required type="number" min="1" max={balance} value={amount} onChange={e=>setAmount(e.target.value)}/></label></>}
    {review && <><p>{type==='tunai'?'Tunai di loket':code+' ····'+number.slice(-4)+' · '+name}</p><p>Biaya Rp0 · Total dicadangkan {rupiah(amount)}</p>
      <p>Pengelola akan memverifikasi permintaan sebelum pencairan.</p>
      <label>Kata sandi akun<input autoComplete="current-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label></>}
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" disabled={busy} onClick={close}>Tutup</button>{review && <button type="button" disabled={busy} onClick={()=>setReview(false)}>Ubah</button>}
    <button disabled={!!recovered || busy}>{busy?'Memproses…':review?'Konfirmasi penarikan':'Lanjutkan penarikan'}</button></footer></form>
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
        if(data.data.some(r=>!['succeeded','failed','reversed','completed','rejected'].includes(r.status)))timer=setTimeout(read,15000)
      }catch(e){if(!controller.signal.aborted)setError(normalizeError(e).message)}
    }
    read();window.addEventListener('focus',read)
    return ()=>{controller.abort();clearTimeout(timer);window.removeEventListener('focus',read)}
  },[version,page,onChange])
  return <section className="balance-history"><header><h2>Riwayat penarikan</h2></header>
    {error && <p role="alert">{error}</p>}
    {!error && rows.length===0 && <p className="balance-message">Belum ada penarikan pada halaman ini.</p>}
    {rows.map(r=><article className="balance-message" key={r.ref}><strong>{rupiah(r.nominal)}</strong> · {r.channel} ····{r.akhir} · {labels[r.status]} {r.alasan} {r.status==='ready_for_pickup' && 'Silakan ambil di loket bank sampah.'}<small> · {r.ref} · {new Date(r.dibuat).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})} WIB</small></article>)}
    {(more || page>1) && <nav className="balance-pager"><button disabled={page<=1} onClick={()=>setPage(page-1)}>Sebelumnya</button><button disabled={!more} onClick={()=>setPage(page+1)}>Berikutnya</button></nav>}</section>
}
