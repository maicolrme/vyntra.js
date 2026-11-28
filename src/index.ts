export { createApp } from './app'
export { createRouter } from './router'
export { nextTick } from './scheduler'
export { reactive } from '@vue/reactivity'

export type {
  NavigationGuard,
  RouteLocation,
  RouteLocationInput,
  RouteParams,
  RouteQuery,
  RouteRecord,
  RouteTemplate,
  Router,
  RouterOptions,
  ScrollPosition
} from './router'

import { createApp } from './app'

const s = document.currentScript
if (s && s.hasAttribute('init')) {
  createApp().mount()
}
