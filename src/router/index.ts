import { reactive } from '@vue/reactivity'
import { Block } from '../block'
import { createScopedContext } from '../context'
import { Directive } from '../directives'
import { nextTick } from '../scheduler'

export type RouteParams = Record<string, string>
export type RouteQuery = Record<string, string>

export interface RouteLocation {
  path: string
  fullPath: string
  params: RouteParams
  query: RouteQuery
  hash: string
  name?: string
  meta: Record<string, any>
}

export interface RouteLocationInput {
  path?: string
  name?: string
  params?: RouteParams
  query?: RouteQuery
  hash?: string
}

export interface RouteContext {
  params: RouteParams
  query: RouteQuery
  route: RouteLocation
}

export type RouteTemplate =
  | string
  | Element
  | (() => string | Element | Promise<string | Element>)

export type NavigationGuard = (
  to: RouteLocation,
  from: RouteLocation
) => boolean | void | string | Promise<boolean | void | string>

export interface RouteRecord {
  path: string
  name?: string
  template?: RouteTemplate
  setup?: (
    ctx: RouteContext
  ) => void | Record<string, any> | Promise<void | Record<string, any>>
  redirect?: string
  beforeEnter?: NavigationGuard
  meta?: Record<string, any>
}

export interface ScrollPosition {
  top?: number
  el?: string | Element
}

export interface RouterOptions {
  mode?: 'hash' | 'history'
  base?: string
  routes: RouteRecord[]
  scrollBehavior?: (
    to: RouteLocation,
    from: RouteLocation
  ) => ScrollPosition | void
}

export interface Router {
  readonly current: RouteLocation
  readonly record?: RouteRecord
  push(to: RouteLocationInput | string): Promise<boolean>
  replace(to: RouteLocationInput | string): Promise<boolean>
  back(): void
  forward(): void
  beforeEach(guard: NavigationGuard): () => void
  install(app: RouterApp): void
  stop(): void
}

export interface RouterApp {
  provide(key: string, value: any): RouterApp
  directive(name: string, def: Directive): RouterApp
  onUnmount(fn: () => void): RouterApp
}

interface ParsedLocation {
  path: string
  query: RouteQuery
  hash: string
}

interface CompiledRoute {
  record: RouteRecord
  regex: RegExp
  keys: string[]
}

interface ResolvedRoute {
  record?: RouteRecord
  location: RouteLocation
}

interface NavigateOptions {
  replace?: boolean
  write?: boolean
  force?: boolean
  redirects?: number
}

const dirRE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i

const normalizePath = (path: string) => {
  let value = path || '/'
  if (value[0] !== '/') value = '/' + value
  value = value.replace(/\/{2,}/g, '/')
  if (value.length > 1 && value.endsWith('/')) value = value.slice(0, -1)
  return value
}

const normalizeBase = (base?: string) => {
  if (!base) return '/'
  let value = base
  if (value[0] !== '/') value = '/' + value
  if (!value.endsWith('/')) value += '/'
  return value
}

const parseQuery = (query: string): RouteQuery => {
  const result: RouteQuery = {}
  new URLSearchParams(query).forEach((value, key) => {
    result[key] = value
  })
  return result
}

const stringifyQuery = (query: RouteQuery) => {
  const params = new URLSearchParams()
  Object.keys(query).forEach((key) => {
    if (query[key] != null) params.set(key, query[key])
  })
  return params.toString()
}

const parseLocation = (raw: string): ParsedLocation => {
  let path = raw || '/'
  let hash = ''
  const hashIndex = path.indexOf('#')
  if (hashIndex > -1) {
    hash = path.slice(hashIndex)
    path = path.slice(0, hashIndex)
  }
  let query: RouteQuery = {}
  const queryIndex = path.indexOf('?')
  if (queryIndex > -1) {
    query = parseQuery(path.slice(queryIndex + 1))
    path = path.slice(0, queryIndex)
  }
  return { path: normalizePath(path), query, hash }
}

const buildFullPath = (
  path: string,
  query: RouteQuery,
  hash: string
): string => {
  const search = stringifyQuery(query)
  return path + (search ? '?' + search : '') + hash
}

const escapeRegex = (value: string) =>
  value.replace(/[-.*+?^${}()|[\]\/\\]/g, '\\$&')

const compileRoute = (record: RouteRecord): CompiledRoute => {
  const path = normalizePath(record.path)
  if (path === '/' || record.path === '*') {
    return {
      record,
      regex: record.path === '*' ? /^.*$/ : /^\/$/,
      keys: []
    }
  }

  const keys: string[] = []
  let pattern = '^'

  for (const segment of path.split('/').filter(Boolean)) {
    if (segment === '*') {
      keys.push('pathMatch')
      pattern += '(?:/(.*))?'
    } else if (segment[0] === ':') {
      const optional = segment.endsWith('?')
      keys.push(segment.slice(1, optional ? -1 : undefined))
      pattern += optional ? '(?:/([^/]+))?' : '/([^/]+)'
    } else {
      pattern += '/' + escapeRegex(segment)
    }
  }

  pattern += '/?$'
  return { record, regex: new RegExp(pattern), keys }
}

