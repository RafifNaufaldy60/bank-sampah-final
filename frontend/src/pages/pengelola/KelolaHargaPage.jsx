import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, normalizeError } from '../../services/api'
import { rupiah } from '../../components/pengelola/format'
import '../../styles/catalog-editor.css'

import {dashboardAsset} from '../../components/pengelola/navigation'
import samplePhoto from '../../assets/dashboard/catalog-sample.png'
const categories = ['Plastik','Kertas','Logam','Kaca','Lainnya']
const photoUrl = row => row.foto_revisi && row.tampil ? api.defaults.baseURL+'/jenis-sampah/'+row.id+'/foto?v='+row.foto_revisi : null
const empty = {nama:'',kategori:'Plastik',panduan:'',harga_per_kg:'',tampil:true}

function CatalogDialog({item,close,saved}) {
  const dialog = useRef(null)
  const [form,setForm] = useState({...empty,...item})
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  useEffect(()=>{dialog.current.showModal()},[])
  const change = (key,value) => setForm(old=>({...old,[key]:value}))
  async function readPhoto(file) {
    if(file.size>5*1024*1024){setError('Ukuran maksimum 5 MB.');return}
    const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader()
      reader.onload=()=>resolve(reader.result)
      reader.onerror=()=>reject(new Error('Gagal membaca foto.'))
      reader.readAsDataURL(file)
    })
    change('foto',data);setError('')
  }
  async function selectPhoto(file) {
    if(!file)return
    setBusy(true)
    try {await readPhoto(file==='sample' ? await (await fetch(samplePhoto)).blob() : file)}
    catch {setError('Gagal membaca foto.')}
    finally {setBusy(false)}
  }
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    const {nama,kategori,panduan,harga_per_kg,tampil,revisi} = form
    try {
      const body = {nama,kategori,panduan,harga_per_kg,tampil,revisi,foto:form.foto}
      if (item.id) await api.patch('/pengelola/katalog/'+item.id,body)
      else await api.post('/pengelola/katalog',body)
      saved()
    } catch (e) {setError(normalizeError(e).message);setBusy(false)}
  }
  return <dialog ref={dialog} className="catalog-dialog" onCancel={e=>busy ? e.preventDefault() : close()} aria-labelledby="catalog-title">
    <form onSubmit={submit}><h2 id="catalog-title">{item.id ? 'Ubah' : 'Tambah'} jenis sampah</h2>
      <div className="catalog-fields"><div className="catalog-photo"><label>Foto sampah<span><img src={form.foto || photoUrl(item) || dashboardAsset('catalog-upload')} alt=""/>Unggah foto<small>JPG atau PNG, maks. 5 MB</small></span><input type="file" accept="image/jpeg,image/png" onChange={async e=>{
        await selectPhoto(e.target.files[0])
      }}/></label>
      <button type="button" disabled={busy} onClick={()=>selectPhoto('sample')}>Gunakan foto contoh</button></div><div className="catalog-data">
      <label>Nama jenis sampah<input required maxLength={120} value={form.nama} onChange={e=>change('nama',e.target.value)}/></label>
      <div className="detail-row"><label>Kategori<select value={form.kategori} onChange={e=>change('kategori',e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Satuan<input value="kg" readOnly/></label></div>
      <label>Harga per kg (Rp)<input required type="number" min="0" max="2147483647" value={form.harga_per_kg ?? ''} onChange={e=>change('harga_per_kg',e.target.value)}/></label>
      <label>Panduan kondisi sampah<textarea required maxLength={1000} value={form.panduan} onChange={e=>change('panduan',e.target.value)}/></label>
      </div></div><label><input type="checkbox" checked={form.tampil} onChange={e=>change('tampil',e.target.checked)}/> Tampilkan di halaman nasabah</label>
      <aside className="catalog-preview">{form.foto && <img alt="Pratinjau foto sampah" src={form.foto}/>}<strong>{form.nama || 'Nama jenis sampah'}</strong><small>{form.panduan}</small><b>{rupiah(form.harga_per_kg || 0)}/kg</b></aside>
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" disabled={busy} onClick={close}>Batal</button><button disabled={busy}>{busy?'Menyimpan…':'Simpan perubahan'}</button></footer>
    </form></dialog>
}

export default function KelolaHargaPage() {
  const [rows,setRows]=useState([]),[item,setItem]=useState(null)
  const [search,setSearch]=useState(''),[category,setCategory]=useState('')
  const [error,setError]=useState(''),[loading,setLoading]=useState(true)
  const load=useCallback(async signal=>{
    setLoading(true);setError('')
    try {const result=await api.get('/pengelola/katalog',{signal});if(!signal?.aborted)setRows(result.data.data)}
    catch(e){if(!signal?.aborted)setError(normalizeError(e).message)}
    finally{if(!signal?.aborted)setLoading(false)}
  },[])
  useEffect(()=>{const controller=new AbortController();load(controller.signal);return ()=>controller.abort()},[load])
  const matches=rows.filter(r=>r.nama.toLowerCase().includes(search.toLowerCase()) && (!category || category===r.kategori))
  return <section className="catalog-editor"><header><div><h2>Informasi yang tampil untuk nasabah</h2><p>Kelola jenis sampah, harga per kg, dan panduan penyetoran.</p></div><button onClick={()=>setItem({})}>+ Tambah jenis sampah</button></header>
    <div className="catalog-metrics">{[['catalog-item','Total jenis sampah',rows.length+' item'],['catalog-active','Tampil untuk nasabah',rows.filter(r=>r.tampil).length+' item aktif'],['catalog-history','Pembaruan katalog',rows.filter(r=>r.diubah && new Date(r.diubah).toLocaleDateString('id-ID',{timeZone:'Asia/Jakarta'})===new Date().toLocaleDateString('id-ID',{timeZone:'Asia/Jakarta'})).length+' item hari ini']].map(([icon,label,value])=><article key={icon}><img src={dashboardAsset(icon)} alt=""/><div><small>{label}</small><strong>{value}</strong></div></article>)}</div>
    <div className="catalog-tools"><input aria-label="Cari nama sampah" placeholder="Cari nama sampah…" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Filter kategori" value={category} onChange={e=>setCategory(e.target.value)}><option value="">Semua kategori</option>{categories.map(c=><option key={c}>{c}</option>)}</select>
    <Link to="/info-harga">Lihat halaman nasabah</Link></div>
    {error && <p role="alert">{error} <button onClick={()=>load()}>Coba lagi</button></p>}
    {loading ? <p role="status">Memuat katalog…</p> : matches.map(r=><article key={r.id}><img className="catalog-thumb" src={photoUrl(r) || dashboardAsset('catalog-item')} alt=""/><div><strong>{r.nama}</strong><small>{r.kategori} · {r.panduan}</small></div><b>{r.harga_per_kg!=null ? rupiah(r.harga_per_kg)+'/kg':'Belum ada tarif'}</b><span>{r.tampil?'Aktif':'Disembunyikan'}</span><button onClick={()=>setItem(r)}>Ubah</button></article>)}
    {!loading && !matches.length && !error && <p>Jenis sampah tidak ditemukan.</p>}
    {item && <CatalogDialog item={item} close={()=>setItem(null)} saved={()=>{setItem(null);load()}}/>}
  </section>
}
