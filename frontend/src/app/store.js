import { configureStore } from '@reduxjs/toolkit'
import auth from '../features/auth/authSlice'
import { invalidatePublicReads } from '../services/publicReads'

// createAsyncThunk puts its input in meta.arg. Strip credentials before any action reaches reducers/tooling.
export const redactCredentials = () => next => action => {
  if (typeof action === 'object' && /^auth\/(login|register)\//.test(action.type)) {
    return next({ ...action, meta: { ...action.meta, arg: undefined } })
  }
  return next(action)
}
// A profile refresh can change permissions without issuing a different token.
const resetReadsOnAccessChange = store => next => action => {
  const before = store.getState().auth
  const result = next(action)
  const after = store.getState().auth
  if (after.generation !== before.generation || after.chairAccessDenied !== before.chairAccessDenied ||
      (after.user !== before.user && ['id', 'peran', 'aktif', 'status_akun', 'is_ketua']
        .some(field => after.user?.[field] !== before.user?.[field]))) {
    invalidatePublicReads()
  }
  return result
}

export const createAppStore = () => configureStore({
  reducer: { auth },
  middleware: getDefaultMiddleware => getDefaultMiddleware().prepend(redactCredentials).concat(resetReadsOnAccessChange),
  // Credentials must never appear in Redux DevTools (including thunk arguments).
  devTools: false,
})
export const store = createAppStore()