const decodeParam = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch (e) {
    return value
  }
}

const matchRoute = (
  parsed: ParsedLocation,
  routes: CompiledRoute[]
): { record?: RouteRecord; params: RouteParams } => {
  for (const route of routes) {
    const match = route.regex.exec(parsed.path)
    if (match) {
      const params: RouteParams = {}
      route.keys.forEach((key, index) => {
        const value = match[index + 1]
        params[key] = value == null ? '' : decodeParam(value)
      })
      return { record: route.record, params }
    }
  }
  return { params: {} }
}

const resolveRoute = (
  parsed: ParsedLocation,
  routes: CompiledRoute[]
): ResolvedRoute => {
  let current = parsed
  let matched = matchRoute(current, routes)
  let redirects = 0

  while (matched.record?.redirect && redirects++ < 10) {
    current = parseLocation(matched.record.redirect)
    matched = matchRoute(current, routes)
  }

  if (redirects >= 10 && import.meta.env.DEV) {
    console.error(`[vyntra-router] too many redirects.`)
  }

  const record = matched.record
  return {
    record,
    location: {
      path: current.path,
      fullPath: buildFullPath(current.path, current.query, current.hash),
      params: matched.params,
      query: current.query,
      hash: current.hash,
      name: record?.name,
      meta: record?.meta || {}
    }
  }
}

const fillPath = (path: string, params: RouteParams) =>
  normalizePath(
    path.replace(/:([A-Za-z0-9_]+)(\?)?/g, (_match, key, optional) => {
      const value = params[key]
      if (value == null || value === '') {
        if (!optional && import.meta.env.DEV) {
          console.error(`[vyntra-router] missing route param "${key}".`)
        }
        return ''
      }
      return encodeURIComponent(String(value))
    })
  )

const resolveTemplate = (template: string | Element): Element | null => {
  if (typeof template === 'string') {
    if (template[0] === '#') {
      const found = document.querySelector(template)
      if (!found) {
        if (import.meta.env.DEV) {
          console.error(
            `[vyntra-router] template selector ${template} has no matching element.`
          )
        }
        return null
      }
      return found
    }
    const wrapper = document.createElement('template')
    wrapper.innerHTML = template
    return wrapper
  }
  return template instanceof Element ? template : null
}

const createRouteView = (router: Router): Directive => ({ el, ctx }) => {
  let block: Block | undefined
  let viewId = 0

  const render = async () => {
    const id = ++viewId
    const record = router.record
    if (!record || record.template == null) {
      if (block) {
        block.remove()
        block = undefined
      }
      return
    }

    try {
      let template = record.template
      if (typeof template === 'function') {
        template = await template()
        if (id !== viewId) return
      }

      const compiled = resolveTemplate(template as string | Element)
      if (!compiled) {
        if (block) {
          block.remove()
          block = undefined
        }
        return
      }

      let data: Record<string, any> = {}
      if (record.setup) {
        data =
          (await record.setup({
            params: { ...router.current.params },
            query: { ...router.current.query },
            route: router.current
          })) || {}
        if (id !== viewId) return
      }

      if (block) {
        block.remove()
        block = undefined
      }

      block = new Block(
        compiled,
        createScopedContext(ctx, {
          ...data,
          $route: router.current,
          $params: router.current.params,
          $query: router.current.query
        })
      )
      block.insert(el)
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error(err)
      }
    }
  }

  ctx.effect(() => {
    // Subscribe to navigation changes.
    router.current.fullPath
    router.current.name
    router.record
    render()
  })

  return () => {
    viewId++
    if (block) {
      block.remove()
      block = undefined
    }
  }
}

const createLink = (router: Router): Directive => ({ el }) => {
  const handler = (event: Event) => {
    const e = event as MouseEvent
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    ) {
      return
    }

    const target = el.getAttribute('target')
    if (target && target !== '_self') return
    if (el.hasAttribute('download')) return
    if (el.getAttribute('rel') === 'external') return

    const href = el.getAttribute('href')
    if (!href || href === '#') return
    if (href[0] === '#' && !href.startsWith('#/')) return
    if (dirRE.test(href)) return

    e.preventDefault()
    router.push(href).catch((err) => {
      if (import.meta.env.DEV) console.error(err)
    })
  }

  el.addEventListener('click', handler)
  return () => el.removeEventListener('click', handler)
}

