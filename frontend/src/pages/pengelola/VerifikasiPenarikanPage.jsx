import { useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { api, normalizeError } from '../../services/api'
import { labels } from '../../components/Withdrawal'
import { rupiah } from '../../components/pengelola/format'
import '../../styles/verifikasi.css'

const endpoint='/pengelola/penarikan'
const methods={bank:'Transfer bank',wallet:'E-wallet',tunai:'Tunai'}
const stages=['pending','approved','processing','ready_for_pickup','completed','rejected']
const date=value=>new Date(value).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})
function Detail({refId,close,refresh}){
  const dialog=useRef(null), lock=useRef(false)
  const actor=useSelector(state=>state.auth.user)
  const [row,setRow]=useState(null),[note,setNote]=useState(''),[paid,setPaid]=useState(false)
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[checked,setChecked]=useState(false)
  useEffect(()=>{
    dialog.current.showModal()
    const controller=new AbortController()
    api.get(endpoint+'/'+refId,{signal:controller.signal}).then(r=>setRow(r.data.data)).catch(e=>{if(!controller.signal.aborted)setError(normalizeError(e).message)})
    return ()=>controller.abort()
  },[refId])
  async function act(action){
    if(lock.current)return
    lock.current=true;setBusy(true);setError('')
    try{
      await api.patch(endpoint+'/'+refId+'/'+action,{catatan:note,dibayar:paid})
      refresh();close()
    }catch(e){setError(normalizeError(e).message);refresh()}
    finally{lock.current=false;setBusy(false)}
  }
  return <dialog className="verify-detail" ref={dialog} aria-labelledby="verify-title" onCancel={e=>busy?e.preventDefault():close()}>
    <h2 id="verify-title">Detail pengajuan penarikan</h2><small>{refId}</small>
    {row && <><p>{date(row.dibuat)} WIB</p><h3>{row.nama}</h3><p>{row.kode_akun} · {labels[row.status]}</p>
    <div className="verify-amounts"><span>Saldo saat diajukan<strong>{rupiah(row.saldo_awal)}</strong></span><span>Jumlah penarikan<strong>{rupiah(row.nominal)}</strong></span><span>Sisa tersedia saat diajukan<strong>{rupiah(BigInt(row.saldo_awal)-BigInt(row.nominal))}</strong></span></div>
    <h3>Tujuan penarikan</h3><p>{methods[row.metode]} · {row.channel}</p>{row.metode!=='tunai' && <p>{row.pemilik} · {row.nomor || '•••• '+row.akhir}</p>}
    {row.audit.map(a=><p key={a.status}>{labels[a.status]} · {a.nama} · {date(a.waktu)} WIB {a.catatan}</p>)}
    {row.status==='pending' && <label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> Saya telah memeriksa identitas, saldo, dan tujuan penarikan.</label>}
    {['pending','approved','processing','ready_for_pickup'].includes(row.status) && <label>Catatan petugas<textarea maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>}
    {['processing','ready_for_pickup'].includes(row.status) && String(row.petugas)===String(actor?.id) && <label><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)}/> Dana sudah ditransfer atau diserahkan kepada nasabah.</label>}</>}
    {error && <p role="alert">{error}</p>}<footer><button disabled={busy} onClick={close}>Tutup</button>
    {row?.status==='pending' && <><button disabled={busy||!note.trim()} onClick={()=>act('tolak')}>Tolak</button><button disabled={busy||!checked} onClick={()=>act('setujui')}>Setujui</button></>}
    {row?.status==='approved' && <button disabled={busy} onClick={()=>act(row.metode==='tunai'?'siap-diambil':'proses')}>{row.metode==='tunai'?'Tandai siap diambil':'Ambil tugas transfer'}</button>}
    {paid && <button disabled={busy||!note.trim()} onClick={()=>act('selesai')}>Konfirmasi selesai</button>}</footer></dialog>
}
export default function VerifikasiPenarikanPage(){
  const [search,setSearch]=useState(''),[method,setMethod]=useState(''),[status,setStatus]=useState('')
  const [page,setPage]=useState(1),[version,setVersion]=useState(0),[result,setResult]=useState(null),[error,setError]=useState(''),[detail,setDetail]=useState(null)
  useEffect(()=>{
    const c=new AbortController()
    const timer=setTimeout(()=>api.get(endpoint,{params:{search,metode:method,status,page,limit:10},signal:c.signal}).then(r=>{setResult(r.data);setError('')}).catch(e=>{if(!c.signal.aborted)setError(normalizeError(e).message)}),200)
    return ()=>{clearTimeout(timer);c.abort()}
  },[search,method,status,page,version])
  useEffect(()=>{
    const focus=()=>setVersion(v=>v+1)
    window.addEventListener('focus',focus)
    return ()=>window.removeEventListener('focus',focus)
  },[])
  const refresh=()=>setVersion(v=>v+1)
  const stats=result?.stats
  return <section className="verify-page"><h1>Verifikasi Penarikan</h1><p>Periksa pengajuan dan catat pencairan saldo nasabah.</p>
    <aside>{stats?.pending ?? '…'} pengajuan menunggu verifikasi</aside>
    <div className="verify-stats">{[['Menunggu verifikasi',stats?.pending],['Nominal menunggu',stats && rupiah(stats.nominal)],['Selesai hari ini',stats?.selesai],['Siap diambil',stats?.siap]].map(([k,v])=><article key={k}>{k}<strong>{v ?? '…'}</strong></article>)}</div>
    <div className="verify-card"><h2>Permintaan Penarikan</h2><div className="verify-filters"><input aria-label="Cari pengajuan" placeholder="Cari nama, ID nasabah, atau referensi" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}/>
    <select aria-label="Metode" value={method} onChange={e=>{setMethod(e.target.value);setPage(1)}}><option value="">Semua metode</option>{Object.entries(methods).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
    <select aria-label="Status" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="">Semua status</option>{stages.map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></div>
    {error?<p role="alert">{error} <button onClick={refresh}>Coba lagi</button></p>:<div className="verify-scroll" tabIndex={0} aria-label="Tabel pengajuan"><table><thead><tr>{['Tanggal','Nasabah','Referensi','Metode','Tujuan','Nominal','Saldo saat diajukan','Status','Aksi'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{result?.data.map(r=><tr key={r.ref}><td>{date(r.dibuat)}</td><td>{r.nama}<small>{r.kode_akun}</small></td><td>{r.ref}</td><td>{methods[r.metode]}</td><td>{r.channel} {r.akhir}</td><td>{rupiah(r.nominal)}</td><td>{rupiah(r.saldo_awal)}</td><td>{labels[r.status]}</td><td><button onClick={()=>setDetail(r.ref)}>{r.status==='pending'?'Verifikasi':'Lihat detail'}</button></td></tr>)}</tbody></table>{!result?.data.length && <p>{result?'Tidak ada pengajuan yang sesuai.':'Memuat pengajuan…'}</p>}</div>}
    <footer><button disabled={page<=1} onClick={()=>setPage(page-1)}>Sebelumnya</button><span>Halaman {page} · {result?.meta.total ?? 0} permintaan</span><button disabled={!result||page>=result.meta.total_pages} onClick={()=>setPage(page+1)}>Berikutnya</button></footer></div>
    {detail && <Detail refId={detail} close={()=>setDetail(null)} refresh={refresh}/>}</section>
}
