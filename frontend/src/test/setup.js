import { invalidatePublicReads } from '../services/publicReads'
import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
afterEach(() => { cleanup(); invalidatePublicReads(); sessionStorage.clear(); vi.restoreAllMocks(); vi.useRealTimers() })