export function createRouter(options: RouterOptions): Router {
  const mode = options.mode || 'hash'
  const base = normalizeBase(options.base)
  const routes = options.routes || []
  const compiled = routes.map(compileRoute)
  const guards: NavigationGuard[] = []

  const current = reactive<RouteLocation>({
    path: '/',
    fullPath: '/',
    params: {},
    query: {},
    hash: '',
    name: undefined,
    meta: {}
  })

  let currentRecord: RouteRecord | undefined
  let started = false

  const read = () =>
    mode === 'hash'
      ? window.location.hash.slice(1) || '/'
      : readHistory(base)

  const write = (fullPath: string, replace = false) => {
    if (mode === 'hash') {
      if (replace) {
        window.history.replaceState(null, '', '#' + fullPath)
      } else if (window.location.hash !== '#' + fullPath) {
        window.location.hash = fullPath
      }
    } else {
      const url = base + fullPath.replace(/^\//, '')
      if (replace) window.history.replaceState(null, '', url)
      else window.history.pushState(null, '', url)
    }
  }

  const inputToParsed = (
    input: RouteLocationInput | string
  ): ParsedLocation | null => {
    if (typeof input === 'string') {
      if (dirRE.test(input)) {
        if (import.meta.env.DEV) {
          console.warn(`[vyntra-router] external URL ignored: ${input}`)
        }
        return null
      }
      return parseLocation(input[0] === '#' ? input.slice(1) : input)
    }

    let path = input.path || '/'
    if (dirRE.test(path)) {
      if (import.meta.env.DEV) {
        console.warn(`[vyntra-router] external URL ignored: ${path}`)
      }
      return null
    }
    if (input.name) {
      const record = routes.find((route) => route.name === input.name)
      if (!record) {
        throw new Error(`[vyntra-router] unknown route name "${input.name}".`)
      }
      path = fillPath(record.path, input.params || {})
    } else if (input.params) {
      path = fillPath(path, input.params)
    }

    const parsed = parseLocation(path)
    if (input.query) parsed.query = { ...parsed.query, ...input.query }
    if (input.hash != null) {
      parsed.hash = input.hash ? '#' + input.hash.replace(/^#/, '') : ''
    }
    return parsed
  }

  const snapshot = (): RouteLocation => ({
    ...current,
    params: { ...current.params },
    query: { ...current.query }
  })

  const navigate = async (
    input: RouteLocationInput | string,
    opts: NavigateOptions = {}
  ): Promise<boolean> => {
    const parsed = inputToParsed(input)
    if (!parsed) return false
    const resolved = resolveRoute(parsed, compiled)
    const from = snapshot()

    if (
      !opts.force &&
      resolved.location.fullPath === current.fullPath &&
      resolved.record === currentRecord
    ) {
      return true
    }

    const beforeEnter = resolved.record?.beforeEnter
    const chain = beforeEnter ? guards.concat(beforeEnter) : guards.slice()

    for (const guard of chain) {
      const result = await guard(resolved.location, from)
      if (result === false) return false
      if (typeof result === 'string') {
        if ((opts.redirects || 0) >= 10) {
          if (import.meta.env.DEV) {
            console.error(`[vyntra-router] too many guard redirects.`)
          }
          return false
        }
        return navigate(result, {
          ...opts,
          redirects: (opts.redirects || 0) + 1
        })
      }
    }

    currentRecord = resolved.record
    Object.assign(current, resolved.location)

    if (opts.write !== false) {
      write(resolved.location.fullPath, opts.replace)
    }

    if (typeof resolved.location.meta.title === 'string') {
      document.title = resolved.location.meta.title
    }

    await new Promise<void>((resolve) => nextTick(resolve))

    if (options.scrollBehavior) {
      const position = options.scrollBehavior(resolved.location, from)
      if (position) {
        if (position.el) {
          const target =
            typeof position.el === 'string'
              ? document.querySelector(position.el)
              : position.el
          if (target) target.scrollIntoView()
        } else {
          window.scrollTo({ top: position.top || 0 })
        }
      }
    }

    return true
  }

  const onPopState = () => {
    navigate(read(), { write: false })
      .then((ok) => {
        if (!ok) write(current.fullPath, true)
      })
      .catch((err) => {
        if (import.meta.env.DEV) console.error(err)
      })
  }

  const stop = () => {
    if (!started) return
    started = false
    window.removeEventListener(
      mode === 'hash' ? 'hashchange' : 'popstate',
      onPopState
    )
  }

  const router: Router = {
    current,

    get record() {
      return currentRecord
    },

    push(to) {
      return navigate(to)
    },

    replace(to) {
      return navigate(to, { replace: true })
    },

    back() {
      window.history.back()
    },

    forward() {
      window.history.forward()
    },

    beforeEach(guard) {
      guards.push(guard)
      return () => {
        const index = guards.indexOf(guard)
        if (index > -1) guards.splice(index, 1)
      }
    },

    install(app) {
      app.provide('$router', router)
      app.provide('$route', current)
      app.directive('route', createRouteView(router))
      app.directive('link', createLink(router))
      app.onUnmount(stop)
      if (!started) {
        started = true
        window.addEventListener(
          mode === 'hash' ? 'hashchange' : 'popstate',
          onPopState
        )
        navigate(read(), { replace: true, force: true }).catch((err) => {
          if (import.meta.env.DEV) console.error(err)
        })
      }
    },

    stop
  }

  return router
}

const readHistory = (base: string) => {
  let path = window.location.pathname
  if (base !== '/' && path.startsWith(base)) {
    path = path.slice(base.length)
  } else if (base !== '/' && path + '/' === base) {
    path = '/'
  } else if (base !== '/' && !path.startsWith(base)) {
    path = '/'
  }
  return normalizePath(path) + window.location.search + window.location.hash
}
