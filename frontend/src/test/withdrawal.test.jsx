import {render,screen,fireEvent,waitFor} from '@testing-library/react'
import {it,expect,vi} from 'vitest'
import {WithdrawalDialog} from '../components/Withdrawal'
import {api} from '../services/api'

const props=()=>({user:{id:'10',nama:'Nasabah Uji'},balance:'40000',close:vi.fn(),saved:vi.fn()})
it('shows inactive Test Mode when the server returns no enabled channels',async()=>{
  vi.spyOn(api,'get').mockResolvedValue({data:{data:[]}})
  render(<WithdrawalDialog {...props()}/>)
  expect(await screen.findByText('Penarikan Test Mode belum diaktifkan.')).toBeVisible()
  expect(screen.getByRole('button',{name:'Lanjutkan penarikan'})).toBeDisabled()
})
it('confirms the masked account, amount, fee and password before creating a payout',async()=>{
  const p=props()
  vi.spyOn(api,'get').mockResolvedValue({data:{data:[{code:'TEST_ONLY',type:'WALLET',label:'Penyedia simulasi',min:100,max:90000,digitsMin:10,digitsMax:13}]}})
  const post=vi.spyOn(api,'post').mockResolvedValue({data:{data:{status:'pending'}}})
  render(<WithdrawalDialog {...p}/>)
  fireEvent.change(await screen.findByLabelText('Nomor tujuan'),{target:{value:'081234567890'}})
  fireEvent.change(screen.getByLabelText('Jumlah penarikan (Rp)'),{target:{value:'10000'}})
  fireEvent.click(screen.getByRole('button',{name:'Lanjutkan penarikan'}))
  expect(screen.getByText(/····7890/)).toBeVisible()
  expect(screen.getByText(/Biaya nasabah Rp0/)).toBeVisible()
  expect(post).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Kata sandi akun'),{target:{value:'sandi-fixture'}})
  fireEvent.click(screen.getByRole('button',{name:'Konfirmasi penarikan'}))
  await waitFor(()=>expect(p.saved).toHaveBeenCalledTimes(1))
  expect(post.mock.calls[0][1].nomor).toBe('081234567890')
})
