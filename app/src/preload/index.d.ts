import type { AerolumeApi } from './index'

declare global {
  interface Window {
    api: AerolumeApi
  }
}
